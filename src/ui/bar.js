import { browser, getChromeFaviconUrl } from "../shared/browser.js";
import { destinationIndex, singleEmoji } from "../shared/bookmarks.js";
import { iconSizeForPreset } from "../shared/settings.js";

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
  let draggedItem = null;
  let dragOpenTimer = null;
  let dragOpenTargetId = null;
  let activeDialog = null;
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
      setShellVar("--hoverbar-trigger-size", `${settings.triggerSizePx ?? 10}px`);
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

  function closeMenus() {
    if (mode === "overlay" && alwaysVisible) {
      return;
    }

    window.clearTimeout(closeTimer);
    closeTimer = null;

    if (openMenuPath.length === 0) {
      return;
    }

    openMenuPath = [];
    syncOpenMenuState();
  }

  function toggleMenu(pathKey, parentPath = null) {
    cancelClose();
    if (openMenuPath.includes(pathKey)) {
      setOpenMenuPath(parentPath ? buildPathChain(parentPath) : []);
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
    if ((mode === "overlay" && alwaysVisible) || draggedItem) {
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
      hideContextMenu();
      hideDialog();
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
    button.append(buildIcon(item), buildLabel(item.title));
    anchorMap.set(pathKey, button);
    button.addEventListener("mouseenter", () => setMenu(pathKey));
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
        button.append(buildIcon(child), buildLabel(child.title, true));
        anchorMap.set(pathKey, button);
        button.addEventListener("mouseenter", () => setMenu(pathKey));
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
      const node = findItemByPath(pathKey);
      const anchor = anchorMap.get(pathKey);

      if (!node || node.type !== "folder" || !node.children.length || !anchor) {
        continue;
      }

      const menu = createMenu(node.children, pathKey);
      positionMenu(menu, anchor, pathKey);
      bindMenuInteractions(menu);
    }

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

    menu.style.visibility = "hidden";
    menu.style.left = "0px";
    menu.style.top = "0px";
    menu.dataset.pathKey = pathKey;
    popupLayer.append(menu);

    const menuRect = menu.getBoundingClientRect();
    const position = currentBarPosition();
    const spaceBelow = viewportHeight - rect.bottom - viewportPadding;
    const spaceAbove = rect.top - viewportPadding;
    const viewportMaxHeight = Math.max(80, viewportHeight - viewportPadding * 2);
    const opensSideways = nested || position === "left" || position === "right";
    const opensUp =
      !nested &&
      (position === "bottom" || (position === "top" && menuRect.height > spaceBelow && spaceAbove > spaceBelow));
    const availableHeight = opensSideways
      ? viewportMaxHeight
      : Math.max(0, opensUp ? rect.top - viewportPadding - gap : viewportHeight - rect.bottom - viewportPadding - gap);
    const maxHeight = Math.max(Math.min(120, viewportMaxHeight), Math.min(viewportMaxHeight, availableHeight));
    const menuHeight = Math.min(menuRect.height, maxHeight);
    let left;
    let top;

    if (nested || position === "left") {
      left = rect.right + gap;
      top = rect.top;
    } else if (position === "right") {
      left = rect.left - menuRect.width - gap;
      top = rect.top;
    } else if (opensUp) {
      left = rect.left;
      top = rect.top - gap - menuHeight;
    } else {
      left = rect.left;
      top = rect.bottom + gap;
    }

    if (left + menuRect.width > viewportWidth - viewportPadding) {
      left =
        nested || position === "left"
          ? rect.left - menuRect.width - gap
          : viewportWidth - menuRect.width - viewportPadding;
    }

    if (left < viewportPadding) {
      if ((nested || position === "right") && rect.right + gap + menuRect.width <= viewportWidth - viewportPadding) {
        left = rect.right + gap;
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
    anchor.append(buildIcon(item), buildLabel(item.title, inMenu));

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
    element.draggable = true;
    element.addEventListener("dragstart", (event) => {
      hideContextMenu();
      draggedItem = item;
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.clearData();
      event.dataTransfer.setData("application/x-hoverbar-bookmark-id", item.id);
      if (mode === "newtab") {
        event.dataTransfer.setData("text/plain", item.url || item.title);
      }
      element.classList.add("is-dragging");
    });
    element.addEventListener("dragend", () => {
      draggedItem = null;
      cancelDragOpen();
      clearDropTargets();
      element.classList.remove("is-dragging");
    });
    element.addEventListener("dragover", (event) => {
      if (!canDropOn(item)) {
        return;
      }

      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      markDropTarget(element, getDropOperation(item, event));
      scheduleDragOpen(item);
    });
    element.addEventListener("dragenter", (event) => {
      if (!canDropOn(item)) {
        return;
      }

      event.preventDefault();
      scheduleDragOpen(item);
    });
    element.addEventListener("dragleave", () => {
      element.classList.remove("drop-before", "drop-after", "drop-inside");
    });
    element.addEventListener("drop", (event) => {
      if (!canDropOn(item)) {
        return;
      }

      event.preventDefault();
      hideContextMenu();
      cancelDragOpen();
      moveDraggedItem(item, getDropOperation(item, event)).catch((error) => {
        console.warn("Hoverbar bookmark move failed", error);
      });
    });
    element.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      event.stopPropagation();
      showContextMenu(item, event.clientX, event.clientY);
    });
  }

  function scheduleDragOpen(item) {
    if (item.type !== "folder") {
      cancelDragOpen();
      return;
    }

    if (dragOpenTargetId === item.id && dragOpenTimer) {
      return;
    }

    window.clearTimeout(dragOpenTimer);
    dragOpenTargetId = item.id;
    dragOpenTimer = window.setTimeout(() => {
      if (dragOpenTargetId !== item.id) {
        return;
      }

      const pathKey = findPathById(item.id);
      if (pathKey) {
        setOpenMenuPath(buildPathChain(pathKey));
      }
      dragOpenTimer = null;
    }, 220);
  }

  function cancelDragOpen(item = null) {
    if (item && dragOpenTargetId !== item.id) {
      return;
    }

    window.clearTimeout(dragOpenTimer);
    dragOpenTimer = null;
    dragOpenTargetId = null;
  }

  function syncDragOpenToPoint(clientX, clientY) {
    if (!draggedItem) {
      return;
    }

    const folderButton = folderButtonFromPoint(clientX, clientY);
    if (!folderButton) {
      cancelDragOpen();
      return;
    }

    const folder = itemMap.get(folderButton.dataset.bookmarkId);
    if (canDropOn(folder)) {
      scheduleDragOpen(folder);
    }
  }

  function folderButtonFromPoint(clientX, clientY) {
    for (const button of root.querySelectorAll(".hoverbar-folder[data-path-key]")) {
      if (button.dataset.bookmarkId === draggedItem?.id) {
        continue;
      }

      if (pointInRect(clientX, clientY, expandRect(button.getBoundingClientRect(), 4))) {
        return button;
      }
    }

    return null;
  }

  function buildItemMap(items, map = new Map()) {
    for (const item of items ?? []) {
      map.set(item.id, item);
      buildItemMap(item.children, map);
    }
    return map;
  }

  function findPathById(id, items = state?.items ?? [], prefix = "") {
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      const pathKey = prefix ? `${prefix}.${index}` : `${index}`;
      if (item.id === id) {
        return pathKey;
      }
      const childPath = findPathById(id, item.children ?? [], pathKey);
      if (childPath) {
        return childPath;
      }
    }
    return null;
  }

  function canDropOn(target) {
    if (!draggedItem || !target || draggedItem.id === target.id) {
      return false;
    }

    if (draggedItem.type === "folder" && isDescendant(target, draggedItem.id)) {
      return false;
    }

    return true;
  }

  function isDescendant(item, ancestorId) {
    let current = item;
    while (current?.parentId) {
      if (current.parentId === ancestorId) {
        return true;
      }
      current = itemMap.get(current.parentId);
    }
    return false;
  }

  function getDropOperation(target, event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const horizontal = !event.currentTarget.closest(".hoverbar-menu") && !isSidePosition();
    const coordinate = horizontal ? event.clientX - rect.left : event.clientY - rect.top;
    const size = horizontal ? rect.width : rect.height;

    if (coordinate < size * 0.28) {
      return "before";
    }

    if (coordinate > size * 0.72) {
      return "after";
    }

    return target.type === "folder" ? "inside" : "after";
  }

  function markDropTarget(element, operation) {
    clearDropTargets();
    element.classList.add(`drop-${operation}`);
  }

  function clearDropTargets() {
    for (const element of root.querySelectorAll(".drop-before, .drop-after, .drop-inside")) {
      element.classList.remove("drop-before", "drop-after", "drop-inside");
    }
  }

  async function moveDraggedItem(target, operation) {
    if (!canDropOn(target)) {
      return;
    }

    clearDropTargets();

    if (operation === "inside" && target.type === "folder") {
      await browser.runtime.sendMessage({
        type: "hoverbar:move-bookmark",
        payload: {
          id: draggedItem.id,
          parentId: target.id
        }
      });
      return;
    }

    if (!target.parentId || !Number.isInteger(target.index)) {
      return;
    }

    await browser.runtime.sendMessage({
      type: "hoverbar:move-bookmark",
      payload: {
        id: draggedItem.id,
        parentId: target.parentId,
        index: destinationIndex(draggedItem, target, operation)
      }
    });
  }

  function showContextMenu(item, clientX, clientY) {
    if (!contextMenu) {
      return;
    }

    const canDivider = supportsSeparators();
    const canBookmarkPage = canBookmarkCurrentPage();
    const entries = [];

    if (!item) {
      // Context menu on empty bar background
      if (canBookmarkPage) {
        entries.push(createContextAction("Bookmark Current Page", () => bookmarkCurrentPage(state?.toolbarRootId)));
      }
      entries.push(createContextAction("New Folder…", () => showCreateFolderDialog(state?.toolbarRootId)));
    } else if (item.type === "bookmark") {
      entries.push(
        createContextAction("Open in New Tab", () => openItem(item, "tab")),
        createContextAction("Open in New Window", () => openItem(item, "window")),
        createContextSeparator(),
        createContextAction("Edit Bookmark", () => showEditDialog(item)),
        createContextSeparator()
      );
      if (canBookmarkPage) {
        entries.push(
          createContextAction("Bookmark Current Page Here", () =>
            bookmarkCurrentPage(item.parentId, Number.isInteger(item.index) ? item.index + 1 : undefined)
          )
        );
      }
      entries.push(
        createContextAction("New Folder Here…", () =>
          showCreateFolderDialog(item.parentId, Number.isInteger(item.index) ? item.index + 1 : undefined)
        )
      );
      if (canDivider) {
        entries.push(
          createContextSeparator(),
          createContextAction("Add Divider Before", () => addSeparatorNear(item, "before")),
          createContextAction("Add Divider After", () => addSeparatorNear(item, "after"))
        );
      }
      entries.push(
        createContextSeparator(),
        createContextAction("Delete Bookmark", () => showDeleteConfirmDialog(item))
      );
    } else if (item.type === "folder") {
      entries.push(
        createContextAction("Edit Folder", () => showEditDialog(item)),
        createContextSeparator()
      );
      if (canBookmarkPage) {
        entries.push(
          createContextAction("Bookmark Current Page Inside", () => bookmarkCurrentPage(item.id))
        );
      }
      entries.push(
        createContextAction("New Folder Inside…", () => showCreateFolderDialog(item.id))
      );
      if (canDivider) {
        entries.push(
          createContextSeparator(),
          createContextAction("Add Divider Before", () => addSeparatorNear(item, "before")),
          createContextAction("Add Divider After", () => addSeparatorNear(item, "after")),
          createContextAction("Add Divider Inside", () => addSeparatorInside(item))
        );
      }
      entries.push(
        createContextSeparator(),
        createContextAction("Delete Folder", () => showDeleteConfirmDialog(item))
      );
    } else {
      if (canDivider) {
        entries.push(
          createContextAction("Add Divider Before", () => addSeparatorNear(item, "before")),
          createContextAction("Add Divider After", () => addSeparatorNear(item, "after")),
          createContextSeparator()
        );
      }
      entries.push(createContextAction("Delete Divider", () => showDeleteConfirmDialog(item)));
    }

    contextMenu.replaceChildren(...entries);
    contextMenu.hidden = false;
    contextMenu.style.left = "0px";
    contextMenu.style.top = "0px";

    const rect = contextMenu.getBoundingClientRect();
    const padding = 8;
    const left = Math.min(clientX, document.documentElement.clientWidth - rect.width - padding);
    const top = Math.min(clientY, document.documentElement.clientHeight - rect.height - padding);
    setLayerPosition(contextMenu, Math.max(padding, left), Math.max(padding, top));
  }

  function createContextAction(label, action, disabled = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "hoverbar-context-action";
    button.textContent = label;
    button.disabled = disabled;
    button.addEventListener("click", () => {
      hideContextMenu();
      action();
    });
    return button;
  }

  function createContextSeparator() {
    const separator = document.createElement("div");
    separator.className = "hoverbar-context-separator";
    separator.setAttribute("role", "separator");
    return separator;
  }

  function hideContextMenu() {
    if (contextMenu) {
      contextMenu.hidden = true;
    }
  }

  function createDialogField(labelText, name, opts = {}) {
    const label = document.createElement("label");
    label.className = "hoverbar-edit-field";

    const labelContent = document.createElement("span");
    labelContent.textContent = labelText;

    const input = document.createElement("input");
    input.className = "hoverbar-edit-input";
    input.name = name;
    input.type = "text";
    input.spellcheck = false;
    input.required = Boolean(opts.required);
    if (opts.placeholder) {
      input.placeholder = opts.placeholder;
    }

    label.append(labelContent, input);
    return label;
  }

  function createDialogButton(label, type, opts = {}) {
    const button = document.createElement("button");
    const extraClass = opts.danger
      ? " hoverbar-edit-danger"
      : opts.primary
        ? " hoverbar-edit-primary"
        : "";
    button.className = `hoverbar-edit-button${extraClass}`;
    button.type = type;
    button.textContent = label;
    if (opts.action) {
      button.dataset.action = opts.action;
    }
    return button;
  }

  function mountDialog(dialog) {
    hideDialog();
    setOpenMenuPath([]);
    activeDialog = dialog;
    popupLayer.append(activeDialog);
    const rect = activeDialog.getBoundingClientRect();
    setLayerPosition(
      activeDialog,
      (document.documentElement.clientWidth - rect.width) / 2,
      Math.max(12, (document.documentElement.clientHeight - rect.height) / 2)
    );
  }

  function hideDialog() {
    activeDialog?.remove();
    activeDialog = null;
  }

  function showDialogError(message) {
    if (!activeDialog) {
      return;
    }

    let error = activeDialog.querySelector(".hoverbar-edit-error");
    if (!error) {
      error = document.createElement("p");
      error.className = "hoverbar-edit-error";
      activeDialog.querySelector(".hoverbar-edit-actions")?.before(error);
    }
    error.textContent = message;
  }

  function showEditDialog(item) {
    if (!popupLayer || item.type === "separator") {
      return;
    }

    const form = document.createElement("form");
    form.className = "hoverbar-edit-dialog";

    const titleField = createDialogField("Name", "title");
    const actions = document.createElement("div");
    actions.className = "hoverbar-edit-actions";
    actions.append(
      createDialogButton("Cancel", "button", { action: "cancel" }),
      createDialogButton("Save", "submit", { primary: true })
    );

    form.append(titleField);
    if (item.type === "bookmark") {
      form.append(createDialogField("URL", "url", { required: true }));
    }
    form.append(actions);

    form.elements.title.value = item.title || "";
    if (item.type === "bookmark") {
      form.elements.url.value = item.url || "";
    }

    form.addEventListener("click", (event) => {
      if (event.target?.dataset?.action === "cancel") {
        hideDialog();
      }
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const payload = {
        id: item.id,
        title: form.elements.title.value
      };

      if (item.type === "bookmark") {
        const url = form.elements.url.value.trim();
        if (!url) {
          form.elements.url.focus();
          return;
        }
        payload.url = url;
      }

      browser.runtime
        .sendMessage({
          type: "hoverbar:update-bookmark",
          payload
        })
        .then((response) => {
          if (!response?.ok) {
            showDialogError("Could not save changes.");
            return;
          }
          hideDialog();
          setOpenMenuPath([]);
        })
        .catch((error) => {
          console.warn("Hoverbar bookmark update failed", error);
          showDialogError("Could not save changes.");
        });
    });

    mountDialog(form);
    form.elements.title.focus();
    form.elements.title.select();
  }

  function showCreateFolderDialog(parentId, index = undefined) {
    if (!popupLayer || !parentId) {
      return;
    }

    const form = document.createElement("form");
    form.className = "hoverbar-edit-dialog";

    const titleField = createDialogField("Folder Name", "title", {
      required: true,
      placeholder: "New Folder"
    });
    const actions = document.createElement("div");
    actions.className = "hoverbar-edit-actions";
    actions.append(
      createDialogButton("Cancel", "button", { action: "cancel" }),
      createDialogButton("Create", "submit", { primary: true })
    );

    form.append(titleField, actions);

    form.addEventListener("click", (event) => {
      if (event.target?.dataset?.action === "cancel") {
        hideDialog();
      }
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const title = form.elements.title.value.trim();
      if (!title) {
        form.elements.title.focus();
        return;
      }

      browser.runtime
        .sendMessage({
          type: "hoverbar:create-folder",
          payload: { parentId, index, title }
        })
        .then((response) => {
          if (!response?.ok) {
            showDialogError("Could not create folder.");
            return;
          }
          hideDialog();
        })
        .catch((error) => {
          console.warn("Hoverbar folder create failed", error);
          showDialogError("Could not create folder.");
        });
    });

    mountDialog(form);
    form.elements.title.focus();
  }

  function showDeleteConfirmDialog(item) {
    if (!popupLayer) {
      return;
    }

    const form = document.createElement("form");
    form.className = "hoverbar-edit-dialog";

    const message = document.createElement("p");
    message.className = "hoverbar-dialog-message";
    message.textContent =
      item.type === "separator"
        ? "Delete this divider?"
        : `Delete ${item.type === "folder" ? "folder" : "bookmark"} "${item.title}"?`;

    const actions = document.createElement("div");
    actions.className = "hoverbar-edit-actions";
    const cancelBtn = createDialogButton("Cancel", "button", { action: "cancel" });
    const deleteBtn = createDialogButton("Delete", "submit", { danger: true });
    actions.append(cancelBtn, deleteBtn);

    form.append(message, actions);

    form.addEventListener("click", (event) => {
      if (event.target?.dataset?.action === "cancel") {
        hideDialog();
      }
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      browser.runtime
        .sendMessage({
          type: "hoverbar:remove-bookmark",
          payload: {
            id: item.id,
            type: item.type
          }
        })
        .then(() => {
          hideDialog();
          setOpenMenuPath([]);
        })
        .catch((error) => {
          console.warn("Hoverbar bookmark delete failed", error);
          showDialogError("Could not delete item.");
        });
    });

    mountDialog(form);
    deleteBtn.focus();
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
    const pathKey = findPathById(item.id);
    if (pathKey) {
      setOpenMenuPath(buildPathChain(pathKey));
    }
  }

  function buildIcon(item) {
    const iconWrap = document.createElement("span");
    iconWrap.className = "hoverbar-icon-wrap";

    if (item.type === "folder") {
      iconWrap.classList.add("hoverbar-folder-icon-wrap");
      iconWrap.append(...buildFolderIconParts(item));
      return iconWrap;
    }

    const img = document.createElement("img");
    img.className = "hoverbar-icon";
    img.alt = "";
    const candidates = faviconCandidates(item.url, state?.faviconCache);
    if (candidates.length > 0) {
      img.src = candidates[0];
      img.dataset.index = "0";
      img.dataset.candidates = JSON.stringify(candidates);
      img.addEventListener("error", rotateFaviconSource);
    } else {
      img.hidden = true;
    }

    const fallback = document.createElement("span");
    fallback.className = "hoverbar-fallback-icon";
    fallback.setAttribute("aria-hidden", "true");
    fallback.hidden = Boolean(img.src);
    fallback.textContent = fallbackInitial(item);

    if (img.src) {
      img.addEventListener("load", () => {
        img.hidden = false;
        fallback.hidden = true;
        const loadedSrc = img.currentSrc || img.src;
        // Avoid redundant background round-trips for already-cached data URLs or Chrome _favicon URLs
        if (loadedSrc && /^https?:\/\//.test(loadedSrc)) {
          cacheFavicon(item.url, loadedSrc);
        }
      });
    }

    iconWrap.append(img, fallback);
    return iconWrap;
  }

  function buildFolderIconParts(item) {
    const emoji = singleEmoji(item.title);
    const folderMode = state?.settings?.folderIconMode || "emoji";

    if (emoji && folderMode === "emoji") {
      return [createFolderEmoji(emoji)];
    }

    const folder = createFolderGlyph();
    if (emoji && folderMode === "both") {
      return [folder, createFolderEmoji(emoji, true)];
    }

    return [folder];
  }

  function createFolderGlyph() {
    const folder = document.createElement("span");
    folder.className = "hoverbar-folder-glyph";
    folder.setAttribute("aria-hidden", "true");
    if (state?.settings?.folderColor) {
      folder.style.setProperty("--hoverbar-folder-color", state.settings.folderColor);
      folder.style.backgroundColor = state.settings.folderColor;
    }

    const tab = document.createElement("span");
    tab.className = "hoverbar-folder-tab";
    if (state?.settings?.folderColor) {
      tab.style.backgroundColor = state.settings.folderColor;
    }
    folder.append(tab);
    return folder;
  }

  function createFolderEmoji(emoji, badge = false) {
    const element = document.createElement("span");
    element.className = badge ? "hoverbar-folder-emoji hoverbar-folder-emoji-badge" : "hoverbar-folder-emoji";
    element.setAttribute("aria-hidden", "true");
    element.textContent = emoji;
    return element;
  }

  function buildLabel(title, inMenu = false) {
    const label = document.createElement("span");
    label.className = inMenu ? "hoverbar-label hoverbar-label-menu" : "hoverbar-label";
    label.textContent = title;
    return label;
  }

  function rotateFaviconSource(event) {
    const img = event.currentTarget;
    const fallback = img.nextElementSibling;
    const candidates = JSON.parse(img.dataset.candidates || "[]");
    const currentIndex = Number(img.dataset.index || 0);
    const nextIndex = currentIndex + 1;

    if (nextIndex >= candidates.length) {
      img.hidden = true;
      if (fallback) {
        fallback.hidden = false;
      }
      return;
    }

    if (fallback) {
      fallback.hidden = true;
    }
    img.dataset.index = String(nextIndex);
    img.src = candidates[nextIndex];
  }

  function cacheFavicon(url, href) {
    try {
      const host = new URL(url).host;
      browser.runtime
        .sendMessage({
          type: "hoverbar:cache-favicon",
          payload: { host, href }
        })
        .catch(() => {});
    } catch {
      // Ignore invalid bookmark URLs.
    }
  }

  function faviconCandidates(url, cache = {}) {
    try {
      const parsed = new URL(url);
      if (!/^https?:$/.test(parsed.protocol)) {
        return [];
      }

      if (state?.capabilities?.chromeFavicon) {
        const chromeIcon = getChromeFaviconUrl(url, 32);
        return chromeIcon ? [chromeIcon] : [];
      }

      const candidates = [
        cache?.[parsed.host]?.startsWith("data:image/") ? cache[parsed.host] : null,
        !parsed.port && cache?.[parsed.hostname]?.startsWith("data:image/") ? cache[parsed.hostname] : null
      ];

      return candidates.filter(Boolean);
    } catch {
      return [];
    }
  }

  function fallbackInitial(item) {
    const source = item.title || friendlyHostname(item.url);
    return source.trim().slice(0, 1).toUpperCase() || "?";
  }

  function friendlyHostname(url) {
    try {
      return new URL(url).hostname.replace(/^www\./, "");
    } catch {
      return "";
    }
  }

  function buildPathChain(pathKey) {
    const parts = pathKey.split(".");
    return parts.map((_, index) => parts.slice(0, index + 1).join("."));
  }

  function findItemByPath(pathKey) {
    const indexes = pathKey.split(".").map((part) => Number(part));
    let list = state?.items ?? [];
    let current = null;

    for (const index of indexes) {
      current = list[index];
      if (!current) {
        return null;
      }
      list = current.children ?? [];
    }

    return current;
  }

  function syncPathToPointerTarget(target) {
    if (!(target instanceof Element)) {
      return;
    }

    cancelClose();
    onKeepAlive?.();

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

  function expandRect(rect, amount) {
    return {
      left: rect.left - amount,
      right: rect.right + amount,
      top: rect.top - amount,
      bottom: rect.bottom + amount
    };
  }

  function pointInRect(x, y, rect) {
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  function setLayerPosition(element, viewportLeft, viewportTop) {
    const shellRect = shell.getBoundingClientRect();
    element.style.left = `${(viewportLeft - shellRect.left) / layoutScale}px`;
    element.style.top = `${(viewportTop - shellRect.top) / layoutScale}px`;
  }

  function normalizeWheelDelta(event, itemHeight) {
    const dominantDelta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;

    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
      return dominantDelta * itemHeight;
    }

    if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
      return dominantDelta * itemHeight * 3;
    }

    return dominantDelta;
  }

  function isPlainPrimaryClick(event) {
    return event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
  }

  // Right-click on empty bar space
  itemsContainer.addEventListener("contextmenu", (event) => {
    if (event.target.closest("[data-bookmark-id]")) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    showContextMenu(null, event.clientX, event.clientY);
  });

  // Global & root interaction bindings
  document.addEventListener("click", (event) => {
    const path = event.composedPath();
    const inside = mode === "overlay"
      ? path.includes(host)
      : path.some((node) => node instanceof Element && node.closest?.(".hoverbar-shell"));
    if (!inside) {
      hideContextMenu();
      hideDialog();
      closeMenus();
    }
  });

  document.addEventListener(
    "pointerdown",
    (event) => {
      const path = event.composedPath();
      if (mode === "overlay" && !path.includes(host)) {
        hideContextMenu();
      }
    },
    true
  );

  root.addEventListener(
    "pointerdown",
    (event) => {
      const path = event.composedPath();
      if (!path.includes(contextMenu)) {
        hideContextMenu();
      }
      if (activeDialog && !path.includes(activeDialog)) {
        hideDialog();
      }
    },
    true
  );

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      hideDialog();
      hideContextMenu();
      closeMenus();
    }
  });

  document.addEventListener(
    "dragover",
    (event) => {
      if (!draggedItem) {
        return;
      }
      syncDragOpenToPoint(event.clientX, event.clientY);
    },
    true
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

  window.addEventListener("resize", scheduleResizeSync, { passive: true });
  window.visualViewport?.addEventListener("resize", scheduleResizeSync, { passive: true });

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
      hideContextMenu();
      hideDialog();
    },
    resetTransient() {
      window.clearTimeout(closeTimer);
      cancelDragOpen();
      closeTimer = null;
      draggedItem = null;
      openMenuPath = [];
      hideContextMenu();
      hideDialog();
      clearDropTargets();
      shell.classList.remove("menus-open");
      renderPopups();
    },
    isPointInside,
    hasOpenMenus() {
      return openMenuPath.length > 0;
    },
    isDragging() {
      return Boolean(draggedItem);
    },
    getBarPosition: currentBarPosition,
    getSettings() {
      return state?.settings || null;
    },
    destroy() {
      window.cancelAnimationFrame(zoomSyncFrame);
    }
  };
}
