import { normalizeHexColor } from "./color.js";

export const SYNC_SETTINGS_DEFAULTS = {
  showNames: false,
  showFolderNames: true,
  folderColor: "",
  folderIconMode: "emoji",
  showNewtabBar: true,
  iconSizePreset: "default",
  resizeFolderMenuIcons: true,
  bookmarkOpenBehavior: "current-tab",
  folderOpenMode: "hover",
  barPosition: "top",
  spacingPreset: "default",
  themeMode: "auto",
  customBgColor: "#1e1e2e",
  customFgColor: "#f5f5f7",
  barOpacity: 78,
  barBlur: 18,
  hoverDelayMs: 0,
  triggerSizePx: 10
};

export const SYNC_SETTINGS_KEYS = Object.keys(SYNC_SETTINGS_DEFAULTS);

export function normalizeFolderIconMode(value) {
  return ["emoji", "folder", "both"].includes(value) ? value : "emoji";
}

export function normalizeIconSizePreset(value) {
  return ["small", "default", "large"].includes(value) ? value : "default";
}

export function normalizeBookmarkOpenBehavior(value) {
  return ["current-tab", "new-tab"].includes(value) ? value : "current-tab";
}

export function normalizeFolderOpenMode(value) {
  return ["hover", "click"].includes(value) ? value : "hover";
}

export function normalizeBarPosition(value) {
  return ["top", "bottom", "left", "right"].includes(value) ? value : "top";
}

export function normalizeSpacingPreset(value) {
  return ["compact", "default", "comfortable"].includes(value) ? value : "default";
}

export function normalizeThemeMode(value) {
  return ["auto", "light", "dark", "custom"].includes(value) ? value : "auto";
}

export function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeBarOpacity(value) {
  return clampInt(value, 30, 100, SYNC_SETTINGS_DEFAULTS.barOpacity);
}

export function normalizeBarBlur(value) {
  return clampInt(value, 0, 32, SYNC_SETTINGS_DEFAULTS.barBlur);
}

export function normalizeHoverDelayMs(value) {
  return clampInt(value, 0, 1000, SYNC_SETTINGS_DEFAULTS.hoverDelayMs);
}

export function normalizeTriggerSizePx(value) {
  return clampInt(value, 2, 32, SYNC_SETTINGS_DEFAULTS.triggerSizePx);
}

export function normalizeSettings(raw = {}) {
  return {
    showNames: Boolean(raw.showNames),
    showFolderNames: raw.showFolderNames !== false,
    folderColor: normalizeHexColor(raw.folderColor),
    folderIconMode: normalizeFolderIconMode(raw.folderIconMode),
    showNewtabBar: raw.showNewtabBar !== false,
    iconSizePreset: normalizeIconSizePreset(raw.iconSizePreset),
    resizeFolderMenuIcons: raw.resizeFolderMenuIcons !== false,
    bookmarkOpenBehavior: normalizeBookmarkOpenBehavior(raw.bookmarkOpenBehavior),
    folderOpenMode: normalizeFolderOpenMode(raw.folderOpenMode),
    barPosition: normalizeBarPosition(raw.barPosition),
    spacingPreset: normalizeSpacingPreset(raw.spacingPreset),
    themeMode: normalizeThemeMode(raw.themeMode),
    customBgColor: normalizeHexColor(raw.customBgColor) || SYNC_SETTINGS_DEFAULTS.customBgColor,
    customFgColor: normalizeHexColor(raw.customFgColor) || SYNC_SETTINGS_DEFAULTS.customFgColor,
    barOpacity: normalizeBarOpacity(raw.barOpacity),
    barBlur: normalizeBarBlur(raw.barBlur),
    hoverDelayMs: normalizeHoverDelayMs(raw.hoverDelayMs),
    triggerSizePx: normalizeTriggerSizePx(raw.triggerSizePx)
  };
}

export function iconSizeForPreset(value) {
  if (value === "small") {
    return "16px";
  }

  if (value === "large") {
    return "24px";
  }

  return "20px";
}

export function hasSettingsChange(changes) {
  return SYNC_SETTINGS_KEYS.some((key) => Object.prototype.hasOwnProperty.call(changes, key));
}

export async function loadSyncedSettings(browserApi) {
  const syncArea = browserApi.storage?.sync;
  const localArea = browserApi.storage.local;

  if (!syncArea) {
    const localRaw = await localArea.get(SYNC_SETTINGS_DEFAULTS);
    return normalizeSettings(localRaw);
  }

  try {
    const existingSync = await syncArea.get(null);
    const hasAnySynced = SYNC_SETTINGS_KEYS.some((key) => Object.prototype.hasOwnProperty.call(existingSync, key));

    if (!hasAnySynced) {
      // One-time migration from local storage (v0.2.0 -> v0.3.0)
      const legacyLocal = await localArea.get(SYNC_SETTINGS_KEYS);
      const hasLegacy = SYNC_SETTINGS_KEYS.some((key) => Object.prototype.hasOwnProperty.call(legacyLocal, key));
      const migrated = normalizeSettings({ ...SYNC_SETTINGS_DEFAULTS, ...(hasLegacy ? legacyLocal : {}) });
      await syncArea.set(migrated);
      return migrated;
    }

    return normalizeSettings({ ...SYNC_SETTINGS_DEFAULTS, ...existingSync });
  } catch {
    const localRaw = await localArea.get(SYNC_SETTINGS_DEFAULTS);
    return normalizeSettings(localRaw);
  }
}

export async function saveSyncedSettings(browserApi, partial) {
  const normalized = normalizeSettings(partial);
  const syncArea = browserApi.storage?.sync;

  if (syncArea) {
    try {
      await syncArea.set(normalized);
      return normalized;
    } catch {
      // Fall back to local storage if sync quota or availability fails.
    }
  }

  await browserApi.storage.local.set(normalized);
  return normalized;
}
