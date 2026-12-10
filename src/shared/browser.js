import browser from "webextension-polyfill";

export { browser };

export const IS_FIREFOX = (() => {
  try {
    return browser.runtime.getURL("").startsWith("moz-extension://");
  } catch {
    return false;
  }
})();

export const SUPPORTS_SEPARATORS = IS_FIREFOX;
export const SUPPORTS_CHROME_FAVICON = !IS_FIREFOX;

export function getChromeFaviconUrl(pageUrl, size = 32) {
  if (!SUPPORTS_CHROME_FAVICON || !pageUrl) {
    return null;
  }

  try {
    const url = new URL(browser.runtime.getURL("/_favicon/"));
    url.searchParams.set("pageUrl", pageUrl);
    url.searchParams.set("size", String(size));
    return url.toString();
  } catch {
    return null;
  }
}
