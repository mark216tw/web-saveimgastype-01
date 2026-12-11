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
  });
}

chrome.runtime.onInstalled.addListener(createContextMenus);
chrome.runtime.onStartup.addListener(createContextMenus);

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id || !info.srcUrl) return;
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

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message.type !== "DOWNLOAD_DATA" || !message.dataUrl) return;
  chrome.downloads.download({
    url: message.dataUrl,
    filename: message.filename || "image",
    saveAs: false,
    conflictAction: "uniquify"
  }, (downloadId) => {
    if (chrome.runtime.lastError) {
      console.warn("圖片下載失敗", chrome.runtime.lastError.message);
      return;
    }
    if (downloadId === undefined) console.warn("圖片下載未建立");
  });
});
