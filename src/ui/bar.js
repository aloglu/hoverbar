import { browser } from "../shared/browser.js";
import { iconSizeForPreset } from "../shared/settings.js";
import { createContextMenuController } from "./context-menu.js";
import { createDialogController } from "./dialogs.js";
import { createDragDropController } from "./drag-drop.js";
import {
  buildItemMap,
  buildPathChain,
  expandRect,
  findItemByPath,
  findPathById,
  isPlainPrimaryClick,
  normalizeWheelDelta,
  pointInRect
} from "./geometry.js";
import { buildIcon, buildLabel } from "./icons.js";

const POINTER_GRACE_PX = 10;

export function createHoverbarUI(options) {
  const {
    mode,
    root,
    host,
    shell,
    scrollContainer,
    itemsContainer,
    popupLayer,
    contextMenu,
    alwaysVisible = false,
    onBookmarkActivated = null,
    onMenuPathChange = null,
    onKeepAlive = null
  } = options;

  let state = null;
  let openMenuPath = [];
  let anchorMap = new Map();
  let itemMap = new Map();
  let closeTimer = null;
  let layoutScale = 1;
  let lastDevicePixelRatio = window.devicePixelRatio || 1;
  let zoomSyncFrame = null;
  const menuScrollTops = new Map();

  function setHostVar(name, value) {
    if (value) {
      host.style.setProperty(name, value);
    } else {
      host.style.removeProperty(name);
    }
  }

  function setShellVar(name, value) {
    if (value) {
      shell.style.setProperty(name, value);
    } else {
      shell.style.removeProperty(name);
    }
  }

  function setThemeVars(theme, settings) {
    setHostVar("--hoverbar-bg-base", theme?.background || null);
    setHostVar("--hoverbar-fg", theme?.foreground || null);
    setHostVar("--hoverbar-border", theme?.border || null);
    setHostVar("--hoverbar-shadow", theme?.shadow || null);

    if (settings) {
      setShellVar("--hoverbar-bg-opacity", `${settings.barOpacity ?? 78}%`);
      setShellVar("--hoverbar-blur", `${settings.barBlur ?? 18}px`);
      setShellVar("--hoverbar-folder-color", settings.folderColor || null);
      setShellVar("--hoverbar-icon-size", iconSizeForPreset(settings.iconSizePreset));
      setShellVar(
        "--hoverbar-menu-icon-size",
        settings.resizeFolderMenuIcons
          ? iconSizeForPreset(settings.iconSizePreset)
          : iconSizeForPreset("default")
      );
    }

    const colorScheme =
      theme?.mode ||
      (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    host.style.setProperty("color-scheme", colorScheme);
  }

  function setZoom(zoom) {
    const normalizedZoom = typeof zoom === "number" && zoom > 0 ? zoom : 1;
    layoutScale = 1 / normalizedZoom;
    shell.style.setProperty("--hoverbar-zoom-scale", String(layoutScale));
  }

  function syncZoomFromBrowser() {
    browser.runtime
      .sendMessage({ type: "hoverbar:get-zoom" })
      .then((response) => {
        if (typeof response?.zoom === "number" && response.zoom > 0) {
          setZoom(response.zoom);
          renderPopups();
        }
      })
      .catch(() => {});
  }

  function scheduleResizeSync() {
    window.cancelAnimationFrame(zoomSyncFrame);
    zoomSyncFrame = window.requestAnimationFrame(() => {
      zoomSyncFrame = null;
      const currentDpr = window.devicePixelRatio || 1;
      if (currentDpr !== lastDevicePixelRatio) {
        lastDevicePixelRatio = currentDpr;
        syncZoomFromBrowser();
      }
      renderPopups();
    });
  }

  function currentBarPosition() {
    return state?.settings?.barPosition || "top";
  }

  function isSidePosition() {
    return ["left", "right"].includes(currentBarPosition());
  }

  function supportsSeparators() {
    return Boolean(state?.capabilities?.separators);
  }

  function canBookmarkCurrentPage() {
    return mode === "overlay" && /^https?:$/.test(window.location.protocol);
  }

  function opensFoldersOnHover() {
    return (state?.settings?.folderOpenMode || "hover") !== "click";
  }

  function setLayerPosition(element, viewportLeft, viewportTop) {
    const shellRect = shell.getBoundingClientRect();
    element.style.left = `${(viewportLeft - shellRect.left) / layoutScale}px`;
    element.style.top = `${(viewportTop - shellRect.top) / layoutScale}px`;
  }

  function setOpenMenuPath(nextPath) {
    const normalized = nextPath ?? [];
    if (
      normalized.length === openMenuPath.length &&
      normalized.every((value, index) => value === openMenuPath[index])
    ) {
      return;
    }

    openMenuPath = normalized;
    syncOpenMenuState();
  }

  function syncOpenMenuState() {
    shell.classList.toggle("menus-open", openMenuPath.length > 0);
    for (const button of root.querySelectorAll("[data-path-key]")) {
      button.setAttribute("aria-expanded", String(openMenuPath.includes(button.dataset.pathKey)));
    }
    onMenuPathChange?.(openMenuPath);
    renderPopups();
  }

  function blurFocusedFolder() {
    const active = root.activeElement;
    if (active instanceof HTMLElement && active.classList.contains("hoverbar-folder")) {
      active.blur();
    }
  }

  function closeMenus() {
    if (mode === "overlay" && alwaysVisible) {
      return;
    }

    window.clearTimeout(closeTimer);
    closeTimer = null;

    if (openMenuPath.length === 0) {
      blurFocusedFolder();
      return;
    }

    openMenuPath = [];
    blurFocusedFolder();
    syncOpenMenuState();
  }

  function toggleMenu(pathKey, parentPath = null) {
    cancelClose();
    if (openMenuPath.includes(pathKey)) {
      const nextPath = parentPath ? buildPathChain(parentPath) : [];
      if (nextPath.length === 0) {
        blurFocusedFolder();
      }
      setOpenMenuPath(nextPath);
    } else {
      setOpenMenuPath(buildPathChain(pathKey));
    }
  }

  function setMenu(pathKey) {
    cancelClose();
    setOpenMenuPath(buildPathChain(pathKey));
  }

  function cancelClose() {
    window.clearTimeout(closeTimer);
    closeTimer = null;
  }

  function scheduleClose() {
    if ((mode === "overlay" && alwaysVisible) || dragDrop.isDragging() || !opensFoldersOnHover()) {
      return;
    }

    window.clearTimeout(closeTimer);
    closeTimer = window.setTimeout(() => {
      if (mode === "overlay") {
        const active = root.activeElement;
        if (active && root.contains(active)) {
          return;
        }
      }

      closeMenus();
    }, 320);
  }

  async function openItem(item, where) {
    if (!item.url) {
      return;
    }

    await browser.runtime.sendMessage({
      type: "hoverbar:open-bookmark",
      payload: {
        url: item.url,
        where
      }
    });
    setOpenMenuPath([]);
    onBookmarkActivated?.();
  }

  async function bookmarkCurrentPage(parentId, index = undefined) {
    if (!parentId) {
      return;
    }

    await browser.runtime.sendMessage({
      type: "hoverbar:bookmark-current-page",
      payload: { parentId, index }
    });
  }

  async function addSeparatorNear(item, position) {
    if (!supportsSeparators() || !item.parentId || !Number.isInteger(item.index)) {
      return;
    }

    await browser.runtime.sendMessage({
      type: "hoverbar:create-separator",
      payload: {
        parentId: item.parentId,
        index: item.index + (position === "after" ? 1 : 0)
      }
    });
  }

  async function addSeparatorInside(item) {
    if (!supportsSeparators() || item.type !== "folder") {
      return;
    }

    await browser.runtime.sendMessage({
      type: "hoverbar:create-separator",
      payload: {
        parentId: item.id
      }
    });
    const pathKey = findPathById(item.id, state?.items ?? []);
    if (pathKey) {
      setOpenMenuPath(buildPathChain(pathKey));
    }
  }

  const dialogs = createDialogController({
    popupLayer,
    setLayerPosition,
    onCloseMenus: () => setOpenMenuPath([])
  });

  const contextMenuController = createContextMenuController({
    contextMenu,
    setLayerPosition,
    getState: () => state,
    supportsSeparators,
    canBookmarkCurrentPage,
    actions: {
      openItem,
      bookmarkCurrentPage,
      addSeparatorNear,
      addSeparatorInside,
      showEditDialog: dialogs.showEditDialog,
      showCreateFolderDialog: dialogs.showCreateFolderDialog,
      showDeleteConfirmDialog: dialogs.showDeleteConfirmDialog
    }
  });

  const dragDrop = createDragDropController({
    mode,
    root,
    getState: () => state,
    getItemMap: () => itemMap,
    isSidePosition,
    setOpenMenuPath,
    hideContextMenu: contextMenuController.hideContextMenu
  });

  function render() {
    if (!state || !itemsContainer) {
      return;
    }

    if (mode === "newtab" && !state.settings.showNewtabBar) {
      shell.hidden = true;
      itemsContainer.replaceChildren();
      anchorMap = new Map();
      itemMap = new Map();
      openMenuPath = [];
      contextMenuController.hideContextMenu();
      dialogs.hideDialog();
      renderPopups();
      return;
    }

    shell.hidden = false;
    anchorMap = new Map();
    itemMap = buildItemMap(state.items);
    shell.classList.toggle("show-names", Boolean(state.settings.showNames));
    shell.classList.toggle("show-folder-names", Boolean(state.settings.showFolderNames));
    shell.classList.toggle("resize-folder-menu-icons", Boolean(state.settings.resizeFolderMenuIcons));
    shell.classList.toggle("position-top", state.settings.barPosition === "top");
    shell.classList.toggle("position-bottom", state.settings.barPosition === "bottom");
    shell.classList.toggle("position-left", state.settings.barPosition === "left");
    shell.classList.toggle("position-right", state.settings.barPosition === "right");
    shell.classList.toggle("spacing-compact", state.settings.spacingPreset === "compact");
    shell.classList.toggle("spacing-comfortable", state.settings.spacingPreset === "comfortable");
    shell.classList.toggle("menus-open", openMenuPath.length > 0);
    itemsContainer.replaceChildren(...state.items.map((item, index) => renderItem(item, `${index}`)));
    renderPopups();
  }

  function renderItem(item, pathKey) {
    const wrapper = document.createElement("div");
    wrapper.className = "hoverbar-item";

    if (item.type === "separator") {
      wrapper.append(createBookmarkSeparator(item));
      return wrapper;
    }

    if (item.type === "bookmark") {
      wrapper.append(createBookmark(item));
      return wrapper;
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className = "hoverbar-button hoverbar-folder";
    button.dataset.pathKey = pathKey;
    setItemDataset(button, item);
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", String(openMenuPath.includes(pathKey)));
    button.title = item.title;
    button.append(buildIcon(item, state), buildLabel(item.title));
    anchorMap.set(pathKey, button);
    button.addEventListener("mouseenter", () => {
      if (opensFoldersOnHover()) {
        setMenu(pathKey);
      }
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      toggleMenu(pathKey);
    });
    bindItemInteractions(button, item);

    wrapper.append(button);
    return wrapper;
  }

  function createMenu(children, parentPath) {
    const menu = document.createElement("div");
    menu.className = "hoverbar-menu";
    menu.setAttribute("role", "menu");
    menu.dataset.pathKey = parentPath;

    children.forEach((child, index) => {
      const pathKey = `${parentPath}.${index}`;
      const row = document.createElement("div");
      row.className = "hoverbar-menu-row";

      if (child.type === "separator") {
        row.append(createBookmarkSeparator(child, true));
      } else if (child.type === "bookmark") {
        row.append(createBookmark(child, true));
      } else {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "hoverbar-button hoverbar-folder hoverbar-menu-button";
        button.dataset.pathKey = pathKey;
        setItemDataset(button, child);
        button.setAttribute("role", "menuitem");
        button.setAttribute("aria-haspopup", "menu");
        button.setAttribute("aria-expanded", String(openMenuPath.includes(pathKey)));
        button.title = child.title;
        button.append(buildIcon(child, state), buildLabel(child.title, true));
        anchorMap.set(pathKey, button);
        button.addEventListener("mouseenter", () => {
          if (opensFoldersOnHover()) {
            setMenu(pathKey);
          }
        });
        button.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          toggleMenu(pathKey, parentPath);
        });
        bindItemInteractions(button, child);
        row.append(button);
      }

      menu.append(row);
    });

    return menu;
  }

  function renderPopups() {
    if (!popupLayer || !state) {
      return;
    }

    for (const menu of popupLayer.querySelectorAll(".hoverbar-menu")) {
      if (menu.dataset.pathKey) {
        menuScrollTops.set(menu.dataset.pathKey, menu.scrollTop);
      }
    }

    popupLayer.replaceChildren();

    for (const pathKey of openMenuPath) {
      const node = findItemByPath(state.items, pathKey);
      const anchor = anchorMap.get(pathKey);

      if (!node || node.type !== "folder" || !node.children.length || !anchor) {
        continue;
      }

      const menu = createMenu(node.children, pathKey);
      positionMenu(menu, anchor, pathKey);
      bindMenuInteractions(menu);
    }

    const activeDialog = dialogs.getActiveDialog();
    if (activeDialog) {
      popupLayer.append(activeDialog);
    }
  }

  function positionMenu(menu, anchor, pathKey) {
    const rect = anchor.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const viewportPadding = 8;
    const nested = pathKey.includes(".");
    const gap = nested ? 2 : 8;
    // The shell stays in place while the overlay panel slides into view.
    const edgeRect = mode === "overlay" && !nested ? shell.getBoundingClientRect() : rect;

    menu.style.visibility = "hidden";
    menu.style.left = "0px";
    menu.style.top = "0px";
    menu.dataset.pathKey = pathKey;
    popupLayer.append(menu);

    const menuRect = menu.getBoundingClientRect();
    const position = currentBarPosition();
    const spaceBelow = viewportHeight - edgeRect.bottom - viewportPadding;
    const spaceAbove = edgeRect.top - viewportPadding;
    const viewportMaxHeight = Math.max(80, viewportHeight - viewportPadding * 2);
    const opensSideways = nested || position === "left" || position === "right";
    const opensUp =
      !nested &&
      (position === "bottom" || (position === "top" && menuRect.height > spaceBelow && spaceAbove > spaceBelow));
    const availableHeight = opensSideways
      ? viewportMaxHeight
      : Math.max(0, (opensUp ? spaceAbove : spaceBelow) - gap);
    const maxHeight = Math.max(Math.min(120, viewportMaxHeight), Math.min(viewportMaxHeight, availableHeight));
    const menuHeight = Math.min(menuRect.height, maxHeight);
    let left;
    let top;

    if (nested || position === "left") {
      left = edgeRect.right + gap;
      top = rect.top;
    } else if (position === "right") {
      left = edgeRect.left - menuRect.width - gap;
      top = rect.top;
    } else if (opensUp) {
      left = rect.left;
      top = edgeRect.top - gap - menuHeight;
    } else {
      left = rect.left;
      top = edgeRect.bottom + gap;
    }

    if (left + menuRect.width > viewportWidth - viewportPadding) {
      left =
        nested || position === "left"
          ? edgeRect.left - menuRect.width - gap
          : viewportWidth - menuRect.width - viewportPadding;
    }

    if (left < viewportPadding) {
      if ((nested || position === "right") && edgeRect.right + gap + menuRect.width <= viewportWidth - viewportPadding) {
        left = edgeRect.right + gap;
      }
    }

    if (left < viewportPadding) {
      left = viewportPadding;
    }

    top = Math.max(viewportPadding, Math.min(top, viewportHeight - menuHeight - viewportPadding));

    setLayerPosition(menu, left, top);
    menu.style.maxHeight = `${maxHeight / layoutScale}px`;
    menu.style.visibility = "visible";
    menu.scrollTop = menuScrollTops.get(pathKey) || 0;
  }

  function bindMenuInteractions(menu) {
    if (menu.dataset.bound === "true") {
      return;
    }

    menu.dataset.bound = "true";
    menu.addEventListener("scroll", () => {
      if (menu.dataset.pathKey) {
        menuScrollTops.set(menu.dataset.pathKey, menu.scrollTop);
      }
    });
    menu.addEventListener("mouseenter", cancelClose);
    menu.addEventListener("pointermove", (event) => {
      syncPathToPointerTarget(event.target);
    });
    menu.addEventListener(
      "wheel",
      (event) => {
        const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;
        if (!delta) {
          event.preventDefault();
          return;
        }

        const sampleItem =
          menu.querySelector(".hoverbar-menu-row") ||
          menu.querySelector(".hoverbar-menu-button") ||
          menu.querySelector(".hoverbar-button");
        const itemHeight = Math.max(34, Math.round(sampleItem?.getBoundingClientRect().height || 34));
        const normalizedDelta = normalizeWheelDelta(event, itemHeight);
        const itemsToScroll = Math.max(1, Math.min(3, Math.ceil(Math.abs(normalizedDelta) / itemHeight)));
        const limitedDelta = Math.sign(normalizedDelta) * itemHeight * itemsToScroll;
        const previousScrollTop = menu.scrollTop;
        menu.scrollTop += limitedDelta;

        if (menu.scrollTop !== previousScrollTop || menu.scrollHeight > menu.clientHeight) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      { passive: false }
    );
  }

  function createBookmark(item, inMenu = false) {
    const anchor = document.createElement("a");
    anchor.className = "hoverbar-button hoverbar-link";
    if (inMenu) {
      anchor.classList.add("hoverbar-menu-button");
      anchor.setAttribute("role", "menuitem");
    }
    anchor.href = item.url;
    anchor.title = item.title;
    setItemDataset(anchor, item);
    anchor.append(buildIcon(item, state), buildLabel(item.title, inMenu));

    const closeAfterActivation = () => {
      setOpenMenuPath([]);
      onBookmarkActivated?.();
    };

    const isRestrictedScheme = !/^https?:\/\//i.test(item.url || "");

    anchor.addEventListener("click", (event) => {
      if (isPlainPrimaryClick(event)) {
        if (state?.settings?.bookmarkOpenBehavior === "new-tab") {
          event.preventDefault();
          openItem(item, "tab");
          return;
        }

        if (isRestrictedScheme) {
          event.preventDefault();
          openItem(item, "current");
          return;
        }
      }

      closeAfterActivation();
    });

    anchor.addEventListener("auxclick", (event) => {
      if (event.button === 1) {
        if (isRestrictedScheme) {
          event.preventDefault();
          openItem(item, "tab");
          return;
        }
        closeAfterActivation();
      }
    });

    bindItemInteractions(anchor, item);
    return anchor;
  }

  function createBookmarkSeparator(item, inMenu = false) {
    const separator = document.createElement("div");
    separator.className = inMenu
      ? "hoverbar-bookmark-separator hoverbar-menu-bookmark-separator"
      : "hoverbar-bookmark-separator";
    separator.setAttribute("role", "separator");
    separator.setAttribute("aria-orientation", inMenu ? "horizontal" : "vertical");
    separator.title = "Divider";
    setItemDataset(separator, item);
    bindItemInteractions(separator, item);
    return separator;
  }

  function setItemDataset(element, item) {
    element.dataset.bookmarkId = item.id;
    element.dataset.bookmarkType = item.type;
    if (item.parentId) {
      element.dataset.parentId = item.parentId;
    }
    if (Number.isInteger(item.index)) {
      element.dataset.index = String(item.index);
    }
  }

  function bindItemInteractions(element, item) {
    dragDrop.bindDragEvents(element, item);
    element.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      contextMenuController.showContextMenu(item, event.clientX, event.clientY);
    });
  }

  function syncPathToPointerTarget(target) {
    if (!(target instanceof Element)) {
      return;
    }

    cancelClose();
    onKeepAlive?.();

    if (!opensFoldersOnHover()) {
      return;
    }

    const folderButton = target.closest(".hoverbar-folder[data-path-key]");
    if (folderButton) {
      setOpenMenuPath(buildPathChain(folderButton.dataset.pathKey));
      return;
    }

    const menu = target.closest(".hoverbar-menu[data-path-key]");
    if (menu) {
      if (!openMenuPath.includes(menu.dataset.pathKey)) {
        setOpenMenuPath(buildPathChain(menu.dataset.pathKey));
      }
      return;
    }

    if (target.closest(".hoverbar-items .hoverbar-link")) {
      setOpenMenuPath([]);
    }
  }

  function isPointInside(clientX, clientY) {
    if (pointInRect(clientX, clientY, expandRect(shell.getBoundingClientRect(), POINTER_GRACE_PX))) {
      return true;
    }

    for (const menu of popupLayer.querySelectorAll(".hoverbar-menu")) {
      if (pointInRect(clientX, clientY, expandRect(menu.getBoundingClientRect(), POINTER_GRACE_PX))) {
        return true;
      }
    }

    return false;
  }

  // Right-click on empty bar space
  itemsContainer.addEventListener("contextmenu", (event) => {
    if (event.target.closest("[data-bookmark-id]")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    contextMenuController.showContextMenu(null, event.clientX, event.clientY);
  });

  // Global & root interaction bindings
  const listenerController = new AbortController();
  const { signal } = listenerController;

  document.addEventListener(
    "click",
    (event) => {
      const path = event.composedPath();
      const inside = mode === "overlay"
        ? path.includes(host)
        : path.some((node) => node instanceof Element && node.closest?.(".hoverbar-shell"));
      if (!inside) {
        contextMenuController.hideContextMenu();
        dialogs.hideDialog();
        closeMenus();
      }
    },
    { signal }
  );

  document.addEventListener(
    "pointerdown",
    (event) => {
      const path = event.composedPath();
      if (mode === "overlay" && !path.includes(host)) {
        contextMenuController.hideContextMenu();
      }
    },
    { capture: true, signal }
  );

  root.addEventListener(
    "pointerdown",
    (event) => {
      const path = event.composedPath();
      if (!path.includes(contextMenu)) {
        contextMenuController.hideContextMenu();
      }
      const activeDialog = dialogs.getActiveDialog();
      if (activeDialog && !path.includes(activeDialog)) {
        dialogs.hideDialog();
      }
    },
    { capture: true, signal }
  );

  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape") {
        dialogs.hideDialog();
        contextMenuController.hideContextMenu();
        closeMenus();
      }
    },
    { signal }
  );

  document.addEventListener(
    "dragover",
    (event) => {
      if (!dragDrop.isDragging()) {
        return;
      }
      dragDrop.syncDragOpenToPoint(event.clientX, event.clientY);
    },
    { capture: true, signal }
  );

  shell.addEventListener("pointermove", (event) => {
    syncPathToPointerTarget(event.target);
  });

  popupLayer.addEventListener("pointermove", (event) => {
    syncPathToPointerTarget(event.target);
  });

  scrollContainer.addEventListener(
    "wheel",
    (event) => {
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (!delta) {
        return;
      }

      const maxScroll = scrollContainer.scrollWidth - scrollContainer.clientWidth;
      const maxVerticalScroll = scrollContainer.scrollHeight - scrollContainer.clientHeight;
      if (!isSidePosition() && maxScroll <= 0) {
        return;
      }
      if (isSidePosition() && maxVerticalScroll <= 0) {
        return;
      }

      if (isSidePosition()) {
        scrollContainer.scrollTop += delta;
      } else {
        scrollContainer.scrollLeft += delta;
      }
      event.preventDefault();
    },
    { passive: false }
  );

  window.addEventListener("resize", scheduleResizeSync, { passive: true, signal });
  window.visualViewport?.addEventListener("resize", scheduleResizeSync, { passive: true, signal });

  return {
    setState(nextState) {
      state = nextState;
      setThemeVars(state.theme, state.settings);
      if (typeof state.zoom === "number") {
        setZoom(state.zoom);
      }
      render();
    },
    setZoom(zoom) {
      setZoom(zoom);
      renderPopups();
    },
    closeMenus,
    scheduleClose,
    cancelClose,
    hideOverlays() {
      contextMenuController.hideContextMenu();
      dialogs.hideDialog();
    },
    resetTransient() {
      window.clearTimeout(closeTimer);
      closeTimer = null;
      dragDrop.reset();
      openMenuPath = [];
      contextMenuController.hideContextMenu();
      dialogs.hideDialog();
      shell.classList.remove("menus-open");
      renderPopups();
    },
    isPointInside,
    hasOpenMenus() {
      return openMenuPath.length > 0;
    },
    isDragging: dragDrop.isDragging,
    getBarPosition: currentBarPosition,
    getTriggerSize() {
      return (state?.settings?.triggerSizePx ?? 10) * layoutScale;
    },
    getSettings() {
      return state?.settings || null;
    },
    destroy() {
      window.cancelAnimationFrame(zoomSyncFrame);
      listenerController.abort();
    }
  };
}
