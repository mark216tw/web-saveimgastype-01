(() => {
  const QUALITY = .92;
  const MAX_CANVAS_EDGE = 16384;
  const MAX_CANVAS_PIXELS = 100_000_000;
  let conversionBusy = false;
  let pageStatus;

  function imageName(src, ext) {
    try {
      const url = new URL(src, location.href);
      if (url.protocol === "data:" || url.protocol === "blob:") return `image.${ext}`;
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

  function canvasFor(img, opaque) {
    const { naturalWidth: width, naturalHeight: height } = img;
    if (!width || !height || width > MAX_CANVAS_EDGE || height > MAX_CANVAS_EDGE || width * height > MAX_CANVAS_PIXELS) {
      throw new Error("圖片尺寸超出可轉換範圍");
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("瀏覽器無法建立圖片轉換畫布");
    if (opaque) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0);
    return canvas;
  }

  function canvasBlob(canvas, type) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob?.type !== type) reject(new Error("瀏覽器無法產生指定格式的檔案"));
        else resolve(blob);
      }, type, QUALITY);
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
    const ratio = Math.min(595 / width, 842 / height, 1);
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
    chunks.push(encoder.encode(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${length}\n%%EOF`));
    return new Blob(chunks, { type: "application/pdf" });
  }

  async function convertImage(src, format) {
    const img = await loadImage(src);
    const canvas = canvasFor(img, format.id === "jpg" || format.id === "pdf");
    if (format.id !== "pdf") return blobToDataUrl(await canvasBlob(canvas, format.mime));
    const jpeg = await canvasBlob(canvas, "image/jpeg");
    return blobToDataUrl(makePdf(new Uint8Array(await jpeg.arrayBuffer()), canvas.width, canvas.height));
  }

  async function requestDownload(message) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) throw new Error(response?.error || "無法建立下載");
  }

  async function download(src, originalSrc, format) {
    if (conversionBusy) return;
    conversionBusy = true;
    try {
      let dataUrl;
      try {
        dataUrl = await convertImage(src, format).catch((error) => {
          if (src === originalSrc) throw error;
          return convertImage(originalSrc, format);
        });
      } catch (error) {
        if (confirm(`圖片無法轉換。${error.message}\n\n是否下載原圖？`)) {
          await requestDownload({ type: "DOWNLOAD_ORIGINAL", url: originalSrc });
        }
        return;
      }
      await requestDownload({ type: "DOWNLOAD_DATA", dataUrl, filename: imageName(originalSrc, format.extension) });
    } catch (error) {
      alert(`下載失敗：${error.message}`);
    } finally {
      conversionBusy = false;
    }
  }

  async function batchConvert(format) {
    if (conversionBusy) return;
    const sources = [...new Set([...document.images].map((img) => img.currentSrc || img.src).filter(Boolean))].slice(0, 50);
    if (!sources.length) { alert("目前頁面找不到圖片"); return; }
    const files = [];
    conversionBusy = true;
    try {
      for (let index = 0; index < sources.length; index++) {
        setPageStatus(`正在處理第 ${index + 1}/${sources.length} 張圖片…`);
        const src = sources[index];
        try {
          files.push({ name: imageName(src, format.extension), dataUrl: await convertImage(src, format) });
        } catch (_) { /* Skip images that cannot be converted. */ }
      }
      const summary = `批次轉換完成：${files.length}/${sources.length} 張`;
      if (files.length) {
        await requestDownload({ type: "BATCH_DOWNLOAD", files, filename: `images-${format.extension}.zip` });
        alert(`${summary}，已開始下載 ZIP`);
      } else {
        alert(`${summary}，沒有可下載的檔案`);
      }
    } catch (error) {
      alert(`批次下載失敗：${error.message}`);
    } finally {
      pageStatus?.remove();
      pageStatus = null;
      conversionBusy = false;
    }
  }

  function setPageStatus(message) {
    if (!pageStatus) {
      pageStatus = document.createElement("div");
      pageStatus.setAttribute("role", "status");
      pageStatus.style.cssText = "position:fixed;z-index:2147483647;right:16px;bottom:16px;padding:10px 14px;background:#222;color:#fff;border-radius:6px;font:14px system-ui";
      document.documentElement.appendChild(pageStatus);
    }
    pageStatus.textContent = message;
  }

  chrome.runtime.onMessage.addListener((message) => {
    if (message.type === "CONVERT_IMAGE" && message.src && message.originalSrc && message.format) {
      download(message.src, message.originalSrc, message.format);
    }
    if (message.type === "BATCH_CONVERT" && message.format) batchConvert(message.format);
  });
})();
