# <img src="src/icons/hoverbar.svg" alt="" width="22" height="22"> Hoverbar

Hoverbar is a browser extension for **Firefox** and **Chrome** (Chromium-based browsers) that mirrors your Bookmarks Toolbar as a hover-revealed overlay on web pages.

I used to handle this with a custom [`userChrome.css`](https://github.com/aloglu/dotfiles/blob/main/.chezmoitemplates/firefox/userChrome.css), but I created this extension because it cannot create an auto-hiding bookmarks bar that overlays the page instead of pushing it up or down, which was annoying.

## Install

Download the latest release from [GitHub Releases](https://github.com/aloglu/hoverbar/releases/latest):

- **Firefox:** [hoverbar.xpi](https://github.com/aloglu/hoverbar/releases/latest/download/hoverbar.xpi)
- **Chrome (Chromium-based):** [hoverbar.crx](https://github.com/aloglu/hoverbar/releases/latest/download/hoverbar.crx) — download the file, open `chrome://extensions`, enable **Developer mode**, and drag `hoverbar.crx` onto the page.

> [!WARNING]
> `hoverbar.crx` is self-signed. Standard Google Chrome blocks self-signed `.crx` files outside the Chrome Web Store unless enabled via enterprise policy. On standard Chrome, use **Load unpacked** with `dist/chrome/` in Developer mode instead.

## Features

- Shows your Bookmarks Toolbar as a hover-revealed overlay on regular web pages.
- Includes a custom New Tab page (and Firefox Home page) with the same bookmark bar.
- Configurable bar position (top, bottom, left, right), hover reveal delay, edge trigger thickness, icon size, spacing, and label visibility.
- Supports bookmark folders, creating bookmarks/folders directly from the bar, inline editing, drag-and-drop reordering, Firefox dividers, and custom opening behavior.
- Appearance controls: follow browser/system theme or pick Light, Dark, or Custom colors, plus bar opacity and backdrop blur.
- Syncs settings across devices via `storage.sync` (with local favicon caching on Firefox and native `_favicon` icons on Chrome).

## Development

Install dependencies (Node 20+):

```bash
npm install
# or: yarn install
```

Build both targets:

```bash
npm run build
```

This outputs unpacked extensions to:
- `dist/firefox/` — load via `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → select `dist/firefox/manifest.json`.
- `dist/chrome/` — load via `chrome://extensions` (Developer mode) → **Load unpacked** → select `dist/chrome/`.

Watch mode while developing:

```bash
npm run dev:firefox
npm run dev:chrome
```

Package release archives (`dist/hoverbar-firefox.xpi` and `dist/hoverbar-chrome.zip`):

```bash
npm run package
```

Run unit tests:

```bash
npm test
```

## License

Released under the [MIT License](https://github.com/aloglu/hoverbar/blob/main/LICENSE).
