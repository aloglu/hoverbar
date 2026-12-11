import {
  browser,
  SUPPORTS_CHROME_FAVICON,
  SUPPORTS_SEPARATORS
} from "../shared/browser.js";
import {
  buildThemeFromBrowserTheme,
  resolveEffectiveTheme
} from "../shared/color.js";
import {
  hasBarSettingsChange,
  loadSyncedSettings,
  saveSyncedSettings
} from "../shared/settings.js";
import {
  bookmarkUrlExists,
  canUseBookmarkParent,
  collectBookmarkFaviconKeys,
  faviconKeyFromUrl,
  filterFaviconCacheForItems,
  findItemById,
  findToolbarRootNode,
  isAllowedFaviconHref,
  normalizeFaviconKey,
  pruneFaviconCache,
  sanitizeFaviconCache,
  sanitizeNodes
} from "../shared/bookmarks.js";

let cachedToolbarRootId = null;
let faviconBroadcastTimer = null;
let faviconWriteQueue = Promise.resolve();

browser.runtime.onInstalled.addListener(async () => {
  await loadSyncedSettings(browser);
  const { faviconCache = {} } = await browser.storage.local.get({ faviconCache: {} });
  await browser.storage.local.set({
    faviconCache: pruneFaviconCache(sanitizeFaviconCache(faviconCache))
  });
});

browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || typeof message !== "object") {
    return undefined;
  }

  switch (message.type) {
    case "hoverbar:get-state": {
      const windowId = sender.tab?.windowId ?? browser.windows.WINDOW_ID_CURRENT;
      return buildState(windowId, sender.tab?.id);
    }
    case "hoverbar:get-zoom":
      return loadZoom(sender.tab?.id).then((zoom) => ({ zoom }));
    case "hoverbar:get-settings":
      return loadSyncedSettings(browser);
    case "hoverbar:save-settings":
      return saveSyncedSettings(browser, message.payload ?? {});
    case "hoverbar:move-bookmark":
      return moveBookmark(message.payload);
    case "hoverbar:update-bookmark":
      return updateBookmark(message.payload);
    case "hoverbar:create-bookmark":
      return createBookmark(message.payload);
    case "hoverbar:create-folder":
      return createFolder(message.payload);
    case "hoverbar:bookmark-current-page":
      return bookmarkCurrentPage(message.payload, sender.tab);
    case "hoverbar:create-separator":
      return createSeparator(message.payload);
    case "hoverbar:remove-bookmark":
      return removeBookmark(message.payload);
    case "hoverbar:open-bookmark":
      return openBookmark(message.payload, sender.tab?.windowId, sender.tab?.id);
    case "hoverbar:cache-favicon":
      return cacheFavicon(message.payload);
    default:
      return undefined;
  }
});

browser.storage.onChanged.addListener((changes, areaName) => {
  if ((areaName !== "sync" && areaName !== "local") || !hasBarSettingsChange(changes)) {
    return;
  }

  broadcastState();
});

browser.bookmarks.onCreated.addListener(() => {
  broadcastState();
});

browser.bookmarks.onRemoved.addListener(() => {
  broadcastState();
});

browser.bookmarks.onChanged.addListener(() => {
  broadcastState();
});

browser.bookmarks.onMoved.addListener(() => {
  broadcastState();
});

if (browser.bookmarks.onChildrenReordered) {
  browser.bookmarks.onChildrenReordered.addListener(() => {
    broadcastState();
  });
}

if (browser.theme?.onUpdated) {
  browser.theme.onUpdated.addListener((updateInfo) => {
    broadcastState(updateInfo.windowId);
  });
}

if (browser.tabs?.onZoomChange) {
  browser.tabs.onZoomChange.addListener((zoomChangeInfo) => {
    if (zoomChangeInfo.tabId) {
      broadcastTabZoom(zoomChangeInfo.tabId, zoomChangeInfo.newZoomFactor);
    }
  });
}

if (!SUPPORTS_CHROME_FAVICON) {
  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    // Some pages finish loading with an existing icon and never emit a separate icon change.
    const favIconUrl = changeInfo.favIconUrl || (changeInfo.status === "complete" && tab.favIconUrl);
    if (!favIconUrl || !tab.url) {
      return;
    }

    cacheTabFavicon(tab.url, favIconUrl).catch((error) => {
      console.warn("Hoverbar tab favicon cache failed", error);
    });
  });
}

async function broadcastState(windowId) {
  let tabs;
  let baseState;
  try {
    [tabs, baseState] = await Promise.all([
      browser.tabs.query(windowId ? { windowId } : {}),
      buildBaseState()
    ]);
  } catch (error) {
    console.warn("Hoverbar state broadcast failed", error);
    return;
  }

  const themeByWindowId = new Map();
  await Promise.all(
    tabs.map(async (tab) => {
      if (!tab.id) {
        return;
      }

      try {
        const state = await completeState(baseState, tab.windowId, tab.id, themeByWindowId);
        await browser.tabs.sendMessage(tab.id, {
          type: "hoverbar:update",
          payload: state
        });
      } catch (error) {
        if (!`${error}`.includes("Receiving end does not exist")) {
          console.warn("Hoverbar update failed", error);
        }
      }
    })
  );
}

async function broadcastTabZoom(tabId, zoom) {
  try {
    await browser.tabs.sendMessage(tabId, {
      type: "hoverbar:zoom",
      payload: { zoom }
    });
  } catch (error) {
    if (!`${error}`.includes("Receiving end does not exist")) {
      console.warn("Hoverbar zoom update failed", error);
    }
  }
}

async function buildState(windowId, tabId) {
  return completeState(await buildBaseState(), windowId, tabId);
}

async function buildBaseState() {
  const [settings, localData, toolbar] = await Promise.all([
    loadSyncedSettings(browser),
    browser.storage.local.get({ faviconCache: {} }),
    loadToolbar()
  ]);

  const faviconCache = SUPPORTS_CHROME_FAVICON
    ? {}
    : filterFaviconCacheForItems(toolbar.items, sanitizeFaviconCache(localData.faviconCache));

  return {
    settings,
    items: toolbar.items,
    toolbarRootId: toolbar.rootId,
    faviconCache,
    capabilities: {
      separators: SUPPORTS_SEPARATORS,
      chromeFavicon: SUPPORTS_CHROME_FAVICON
    }
  };
}

async function completeState(baseState, windowId, tabId, themeByWindowId = new Map()) {
  const themeKey = Number.isInteger(windowId) ? windowId : browser.windows.WINDOW_ID_CURRENT;
  const themePromise = themeByWindowId.get(themeKey) || loadTheme(themeKey, baseState.settings);
  themeByWindowId.set(themeKey, themePromise);

  const [theme, zoom] = await Promise.all([
    themePromise,
    loadZoom(tabId)
  ]);

  return {
    ...baseState,
    theme,
    zoom
  };
}

async function loadToolbar() {
  if (cachedToolbarRootId) {
    try {
      const subtree = await browser.bookmarks.getSubTree(cachedToolbarRootId);
      const root = subtree?.[0];
      if (root) {
        return {
          rootId: root.id,
          items: sanitizeNodes(root.children ?? [])
        };
      }
    } catch {
      cachedToolbarRootId = null;
    }
  }

  const tree = await browser.bookmarks.getTree();
  const toolbarNode = findToolbarRootNode(tree);
  cachedToolbarRootId = toolbarNode?.id ?? null;

  return {
    rootId: cachedToolbarRootId,
    items: sanitizeNodes(toolbarNode?.children ?? [])
  };
}

async function loadTheme(windowId, settings) {
  if (settings?.themeMode === "light" || settings?.themeMode === "dark") {
    return resolveEffectiveTheme(null, settings);
  }

  if (!browser.theme?.getCurrent) {
    return resolveEffectiveTheme(null, settings);
  }

  try {
    const theme = await browser.theme.getCurrent(windowId);
    return resolveEffectiveTheme(buildThemeFromBrowserTheme(theme), settings);
  } catch {
    return resolveEffectiveTheme(null, settings);
  }
}

async function loadZoom(tabId) {
  if (!tabId || !browser.tabs?.getZoom) {
    return 1;
  }

  try {
    return await browser.tabs.getZoom(tabId);
  } catch {
    return 1;
  }
}

async function moveBookmark(payload) {
  const id = payload?.id;
  const parentId = payload?.parentId;
  const index = payload?.index;

  if (typeof id !== "string" || typeof parentId !== "string" || id === parentId) {
    return { ok: false };
  }

  const { items, rootId } = await loadToolbar();
  const item = findItemById(items, id);
  if (!item || !canUseBookmarkParent(items, parentId, rootId)) {
    return { ok: false };
  }

  const destination = { parentId };
  if (Number.isInteger(index) && index >= 0) {
    destination.index = index;
  }

  await browser.bookmarks.move(id, destination);
  return { ok: true };
}

async function updateBookmark(payload) {
  const id = payload?.id;

  if (typeof id !== "string") {
    return { ok: false };
  }

  const { items } = await loadToolbar();
  const item = findItemById(items, id);
  if (!item || item.type === "separator") {
    return { ok: false };
  }

  const changes = {};
  if (typeof payload.title === "string") {
    changes.title = payload.title.trim();
  }

  if (item.type === "bookmark") {
    if (typeof payload.url !== "string" || !payload.url.trim()) {
      return { ok: false };
    }
    changes.url = payload.url.trim();
  }

  if (!Object.keys(changes).length) {
    return { ok: false };
  }

  await browser.bookmarks.update(id, changes);
  return { ok: true };
}

async function createBookmark(payload) {
  const { items, rootId } = await loadToolbar();
  const parentId = typeof payload?.parentId === "string" ? payload.parentId : rootId;
  const url = typeof payload?.url === "string" ? payload.url.trim() : "";
  const title = typeof payload?.title === "string" ? payload.title.trim() : "";
  const index = payload?.index;

  if (!parentId || !url || !canUseBookmarkParent(items, parentId, rootId)) {
    return { ok: false };
  }

  const details = { parentId, title, url };
  if (Number.isInteger(index) && index >= 0) {
    details.index = index;
  }

  await browser.bookmarks.create(details);
  return { ok: true };
}

async function createFolder(payload) {
  const { items, rootId } = await loadToolbar();
  const parentId = typeof payload?.parentId === "string" ? payload.parentId : rootId;
  const title = typeof payload?.title === "string" ? payload.title.trim() : "";
  const index = payload?.index;

  if (!parentId || !title || !canUseBookmarkParent(items, parentId, rootId)) {
    return { ok: false };
  }

  const details = { parentId, title };
  if (Number.isInteger(index) && index >= 0) {
    details.index = index;
  }

  await browser.bookmarks.create(details);
  return { ok: true };
}

async function bookmarkCurrentPage(payload, senderTab) {
  const url = typeof senderTab?.url === "string" ? senderTab.url.trim() : "";
  if (!/^https?:\/\//.test(url)) {
    return { ok: false };
  }

  return createBookmark({
    parentId: payload?.parentId,
    index: payload?.index,
    title: senderTab?.title || url,
    url
  });
}

async function createSeparator(payload) {
  if (!SUPPORTS_SEPARATORS) {
    return { ok: false };
  }

  const parentId = payload?.parentId;
  const index = payload?.index;

  if (typeof parentId !== "string") {
    return { ok: false };
  }

  const { items, rootId } = await loadToolbar();
  if (!canUseBookmarkParent(items, parentId, rootId)) {
    return { ok: false };
  }

  const createDetails = {
    type: "separator",
    parentId
  };
  if (Number.isInteger(index) && index >= 0) {
    createDetails.index = index;
  }

  await browser.bookmarks.create(createDetails);
  return { ok: true };
}

async function removeBookmark(payload) {
  const id = payload?.id;

  if (typeof id !== "string") {
    return { ok: false };
  }

  const { items } = await loadToolbar();
  const item = findItemById(items, id);
  if (!item) {
    return { ok: false };
  }

  if (item.type === "folder") {
    await browser.bookmarks.removeTree(id);
  } else {
    await browser.bookmarks.remove(id);
  }

  return { ok: true };
}

async function openBookmark(payload, fallbackWindowId, fallbackTabId) {
  const url = payload?.url;
  const where = payload?.where;

  if (typeof url !== "string" || !url) {
    return { ok: false };
  }

  const { items } = await loadToolbar();
  if (!bookmarkUrlExists(items, url)) {
    return { ok: false };
  }

  if (where === "current") {
    const tabId = Number.isInteger(payload?.tabId) ? payload.tabId : fallbackTabId;
    if (!Number.isInteger(tabId)) {
      return { ok: false };
    }
    await browser.tabs.update(tabId, { url });
  } else if (where === "window") {
    await browser.windows.create({ url });
  } else {
    const createProperties = { url };
    const windowId = payload?.windowId || fallbackWindowId;
    if (Number.isInteger(windowId)) {
      createProperties.windowId = windowId;
    }
    await browser.tabs.create(createProperties);
  }

  return { ok: true };
}

function enqueueFaviconWrite(task) {
  const next = faviconWriteQueue.then(task, task);
  faviconWriteQueue = next.catch(() => {});
  return next;
}

async function cacheFavicon(payload) {
  if (SUPPORTS_CHROME_FAVICON) {
    return { ok: true, changed: false };
  }

  const host = normalizeFaviconKey(payload?.host);
  const href = payload?.href;

  if (!host || typeof href !== "string" || !isAllowedFaviconHref(href)) {
    return { ok: false };
  }

  const { items } = await loadToolbar();
  if (!collectBookmarkFaviconKeys(items).has(host)) {
    return { ok: false };
  }

  return enqueueFaviconWrite(async () => {
    const { faviconCache = {} } = await browser.storage.local.get({ faviconCache: {} });
    const sanitizedCache = sanitizeFaviconCache(faviconCache);
    if (sanitizedCache[host] === href) {
      return { ok: true, changed: false };
    }

    delete sanitizedCache[host];
    sanitizedCache[host] = href;

    await browser.storage.local.set({
      faviconCache: pruneFaviconCache(sanitizedCache)
    });
    return { ok: true, changed: true };
  });
}

async function cacheTabFavicon(tabUrl, favIconUrl) {
  let parsedTabUrl;
  try {
    parsedTabUrl = new URL(tabUrl);
  } catch {
    return;
  }

  if (!/^https?:$/.test(parsedTabUrl.protocol) || typeof favIconUrl !== "string") {
    return;
  }

  const { items } = await loadToolbar();
  if (!collectBookmarkFaviconKeys(items).has(faviconKeyFromUrl(parsedTabUrl))) {
    return;
  }

  let href = favIconUrl;
  if (/^https?:\/\//.test(favIconUrl)) {
    href = await fetchFaviconDataUrl(favIconUrl);
  } else if (!/^data:image\//.test(favIconUrl)) {
    return;
  }

  const result = await cacheFavicon({
    host: faviconKeyFromUrl(parsedTabUrl),
    href
  });
  if (result.changed) {
    scheduleFaviconBroadcast();
  }
}

async function fetchFaviconDataUrl(href) {
  const controller = new AbortController();
  const timeout = setTimeout(() => {
    controller.abort();
  }, 3500);

  try {
    const response = await fetch(href, {
      cache: "force-cache",
      credentials: "omit",
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`Favicon request failed: ${response.status}`);
    }

    const contentType = response.headers.get("content-type") || "image/x-icon";
    if (!contentType.startsWith("image/")) {
      throw new Error(`Unexpected favicon content type: ${contentType}`);
    }

    const buffer = await response.arrayBuffer();
    if (buffer.byteLength > 65536) {
      throw new Error("Favicon is too large to cache");
    }

    return `data:${contentType.split(";")[0]};base64,${arrayBufferToBase64(buffer)}`;
  } finally {
    clearTimeout(timeout);
  }
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }

  return btoa(binary);
}

function scheduleFaviconBroadcast() {
  clearTimeout(faviconBroadcastTimer);
  faviconBroadcastTimer = setTimeout(() => {
    broadcastState();
  }, 800);
}
