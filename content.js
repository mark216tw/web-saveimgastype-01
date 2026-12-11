(() => {
  let currentImage;
  let overlay;
  let imageView;
  let scale = 1;
  let rotation = 0;
  let x = 0;
  let y = 0;
  let dragging = false;
  let startX = 0;
  let startY = 0;
  let startOffsetX = 0;
  let startOffsetY = 0;

  const formats = {
    jpg: { id: "jpg", label: "JPG", mime: "image/jpeg", ext: "jpg" },
    png: { id: "png", label: "PNG", mime: "image/png", ext: "png" },
    webp: { id: "webp", label: "WebP", mime: "image/webp", ext: "webp" },
    pdf: { id: "pdf", label: "PDF", mime: "application/pdf", ext: "pdf" }
  };

  function imageName(src, ext) {
    try {
      const url = new URL(src, location.href);
      const encodedName = url.pathname.split("/").pop() || "image";
      const name = decodeURIComponent(encodedName).replace(/\.[^.]+$/, "");
      const safeName = name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, "_").trim();
      return `${safeName || "image"}.${ext}`;
    } catch (_) {
      return `image.${ext}`;
    }
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("無法讀取圖片"));
      img.src = src;
    });
  }

  function canvasFor(img) {
    const canvas = document.createElement("canvas");
    const sourceWidth = img.naturalWidth || img.width;
    const sourceHeight = img.naturalHeight || img.height;
    const quarterTurn = Math.abs(rotation % 180) === 90;
    canvas.width = quarterTurn ? sourceHeight : sourceWidth;
    canvas.height = quarterTurn ? sourceWidth : sourceHeight;
    const ctx = canvas.getContext("2d");
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(rotation * Math.PI / 180);
    ctx.drawImage(img, -sourceWidth / 2, -sourceHeight / 2);
    return canvas;
  }

  function makePdf(jpegUrl, width, height) {
    const raw = atob(jpegUrl.split(",")[1]);
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    const maxW = 595, maxH = 842, ratio = Math.min(maxW / width, maxH / height, 1);
    const w = Math.round(width * ratio), h = Math.round(height * ratio);
    const objects = [
      `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
      `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bytes.length} >>\nstream\n`,
      `5 0 obj\n<< /Length ${(`q ${w} 0 0 ${h} 0 0 cm /Im Do Q`).length} >>\nstream\nq ${w} 0 0 ${h} 0 0 cm /Im Do Q\nendstream\nendobj\n`
    ];
    const encoder = new TextEncoder();
    const chunks = [encoder.encode("%PDF-1.4\n")];
    const offsets = [0];
    let length = chunks[0].length;
    for (let i = 0; i < objects.length; i++) {
      offsets.push(length);
      const text = encoder.encode(objects[i]);
      chunks.push(text);
      length += text.length;
      if (i === 3) {
        chunks.push(bytes);
        length += bytes.length;
        const end = encoder.encode("\nendstream\nendobj\n");
        chunks.push(end);
        length += end.length;
      }
    }
    const xref = length;
    chunks.push(encoder.encode(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`));
    const output = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
    let position = 0;
    for (const chunk of chunks) {
      output.set(chunk, position);
      position += chunk.length;
    }
    let binary = "";
    for (let i = 0; i < output.length; i += 0x8000) binary += String.fromCharCode(...output.subarray(i, i + 0x8000));
    return `data:application/pdf;base64,${btoa(binary)}`;
  }

  async function download(src, format) {
    try {
      const img = await loadImage(src);
      const canvas = canvasFor(img);
      const dataUrl = format.id === "pdf"
        ? makePdf(canvas.toDataURL("image/jpeg", .92), canvas.width, canvas.height)
        : canvas.toDataURL(format.mime, format.id === "jpg" ? .92 : undefined);
      chrome.runtime.sendMessage({
        type: "DOWNLOAD_DATA",
        dataUrl,
        filename: imageName(currentImage || src, format.ext || format.extension)
      });
    } catch (error) {
      alert("圖片無法轉換。此圖片可能禁止跨來源讀取，請嘗試在圖片預覽中操作或下載原圖。\n" + error.message);
    }
  }

  function updateTransform() {
    if (imageView) imageView.style.transform = `translate(${x}px, ${y}px) scale(${scale}) rotate(${rotation}deg)`;
  }

  function close() {
    overlay?.remove();
    overlay = null;
    imageView = null;
    document.body.style.overflow = "";
  }

  function openPreview(src) {
    close();
    currentImage = src;
    scale = 1;
    rotation = 0;
    x = 0;
    y = 0;
    overlay = document.createElement("div");
    overlay.className = "sit-overlay";
    overlay.innerHTML = `<div class="sit-stage"><img class="sit-image" draggable="false"><div class="sit-error"></div></div><div class="sit-tools" role="toolbar" aria-label="圖片工具"><button data-action="reset" aria-label="重設大小" title="重設大小"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="4" width="21" height="16" rx="3"/><text x="12" y="12" text-anchor="middle" dominant-baseline="central" fill="currentColor" stroke="none" font-size="8" font-weight="700">1:1</text></svg></button><button data-action="rotate" aria-label="旋轉" title="旋轉"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg></button><button data-action="copy" aria-label="複製圖片" title="複製圖片"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg></button><div class="sit-download"><button data-action="download" aria-label="下載圖片" title="下載圖片"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/></svg></button><div class="sit-format-menu" role="menu"><button data-format="jpg">JPG</button><button data-format="png">PNG</button><button data-format="webp">WebP</button><button data-format="pdf">PDF</button></div></div><button data-action="fullscreen" aria-label="全螢幕" title="全螢幕"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M16 3h3a2 2 0 0 1 2 2v3"/><path d="M8 21H5a2 2 0 0 1-2-2v-3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg></button><button class="sit-close" data-action="close" aria-label="關閉" title="關閉"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;
    document.body.appendChild(overlay);
    document.body.style.overflow = "hidden";
    imageView = overlay.querySelector(".sit-image");
    imageView.src = src;
    overlay.addEventListener("click", handleToolbar);
    overlay.addEventListener("wheel", (e) => {
      if (!e.target.closest(".sit-image")) return;
      e.preventDefault();
      scale = Math.min(8, Math.max(.1, scale * (e.deltaY < 0 ? 1.12 : .89)));
      updateTransform();
    }, { passive: false });
    imageView.addEventListener("mousedown", (e) => {
      if (e.button !== 0) return;
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      startOffsetX = x;
      startOffsetY = y;
      imageView.classList.add("sit-dragging");
    });
    window.addEventListener("mousemove", drag);
    window.addEventListener("mouseup", stopDrag);
    imageView.addEventListener("load", updateTransform);
  }

  function drag(e) {
    if (!dragging) return;
    x = startOffsetX + e.clientX - startX;
    y = startOffsetY + e.clientY - startY;
    updateTransform();
  }

  function stopDrag() {
    dragging = false;
    imageView?.classList.remove("sit-dragging");
  }

  async function handleToolbar(e) {
    const formatMenu = overlay.querySelector(".sit-format-menu");
    if (formatMenu.classList.contains("sit-format-menu-open") && !e.target.closest(".sit-download")) {
      formatMenu.classList.remove("sit-format-menu-open");
    }
    const formatButton = e.target.closest("[data-format]");
    if (formatButton) {
      e.stopPropagation();
      formatMenu.classList.remove("sit-format-menu-open");
      download(currentImage, formats[formatButton.dataset.format]);
      return;
    }
    const action = e.target.closest("button")?.dataset.action;
    if (!action) return;
    if (action === "close") close();
    if (action === "reset") { scale = 1; x = 0; y = 0; updateTransform(); }
    if (action === "rotate") { rotation = (rotation + 90) % 360; updateTransform(); }
    if (action === "download") formatMenu.classList.toggle("sit-format-menu-open");
    if (action === "copy") {
      try {
        const canvas = canvasFor(await loadImage(currentImage));
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      } catch (_) { alert("目前瀏覽器無法複製此圖片"); }
    }
    if (action === "fullscreen") {
      if (!document.fullscreenElement) overlay.requestFullscreen();
      else document.exitFullscreen();
    }
  }

  document.addEventListener("contextmenu", (e) => {
    const img = e.target.closest?.("img");
    if (img) currentImage = img.currentSrc || img.src;
  }, true);
  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "PREVIEW_IMAGE") openPreview(message.src);
    if (message.type === "CONVERT_IMAGE") {
      currentImage = message.originalSrc || message.src;
      download(message.src, message.format);
    }
  });
  const style = document.createElement("style");
  style.textContent = `.sit-overlay{position:fixed;inset:0;z-index:2147483647;background:#111;color:#fff;font:14px system-ui;display:block}.sit-stage{position:absolute;inset:0;overflow:hidden;display:flex;align-items:center;justify-content:center}.sit-image{max-width:100%;max-height:100%;object-fit:contain;cursor:grab;user-select:none;transform-origin:center}.sit-image.sit-dragging{cursor:grabbing}.sit-tools{position:absolute;top:18px;right:18px;z-index:1;display:flex;align-items:center;gap:7px;padding:8px;background:transparent}.sit-tools button{width:36px;height:36px;padding:0;display:flex;align-items:center;justify-content:center;line-height:1;border:1px solid rgba(255,255,255,.18);border-radius:8px;background:rgba(255,255,255,.12);color:#fff;cursor:pointer;font:22px/1 system-ui;transition:background .15s,transform .15s}.sit-tools button:hover{background:rgba(255,255,255,.28);transform:translateY(-1px)}.sit-tools button:active{transform:translateY(0)}.sit-tools button svg{width:20px;height:20px;display:block;pointer-events:none}.sit-tools .sit-close{margin-left:4px;background:rgba(255,80,80,.45)}.sit-tools .sit-close:hover{background:rgba(255,80,80,.7)}.sit-download{position:relative}.sit-format-menu{display:none;position:absolute;top:44px;right:0;min-width:82px;padding:5px;background:#292929;border:1px solid rgba(255,255,255,.2);border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.4)}.sit-format-menu-open{display:block}.sit-format-menu button{width:100%;height:30px;border:0;border-radius:5px;background:transparent;font:14px system-ui;justify-content:flex-start;padding:0 9px}.sit-format-menu button:hover{background:rgba(255,255,255,.18);transform:none}.sit-error{position:absolute;color:#f88}`;
  document.documentElement.appendChild(style);
})();
