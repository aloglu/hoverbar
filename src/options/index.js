import { browser } from "../shared/browser.js";
import { firstColor, isDark, normalizeHexColor } from "../shared/color.js";
import {
  hasSettingsChange,
  loadSyncedSettings,
  saveSyncedSettings,
  SYNC_SETTINGS_DEFAULTS
} from "../shared/settings.js";

if (!document.documentElement.dataset.view) {
  document.documentElement.dataset.view = "popup";
}

let saveTimer = null;
let pendingSave = false;

function scheduleSave() {
  pendingSave = true;
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    pendingSave = false;
    save();
  }, 150);
}

function flushSave() {
  window.clearTimeout(saveTimer);
  saveTimer = null;
  pendingSave = false;
  save();
}

const controls = {
  showNames: document.getElementById("show-names"),
  showFolderNames: document.getElementById("show-folder-names"),
  showNewtabBar: document.getElementById("show-newtab-bar"),
  folderColorSwatch: document.getElementById("folder-color-swatch"),
  folderColorText: document.getElementById("folder-color-text"),
  folderColorClear: document.getElementById("folder-color-clear"),
  folderIconMode: document.getElementById("folder-icon-mode"),
  iconSizePreset: document.getElementById("icon-size-preset"),
  resizeFolderMenuIcons: document.getElementById("resize-folder-menu-icons"),
  bookmarkOpenBehavior: document.getElementById("bookmark-open-behavior"),
  folderOpenMode: document.getElementById("folder-open-mode"),
  barPosition: document.getElementById("bar-position"),
  spacingPreset: document.getElementById("spacing-preset"),
  hoverDelayMs: document.getElementById("hover-delay-ms"),
  triggerSizePx: document.getElementById("trigger-size-px"),
  themeMode: document.getElementById("theme-mode"),
  customBgRow: document.getElementById("custom-bg-row"),
  customFgRow: document.getElementById("custom-fg-row"),
  customBgSwatch: document.getElementById("custom-bg-swatch"),
  customBgText: document.getElementById("custom-bg-text"),
  customFgSwatch: document.getElementById("custom-fg-swatch"),
  customFgText: document.getElementById("custom-fg-text"),
  barOpacity: document.getElementById("bar-opacity"),
  barOpacityValue: document.getElementById("bar-opacity-value"),
  barBlur: document.getElementById("bar-blur"),
  barBlurValue: document.getElementById("bar-blur-value")
};

init().catch((error) => {
  console.error("Hoverbar options failed to load", error);
});

if (browser.theme?.onUpdated) {
  browser.theme.onUpdated.addListener(() => {
    applyTheme().catch((error) => {
      console.warn("Hoverbar options theme update failed", error);
    });
  });
}

browser.storage.onChanged.addListener((changes, areaName) => {
  if ((areaName !== "sync" && areaName !== "local") || !hasSettingsChange(changes)) {
    return;
  }

  loadSyncedSettings(browser)
    .then((settings) => {
      applySettingsToControls(settings);
    })
    .catch((error) => {
      console.warn("Hoverbar options sync update failed", error);
    });
});

window.addEventListener("pagehide", () => {
  if (pendingSave) {
    flushSave();
  }
});

for (const el of [
  controls.showNames,
  controls.showFolderNames,
  controls.showNewtabBar,
  controls.folderIconMode,
  controls.iconSizePreset,
  controls.resizeFolderMenuIcons,
  controls.bookmarkOpenBehavior,
  controls.folderOpenMode,
  controls.barPosition,
  controls.spacingPreset,
  controls.hoverDelayMs,
  controls.triggerSizePx
]) {
  el.addEventListener("change", () => {
    save();
  });
}

controls.themeMode.addEventListener("change", () => {
  updateCustomColorVisibility();
  save();
});

function setSwatchColor(swatch, color) {
  if (color) {
    swatch.classList.remove("is-auto");
    swatch.style.setProperty("--swatch-color", color);
  } else {
    swatch.classList.add("is-auto");
    swatch.style.removeProperty("--swatch-color");
  }
}

function isFullHexInput(value) {
  return /^#?[0-9a-f]{6}$/i.test(value.trim());
}

// Folder hex input + clear
controls.folderColorText.addEventListener("input", () => {
  if (!controls.folderColorText.value.trim()) {
    setSwatchColor(controls.folderColorSwatch, "");
    controls.folderColorClear.hidden = true;
    flushSave();
    return;
  }

  if (!isFullHexInput(controls.folderColorText.value)) {
    return;
  }

  const normalized = normalizeHexColor(controls.folderColorText.value);
  controls.folderColorText.value = normalized.toUpperCase();
  setSwatchColor(controls.folderColorSwatch, normalized);
  controls.folderColorClear.hidden = false;
  flushSave();
});

controls.folderColorText.addEventListener("change", () => {
  const normalized = normalizeHexColor(controls.folderColorText.value);
  controls.folderColorText.value = normalized ? normalized.toUpperCase() : "";
  setSwatchColor(controls.folderColorSwatch, normalized);
  controls.folderColorClear.hidden = !normalized;
  flushSave();
});

controls.folderColorClear.addEventListener("click", () => {
  controls.folderColorText.value = "";
  setSwatchColor(controls.folderColorSwatch, "");
  controls.folderColorClear.hidden = true;
  flushSave();
});

// Custom background hex input
controls.customBgText.addEventListener("input", () => {
  if (!isFullHexInput(controls.customBgText.value)) {
    return;
  }
  const normalized = normalizeHexColor(controls.customBgText.value);
  controls.customBgText.value = normalized.toUpperCase();
  setSwatchColor(controls.customBgSwatch, normalized);
  flushSave();
});

controls.customBgText.addEventListener("change", () => {
  const normalized = normalizeHexColor(controls.customBgText.value) || SYNC_SETTINGS_DEFAULTS.customBgColor;
  controls.customBgText.value = normalized.toUpperCase();
  setSwatchColor(controls.customBgSwatch, normalized);
  flushSave();
});

// Custom text hex input
controls.customFgText.addEventListener("input", () => {
  if (!isFullHexInput(controls.customFgText.value)) {
    return;
  }
  const normalized = normalizeHexColor(controls.customFgText.value);
  controls.customFgText.value = normalized.toUpperCase();
  setSwatchColor(controls.customFgSwatch, normalized);
  flushSave();
});

controls.customFgText.addEventListener("change", () => {
  const normalized = normalizeHexColor(controls.customFgText.value) || SYNC_SETTINGS_DEFAULTS.customFgColor;
  controls.customFgText.value = normalized.toUpperCase();
  setSwatchColor(controls.customFgSwatch, normalized);
  flushSave();
});

// Opacity & Blur sliders
controls.barOpacity.addEventListener("input", () => {
  controls.barOpacityValue.textContent = `${controls.barOpacity.value}%`;
  scheduleSave();
});

controls.barOpacity.addEventListener("change", () => {
  flushSave();
});

controls.barBlur.addEventListener("input", () => {
  controls.barBlurValue.textContent = `${controls.barBlur.value}px`;
  scheduleSave();
});

controls.barBlur.addEventListener("change", () => {
  flushSave();
});

function updateCustomColorVisibility() {
  const isCustom = controls.themeMode.value === "custom";
  controls.customBgRow.hidden = !isCustom;
  controls.customFgRow.hidden = !isCustom;
}

function applySettingsToControls(settings) {
  controls.showNames.checked = settings.showNames;
  controls.showFolderNames.checked = settings.showFolderNames;
  controls.showNewtabBar.checked = settings.showNewtabBar;

  if (document.activeElement !== controls.folderColorText) {
    controls.folderColorText.value = settings.folderColor ? settings.folderColor.toUpperCase() : "";
  }
  setSwatchColor(controls.folderColorSwatch, settings.folderColor);
  controls.folderColorClear.hidden = !settings.folderColor;

  controls.folderIconMode.value = settings.folderIconMode;
  controls.iconSizePreset.value = settings.iconSizePreset;
  controls.resizeFolderMenuIcons.checked = settings.resizeFolderMenuIcons;
  controls.bookmarkOpenBehavior.value = settings.bookmarkOpenBehavior;
  controls.folderOpenMode.value = settings.folderOpenMode;
  controls.barPosition.value = settings.barPosition;
  controls.spacingPreset.value = settings.spacingPreset;
  controls.hoverDelayMs.value = String(settings.hoverDelayMs);
  controls.triggerSizePx.value = String(settings.triggerSizePx);

  controls.themeMode.value = settings.themeMode;
  if (document.activeElement !== controls.customBgText) {
    controls.customBgText.value = settings.customBgColor.toUpperCase();
  }
  setSwatchColor(controls.customBgSwatch, settings.customBgColor);
  if (document.activeElement !== controls.customFgText) {
    controls.customFgText.value = settings.customFgColor.toUpperCase();
  }
  setSwatchColor(controls.customFgSwatch, settings.customFgColor);
  updateCustomColorVisibility();

  controls.barOpacity.value = String(settings.barOpacity);
  controls.barOpacityValue.textContent = `${settings.barOpacity}%`;
  controls.barBlur.value = String(settings.barBlur);
  controls.barBlurValue.textContent = `${settings.barBlur}px`;
}

async function init() {
  const [settings] = await Promise.all([
    loadSyncedSettings(browser),
    applyTheme()
  ]);

  applySettingsToControls(settings);

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      document.documentElement.dataset.ready = "true";
    });
  });
}

async function save() {
  await saveSyncedSettings(browser, {
    showNames: controls.showNames.checked,
    showFolderNames: controls.showFolderNames.checked,
    showNewtabBar: controls.showNewtabBar.checked,
    folderColor: normalizeHexColor(controls.folderColorText.value),
    folderIconMode: controls.folderIconMode.value,
    iconSizePreset: controls.iconSizePreset.value,
    resizeFolderMenuIcons: controls.resizeFolderMenuIcons.checked,
    bookmarkOpenBehavior: controls.bookmarkOpenBehavior.value,
    folderOpenMode: controls.folderOpenMode.value,
    barPosition: controls.barPosition.value,
    spacingPreset: controls.spacingPreset.value,
    hoverDelayMs: Number(controls.hoverDelayMs.value),
    triggerSizePx: Number(controls.triggerSizePx.value),
    themeMode: controls.themeMode.value,
    customBgColor: normalizeHexColor(controls.customBgText.value) || SYNC_SETTINGS_DEFAULTS.customBgColor,
    customFgColor: normalizeHexColor(controls.customFgText.value) || SYNC_SETTINGS_DEFAULTS.customFgColor,
    barOpacity: Number(controls.barOpacity.value),
    barBlur: Number(controls.barBlur.value)
  });
}

const THEME_CSS_VARS = [
  "--ui-bg",
  "--ui-surface",
  "--ui-fg",
  "--ui-muted",
  "--ui-border",
  "--ui-divider",
  "--ui-field-bg",
  "--ui-field-border",
  "--ui-accent",
  "--ui-accent-fg",
  "--ui-track",
  "--ui-thumb",
  "--ui-hover"
];

function clearThemeVars(root) {
  for (const prop of THEME_CSS_VARS) {
    root.style.removeProperty(prop);
  }
}

async function applyTheme() {
  if (!browser.theme?.getCurrent) {
    return;
  }

  let theme;
  try {
    theme = await browser.theme.getCurrent();
  } catch (error) {
    console.warn("Hoverbar options theme load failed", error);
    return;
  }

  const root = document.documentElement;
  const colors = theme?.colors ?? {};
  const background = firstColor(colors.popup, colors.toolbar, colors.frame);
  const foreground = firstColor(colors.popup_text, colors.toolbar_text, colors.tab_text);
  const mode =
    theme?.properties?.color_scheme ||
    theme?.properties?.content_color_scheme ||
    (background ? (isDark(background) ? "dark" : "light") : null);

  if (mode) {
    root.style.colorScheme = mode;
  } else {
    root.style.removeProperty("color-scheme");
  }

  if (!background || !foreground) {
    clearThemeVars(root);
    return;
  }

  const dark = isDark(background);
  const surface = firstColor(colors.toolbar, colors.frame) || background;
  const fieldBg = firstColor(colors.toolbar_field, colors.popup) || background;
  const border =
    firstColor(colors.popup_border, colors.toolbar_field_border) ||
    `color-mix(in srgb, ${foreground} ${dark ? 14 : 12}%, transparent)`;
  const accent =
    firstColor(colors.icons_attention, colors.toolbar_field_border_focus, colors.tab_line) ||
    (dark ? "#8ab4f8" : "#1a73e8");
  const accentFg = isDark(accent) ? "#ffffff" : "#17191c";

  root.style.setProperty("--ui-bg", background);
  root.style.setProperty(
    "--ui-surface",
    surface !== background
      ? surface
      : `color-mix(in srgb, ${foreground} ${dark ? 5 : 3}%, ${background})`
  );
  root.style.setProperty("--ui-fg", foreground);
  root.style.setProperty("--ui-muted", `color-mix(in srgb, ${foreground} 72%, transparent)`);
  root.style.setProperty("--ui-border", border);
  root.style.setProperty("--ui-divider", `color-mix(in srgb, ${foreground} ${dark ? 9 : 8}%, transparent)`);
  root.style.setProperty("--ui-field-bg", fieldBg);
  root.style.setProperty("--ui-field-border", `color-mix(in srgb, ${foreground} 22%, transparent)`);
  root.style.setProperty("--ui-accent", accent);
  root.style.setProperty("--ui-accent-fg", accentFg);
  root.style.setProperty("--ui-track", `color-mix(in srgb, ${foreground} 24%, transparent)`);
  root.style.setProperty("--ui-thumb", dark ? foreground : "#ffffff");
  root.style.setProperty("--ui-hover", `color-mix(in srgb, ${foreground} 6%, transparent)`);
}
