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
  settingsThemeMode: "auto",
  customBgColor: "",
  customFgColor: "",
  barOpacity: 78,
  barBlur: 18,
  hoverDelayMs: 0,
  triggerSizePx: 10
};

export const SYNC_SETTINGS_KEYS = Object.keys(SYNC_SETTINGS_DEFAULTS);
const BAR_SETTINGS_KEYS = SYNC_SETTINGS_KEYS.filter((key) => key !== "settingsThemeMode");
const PENDING_PREFIX = "pendingSetting:";
const PENDING_KEYS = SYNC_SETTINGS_KEYS.map((key) => PENDING_PREFIX + key);
const SYNC_SNAPSHOT_KEY = "syncedSettingsSnapshot";
const settingsQueues = new WeakMap();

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
    settingsThemeMode: ["light", "dark"].includes(raw.settingsThemeMode) ? raw.settingsThemeMode : "auto",
    customBgColor: normalizeHexColor(raw.customBgColor),
    customFgColor: normalizeHexColor(raw.customFgColor),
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

export function hasSettingsChange(changes, keys = SYNC_SETTINGS_KEYS) {
  return keys.some((key) => Object.hasOwn(changes, key) || Object.hasOwn(changes, PENDING_PREFIX + key));
}

export function hasBarSettingsChange(changes) {
  return hasSettingsChange(changes, BAR_SETTINGS_KEYS);
}

function pendingSettings(localData) {
  return Object.fromEntries(
    SYNC_SETTINGS_KEYS.filter((key) => Object.hasOwn(localData, PENDING_PREFIX + key))
      .map((key) => [key, localData[PENDING_PREFIX + key]])
  );
}

function queueSettingsOperation(browserApi, operation) {
  const previous = settingsQueues.get(browserApi) ?? Promise.resolve();
  const next = previous.then(operation);
  settingsQueues.set(browserApi, next.catch(() => {}));
  return next;
}

async function readSettingsState(browserApi) {
  const syncArea = browserApi.storage?.sync;
  const localArea = browserApi.storage.local;
  const localData = await localArea.get([...SYNC_SETTINGS_KEYS, ...PENDING_KEYS, SYNC_SNAPSHOT_KEY]);
  const pending = pendingSettings(localData);
  const snapshot = localData[SYNC_SNAPSHOT_KEY];
  let synced = null;

  if (syncArea) {
    try {
      const existingSync = await syncArea.get(SYNC_SETTINGS_KEYS);
      if (SYNC_SETTINGS_KEYS.some((key) => Object.hasOwn(existingSync, key))) {
        synced = normalizeSettings(existingSync);
      } else {
        // Migrate old local settings before any partial sync write can take place.
        const migrated = normalizeSettings({ ...localData, ...pending });
        await syncArea.set(migrated);
        synced = migrated;
      }
    } catch {
      // Use the last successful sync snapshot while sync is unavailable.
    }
  }

  return { localArea, localData, syncArea, synced, snapshot, pending };
}

async function cacheSyncSnapshot(localArea, snapshot, previous) {
  if (SYNC_SETTINGS_KEYS.some((key) => snapshot[key] !== previous?.[key])) {
    try {
      await localArea.set({ [SYNC_SNAPSHOT_KEY]: snapshot });
    } catch (error) {
      console.warn("Hoverbar could not cache synced settings", error);
    }
  }
}

export function loadSyncedSettings(browserApi) {
  return queueSettingsOperation(browserApi, async () => {
    const { localArea, localData, synced, snapshot, pending } = await readSettingsState(browserApi);
    if (synced) {
      await cacheSyncSnapshot(localArea, synced, snapshot);
    }
    const base = synced ?? { ...localData, ...snapshot };
    return normalizeSettings({ ...base, ...pending });
  });
}

export function saveSyncedSettings(browserApi, partial) {
  return queueSettingsOperation(browserApi, () => writeSettings(browserApi, partial));
}

async function writeSettings(browserApi, partial) {
  const normalized = normalizeSettings(partial);
  const updates = Object.fromEntries(
    Object.keys(partial).filter((key) => Object.hasOwn(normalized, key)).map((key) => [key, normalized[key]])
  );
  if (!Object.keys(updates).length) {
    return;
  }

  const { localArea, syncArea, synced, snapshot, pending } = await readSettingsState(browserApi);
  if (!synced) {
    await storePendingSettings(localArea, updates);
    return;
  }

  const toSync = { ...pending, ...updates };
  const retryingPending = Object.keys(pending).length > 0;
  if (retryingPending) {
    // Keep the retry current if the worker stops before it can clear the pending keys.
    await storePendingSettings(localArea, updates);
  }

  try {
    await syncArea.set(toSync);
  } catch {
    // Keep local changes visible and retry them on the next settings save.
    await cacheSyncSnapshot(localArea, synced, snapshot);
    if (!retryingPending) {
      await storePendingSettings(localArea, updates);
    }
    return;
  }

  await cacheSyncSnapshot(localArea, { ...synced, ...toSync }, snapshot);
  if (retryingPending) {
    await localArea.remove(Object.keys(toSync).map((key) => PENDING_PREFIX + key));
  }
}

function storePendingSettings(localArea, updates) {
  return localArea.set(Object.fromEntries(
    Object.entries(updates).map(([key, value]) => [PENDING_PREFIX + key, value])
  ));
}
