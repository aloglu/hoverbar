import { browser, IS_FIREFOX } from "../shared/browser.js";
import { destinationIndex } from "../shared/bookmarks.js";
import { buildPathChain, expandRect, findPathById, pointInRect } from "./geometry.js";

export function createDragDropController({
  mode,
  root,
  getState,
  getItemMap,
  isSidePosition,
  setOpenMenuPath,
  hideContextMenu
}) {
  let draggedItem = null;
  let dragOpenTimer = null;
  let dragOpenTargetId = null;

  function isDescendant(item, ancestorId) {
    const itemMap = getItemMap();
    let current = item;
    while (current?.parentId) {
      if (current.parentId === ancestorId) {
        return true;
      }
      current = itemMap.get(current.parentId);
    }
    return false;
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

  function clearDropTargets() {
    for (const element of root.querySelectorAll(".drop-before, .drop-after, .drop-inside")) {
      element.classList.remove("drop-before", "drop-after", "drop-inside");
    }
  }

  function markDropTarget(element, operation) {
    clearDropTargets();
    element.classList.add(`drop-${operation}`);
  }

  function cancelDragOpen(item = null) {
    if (item && dragOpenTargetId !== item.id) {
      return;
    }

    window.clearTimeout(dragOpenTimer);
    dragOpenTimer = null;
    dragOpenTargetId = null;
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

      const pathKey = findPathById(item.id, getState()?.items ?? []);
      if (pathKey) {
        setOpenMenuPath(buildPathChain(pathKey));
      }
      dragOpenTimer = null;
    }, 220);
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

  function syncDragOpenToPoint(clientX, clientY) {
    if (!draggedItem) {
      return;
    }

    const folderButton = folderButtonFromPoint(clientX, clientY);
    if (!folderButton) {
      cancelDragOpen();
      return;
    }

    const folder = getItemMap().get(folderButton.dataset.bookmarkId);
    if (canDropOn(folder)) {
      scheduleDragOpen(folder);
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
        // Firefox takes the destination index after removing the dragged item.
        index: destinationIndex(draggedItem, target, operation, IS_FIREFOX)
      }
    });
  }

  function bindDragEvents(element, item) {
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
  }

  return {
    bindDragEvents,
    syncDragOpenToPoint,
    isDragging() {
      return Boolean(draggedItem);
    },
    reset() {
      cancelDragOpen();
      draggedItem = null;
      clearDropTargets();
    }
  };
}
