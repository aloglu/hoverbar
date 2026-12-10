export function createContextMenuController({
  contextMenu,
  setLayerPosition,
  getState,
  supportsSeparators,
  canBookmarkCurrentPage,
  actions
}) {
  function hideContextMenu() {
    if (contextMenu) {
      contextMenu.hidden = true;
    }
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

  function showContextMenu(item, clientX, clientY) {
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
    contextMenu.style.left = "0px";
    contextMenu.style.top = "0px";

    const rect = contextMenu.getBoundingClientRect();
    const padding = 8;
    const left = Math.min(clientX, document.documentElement.clientWidth - rect.width - padding);
    const top = Math.min(clientY, document.documentElement.clientHeight - rect.height - padding);
    setLayerPosition(contextMenu, Math.max(padding, left), Math.max(padding, top));
  }

  return {
    showContextMenu,
    hideContextMenu
  };
}
