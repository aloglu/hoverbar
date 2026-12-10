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
  hasSettingsChange,
  loadSyncedSettings,
  normalizeSettings,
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
        async get(keys) {
          if (keys === null) return { ...syncStore };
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

test("sanitizeNodes, canUseBookmarkParent, and destinationIndex", () => {
  const nodes = sanitizeNodes([
    { id: "a", parentId: "1", index: 0, title: "", url: "https://www.example.com/path" },
    { id: "s", parentId: "1", index: 1, type: "separator" },
    { id: "f", parentId: "1", index: 2, title: "Dev", children: [] }
  ]);

  assert.equal(nodes[0].type, "bookmark");
  assert.equal(nodes[0].title, "example.com");
  assert.equal(nodes[1].type, "separator");
  assert.equal(nodes[2].type, "folder");

  assert.equal(canUseBookmarkParent(nodes, "1", "1"), true);
  assert.equal(canUseBookmarkParent(nodes, "f", "1"), true);
  assert.equal(canUseBookmarkParent(nodes, "a", "1"), false);

  // Moving item from index 0 to after index 2 in same parent adjusts for removal
  assert.equal(destinationIndex({ parentId: "1", index: 0 }, { parentId: "1", index: 2 }, "after"), 2);
  assert.equal(destinationIndex({ parentId: "1", index: 3 }, { parentId: "1", index: 1 }, "before"), 1);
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
