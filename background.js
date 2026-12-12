const formats = [
  { id: "jpg", title: "JPG", mime: "image/jpeg", extension: "jpg" },
  { id: "png", title: "PNG", mime: "image/png", extension: "png" },
  { id: "webp", title: "WebP", mime: "image/webp", extension: "webp" },
  { id: "pdf", title: "PDF", mime: "application/pdf", extension: "pdf" }
];

function createContextMenus() {
  chrome.contextMenus.removeAll(() => {
    const parent = chrome.contextMenus.create({ id: "save-image-type", title: "另存圖片類型", contexts: ["image"] });
    for (const format of formats) {
      chrome.contextMenus.create({ id: format.id, parentId: parent, title: format.title, contexts: ["image"] });
    }
    chrome.contextMenus.create({ id: "preview-image", parentId: parent, title: "放大檢視圖片", contexts: ["image"] });
    const batch = chrome.contextMenus.create({ id: "batch-save-images", title: "批次轉換頁面圖片", contexts: ["page"] });
    for (const format of formats) {
      chrome.contextMenus.create({ id: `batch-${format.id}`, parentId: batch, title: format.title, contexts: ["page"] });
    }
  });
}

chrome.runtime.onInstalled.addListener(createContextMenus);
chrome.runtime.onStartup.addListener(createContextMenus);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) return;
  if (typeof info.menuItemId === "string" && info.menuItemId.startsWith("batch-")) {
    const format = formats.find((item) => item.id === info.menuItemId.slice(6));
    if (format) sendToTab(tab.id, { type: "BATCH_CONVERT", format });
    return;
  }
  if (!info.srcUrl) return;
  if (info.menuItemId === "preview-image") {
    sendToTab(tab.id, { type: "PREVIEW_IMAGE", src: info.srcUrl });
    return;
  }
  const format = formats.find((item) => item.id === info.menuItemId);
  if (format) {
    fetchAsDataUrl(info.srcUrl).then((src) => {
      return sendToTab(tab.id, { type: "CONVERT_IMAGE", src, originalSrc: info.srcUrl, format });
    }).catch(() => sendToTab(tab.id, { type: "CONVERT_IMAGE", src: info.srcUrl, originalSrc: info.srcUrl, format }));
  }
});

function sendToTab(tabId, message) {
  try {
    return Promise.resolve(chrome.tabs.sendMessage(tabId, message)).catch(() => undefined);
  } catch (_) {
    return Promise.resolve();
  }
}

async function fetchAsDataUrl(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const blob = await response.blob();
  const buffer = new Uint8Array(await blob.arrayBuffer());
  let binary = "";
  for (let i = 0; i < buffer.length; i += 0x8000) binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000));
  return `data:${blob.type || "image/png"};base64,${btoa(binary)}`;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "DOWNLOAD_ORIGINAL" && message.url) {
    chrome.downloads.download({ url: message.url, filename: message.filename || "image", saveAs: false, conflictAction: "uniquify" });
    return;
  }
  if (message.type === "BATCH_DOWNLOAD" && Array.isArray(message.files)) {
    createZip(message.files).then((dataUrl) => {
      chrome.downloads.download({ url: dataUrl, filename: message.filename || "images.zip", saveAs: false, conflictAction: "uniquify" });
    }).catch((error) => console.warn("批次下載失敗", error));
    return;
  }
  if (message.type !== "DOWNLOAD_DATA" || !message.dataUrl) return;
  chrome.downloads.download({
    url: message.dataUrl,
    filename: message.filename || "image",
    saveAs: false,
    conflictAction: "uniquify"
  }, (downloadId) => {
    if (chrome.runtime.lastError) {
      const error = chrome.runtime.lastError.message;
      console.warn("圖片下載失敗", error);
      sendResponse({ ok: false, error });
      return;
    }
    if (downloadId === undefined) {
      console.warn("圖片下載未建立");
      sendResponse({ ok: false, error: "無法建立下載" });
      return;
    }
    sendResponse({ ok: true });
  });
  return true;
});

function base64ToBytes(dataUrl) {
  const raw = atob(dataUrl.split(",")[1] || "");
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function write16(view, offset, value) { view.setUint16(offset, value, true); }
function write32(view, offset, value) { view.setUint32(offset, value >>> 0, true); }

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function createZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name || "image.bin");
    const data = base64ToBytes(file.dataUrl);
    const checksum = crc32(data);
    const local = new Uint8Array(30 + name.length + data.length);
    const view = new DataView(local.buffer);
    write32(view, 0, 0x04034b50); write16(view, 4, 20); write16(view, 8, 0); write16(view, 10, 0);
    write16(view, 12, 0); write16(view, 14, 0); write32(view, 14, checksum); write32(view, 18, data.length); write32(view, 22, data.length);
    write16(view, 26, name.length); write16(view, 28, 0); local.set(name, 30); local.set(data, 30 + name.length);
    localParts.push(local);
    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    write32(centralView, 0, 0x02014b50); write16(centralView, 4, 20); write16(centralView, 6, 20); write16(centralView, 8, 0); write16(centralView, 10, 0);
    write16(centralView, 12, 0); write16(centralView, 14, 0); write32(centralView, 16, checksum); write32(centralView, 20, data.length); write32(centralView, 24, data.length); write32(centralView, 42, offset);
    write16(centralView, 28, name.length); central.set(name, 46); centralParts.push(central);
    offset += local.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  write32(endView, 0, 0x06054b50); write16(endView, 8, files.length); write16(endView, 10, files.length); write32(endView, 12, centralSize); write32(endView, 16, offset);
  const output = new Blob([...localParts, ...centralParts, end], { type: "application/zip" });
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(output);
  });
}
