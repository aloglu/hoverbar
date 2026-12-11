export const FIREFOX_TOOLBAR_ROOT_ID = "toolbar_____";
export const CHROME_TOOLBAR_ROOT_ID = "1";
export const MAX_FAVICON_CACHE_ENTRIES = 256;
export const MAX_FAVICON_DATA_URL_LENGTH = 96 * 1024;

export function findNodeById(nodes, id) {
  for (const node of nodes ?? []) {
    if (node.id === id) {
      return node;
    }

    const match = findNodeById(node.children, id);
    if (match) {
      return match;
    }
  }

  return null;
}

export function findNodeByFolderType(nodes, folderType) {
  for (const node of nodes ?? []) {
    if (node.folderType === folderType) {
      return node;
    }

    const match = findNodeByFolderType(node.children, folderType);
    if (match) {
      return match;
    }
  }

  return null;
}

export function findToolbarRootNode(tree) {
  const byFirefoxId = findNodeById(tree, FIREFOX_TOOLBAR_ROOT_ID);
  if (byFirefoxId) {
    return byFirefoxId;
  }

  const byFolderType = findNodeByFolderType(tree, "bookmarks-bar");
  if (byFolderType) {
    return byFolderType;
  }

  const byChromeId = findNodeById(tree, CHROME_TOOLBAR_ROOT_ID);
  if (byChromeId) {
    return byChromeId;
  }

  return tree?.[0]?.children?.[0] ?? null;
}

export function friendlyTitle(url) {
  if (!url) {
    return "Untitled";
  }

  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}

export function sanitizeNodes(nodes) {
  return (nodes ?? [])
    .filter(Boolean)
    .map((node) => {
      const base = {
        id: node.id,
        parentId: node.parentId || null,
        index: Number.isInteger(node.index) ? node.index : null,
        title: "",
        url: null,
        type: "separator",
        children: []
      };

      if (node.type === "separator") {
        return base;
      }

      return {
        ...base,
        originalTitle: node.title ?? "",
        title: node.title || friendlyTitle(node.url),
        url: node.url || null,
        type: node.url ? "bookmark" : "folder",
        children: node.url ? [] : sanitizeNodes(node.children)
      };
    });
}

export function findItemById(items, id) {
  for (const item of items ?? []) {
    if (item.id === id) {
      return item;
    }

    const child = findItemById(item.children, id);
    if (child) {
      return child;
    }
  }

  return null;
}

export function canUseBookmarkParent(items, parentId, toolbarRootId) {
  return parentId === toolbarRootId || findItemById(items, parentId)?.type === "folder";
}

export function bookmarkUrlExists(items, url) {
  for (const item of items ?? []) {
    if (item.url === url || bookmarkUrlExists(item.children, url)) {
      return true;
    }
  }

  return false;
}

export function destinationIndex(draggedItem, target, operation, indexAfterRemoval) {
  let index = target.index + (operation === "after" ? 1 : 0);
  if (
    indexAfterRemoval &&
    draggedItem.parentId === target.parentId &&
    Number.isInteger(draggedItem.index) &&
    draggedItem.index < target.index
  ) {
    index -= 1;
  }
  return Math.max(0, index);
}

export function faviconKeyFromUrl(url) {
  return url.host;
}

export function normalizeFaviconKey(host) {
  if (typeof host !== "string" || !host) {
    return "";
  }

  try {
    return new URL(`https://${host}`).host;
  } catch {
    return "";
  }
}

export function isAllowedFaviconHref(href) {
  return (
    typeof href === "string" &&
    (/^https?:\/\//.test(href) || /^data:image\//.test(href)) &&
    href.length <= MAX_FAVICON_DATA_URL_LENGTH &&
    !href.includes("icons.duckduckgo.com")
  );
}

export function sanitizeFaviconCache(cache) {
  if (!cache || typeof cache !== "object" || Array.isArray(cache)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(cache).filter(([host, href]) => (
      normalizeFaviconKey(host) === host &&
      isAllowedFaviconHref(href)
    ))
  );
}

export function pruneFaviconCache(cache) {
  const entries = Object.entries(cache);
  return Object.fromEntries(entries.slice(Math.max(0, entries.length - MAX_FAVICON_CACHE_ENTRIES)));
}

export function collectBookmarkFaviconKeys(items, hosts = new Set()) {
  for (const item of items ?? []) {
    if (item.url) {
      try {
        const parsed = new URL(item.url);
        if (/^https?:$/.test(parsed.protocol)) {
          hosts.add(faviconKeyFromUrl(parsed));
        }
      } catch {
        // Ignore invalid bookmark URLs.
      }
    }
    collectBookmarkFaviconKeys(item.children, hosts);
  }
  return hosts;
}

export function collectBookmarkLegacyFaviconKeys(items, hosts = new Set()) {
  for (const item of items ?? []) {
    if (item.url) {
      try {
        const parsed = new URL(item.url);
        if (/^https?:$/.test(parsed.protocol) && !parsed.port) {
          hosts.add(parsed.hostname);
        }
      } catch {
        // Ignore invalid bookmark URLs.
      }
    }
    collectBookmarkLegacyFaviconKeys(item.children, hosts);
  }
  return hosts;
}

export function filterFaviconCacheForItems(items, cache) {
  const hosts = collectBookmarkFaviconKeys(items);
  const legacyHosts = collectBookmarkLegacyFaviconKeys(items);
  return Object.fromEntries(
    Object.entries(cache).filter(([host]) => hosts.has(host) || legacyHosts.has(host))
  );
}

export function singleEmoji(value) {
  const title = (value || "").trim();
  if (!title) {
    return null;
  }

  const graphemes = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(title), (part) => part.segment)
    : Array.from(title);

  if (graphemes.length !== 1) {
    return null;
  }

  return /\p{Extended_Pictographic}/u.test(graphemes[0]) ? graphemes[0] : null;
}
