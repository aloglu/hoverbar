import { browser } from "../shared/browser.js";
import { firstColor, getBrowserColorScheme, isDark, normalizeHexColor } from "../shared/color.js";
import { hasSettingsChange } from "../shared/settings.js";

if (!document.documentElement.dataset.view) {
  document.documentElement.dataset.view = "popup";
}

let saveTimer = null;
let pendingChanges = {};
let browserTheme = null;
const darkPreference = window.matchMedia("(prefers-color-scheme: dark)");

function loadSettings() {
  return browser.runtime.sendMessage({ type: "hoverbar:get-settings" });
}

function scheduleSave(changes) {
  Object.assign(pendingChanges, changes);
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flushSave, 150);
}

function flushSave(changes = {}) {
  window.clearTimeout(saveTimer);
  saveTimer = null;
  const updates = { ...pendingChanges, ...changes };
  pendingChanges = {};
  browser.runtime.sendMessage({ type: "hoverbar:save-settings", payload: updates }).catch((error) => {
    console.warn("Hoverbar options save failed", error);
  });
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
  settingsThemeMode: document.getElementById("settings-theme"),
  themeMode: document.getElementById("theme-mode"),
  customBgRow: document.getElementById("custom-bg-row"),
  customFgRow: document.getElementById("custom-fg-row"),
  customBgSwatch: document.getElementById("custom-bg-swatch"),
  customBgText: document.getElementById("custom-bg-text"),
  customBgClear: document.getElementById("custom-bg-clear"),
  customFgSwatch: document.getElementById("custom-fg-swatch"),
  customFgText: document.getElementById("custom-fg-text"),
  customFgClear: document.getElementById("custom-fg-clear"),
  barOpacity: document.getElementById("bar-opacity"),
  barOpacityValue: document.getElementById("bar-opacity-value"),
  barBlur: document.getElementById("bar-blur"),
  barBlurValue: document.getElementById("bar-blur-value")
};

darkPreference.addEventListener("change", applyTheme);
browser.theme?.onUpdated?.addListener(loadBrowserTheme);

browser.storage.onChanged.addListener((changes, areaName) => {
  if ((areaName !== "sync" && areaName !== "local") || !hasSettingsChange(changes)) {
    return;
  }

  loadSettings()
    .then((settings) => {
      applySettingsToControls({ ...settings, ...pendingChanges });
    })
    .catch((error) => {
      console.warn("Hoverbar options sync update failed", error);
    });
});

window.addEventListener("pagehide", () => {
  if (saveTimer !== null) {
    flushSave();
  }
});

for (const key of [
  "showNames",
  "showFolderNames",
  "showNewtabBar",
  "folderIconMode",
  "iconSizePreset",
  "resizeFolderMenuIcons",
  "bookmarkOpenBehavior",
  "folderOpenMode",
  "barPosition",
  "spacingPreset",
  "hoverDelayMs",
  "triggerSizePx"
]) {
  const control = controls[key];
  control.addEventListener("change", () => {
    flushSave({ [key]: control.type === "checkbox" ? control.checked : control.value });
  });
}

controls.settingsThemeMode.addEventListener("change", () => {
  applyTheme();
  flushSave({ settingsThemeMode: controls.settingsThemeMode.value });
});

controls.themeMode.addEventListener("change", () => {
  updateCustomColorVisibility();
  flushSave({ themeMode: controls.themeMode.value });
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

function applyColorControl(input, swatch, reset, color) {
  const editing = document.activeElement === input && input.value !== input.defaultValue;
  input.defaultValue = color.toUpperCase();
  if (!editing) {
    input.value = color.toUpperCase();
  }
  setSwatchColor(swatch, color);
  reset.hidden = !color;
}

function bindColorControl(key, input, swatch, reset) {
  function saveColor(color) {
    input.defaultValue = color.toUpperCase();
    input.value = input.defaultValue;
    applyColorControl(input, swatch, reset, color);
    flushSave({ [key]: color });
  }

  input.addEventListener("input", () => {
    if (!input.value.trim() || isFullHexInput(input.value)) {
      saveColor(normalizeHexColor(input.value));
    }
  });

  input.addEventListener("change", () => {
    saveColor(normalizeHexColor(input.value));
  });

  reset.addEventListener("click", () => {
    saveColor("");
    input.focus();
  });
}

bindColorControl("folderColor", controls.folderColorText, controls.folderColorSwatch, controls.folderColorClear);
bindColorControl("customBgColor", controls.customBgText, controls.customBgSwatch, controls.customBgClear);
bindColorControl("customFgColor", controls.customFgText, controls.customFgSwatch, controls.customFgClear);

// Opacity & Blur sliders
controls.barOpacity.addEventListener("input", () => {
  controls.barOpacityValue.textContent = `${controls.barOpacity.value}%`;
  scheduleSave({ barOpacity: Number(controls.barOpacity.value) });
});

controls.barOpacity.addEventListener("change", () => {
  flushSave({ barOpacity: Number(controls.barOpacity.value) });
});

controls.barBlur.addEventListener("input", () => {
  controls.barBlurValue.textContent = `${controls.barBlur.value}px`;
  scheduleSave({ barBlur: Number(controls.barBlur.value) });
});

controls.barBlur.addEventListener("change", () => {
  flushSave({ barBlur: Number(controls.barBlur.value) });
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

  applyColorControl(controls.folderColorText, controls.folderColorSwatch, controls.folderColorClear, settings.folderColor);

  controls.folderIconMode.value = settings.folderIconMode;
  controls.iconSizePreset.value = settings.iconSizePreset;
  controls.resizeFolderMenuIcons.checked = settings.resizeFolderMenuIcons;
  controls.bookmarkOpenBehavior.value = settings.bookmarkOpenBehavior;
  controls.folderOpenMode.value = settings.folderOpenMode;
  controls.barPosition.value = settings.barPosition;
  controls.spacingPreset.value = settings.spacingPreset;
  controls.hoverDelayMs.value = String(settings.hoverDelayMs);
  controls.triggerSizePx.value = String(settings.triggerSizePx);

  controls.settingsThemeMode.value = settings.settingsThemeMode;
  controls.themeMode.value = settings.themeMode;
  applyColorControl(controls.customBgText, controls.customBgSwatch, controls.customBgClear, settings.customBgColor);
  applyColorControl(controls.customFgText, controls.customFgSwatch, controls.customFgClear, settings.customFgColor);
  updateCustomColorVisibility();
  applyTheme();

  controls.barOpacity.value = String(settings.barOpacity);
  controls.barOpacityValue.textContent = `${settings.barOpacity}%`;
  controls.barBlur.value = String(settings.barBlur);
  controls.barBlurValue.textContent = `${settings.barBlur}px`;
}

async function init() {
  applyTheme();
  const [settings] = await Promise.all([
    loadSettings(),
    loadBrowserTheme()
  ]);

  applySettingsToControls(settings);

  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      document.documentElement.dataset.ready = "true";
    });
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

async function loadBrowserTheme() {
  try {
    browserTheme = await browser.theme?.getCurrent();
  } catch (error) {
    console.warn("Hoverbar options theme load failed", error);
    browserTheme = null;
  }
  applyTheme();
}

function applyTheme() {
  const root = document.documentElement;
  const mode = controls.settingsThemeMode.value;
  const forcedScheme = mode === "light" || mode === "dark" ? mode : null;
  const theme = forcedScheme ? null : browserTheme;
  const colors = theme?.colors ?? {};
  const background = firstColor(colors.popup, colors.toolbar, colors.frame);
  const foreground = firstColor(colors.popup_text, colors.toolbar_text, colors.tab_text);
  const scheme = forcedScheme || getBrowserColorScheme(theme, background) ||
    (darkPreference.matches ? "dark" : "light");
  root.dataset.colorScheme = scheme;
  root.style.colorScheme = scheme;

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

init().catch((error) => {
  console.error("Hoverbar options failed to load", error);
});
