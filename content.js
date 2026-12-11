(() => {
  let currentImage;
  let overlay;
  let imageView;
  let scale = 1;
  let rotation = 0;
  let x = 0;
  let y = 0;
  let dragging = false;
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let startOffsetX = 0;
  let startOffsetY = 0;
  let previewCleanup;
  let conversionBusy = false;

  const formats = {
    jpg: { id: "jpg", label: "JPG", mime: "image/jpeg", ext: "jpg" },
    png: { id: "png", label: "PNG", mime: "image/png", ext: "png" },
    webp: { id: "webp", label: "WebP", mime: "image/webp", ext: "webp" },
    pdf: { id: "pdf", label: "PDF", mime: "application/pdf", ext: "pdf" }
  };

  const MAX_CANVAS_EDGE = 16384;
  const MAX_CANVAS_PIXELS = 100_000_000;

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
      img.onerror = () => reject(new Error("無法讀取圖片，可能受到來源網站限制"));
      img.src = src;
    });
  }

  function canvasFor(img, angle = rotation, background = "transparent") {
    const sourceWidth = img.naturalWidth || img.width;
    const sourceHeight = img.naturalHeight || img.height;
    const quarterTurn = Math.abs(angle % 180) === 90;
    const width = quarterTurn ? sourceHeight : sourceWidth;
    const height = quarterTurn ? sourceWidth : sourceHeight;
    if (!width || !height || width > MAX_CANVAS_EDGE || height > MAX_CANVAS_EDGE || width * height > MAX_CANVAS_PIXELS) {
      throw new Error("圖片尺寸過大，請先縮小圖片後再轉換");
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("瀏覽器無法建立圖片轉換畫布");
    if (background !== "transparent") {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.translate(width / 2, height / 2);
    ctx.rotate(angle * Math.PI / 180);
    ctx.drawImage(img, -sourceWidth / 2, -sourceHeight / 2);
    return canvas;
  }

  function canvasBlob(canvas, type, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("瀏覽器無法產生轉換檔案")), type, quality);
    });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("無法準備下載檔案"));
      reader.readAsDataURL(blob);
    });
  }

  function makePdf(jpegBytes, width, height) {
    const maxW = 595;
    const maxH = 842;
    const ratio = Math.min(maxW / width, maxH / height, 1);
    const w = Math.max(1, Math.round(width * ratio));
    const h = Math.max(1, Math.round(height * ratio));
    const encoder = new TextEncoder();
    const objects = [
      `1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`,
      `2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n`,
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
      `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
      `5 0 obj\n<< /Length ${(`q ${w} 0 0 ${h} 0 0 cm /Im Do Q`).length} >>\nstream\nq ${w} 0 0 ${h} 0 0 cm /Im Do Q\nendstream\nendobj\n`
    ];
    const chunks = [encoder.encode("%PDF-1.4\n")];
    const offsets = [0];
    let length = chunks[0].length;
    for (let i = 0; i < objects.length; i++) {
      offsets.push(length);
      const text = encoder.encode(objects[i]);
      chunks.push(text);
      length += text.length;
      if (i === 3) {
        chunks.push(jpegBytes);
        length += jpegBytes.length;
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
    return new Blob([output], { type: "application/pdf" });
  }

  function setStatus(message, isError = false) {
    const status = overlay?.querySelector(".sit-status");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("sit-status-error", isError);
    status.hidden = !message;
  }

  function setButtonsDisabled(disabled) {
    overlay?.querySelectorAll("button").forEach((button) => {
      button.disabled = disabled;
    });
  }

  async function download(src, format) {
    if (!format || conversionBusy) return;
    conversionBusy = true;
    setButtonsDisabled(true);
    setStatus(`正在轉換為 ${format.label}…`);
    try {
      const img = await loadImage(src);
      const background = format.id === "jpg" ? (overlay?.querySelector("[data-background].sit-selected")?.dataset.background || "#fff") : "transparent";
      const canvas = canvasFor(img, rotation, background);
      let outputBlob;
      if (format.id === "pdf") {
        const jpegBlob = await canvasBlob(canvas, "image/jpeg", .92);
        outputBlob = makePdf(new Uint8Array(await jpegBlob.arrayBuffer()), canvas.width, canvas.height);
      } else {
        outputBlob = await canvasBlob(canvas, format.mime, format.id === "jpg" || format.id === "webp" ? .92 : undefined);
      }
      const dataUrl = await blobToDataUrl(outputBlob);
      chrome.runtime.sendMessage({
        type: "DOWNLOAD_DATA",
        dataUrl,
        filename: imageName(currentImage || src, format.ext)
      }, () => {
        if (chrome.runtime.lastError) {
          setStatus(`下載失敗：${chrome.runtime.lastError.message}`, true);
          return;
        }
        setStatus("已開始下載");
      });
    } catch (error) {
      setStatus(error.message || "圖片轉換失敗", true);
      if (!overlay) alert(`圖片無法轉換。${error.message || "請稍後再試"}`);
    } finally {
      conversionBusy = false;
      setButtonsDisabled(false);
    }
  }

  function updateTransform() {
    if (imageView) imageView.style.transform = `translate(${x}px, ${y}px) scale(${scale}) rotate(${rotation}deg)`;
    const zoom = overlay?.querySelector(".sit-zoom");
    if (zoom) zoom.textContent = `${Math.round(scale * 100)}%`;
  }

  function updateInfo() {
    if (!imageView?.naturalWidth) return;
    const info = overlay?.querySelector(".sit-info");
    if (info) info.textContent = `${imageView.naturalWidth} × ${imageView.naturalHeight}`;
  }

  function close() {
    previewCleanup?.();
    previewCleanup = null;
    overlay?.remove();
    overlay = null;
    imageView = null;
    dragging = false;
    pointerId = null;
    document.body.style.overflow = "";
  }

  function zoomAt(clientX, clientY, factor) {
    if (!imageView) return;
    const rect = imageView.getBoundingClientRect();
    const oldScale = scale;
    const nextScale = Math.min(8, Math.max(.1, scale * factor));
    if (nextScale === oldScale) return;
    const centerX = clientX - (rect.left + rect.width / 2);
    const centerY = clientY - (rect.top + rect.height / 2);
    x += centerX * (1 - nextScale / oldScale);
    y += centerY * (1 - nextScale / oldScale);
    scale = nextScale;
    updateTransform();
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
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-label", "圖片預覽");
    overlay.innerHTML = `<div class="sit-stage"><img class="sit-image" draggable="false" alt="圖片預覽"><div class="sit-error" role="alert"></div></div><div class="sit-meta"><span class="sit-info"></span><span class="sit-zoom">100%</span></div><div class="sit-status" role="status" hidden></div><div class="sit-tools" role="toolbar" aria-label="圖片工具"><button data-action="reset" aria-label="重設檢視" title="重設檢視">1:1</button><button data-action="rotate" aria-label="旋轉" title="旋轉">↻</button><button data-action="copy" aria-label="複製圖片" title="複製圖片">⧉</button><div class="sit-download"><button data-action="download" aria-label="下載圖片" title="下載圖片">↓</button><div class="sit-format-menu" role="menu"><button data-format="jpg">JPG</button><button data-format="png">PNG</button><button data-format="webp">WebP</button><button data-format="pdf">PDF</button><div class="sit-backgrounds"><span>JPG 背景</span><button data-background="#fff" class="sit-selected">白</button><button data-background="#000">黑</button></div></div></div><button data-action="fullscreen" aria-label="全螢幕" title="全螢幕">⛶</button><button class="sit-close" data-action="close" aria-label="關閉預覽" title="關閉預覽">×</button></div>`;
    document.body.appendChild(overlay);
    document.body.style.overflow = "hidden";
    imageView = overlay.querySelector(".sit-image");
    imageView.src = src;

    const onKeyDown = (event) => {
      if (!overlay) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (document.fullscreenElement) document.exitFullscreen();
        else close();
      } else if (event.key === "+" || event.key === "=") zoomAt(innerWidth / 2, innerHeight / 2, 1.12);
      else if (event.key === "-") zoomAt(innerWidth / 2, innerHeight / 2, .89);
      else if (event.key === "0") { scale = 1; x = 0; y = 0; updateTransform(); }
    };
    const onPointerMove = (event) => {
      if (!dragging || event.pointerId !== pointerId) return;
      x = startOffsetX + event.clientX - startX;
      y = startOffsetY + event.clientY - startY;
      updateTransform();
    };
    const onPointerUp = (event) => {
      if (event.pointerId !== pointerId) return;
      dragging = false;
      pointerId = null;
      imageView.classList.remove("sit-dragging");
      imageView.releasePointerCapture?.(event.pointerId);
    };
    previewCleanup = () => {
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);

    overlay.addEventListener("click", handleToolbar);
    overlay.addEventListener("wheel", (event) => {
      if (!event.target.closest(".sit-image")) return;
      event.preventDefault();
      zoomAt(event.clientX, event.clientY, event.deltaY < 0 ? 1.12 : .89);
    }, { passive: false });
    imageView.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      dragging = true;
      pointerId = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      startOffsetX = x;
      startOffsetY = y;
      imageView.setPointerCapture?.(event.pointerId);
      imageView.classList.add("sit-dragging");
    });
    imageView.addEventListener("load", () => { updateTransform(); updateInfo(); });
    imageView.addEventListener("error", () => {
      const error = overlay.querySelector(".sit-error");
      error.textContent = "圖片無法載入，可能受到來源網站限制。";
      error.innerHTML += " <button data-action=\"retry\">重試</button>";
    });
    overlay.querySelector(".sit-close")?.focus();
  }

  async function handleToolbar(event) {
    if (!overlay) return;
    const menu = overlay.querySelector(".sit-format-menu");
    const backgroundButton = event.target.closest("[data-background]");
    if (backgroundButton) {
      menu.querySelectorAll("[data-background]").forEach((button) => button.classList.remove("sit-selected"));
      backgroundButton.classList.add("sit-selected");
      return;
    }
    const formatButton = event.target.closest("[data-format]");
    if (formatButton) {
      menu.classList.remove("sit-format-menu-open");
      await download(currentImage, formats[formatButton.dataset.format]);
      return;
    }
    const action = event.target.closest("button")?.dataset.action;
    if (!action) return;
    if (action === "close") close();
    if (action === "retry") { imageView.src = ""; imageView.src = currentImage; }
    if (action === "reset") { scale = 1; rotation = 0; x = 0; y = 0; updateTransform(); }
    if (action === "rotate") { rotation = (rotation + 90) % 360; updateTransform(); }
    if (action === "download") menu.classList.toggle("sit-format-menu-open");
    if (action === "copy") {
      try {
        setStatus("正在複製圖片…");
        const canvas = canvasFor(await loadImage(currentImage), rotation);
        const blob = await canvasBlob(canvas, "image/png");
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        setStatus("已複製到剪貼簿");
      } catch (error) { setStatus(error.message || "目前瀏覽器無法複製此圖片", true); }
    }
    if (action === "fullscreen") {
      if (!document.fullscreenElement) await overlay.requestFullscreen();
      else await document.exitFullscreen();
    }
  }

  document.addEventListener("contextmenu", (event) => {
    const img = event.target.closest?.("img");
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
  style.textContent = `.sit-overlay{position:fixed;inset:0;z-index:2147483647;background:#111;color:#fff;font:14px system-ui,sans-serif;display:block;touch-action:none}.sit-stage{position:absolute;inset:0;overflow:hidden;display:flex;align-items:center;justify-content:center}.sit-image{max-width:100%;max-height:100%;object-fit:contain;cursor:grab;user-select:none;touch-action:none;transform-origin:center}.sit-image.sit-dragging{cursor:grabbing}.sit-tools{position:absolute;top:18px;right:18px;z-index:2;display:flex;align-items:center;gap:7px}.sit-tools button{min-width:36px;height:36px;padding:0 9px;display:flex;align-items:center;justify-content:center;line-height:1;border:1px solid rgba(255,255,255,.18);border-radius:8px;background:rgba(255,255,255,.12);color:#fff;cursor:pointer;font:18px/1 system-ui}.sit-tools button:hover{background:rgba(255,255,255,.28)}.sit-tools button:disabled{opacity:.45;cursor:wait}.sit-close{background:rgba(255,80,80,.45)!important;font-size:24px!important}.sit-download{position:relative}.sit-format-menu{display:none;position:absolute;top:44px;right:0;min-width:130px;padding:5px;background:#292929;border:1px solid rgba(255,255,255,.2);border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.4)}.sit-format-menu-open{display:block}.sit-format-menu button{width:100%;height:30px;border:0;background:transparent;font:14px system-ui;justify-content:flex-start}.sit-format-menu button:hover{background:rgba(255,255,255,.18)}.sit-backgrounds{display:flex;align-items:center;gap:3px;border-top:1px solid #555;margin-top:4px;padding:5px 3px 0;font-size:11px}.sit-backgrounds span{margin-right:auto}.sit-backgrounds button{min-width:26px;height:24px;padding:0;justify-content:center}.sit-backgrounds .sit-selected{outline:2px solid #68a8ff}.sit-meta{position:absolute;left:18px;bottom:18px;z-index:2;display:flex;gap:10px;padding:6px 10px;background:rgba(0,0,0,.55);border-radius:6px;color:#ddd}.sit-status{position:absolute;left:50%;top:18px;z-index:3;transform:translateX(-50%);padding:8px 14px;background:rgba(0,0,0,.7);border-radius:6px}.sit-status-error{color:#ffaaa8}.sit-error{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);color:#ffaaa8;text-align:center}.sit-error button{margin-left:6px;padding:4px 8px;border:1px solid #aaa;border-radius:4px;background:#333;color:#fff;cursor:pointer}`;
  document.documentElement.appendChild(style);
})();
