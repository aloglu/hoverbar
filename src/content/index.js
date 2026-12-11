import { browser } from "../shared/browser.js";
import { createHoverbarUI } from "../ui/bar.js";

const HOVERBAR_PAGE_TYPES = new Set(["text/html", "application/xhtml+xml"]);

if (
  window.top === window &&
  document.documentElement instanceof HTMLElement &&
  HOVERBAR_PAGE_TYPES.has(document.contentType)
) {
  initHoverbar().catch((error) => {
    console.warn("Hoverbar failed to initialize", error);
  });
}

async function initHoverbar() {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });

  const stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = browser.runtime.getURL("overlay.css");

  const shell = document.createElement("div");
  shell.className = "hoverbar-shell";
  // Keep the first render from animating from the unstyled, visible state.
  shell.style.setProperty("display", "none", "important");
  let stylesheetReady = false;
  stylesheet.addEventListener("load", () => {
    stylesheetReady = true;
    shell.style.removeProperty("display");
  }, { once: true });

  const panel = document.createElement("div");
  panel.className = "hoverbar-panel";

  const scrollContainer = document.createElement("div");
  scrollContainer.className = "hoverbar-scroll";

  const itemsContainer = document.createElement("div");
  itemsContainer.className = "hoverbar-items";
  itemsContainer.setAttribute("role", "toolbar");
  itemsContainer.setAttribute("aria-label", "Hoverbar bookmarks");

  const popupLayer = document.createElement("div");
  popupLayer.className = "hoverbar-popups";

  const contextMenu = document.createElement("div");
  contextMenu.className = "hoverbar-context-menu";
  contextMenu.hidden = true;

  scrollContainer.append(itemsContainer);
  panel.append(scrollContainer);
  shell.append(panel, popupLayer, contextMenu);
  root.append(stylesheet, shell);

  const applyHost = () => {
    if (!document.documentElement.contains(host)) {
      document.documentElement.append(host);
    }
  };

  applyHost();

  const hostObserver = new MutationObserver(() => {
    applyHost();
  });

  const observeHost = () => {
    hostObserver.observe(document.documentElement, { childList: true });
  };
  observeHost();

  if (document.readyState === "loading") {
    document.addEventListener("readystatechange", applyHost, { passive: true });
  }

  const alwaysVisible = window.location.href === "about:blank";
  let hoverVisible = alwaysVisible;
  let hoverSuppressed = false;
  let chromeHoverHold = false;
  let hoverHideTimer = null;
  let hoverShowTimer = null;

  shell.classList.toggle("always-visible", alwaysVisible);
  shell.classList.toggle("grace-open", hoverVisible);

  const ui = createHoverbarUI({
    mode: "overlay",
    root,
    host,
    shell,
    scrollContainer,
    itemsContainer,
    popupLayer,
    contextMenu,
    alwaysVisible,
    onBookmarkActivated: suppressHoverUntilEdgeReentry,
    onKeepAlive: () => {
      if (hoverVisible || currentHoverDelay() === 0) {
        setHoverVisible(true);
      }
    }
  });

  function currentHoverDelay() {
    return ui.getSettings()?.hoverDelayMs ?? 0;
  }

  function clearHoverShowTimer() {
    window.clearTimeout(hoverShowTimer);
    hoverShowTimer = null;
  }

  function setHoverVisible(nextVisible) {
    if (alwaysVisible) {
      hoverVisible = true;
      shell.classList.add("grace-open");
      return;
    }

    window.clearTimeout(hoverHideTimer);
    hoverHideTimer = null;
    if (!nextVisible) {
      clearHoverShowTimer();
    }

    if (hoverSuppressed && nextVisible) {
      return;
    }

    if (hoverVisible === nextVisible) {
      return;
    }

    hoverVisible = nextVisible;
    shell.classList.toggle("grace-open", hoverVisible);
  }

  function requestHoverOpen() {
    if (alwaysVisible || hoverVisible) {
      setHoverVisible(true);
      return;
    }

    const delay = currentHoverDelay();
    if (delay <= 0) {
      setHoverVisible(true);
      return;
    }

    if (hoverShowTimer) {
      return;
    }

    hoverShowTimer = window.setTimeout(() => {
      hoverShowTimer = null;
      setHoverVisible(true);
    }, delay);
  }

  function scheduleHoverHide() {
    if (alwaysVisible || ui.isDragging()) {
      return;
    }

    chromeHoverHold = false;
    clearHoverShowTimer();
    window.clearTimeout(hoverHideTimer);
    hoverHideTimer = window.setTimeout(() => {
      hoverVisible = false;
      shell.classList.remove("grace-open");
    }, 360);
  }

  function holdHoverForBrowserChrome() {
    if (alwaysVisible) {
      return;
    }

    chromeHoverHold = true;
    ui.cancelClose();
    window.clearTimeout(hoverHideTimer);
    setHoverVisible(true);
  }

  function didLeaveTowardBrowserChrome(event) {
    return ui.getBarPosition() === "top" && !event.relatedTarget && pointerIsAtTriggerEdge(event);
  }

  function suppressHoverUntilEdgeReentry() {
    if (alwaysVisible) {
      return;
    }

    chromeHoverHold = false;
    hoverSuppressed = true;
    clearHoverShowTimer();
    ui.closeMenus();
    setHoverVisible(false);
    shell.classList.add("suppress-open");
  }

  function clearHoverSuppression() {
    if (!hoverSuppressed) {
      return;
    }

    hoverSuppressed = false;
    shell.classList.remove("suppress-open");
  }

  function pointerIsAtTriggerEdge(event) {
    const edge = ui.getTriggerSize();
    const position = ui.getBarPosition();
    if (position === "bottom") {
      return event.clientY >= document.documentElement.clientHeight - edge;
    }
    if (position === "left") {
      return event.clientX <= edge;
    }
    if (position === "right") {
      return event.clientX >= document.documentElement.clientWidth - edge;
    }
    return event.clientY <= edge;
  }

  function resetTransientState(preserveDraft = false) {
    if (alwaysVisible) {
      return;
    }

    clearHoverShowTimer();
    window.clearTimeout(hoverHideTimer);
    hoverHideTimer = null;
    hoverVisible = false;
    hoverSuppressed = false;
    chromeHoverHold = false;
    shell.classList.remove("grace-open", "suppress-open");
    ui.resetTransient({ preserveDraft });
  }

  function applyState(nextState) {
    const settings = ui.getSettings();
    if (
      settings?.hoverDelayMs !== nextState.settings.hoverDelayMs ||
      settings?.triggerSizePx !== nextState.settings.triggerSizePx ||
      settings?.barPosition !== nextState.settings.barPosition
    ) {
      clearHoverShowTimer();
    }
    ui.setState(nextState);
  }

  function syncFullscreenState() {
    const inFullscreen = Boolean(document.fullscreenElement);
    host.hidden = inFullscreen;
    if (inFullscreen) {
      resetTransientState();
    }
  }

  document.addEventListener("fullscreenchange", syncFullscreenState);
  syncFullscreenState();

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      resetTransientState(true);
    }
  });

  window.addEventListener("blur", () => resetTransientState(true));
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) {
      hostObserver.disconnect();
      ui.destroy();
    }
    resetTransientState();
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      applyHost();
      observeHost();
      syncFullscreenState();
      browser.runtime
        .sendMessage({ type: "hoverbar:get-state" })
        .then(applyState)
        .catch(() => {});
    }
  });

  shell.addEventListener("pointerleave", (event) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget && root.contains(nextTarget)) {
      return;
    }

    clearHoverShowTimer();
    if (hoverVisible && didLeaveTowardBrowserChrome(event)) {
      holdHoverForBrowserChrome();
      return;
    }

    ui.scheduleClose();
    scheduleHoverHide();
  });

  shell.addEventListener("pointerenter", (event) => {
    if (hoverSuppressed && !pointerIsAtTriggerEdge(event)) {
      return;
    }

    clearHoverSuppression();
    chromeHoverHold = false;
    ui.cancelClose();
    requestHoverOpen();
  });

  popupLayer.addEventListener("pointerenter", () => {
    ui.cancelClose();
    setHoverVisible(true);
  });

  popupLayer.addEventListener("pointerleave", (event) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget && root.contains(nextTarget)) {
      return;
    }

    if (didLeaveTowardBrowserChrome(event)) {
      holdHoverForBrowserChrome();
      return;
    }

    ui.scheduleClose();
    scheduleHoverHide();
  });

  // Watch the edge without putting a hit target over the page.
  const passiveCapture = { capture: true, passive: true };
  document.addEventListener("keydown", (event) => {
    if (event.key === "Tab") {
      clearHoverSuppression();
    }
  }, passiveCapture);
  document.addEventListener("pointerdown", clearHoverShowTimer, passiveCapture);
  document.addEventListener("pointercancel", clearHoverShowTimer, passiveCapture);
  document.addEventListener("pointerout", (event) => {
    const nextTarget = event.relatedTarget;
    if (!nextTarget || nextTarget instanceof HTMLIFrameElement || nextTarget instanceof HTMLFrameElement) {
      clearHoverShowTimer();
    }
  }, passiveCapture);

  document.addEventListener(
    "pointermove",
    (event) => {
      if (alwaysVisible || host.hidden || !stylesheetReady || !ui.getSettings() || event.pointerType === "touch") {
        return;
      }

      const atEdge = pointerIsAtTriggerEdge(event);
      if (!hoverVisible || hoverSuppressed) {
        if (atEdge && event.buttons === 0) {
          clearHoverSuppression();
          requestHoverOpen();
        } else {
          clearHoverShowTimer();
        }
      }

      if (hoverSuppressed) {
        return;
      }

      if (chromeHoverHold) {
        if (atEdge || ui.isPointInside(event.clientX, event.clientY)) {
          ui.cancelClose();
          setHoverVisible(true);
          return;
        }

        chromeHoverHold = false;
      }

      if (!ui.hasOpenMenus()) {
        if (hoverVisible && atEdge) {
          setHoverVisible(true);
        } else if (hoverVisible && !hoverHideTimer && !event.composedPath().includes(host)) {
          // A stationary pointer can trigger the reveal before it enters the sliding panel.
          scheduleHoverHide();
        }
        return;
      }

      if (ui.isPointInside(event.clientX, event.clientY)) {
        ui.cancelClose();
        setHoverVisible(true);
        return;
      }

      ui.scheduleClose();
      scheduleHoverHide();
    },
    passiveCapture
  );

  browser.runtime.onMessage.addListener((message) => {
    if (message?.type === "hoverbar:zoom") {
      ui.setZoom(message.payload?.zoom);
      return;
    }

    if (message?.type !== "hoverbar:update") {
      return;
    }

    applyState(message.payload);
  });

  const initialState = await browser.runtime.sendMessage({ type: "hoverbar:get-state" });
  applyState(initialState);
}
