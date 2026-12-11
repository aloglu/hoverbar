export function createContextMenuController({
  contextMenu,
  setLayerPosition,
  getState,
  supportsSeparators,
  canBookmarkCurrentPage,
  actions
}) {
  let origin = null;
  let keyboardTrigger = null;

  function hideContextMenu(restoreFocus = false) {
    if (contextMenu) {
      contextMenu.hidden = true;
    }
    if (restoreFocus) {
      keyboardTrigger?.()?.focus({ preventScroll: true });
    }
    origin = null;
    keyboardTrigger = null;
  }

  contextMenu?.addEventListener("keydown", (event) => {
    const buttons = [...contextMenu.querySelectorAll("button:not(:disabled)")];
    const index = buttons.indexOf(event.target);
    if (event.key === "Tab") {
      hideContextMenu(true);
      return;
    }
    let target;
    switch (event.key) {
      case "ArrowDown":
        target = buttons[(index + 1) % buttons.length];
        break;
      case "ArrowUp":
        target = buttons[(index - 1 + buttons.length) % buttons.length];
        break;
      case "Home":
        target = buttons[0];
        break;
      case "End":
        target = buttons.at(-1);
        break;
      case "Escape":
        hideContextMenu(true);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    target?.focus();
  });

  function createContextAction(label, action, disabled = false) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "hoverbar-context-action";
    button.textContent = label;
    button.disabled = disabled;
    button.addEventListener("click", () => {
      hideContextMenu(true);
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

  function showContextMenu(item, clientX, clientY, trigger = null) {
    if (!contextMenu) {
      return;
    }

    const state = getState();
    const canDivider = supportsSeparators();
    const canBookmarkPage = canBookmarkCurrentPage();
    const entries = [];

    if (!item) {
      if (canBookmarkPage) {
        entries.push(createContextAction("Bookmark Current Page", () => actions.bookmarkCurrentPage(state?.toolbarRootId)));
      }
      entries.push(createContextAction("New Folder…", () => actions.showCreateFolderDialog(state?.toolbarRootId)));
    } else if (item.type === "bookmark") {
      entries.push(
        createContextAction("Open in New Tab", () => actions.openItem(item, "tab")),
        createContextAction("Open in New Window", () => actions.openItem(item, "window")),
        createContextSeparator(),
        createContextAction("Edit Bookmark", () => actions.showEditDialog(item)),
        createContextSeparator()
      );
      if (canBookmarkPage) {
        entries.push(
          createContextAction("Bookmark Current Page Here", () =>
            actions.bookmarkCurrentPage(item.parentId, Number.isInteger(item.index) ? item.index + 1 : undefined)
          )
        );
      }
      entries.push(
        createContextAction("New Folder Here…", () =>
          actions.showCreateFolderDialog(item.parentId, Number.isInteger(item.index) ? item.index + 1 : undefined)
        )
      );
      if (canDivider) {
        entries.push(
          createContextSeparator(),
          createContextAction("Add Divider Before", () => actions.addSeparatorNear(item, "before")),
          createContextAction("Add Divider After", () => actions.addSeparatorNear(item, "after"))
        );
      }
      entries.push(
        createContextSeparator(),
        createContextAction("Delete Bookmark", () => actions.showDeleteConfirmDialog(item))
      );
    } else if (item.type === "folder") {
      entries.push(
        createContextAction("Edit Folder", () => actions.showEditDialog(item)),
        createContextSeparator()
      );
      if (canBookmarkPage) {
        entries.push(
          createContextAction("Bookmark Current Page Inside", () => actions.bookmarkCurrentPage(item.id))
        );
      }
      entries.push(
        createContextAction("New Folder Inside…", () => actions.showCreateFolderDialog(item.id))
      );
      if (canDivider) {
        entries.push(
          createContextSeparator(),
          createContextAction("Add Divider Before", () => actions.addSeparatorNear(item, "before")),
          createContextAction("Add Divider After", () => actions.addSeparatorNear(item, "after")),
          createContextAction("Add Divider Inside", () => actions.addSeparatorInside(item))
        );
      }
      entries.push(
        createContextSeparator(),
        createContextAction("Delete Folder", () => actions.showDeleteConfirmDialog(item))
      );
    } else {
      if (canDivider) {
        entries.push(
          createContextAction("Add Divider Before", () => actions.addSeparatorNear(item, "before")),
          createContextAction("Add Divider After", () => actions.addSeparatorNear(item, "after")),
          createContextSeparator()
        );
      }
      entries.push(createContextAction("Delete Divider", () => actions.showDeleteConfirmDialog(item)));
    }

    contextMenu.replaceChildren(...entries);
    contextMenu.hidden = false;
    contextMenu.scrollTop = 0;
    origin = { x: clientX, y: clientY };
    keyboardTrigger = trigger;
    reposition();
    if (trigger) {
      contextMenu.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
    }
  }

  function reposition() {
    if (!origin || contextMenu.hidden) {
      return;
    }
    contextMenu.style.left = "0px";
    const rect = contextMenu.getBoundingClientRect();
    const padding = 8;
    const left = Math.min(origin.x, document.documentElement.clientWidth - rect.width - padding);
    const top = Math.min(origin.y, document.documentElement.clientHeight - rect.height - padding);
    setLayerPosition(contextMenu, Math.max(padding, left), Math.max(padding, top));
  }

  return {
    showContextMenu,
    hideContextMenu,
    reposition
  };
}
