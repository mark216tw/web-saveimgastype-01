const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const readSource = (file) => readFileSync(join(__dirname, "..", file), "utf8");
const run = (realm, file) => vm.runInContext(readSource(file), realm, { filename: file });
const turn = () => new Promise(setImmediate);
const photo = "https://pbs.twimg.com/media/post?format=jpg&name=large";
const metaPhoto = "https://scontent.example.fbcdn.net/v/t39.30808-6/post.jpg";

function setup(globals = {}) {
  const realm = vm.createContext({ URL, getComputedStyle: (node) => node.style, ...globals });
  run(realm, "social-images.js");
  return { realm, social: vm.runInContext("SocialImages", realm) };
}

function node(localName, options = {}) {
  const { parent = null, src, labels = [], size = 200, loaded = true, backgroundImage = "none" } = options;
  return {
    localName, parentElement: parent, currentSrc: src, complete: loaded, naturalWidth: size,
    style: { visibility: "visible", backgroundImage },
    ownerDocument: { location: { origin: "https://www.messenger.com" } },
    getBoundingClientRect: () => ({ width: size, height: size }),
    closest(selector) {
      return selector.split(", ").some((part) => labels.includes(part)) ? this : parent?.closest(selector);
    },
    contains(other) {
      for (let element = other; element; element = element.parentElement) {
        if (element === this) return true;
      }
      return false;
    }
  };
}

test("recognizes the five platforms, aliases and Facebook's Messenger route", () => {
  const { social } = setup();
  for (const [site, id] of Object.entries({
    "www.instagram.com/p/one": "instagram", "m.facebook.com/photo.php": "facebook",
    "www.threads.com/@user": "threads", "www.threads.net/@user": "threads",
    "x.com/user/status/1": "x", "twitter.com/home": "x",
    "www.messenger.com/t/one": "messenger", "www.facebook.com/messages/t/one": "messenger"
  })) assert.equal(social.platformFor(`https://${site}`).id, id);
  assert.equal(social.platformFor("https://www.facebook.com.example.org/messages"), null);
  assert.equal(social.platformFor("https://www.facebook.com/messages-other").id, "facebook");
});

test("finds a covered image at the click point without selecting media behind a dialog", () => {
  const { social } = setup();
  const platform = social.platformFor("https://www.instagram.com/p/1");
  const post = node("article", { labels: ["article"] });
  const image = node("img", { parent: post, src: metaPhoto });
  const overlay = node("div", { parent: post });
  const doc = { elementsFromPoint: (x, y) => x === 12 && y === 34 ? [overlay, image, post] : [] };
  assert.equal(social.atPoint(doc, 12, 34, platform, overlay), metaPhoto);
  const dialog = node("div", { labels: ['[role="dialog"]'] });
  assert.equal(social.atPoint(doc, 12, 34, platform, dialog), null);
});

test("click lookup finds loaded in-scope photos and CSS backgrounds, not avatars or UI", () => {
  const { social } = setup();
  const platform = social.platformFor("https://www.threads.com/@user");
  const post = node("div", { labels: ["[data-pressable-container]"] });
  const background = "https://cdninstagram.com/photo.jpg";
  const entries = [
    node("img", { src: metaPhoto }),
    node("img", { parent: post, src: metaPhoto, loaded: false }),
    node("img", { parent: post, src: "https://cdninstagram.com/avatar.jpg", size: 40 }),
    node("img", { parent: post, src: metaPhoto.replace("-6/", "-1/") }),
    node("img", { parent: node("header", { parent: post, labels: ["header"] }), src: metaPhoto })
  ];
  const lookup = (hit) => social.atPoint({ elementsFromPoint: () => [hit] }, 0, 0, platform, hit);
  for (const entry of entries) assert.equal(lookup(entry), null);
  assert.equal(lookup(node("img", { parent: post, src: metaPhoto })), metaPhoto);
  assert.equal(lookup(node("div", { parent: post, backgroundImage: `url("${background}")` })), background);
});

test("Messenger includes blobs only from the current document's origin and conversation scope", () => {
  const { social } = setup();
  const platform = social.platformFor("https://www.messenger.com/t/1");
  const row = node("div", { labels: ['[role="main"] [role="row"]'] });
  const blob = "blob:https://www.messenger.com/photo";
  const lookup = (hit) => social.atPoint({ elementsFromPoint: () => [hit] }, 0, 0, platform, hit);
  assert.equal(lookup(node("img", { src: blob })), null);
  assert.equal(lookup(node("img", { src: blob, parent: row })), blob);
  assert.equal(lookup(node("img", { src: "blob:https://example.com/photo", parent: row })), null);
});

test("worker routes menu choices to the clicked frame and limits cross-origin image fetches", async () => {
  const menus = [];
  const messages = [];
  const fetches = [];
  let installed, click, receive;
  const { realm } = setup({
    importScripts() {}, Blob, btoa, AbortSignal,
    fetch: async (...args) => {
      fetches.push(args);
      return new Response("png-bytes", { headers: { "Content-Type": "image/png" } });
    },
    chrome: {
      contextMenus: {
        create: (menu) => (menus.push(menu), menu.id), removeAll: (callback) => callback(),
        onClicked: { addListener: (listener) => { click = listener; } }
      },
      tabs: { sendMessage: (...args) => messages.push(args) },
      runtime: {
        onInstalled: { addListener: (listener) => { installed = listener; } },
        onStartup: { addListener() {} },
        onMessage: { addListener: (listener) => { receive = listener; } }
      }
    }
  });
  run(realm, "background.js");
  installed();
  const menu = menus.find(({ id }) => id === "social-png");
  assert.equal(menu.parentId, "save-social-image");
  assert.ok(menu.documentUrlPatterns.includes("*://*.messenger.com/*"));
  assert.ok(!menus.some(({ id }) => id.startsWith("batch-")));
  for (const menuItemId of ["social-png", "png", "batch-png"]) {
    await click({ menuItemId, frameId: 2, frameUrl: "https://x.com/home", srcUrl: photo }, { id: 42 });
  }
  assert.deepEqual(messages.map(([tab, message, { frameId }]) => [tab, frameId, message.type, message.originalSrc]), [
    [42, 2, "CONVERT_SOCIAL_IMAGE", undefined], [42, 2, "CONVERT_SOCIAL_IMAGE", photo]
  ]);

  const fetchImage = (url, page) => new Promise((resolve) => receive({ type: "FETCH_SOCIAL_IMAGE", url }, { url: page }, resolve));
  assert.equal((await fetchImage(photo, "https://example.org/")).ok, false);
  assert.equal((await fetchImage("https://pbs.twimg.com.evil.test/media/1", "https://x.com/")).ok, false);
  assert.equal((await fetchImage("https://pbs.twimg.com/profile_images/1", "https://x.com/")).ok, false);
  assert.equal(fetches.length, 0);
  assert.equal((await fetchImage(photo, "https://x.com/")).dataUrl, "data:image/png;base64,cG5nLWJ5dGVz");
  assert.equal(fetches.length, 1);
  assert.equal(fetches[0][1].credentials, "omit");
  assert.equal(fetches[0][1].redirect, "error");
});

test("content uses the captured image, decodes worker bytes and creates a download", async () => {
  let click, receive, closed = false;
  const messages = [];
  const notices = [];
  const article = node("article", { labels: ["article"] });
  const image = node("img", { src: photo, parent: article });
  const overlay = node("div", { parent: article });
  const { realm } = setup({
    Blob, atob, location: { href: "https://x.com/user/status/1" }, alert: (s) => notices.push(s),
    Image: class { set src(_) { this.onerror(); } },
    createImageBitmap: async (blob) => {
      assert.equal(blob.type, "image/png");
      return { width: 200, height: 200, close() { closed = true; } };
    },
    FileReader: class { readAsDataURL() { this.result = "data:image/png;base64,cG5n"; this.onload(); } },
    document: {
      addEventListener: (_, listener) => { click = listener; },
      elementsFromPoint: () => [overlay, image, article],
      createElement: () => ({ getContext: () => ({ drawImage() {} }), toBlob: (callback, type) => callback(new Blob(["png"], { type })) })
    },
    chrome: { runtime: {
      onMessage: { addListener: (listener) => { receive = listener; } },
      sendMessage: async (message) => {
        messages.push(message);
        return { ok: true, dataUrl: "data:image/png;base64,cG5n" };
      }
    } }
  });
  run(realm, "content.js");
  click({ isTrusted: true, target: overlay, clientX: 10, clientY: 10 });
  const message = { type: "CONVERT_SOCIAL_IMAGE", format: { id: "png", extension: "png", mime: "image/png" } };
  receive(message);
  await turn();
  assert.equal(messages[0].url, photo);
  assert.equal(messages[1].type, "DOWNLOAD_DATA");
  assert.equal(messages[1].filename, "post.png");
  assert.ok(closed);
  receive(message);
  assert.equal(notices.length, 1);
  assert.equal(messages.length, 2);
});
