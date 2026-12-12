importScripts("social-images.js");

const formats = [
  { id: "jpg", title: "JPG", mime: "image/jpeg", extension: "jpg" },
  { id: "png", title: "PNG", mime: "image/png", extension: "png" },
  { id: "webp", title: "WebP", mime: "image/webp", extension: "webp" },
  { id: "pdf", title: "PDF", mime: "application/pdf", extension: "pdf" }
];

function createContextMenus() {
  chrome.contextMenus.removeAll(() => {
    const single = chrome.contextMenus.create({ id: "save-image-type", title: "另存圖片類型", contexts: ["image"] });
    const socialMenu = { contexts: ["page", "link"], documentUrlPatterns: SocialImages.pagePatterns };
    const social = chrome.contextMenus.create({ ...socialMenu, id: "save-social-image", title: "另存圖片類型" });
    for (const format of formats) {
      chrome.contextMenus.create({ id: format.id, parentId: single, title: format.title, contexts: ["image"] });
      chrome.contextMenus.create({ ...socialMenu, id: `social-${format.id}`, parentId: social, title: format.title });
    }
  });
}

chrome.runtime.onInstalled.addListener(createContextMenus);
chrome.runtime.onStartup.addListener(createContextMenus);

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (tab?.id == null) return;
  const socialFormat = formats.find((item) => `social-${item.id}` === info.menuItemId);
  if (socialFormat) {
    const originalSrc = info.mediaType === "image" ? info.srcUrl : undefined;
    sendToTab(tab.id, info.frameId, { type: "CONVERT_SOCIAL_IMAGE", format: socialFormat, originalSrc });
    return;
  }
  const format = formats.find((item) => item.id === info.menuItemId);
  const originalSrc = info.srcUrl;
  if (!format || !originalSrc) return;
  const platform = SocialImages.platformFor(info.frameUrl || info.pageUrl);
  if (platform && SocialImages.isMediaUrl(platform, originalSrc)) {
    sendToTab(tab.id, info.frameId, { type: "CONVERT_SOCIAL_IMAGE", format, originalSrc });
    return;
  }
  let src = originalSrc;
  if (/^https?:\/\//i.test(src)) {
    try {
      const response = await fetch(src);
      if (response.ok) src = await blobToDataUrl(await response.blob());
    } catch (_) { /* Try loading the original URL in the page instead. */ }
  }
  sendToTab(tab.id, info.frameId, { type: "CONVERT_IMAGE", src, originalSrc, format });
});

function sendToTab(tabId, frameId, message) {
  try {
    return Promise.resolve(chrome.tabs.sendMessage(tabId, message, { frameId: frameId ?? 0 })).catch(() => undefined);
  } catch (_) {
    return Promise.resolve();
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "FETCH_SOCIAL_IMAGE") {
    const platform = SocialImages.platformFor(sender.url);
    if (!platform || !SocialImages.isMediaUrl(platform, message.url)) {
      sendResponse({ ok: false });
      return;
    }
    fetchSocialImage(message.url).then((dataUrl) => sendResponse({ ok: true, dataUrl }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (message.type === "DOWNLOAD_ORIGINAL" && message.url) {
    startDownload(message.url, undefined, sendResponse);
    return true;
  }
  if (message.type === "DOWNLOAD_DATA" && message.dataUrl) {
    startDownload(message.dataUrl, message.filename || "image", sendResponse);
    return true;
  }
});

async function fetchSocialImage(url) {
  const maxBytes = 32 * 1024 * 1024;
  const response = await fetch(url, {
    credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15000)
  });
  const type = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
  if (!response.ok || !type?.startsWith("image/") || Number(response.headers.get("Content-Length")) > maxBytes) {
    throw new Error("無法讀取社群圖片");
  }
  const reader = response.body.getReader();
  const parts = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new Error("圖片檔案過大");
      parts.push(value);
    }
  } finally {
    if (length > maxBytes) await reader.cancel();
    reader.releaseLock();
  }
  return blobToDataUrl(new Blob(parts, { type }));
}

function startDownload(url, filename, sendResponse) {
  chrome.downloads.download({
    url,
    ...(filename ? { filename } : {}),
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
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const parts = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return `data:${blob.type || "application/octet-stream"};base64,${btoa(parts.join(""))}`;
}
