export function firstColor(...values) {
  return values.find((value) => typeof value === "string" && value.trim()) || null;
}

export function normalizeHexColor(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    return trimmed;
  }
  if (/^[0-9a-f]{6}$/i.test(trimmed)) {
    return `#${trimmed}`;
  }
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return "";
}

export function parseColor(color) {
  if (typeof color !== "string") {
    return null;
  }

  const hex = color.trim();
  if (hex.startsWith("#")) {
    const raw = hex.slice(1);
    if (raw.length === 3) {
      return {
        r: parseInt(raw[0] + raw[0], 16),
        g: parseInt(raw[1] + raw[1], 16),
        b: parseInt(raw[2] + raw[2], 16)
      };
    }

    if (raw.length >= 6) {
      return {
        r: parseInt(raw.slice(0, 2), 16),
        g: parseInt(raw.slice(2, 4), 16),
        b: parseInt(raw.slice(4, 6), 16)
      };
    }
  }

  const rgbMatch = color.match(/rgba?\(([^)]+)\)/i);
  if (!rgbMatch) {
    return null;
  }

  const parts = rgbMatch[1].split(",").map((part) => parseFloat(part.trim()));
  if (parts.length < 3 || parts.some((part, index) => index < 3 && Number.isNaN(part))) {
    return null;
  }

  return { r: parts[0], g: parts[1], b: parts[2] };
}

export function isDark(color) {
  const rgb = parseColor(color);
  if (!rgb) {
    return false;
  }

  const luminance = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
  return luminance < 0.5;
}

export function withAlpha(color, alpha) {
  const rgb = parseColor(color);
  if (!rgb) {
    return `rgba(31, 35, 40, ${alpha})`;
  }

  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
}

export function buildThemeFromBrowserTheme(theme) {
  const colors = theme?.colors ?? {};
  const background = firstColor(colors.toolbar, colors.frame, colors.popup);
  const foreground = firstColor(colors.toolbar_text, colors.tab_text, colors.popup_text);
  const border = firstColor(
    colors.toolbar_field_border,
    colors.popup_border,
    foreground ? withAlpha(foreground, 0.18) : null
  );
  const shadow = background
    ? (isDark(background) ? "rgba(0, 0, 0, 0.45)" : "rgba(15, 23, 42, 0.18)")
    : null;
  const mode =
    theme?.properties?.color_scheme ||
    theme?.properties?.content_color_scheme ||
    (background ? (isDark(background) ? "dark" : "light") : null);

  return {
    background,
    foreground,
    border,
    shadow,
    mode
  };
}

export function resolveEffectiveTheme(browserTheme, settings) {
  const mode = settings?.themeMode || "auto";

  if (mode === "light") {
    return {
      background: "#f8f9fb",
      foreground: "#17152a",
      border: "rgba(23, 21, 42, 0.14)",
      shadow: "rgba(15, 23, 42, 0.18)",
      mode: "light"
    };
  }

  if (mode === "dark") {
    return {
      background: "#1c1d26",
      foreground: "#f1f2f8",
      border: "rgba(241, 242, 248, 0.16)",
      shadow: "rgba(0, 0, 0, 0.45)",
      mode: "dark"
    };
  }

  if (mode === "custom") {
    const background = normalizeHexColor(settings?.customBgColor) || "#1e1e2e";
    const foreground = normalizeHexColor(settings?.customFgColor) || (isDark(background) ? "#f5f5f7" : "#17152a");
    const dark = isDark(background);
    return {
      background,
      foreground,
      border: withAlpha(foreground, 0.18),
      shadow: dark ? "rgba(0, 0, 0, 0.45)" : "rgba(15, 23, 42, 0.18)",
      mode: dark ? "dark" : "light"
    };
  }

  return browserTheme || {
    background: null,
    foreground: null,
    border: null,
    shadow: null,
    mode: null
  };
}
