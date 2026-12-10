import { browser, getChromeFaviconUrl } from "../shared/browser.js";
import { singleEmoji } from "../shared/bookmarks.js";

export function buildIcon(item, state) {
  const iconWrap = document.createElement("span");
  iconWrap.className = "hoverbar-icon-wrap";

  if (item.type === "folder") {
    iconWrap.classList.add("hoverbar-folder-icon-wrap");
    iconWrap.append(...buildFolderIconParts(item, state));
    return iconWrap;
  }

  const img = document.createElement("img");
  img.className = "hoverbar-icon";
  img.alt = "";
  const candidates = faviconCandidates(item.url, state);
  if (candidates.length > 0) {
    img.src = candidates[0];
    img.dataset.index = "0";
    img.dataset.candidates = JSON.stringify(candidates);
    img.addEventListener("error", rotateFaviconSource);
  } else {
    img.hidden = true;
  }

  const fallback = document.createElement("span");
  fallback.className = "hoverbar-fallback-icon";
  fallback.setAttribute("aria-hidden", "true");
  fallback.hidden = Boolean(img.src);
  fallback.textContent = fallbackInitial(item);

  if (img.src) {
    img.addEventListener("load", () => {
      img.hidden = false;
      fallback.hidden = true;
      const loadedSrc = img.currentSrc || img.src;
      // Avoid redundant background round-trips for already-cached data URLs or Chrome _favicon URLs
      if (loadedSrc && /^https?:\/\//.test(loadedSrc)) {
        cacheFavicon(item.url, loadedSrc);
      }
    });
  }

  iconWrap.append(img, fallback);
  return iconWrap;
}

export function buildLabel(title, inMenu = false) {
  const label = document.createElement("span");
  label.className = inMenu ? "hoverbar-label hoverbar-label-menu" : "hoverbar-label";
  label.textContent = title;
  return label;
}

function buildFolderIconParts(item, state) {
  const emoji = singleEmoji(item.title);
  const folderMode = state?.settings?.folderIconMode || "emoji";

  if (emoji && folderMode === "emoji") {
    return [createFolderEmoji(emoji)];
  }

  const folder = createFolderGlyph(state?.settings?.folderColor);
  if (emoji && folderMode === "both") {
    return [folder, createFolderEmoji(emoji, true)];
  }

  return [folder];
}

function createFolderGlyph(folderColor) {
  const folder = document.createElement("span");
  folder.className = "hoverbar-folder-glyph";
  folder.setAttribute("aria-hidden", "true");
  if (folderColor) {
    folder.style.setProperty("--hoverbar-folder-color", folderColor);
    folder.style.backgroundColor = folderColor;
  }

  const tab = document.createElement("span");
  tab.className = "hoverbar-folder-tab";
  if (folderColor) {
    tab.style.backgroundColor = folderColor;
  }
  folder.append(tab);
  return folder;
}

function createFolderEmoji(emoji, badge = false) {
  const element = document.createElement("span");
  element.className = badge ? "hoverbar-folder-emoji hoverbar-folder-emoji-badge" : "hoverbar-folder-emoji";
  element.setAttribute("aria-hidden", "true");
  element.textContent = emoji;
  return element;
}

function rotateFaviconSource(event) {
  const img = event.currentTarget;
  const fallback = img.nextElementSibling;
  const candidates = JSON.parse(img.dataset.candidates || "[]");
  const currentIndex = Number(img.dataset.index || 0);
  const nextIndex = currentIndex + 1;

  if (nextIndex >= candidates.length) {
    img.hidden = true;
    if (fallback) {
      fallback.hidden = false;
    }
    return;
  }

  if (fallback) {
    fallback.hidden = true;
  }
  img.dataset.index = String(nextIndex);
  img.src = candidates[nextIndex];
}

function cacheFavicon(url, href) {
  try {
    const host = new URL(url).host;
    browser.runtime
      .sendMessage({
        type: "hoverbar:cache-favicon",
        payload: { host, href }
      })
      .catch(() => {});
  } catch {
    // Ignore invalid bookmark URLs.
  }
}

function faviconCandidates(url, state) {
  try {
    const parsed = new URL(url);
    if (!/^https?:$/.test(parsed.protocol)) {
      return [];
    }

    if (state?.capabilities?.chromeFavicon) {
      const chromeIcon = getChromeFaviconUrl(url, 32);
      return chromeIcon ? [chromeIcon] : [];
    }

    const cache = state?.faviconCache ?? {};
    const candidates = [
      cache?.[parsed.host]?.startsWith("data:image/") ? cache[parsed.host] : null,
      !parsed.port && cache?.[parsed.hostname]?.startsWith("data:image/") ? cache[parsed.hostname] : null
    ];

    return candidates.filter(Boolean);
  } catch {
    return [];
  }
}

function fallbackInitial(item) {
  const source = item.title || friendlyHostname(item.url);
  return source.trim().slice(0, 1).toUpperCase() || "?";
}

function friendlyHostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
