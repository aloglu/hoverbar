import test from "node:test";
import assert from "node:assert/strict";

import {
  buildThemeFromBrowserTheme,
  isDark,
  normalizeHexColor,
  parseColor,
  resolveEffectiveTheme,
  withAlpha
} from "../src/shared/color.js";
import {
  hasBarSettingsChange,
  hasSettingsChange,
  loadSyncedSettings,
  normalizeSettings,
  saveSyncedSettings,
  SYNC_SETTINGS_DEFAULTS
} from "../src/shared/settings.js";
import {
  canUseBookmarkParent,
  destinationIndex,
  findToolbarRootNode,
  pruneFaviconCache,
  sanitizeFaviconCache,
  sanitizeNodes,
  singleEmoji
} from "../src/shared/bookmarks.js";

test("color parsing and luminance helpers", () => {
  assert.deepEqual(parseColor("#fff"), { r: 255, g: 255, b: 255 });
  assert.deepEqual(parseColor("#1e1e2e"), { r: 30, g: 30, b: 46 });
  assert.deepEqual(parseColor("rgba(10, 20, 30, 0.5)"), { r: 10, g: 20, b: 30 });
  assert.equal(parseColor("not-a-color"), null);
  assert.equal(isDark("#1e1e2e"), true);
  assert.equal(isDark("#f8f9fb"), false);
  assert.equal(withAlpha("#1e1e2e", 0.5), "rgba(30, 30, 46, 0.5)");
  assert.equal(normalizeHexColor(" #aBc123 "), "#aBc123");
  assert.equal(normalizeHexColor("1e1e2e"), "#1e1e2e");
  assert.equal(normalizeHexColor("#123"), "#112233");
  assert.equal(normalizeHexColor("#f0a"), "#ff00aa");
  assert.equal(normalizeHexColor("bad"), "");
  assert.equal(normalizeHexColor("#12"), "");
});

test("resolveEffectiveTheme handles auto, light, dark, and custom modes", () => {
  const fxTheme = buildThemeFromBrowserTheme({
    colors: { toolbar: "#202020", toolbar_text: "#ffffff" }
  });
  assert.equal(fxTheme.mode, "dark");

  assert.equal(resolveEffectiveTheme(fxTheme, { themeMode: "auto" }).background, "#202020");
  assert.equal(resolveEffectiveTheme(fxTheme, { themeMode: "light" }).mode, "light");
  assert.equal(resolveEffectiveTheme(fxTheme, { themeMode: "dark" }).mode, "dark");

  const custom = resolveEffectiveTheme(null, {
    themeMode: "custom",
    customBgColor: "#112233",
    customFgColor: "#eeeeee"
  });
  assert.equal(custom.background, "#112233");
  assert.equal(custom.foreground, "#eeeeee");
  assert.equal(custom.mode, "dark");
});

test("browser theme schemes use a live fallback when needed", () => {
  assert.equal(buildThemeFromBrowserTheme({}).mode, null);
  assert.equal(buildThemeFromBrowserTheme({
    properties: { color_scheme: "system" },
    colors: { toolbar: "#202020" }
  }).mode, null);
  assert.equal(buildThemeFromBrowserTheme({
    properties: { color_scheme: "auto" },
    colors: { toolbar: "#202020" }
  }).mode, "dark");
  assert.equal(buildThemeFromBrowserTheme({
    properties: { color_scheme: "light" },
    colors: { toolbar: "#202020" }
  }).mode, "light");
});

test("custom bar colors can be reset independently", () => {
  const browserTheme = buildThemeFromBrowserTheme({
    colors: { toolbar: "#eeeeee", toolbar_text: "#212121" }
  });
  const settings = normalizeSettings({
    themeMode: "custom",
    settingsThemeMode: "dark",
    customBgColor: "#223344",
    customFgColor: ""
  });
  const backgroundOnly = resolveEffectiveTheme(browserTheme, settings);
  assert.equal(backgroundOnly.background, "#223344");
  assert.equal(backgroundOnly.foreground, "#ffffff");
  assert.equal(backgroundOnly.mode, "dark");

  const foregroundOnly = resolveEffectiveTheme(browserTheme, {
    ...settings,
    customBgColor: "",
    customFgColor: "#112233"
  });
  assert.equal(foregroundOnly.background, "#eeeeee");
  assert.equal(foregroundOnly.foreground, "#112233");
  assert.equal(foregroundOnly.mode, "light");
  assert.deepEqual(resolveEffectiveTheme(browserTheme, {
    ...settings,
    customBgColor: ""
  }), browserTheme);
});

test("automatic text uses the more contrasting color on a custom background", () => {
  for (const [background, foreground] of [
    ["#ff5000", "#000000"],
    ["#757575", "#ffffff"],
    ["#767676", "#000000"]
  ]) {
    assert.equal(resolveEffectiveTheme(null, {
      themeMode: "custom",
      customBgColor: background
    }).foreground, foreground);
  }
});

test("settings normalization clamps numeric values and defaults invalid enums", () => {
  const s = normalizeSettings({
    barPosition: "diagonal",
    barOpacity: 10,
    barBlur: 99,
    hoverDelayMs: -50,
    triggerSizePx: 100,
    themeMode: "neon",
    folderColor: "bad"
  });

  assert.equal(s.barPosition, "top");
  assert.equal(s.barOpacity, 30);
  assert.equal(s.barBlur, 32);
  assert.equal(s.hoverDelayMs, 0);
  assert.equal(s.triggerSizePx, 32);
  assert.equal(s.themeMode, "auto");
  assert.equal(s.folderOpenMode, "hover");
  assert.equal(normalizeSettings({ folderOpenMode: "click" }).folderOpenMode, "click");
  assert.equal(normalizeSettings({ themeMode: "dark" }).settingsThemeMode, "auto");
  assert.equal(normalizeSettings({ settingsThemeMode: "custom" }).settingsThemeMode, "auto");
  assert.equal(normalizeSettings({ settingsThemeMode: "dark" }).settingsThemeMode, "dark");
  assert.equal(s.folderColor, "");
  assert.equal(hasSettingsChange({ faviconCache: {} }), false);
  assert.equal(hasSettingsChange({ hoverDelayMs: { newValue: 200 } }), true);
});

test("loadSyncedSettings migrates legacy local settings to sync once", async () => {
  const syncStore = {};
  const localStore = { showNames: true, barPosition: "bottom", faviconCache: { "example.com": "data:image/png;base64,AA==" } };

  const fakeBrowser = {
    storage: {
      sync: {
        async get() {
          return { ...syncStore };
          return { ...syncStore };
        },
        async set(obj) {
          Object.assign(syncStore, obj);
        }
      },
      local: {
        async get(keys) {
          const out = {};
          for (const k of Array.isArray(keys) ? keys : Object.keys(keys)) {
            if (k in localStore) out[k] = localStore[k];
          }
          return out;
        },
        async set(settings) {
          Object.assign(localStore, settings);
        }
      }
    }
  };

  const loaded = await loadSyncedSettings(fakeBrowser);
  assert.equal(loaded.showNames, true);
  assert.equal(loaded.barPosition, "bottom");
  assert.equal(loaded.barOpacity, SYNC_SETTINGS_DEFAULTS.barOpacity);
  assert.equal(syncStore.showNames, true);
  assert.equal("faviconCache" in syncStore, false);
});

test("saved theme settings preserve an existing bar choice and persist color resets", async () => {
  const saved = {
    themeMode: "custom",
    customBgColor: "#223344",
    customFgColor: "#aabbcc"
  };
  const browser = {
    storage: {
      sync: {
        async get() {
          return { ...saved };
        },
        async set(settings) {
          Object.assign(saved, settings);
        }
      },
      local: {
        async get() {
          return {};
        },
        async set() {}
      }
    }
  };

  const existing = await loadSyncedSettings(browser);
  assert.equal(existing.settingsThemeMode, "auto");
  assert.equal(existing.themeMode, "custom");
  assert.equal(existing.customBgColor, "#223344");
  assert.equal(existing.customFgColor, "#aabbcc");

  await saveSyncedSettings(browser, { customBgColor: "" });
  await saveSyncedSettings(browser, { settingsThemeMode: "dark" });
  const reloaded = await loadSyncedSettings(browser);
  assert.equal(reloaded.settingsThemeMode, "dark");
  assert.equal(reloaded.themeMode, "custom");
  assert.equal(reloaded.customBgColor, "");
  assert.equal(reloaded.customFgColor, "#aabbcc");
  assert.equal(hasSettingsChange({ settingsThemeMode: { newValue: "dark" } }), true);
  assert.equal(hasBarSettingsChange({ settingsThemeMode: { newValue: "dark" } }), false);
  assert.equal(hasBarSettingsChange({
    settingsThemeMode: { newValue: "dark" },
    customBgColor: { newValue: "" }
  }), true);
});

test("rejected sync writes stay effective locally and sync on the next save", async () => {
  const synced = { themeMode: "light", settingsThemeMode: "auto", customFgColor: "#aabbcc" };
  const local = { themeMode: "auto", faviconCache: {} };
  let blocked = true;
  const browser = {
    storage: {
      sync: {
        async get() {
          return { ...synced };
        },
        async set(settings) {
          if (blocked) {
            throw new Error("Write quota exceeded");
          }
          Object.assign(synced, settings);
        }
      },
      local: {
        async get() {
          return { ...local };
        },
        async set(settings) {
          Object.assign(local, settings);
        },
        async remove(keys) {
          for (const key of keys) {
            delete local[key];
          }
        }
      }
    }
  };
  assert.equal((await loadSyncedSettings(browser)).themeMode, "light");

  await saveSyncedSettings(browser, { themeMode: "dark", customFgColor: "" });
  await saveSyncedSettings(browser, { settingsThemeMode: "light" });
  assert.equal(synced.themeMode, "light");
  let settings = await loadSyncedSettings(browser);
  assert.equal(settings.themeMode, "dark");
  assert.equal(settings.settingsThemeMode, "light");
  assert.equal(settings.customFgColor, "");
  const pendingChanges = Object.fromEntries(
    Object.keys(local).filter((key) => key.startsWith("pendingSetting:")).map((key) => [key, {}])
  );
  assert.equal(hasBarSettingsChange(pendingChanges), true);
  assert.equal(hasSettingsChange({ "pendingSetting:settingsThemeMode": {} }), true);
  assert.equal(hasBarSettingsChange({ "pendingSetting:settingsThemeMode": {} }), false);

  blocked = false;
  await saveSyncedSettings(browser, { themeMode: "custom" });
  assert.deepEqual(synced, { themeMode: "custom", settingsThemeMode: "light", customFgColor: "" });
  assert.equal(Object.keys(local).some((key) => key.startsWith("pendingSetting:")), false);
  assert.equal(local.themeMode, "auto");
  assert.deepEqual(local.faviconCache, {});
  settings = await loadSyncedSettings(browser);
  assert.equal(settings.themeMode, "custom");
});

test("first-run migration completes before a concurrent settings save", async () => {
  const synced = {};
  const local = { showNames: true };
  let markMigrationStarted;
  const migrationStarted = new Promise((resolve) => { markMigrationStarted = resolve; });
  let resumeMigration;
  const migrationGate = new Promise((resolve) => { resumeMigration = resolve; });
  const writes = [];
  const browser = {
    storage: {
      sync: {
        async get() {
          return { ...synced };
        },
        async set(settings) {
          if (Object.hasOwn(settings, "showNames")) {
            markMigrationStarted();
            await migrationGate;
          }
          writes.push(settings.themeMode);
          Object.assign(synced, settings);
        }
      },
      local: {
        async get() {
          return { ...local };
        },
        async set(settings) {
          Object.assign(local, settings);
        }
      }
    }
  };

  const initialLoad = loadSyncedSettings(browser);
  await migrationStarted;
  const userSave = saveSyncedSettings(browser, { themeMode: "dark" });
  resumeMigration();
  await Promise.all([initialLoad, userSave]);

  assert.deepEqual(writes, ["auto", "dark"]);
  const settings = await loadSyncedSettings(browser);
  assert.equal(settings.themeMode, "dark");
  assert.equal(settings.showNames, true);
});

test("sync read failures use the last synced settings and any newer local changes", async () => {
  const synced = { showNames: true, themeMode: "dark", barPosition: "left" };
  const local = {};
  let readBlocked = false;
  const browser = {
    storage: {
      sync: {
        async get() {
          if (readBlocked) {
            throw new Error("Sync unavailable");
          }
          return { ...synced };
        },
        async set(settings) {
          Object.assign(synced, settings);
        }
      },
      local: {
        async get() {
          return { ...local };
        },
        async set(settings) {
          Object.assign(local, settings);
        },
        async remove(keys) {
          for (const key of keys) {
            delete local[key];
          }
        }
      }
    }
  };
  await loadSyncedSettings(browser);
  readBlocked = true;
  await saveSyncedSettings(browser, { themeMode: "light" });
  const offline = await loadSyncedSettings(browser);
  assert.equal(offline.showNames, true);
  assert.equal(offline.barPosition, "left");
  assert.equal(offline.themeMode, "light");

  readBlocked = false;
  await saveSyncedSettings(browser, { barPosition: "right" });
  readBlocked = true;
  const recovered = await loadSyncedSettings(browser);
  assert.equal(recovered.showNames, true);
  assert.equal(recovered.themeMode, "light");
  assert.equal(recovered.barPosition, "right");
});

test("findToolbarRootNode resolves both Firefox and Chrome trees", () => {
  const firefoxTree = [
    {
      id: "root________",
      children: [
        { id: "menu________", title: "Bookmarks Menu", children: [] },
        { id: "toolbar_____", title: "Bookmarks Toolbar", children: [] }
      ]
    }
  ];
  assert.equal(findToolbarRootNode(firefoxTree)?.id, "toolbar_____");

  const chromeTreeModern = [
    {
      id: "0",
      children: [
        { id: "1", folderType: "bookmarks-bar", title: "Bookmarks Bar", children: [] },
        { id: "2", folderType: "other", title: "Other Bookmarks", children: [] }
      ]
    }
  ];
  assert.equal(findToolbarRootNode(chromeTreeModern)?.id, "1");

  const chromeTreeLegacy = [
    {
      id: "0",
      children: [
        { id: "1", title: "Bookmarks Bar", children: [] },
        { id: "2", title: "Other Bookmarks", children: [] }
      ]
    }
  ];
  assert.equal(findToolbarRootNode(chromeTreeLegacy)?.id, "1");
});

test("sanitizeNodes and canUseBookmarkParent", () => {
  const nodes = sanitizeNodes([
    { id: "a", parentId: "1", index: 0, title: "", url: "https://www.example.com/path" },
    { id: "s", parentId: "1", index: 1, type: "separator" },
    { id: "f", parentId: "1", index: 2, title: "Dev", children: [] }
  ]);

  assert.equal(nodes[0].type, "bookmark");
  assert.equal(nodes[0].title, "example.com");
  assert.equal(nodes[0].originalTitle, "");
  assert.equal(nodes[2].originalTitle, "Dev");
  assert.equal(nodes[1].type, "separator");
  assert.equal(nodes[2].type, "folder");

  assert.equal(canUseBookmarkParent(nodes, "1", "1"), true);
  assert.equal(canUseBookmarkParent(nodes, "f", "1"), true);
  assert.equal(canUseBookmarkParent(nodes, "a", "1"), false);
});

test("bookmark drop indexes match Firefox and Chromium move semantics", () => {
  const first = { parentId: "1", index: 0 };
  const third = { parentId: "1", index: 2 };
  const otherFolder = { ...third, parentId: "2" };
  assert.equal(destinationIndex(first, third, "after", true), 2);
  assert.equal(destinationIndex(first, third, "after", false), 3);
  assert.equal(destinationIndex(third, first, "before", true), 0);
  assert.equal(destinationIndex(third, first, "before", false), 0);
  assert.equal(destinationIndex(first, otherFolder, "after", true), 3);
  assert.equal(destinationIndex(first, otherFolder, "after", false), 3);
});

test("favicon cache sanitization and singleEmoji", () => {
  const clean = sanitizeFaviconCache({
    "example.com": "data:image/png;base64,AAAA",
    "bad.com": "javascript:alert(1)",
    "ddg.com": "https://icons.duckduckgo.com/ip3/ddg.com.ico"
  });
  assert.deepEqual(Object.keys(clean), ["example.com"]);
  assert.equal(Object.keys(pruneFaviconCache(clean)).length, 1);

  assert.equal(singleEmoji("🚀"), "🚀");
  assert.equal(singleEmoji("Work"), null);
  assert.equal(singleEmoji("🚀 Work"), null);
});
