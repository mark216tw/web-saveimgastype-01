const SocialImages = (() => {
  const groups = [
    { id: "instagram", domains: ["instagram.com"], scope: 'article, [role="article"], [role="dialog"]' },
    { id: "facebook", domains: ["facebook.com"], scope: '[role="article"], article, [role="dialog"], [data-pagelet="PhotoViewer"], [role="main"] a[href*="/photo"]' },
    { id: "threads", domains: ["threads.com", "threads.net"], scope: 'article, [role="article"], [data-pressable-container], [role="dialog"]' },
    { id: "x", domains: ["x.com", "twitter.com"], scope: 'article, [data-testid="tweetPhoto"], [role="dialog"]' },
    { id: "messenger", domains: ["messenger.com"], scope: '[role="main"] [role="row"], [role="main"] [role="gridcell"], [role="main"] [data-scope="messages_table"], [role="dialog"]' }
  ];
  const pagePatterns = groups.flatMap(({ domains }) => domains.map((domain) => `*://*.${domain}/*`));
  const interfaceSelector = 'header, nav, [role="banner"], [role="navigation"], [data-testid="Tweet-User-Avatar"]';

  function onDomain(hostname, domain) {
    return hostname === domain || hostname.endsWith(`.${domain}`);
  }

  function platformFor(pageUrl) {
    try {
      const { protocol, hostname, pathname } = new URL(pageUrl);
      if (protocol !== "https:" && protocol !== "http:") return null;
      const platform = groups.find(({ domains }) => domains.some((domain) => onDomain(hostname, domain)));
      if (platform?.id === "facebook" && /^\/messages(?:\/|$)/.test(pathname)) return groups.at(-1);
      return platform || null;
    } catch (_) {
      return null;
    }
  }

  function isMediaUrl(platform, src) {
    try {
      const url = new URL(src);
      if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
      if (platform.id === "x") return url.hostname === "pbs.twimg.com" && url.pathname.startsWith("/media/");
      return ["fbcdn.net", "cdninstagram.com"].some((domain) => onDomain(url.hostname, domain));
    } catch (_) {
      return false;
    }
  }

  function sourceFor(element, platform) {
    if (!element.closest(platform.scope) || element.closest(interfaceSelector)) return null;
    const rect = element.getBoundingClientRect();
    if (rect.width < 64 || rect.height < 64 || rect.width * rect.height < 9_216) return null;
    const style = getComputedStyle(element);
    // Use rendered size to ignore thumbnails used for avatars, emoji and reactions.
    if (style.visibility !== "visible" || element.closest('[aria-hidden="true"]')) return null;
    const isImage = element.localName === "img";
    if (isImage && (!element.complete || !element.naturalWidth)) return null;
    const src = isImage ? element.currentSrc || element.src
      : /^url\(["']?(https:\/\/[^"']+?)["']?\)$/.exec(style.backgroundImage)?.[1];
    if (!src) return null;
    if (platform.id === "messenger" && isImage && src.startsWith(`blob:${element.ownerDocument.location.origin}/`)) return src;
    return isMediaUrl(platform, src) && !/\/v\/t39\.30808-1\//.test(new URL(src).pathname) ? src : null;
  }

  function atPoint(doc, x, y, platform, target) {
    if (target?.closest?.(interfaceSelector)) return null;
    const dialog = target?.closest?.('[role="dialog"]');
    const visited = new Set();
    for (const hit of doc.elementsFromPoint(x, y)) {
      for (let element = hit; element && !visited.has(element); element = element.parentElement) {
        visited.add(element);
        if (dialog && !dialog.contains(element)) break;
        const src = sourceFor(element, platform);
        if (src) return src;
      }
    }
    return null;
  }

  return { pagePatterns, platformFor, isMediaUrl, atPoint };
})();
