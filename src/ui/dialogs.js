import { browser } from "../shared/browser.js";

export function createDialogController({ popupLayer, setLayerPosition, onCloseMenus, getFocusRestorer }) {
  let activeDialog = null;
  let restoreDialogFocus = null;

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

  function mountDialog(dialog, item) {
    hideDialog();
    restoreDialogFocus = getFocusRestorer(item);
    onCloseMenus();
    dialog.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Escape") {
        event.preventDefault();
        hideDialog(true);
      }
    });
    dialog.addEventListener("keyup", (event) => {
      event.stopPropagation();
    });
    dialog.addEventListener("keypress", (event) => {
      event.stopPropagation();
    });
    activeDialog = dialog;
    popupLayer.append(activeDialog);
    reposition();
  }

  function reposition() {
    if (!activeDialog) {
      return;
    }
    const rect = activeDialog.getBoundingClientRect();
    setLayerPosition(
      activeDialog,
      Math.max(12, (document.documentElement.clientWidth - rect.width) / 2),
      Math.max(12, (document.documentElement.clientHeight - rect.height) / 2)
    );
  }

  function hideDialog(restoreFocus = false) {
    const restore = restoreDialogFocus;
    activeDialog?.remove();
    activeDialog = null;
    restoreDialogFocus = null;
    if (restoreFocus) {
      restore?.();
    }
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
    const saveBtn = createDialogButton("Save", "submit", { primary: true });
    actions.append(
      createDialogButton("Cancel", "button", { action: "cancel" }),
      saveBtn
    );

    form.append(titleField);
    if (item.type === "bookmark") {
      form.append(createDialogField("URL", "url", { required: true }));
    }
    form.append(actions);

    form.elements.title.value = item.originalTitle ?? item.title ?? "";
    if (item.type === "bookmark") {
      form.elements.url.value = item.url || "";
    }

    form.addEventListener("click", (event) => {
      if (event.target?.dataset?.action === "cancel") {
        hideDialog(true);
      }
    });

    let submitting = false;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (submitting) {
        return;
      }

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

      submitting = true;
      saveBtn.disabled = true;
      browser.runtime
        .sendMessage({
          type: "hoverbar:update-bookmark",
          payload
        })
        .then((response) => {
          if (form !== activeDialog) return;
          if (!response?.ok) {
            submitting = false;
            saveBtn.disabled = false;
            showDialogError("Could not save changes.");
            return;
          }
          hideDialog();
          onCloseMenus();
        })
        .catch((error) => {
          if (form !== activeDialog) return;
          submitting = false;
          saveBtn.disabled = false;
          console.warn("Hoverbar bookmark update failed", error);
          showDialogError("Could not save changes.");
        });
    });

    mountDialog(form, item);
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
    const createBtn = createDialogButton("Create", "submit", { primary: true });
    actions.append(
      createDialogButton("Cancel", "button", { action: "cancel" }),
      createBtn
    );

    form.append(titleField, actions);

    form.addEventListener("click", (event) => {
      if (event.target?.dataset?.action === "cancel") {
        hideDialog(true);
      }
    });

    let submitting = false;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (submitting) {
        return;
      }

      const title = form.elements.title.value.trim();
      if (!title) {
        form.elements.title.focus();
        return;
      }

      submitting = true;
      createBtn.disabled = true;
      browser.runtime
        .sendMessage({
          type: "hoverbar:create-folder",
          payload: { parentId, index, title }
        })
        .then((response) => {
          if (form !== activeDialog) return;
          if (!response?.ok) {
            submitting = false;
            createBtn.disabled = false;
            showDialogError("Could not create folder.");
            return;
          }
          hideDialog();
        })
        .catch((error) => {
          if (form !== activeDialog) return;
          submitting = false;
          createBtn.disabled = false;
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
        hideDialog(true);
      }
    });

    let submitting = false;
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (submitting) {
        return;
      }

      submitting = true;
      deleteBtn.disabled = true;
      browser.runtime
        .sendMessage({
          type: "hoverbar:remove-bookmark",
          payload: {
            id: item.id,
            type: item.type
          }
        })
        .then((response) => {
          if (form !== activeDialog) return;
          if (!response?.ok) {
            submitting = false;
            deleteBtn.disabled = false;
            showDialogError("Could not delete item.");
            return;
          }
          hideDialog();
          onCloseMenus();
        })
        .catch((error) => {
          if (form !== activeDialog) return;
          submitting = false;
          deleteBtn.disabled = false;
          console.warn("Hoverbar bookmark delete failed", error);
          showDialogError("Could not delete item.");
        });
    });

    mountDialog(form, item);
    deleteBtn.focus();
  }

  return {
    getActiveDialog() {
      return activeDialog;
    },
    reposition,
    hideDialog,
    showEditDialog,
    showCreateFolderDialog,
    showDeleteConfirmDialog
  };
}
