import { browser } from "../shared/browser.js";
import { createHoverbarUI } from "../ui/bar.js";

init().catch((error) => {
  console.error("Hoverbar new tab failed", error);
});

async function init() {
  const shell = document.querySelector(".hoverbar-shell");
  const scrollContainer = document.querySelector(".hoverbar-scroll");
  const itemsContainer = document.querySelector(".hoverbar-items");
  const popupLayer = document.querySelector(".hoverbar-popups");
  const contextMenu = document.querySelector(".hoverbar-context-menu");

  const ui = createHoverbarUI({
    mode: "newtab",
    root: document,
    host: document.documentElement,
    shell,
    scrollContainer,
    itemsContainer,
    popupLayer,
    contextMenu
  });

  shell.addEventListener("pointerleave", () => {
    ui.scheduleClose();
  });

  popupLayer.addEventListener("pointerenter", () => {
    ui.cancelClose();
  });

  popupLayer.addEventListener("pointerleave", () => {
    ui.scheduleClose();
  });

  document.addEventListener(
    "pointermove",
    (event) => {
      if (!ui.hasOpenMenus()) {
        return;
      }

      if (ui.isPointInside(event.clientX, event.clientY)) {
        ui.cancelClose();
        return;
      }

      ui.scheduleClose();
    },
    true
  );

  window.addEventListener("pagehide", () => {
    ui.destroy();
  });

  browser.runtime.onMessage.addListener((message) => {
    if (message?.type === "hoverbar:zoom") {
      ui.setZoom(message.payload?.zoom);
      return;
    }

    if (message?.type !== "hoverbar:update") {
      return;
    }

    ui.setState(message.payload);
  });

  const initialState = await browser.runtime.sendMessage({ type: "hoverbar:get-state" });
  ui.setState(initialState);
}
