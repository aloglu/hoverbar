export function buildItemMap(items, map = new Map()) {
  for (const item of items ?? []) {
    map.set(item.id, item);
    buildItemMap(item.children, map);
  }
  return map;
}

export function buildPathChain(pathKey) {
  const parts = pathKey.split(".");
  return parts.map((_, index) => parts.slice(0, index + 1).join("."));
}

export function findItemByPath(items, pathKey) {
  const indexes = pathKey.split(".").map((part) => Number(part));
  let list = items ?? [];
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

export function findPathById(id, items = [], prefix = "") {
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

export function restoreFolderPath(openPath, previousItems, nextItems) {
  for (const path of [...openPath].reverse()) {
    const folder = findItemByPath(previousItems, path);
    if (folder?.type === "folder") {
      const nextPath = findPathById(folder.id, nextItems);
      if (nextPath !== null) {
        const nextFolder = findItemByPath(nextItems, nextPath);
        if (nextFolder?.type === "folder" && nextFolder.children?.length > 0) {
          return buildPathChain(nextPath);
        }
      }
    }
  }
  return [];
}

export function positionSubmenu(parent, anchorTop, menu, viewport, { gap, padding, scale }) {
  const viewportHeight = Math.max(0, viewport.height - padding * 2);
  const viewportWidth = Math.max(0, viewport.width - padding * 2);
  const top = Math.max(padding, Math.min(anchorTop, viewport.height - Math.min(menu.height, viewportHeight) - padding));
  const leftSpace = Math.max(0, parent.left - gap - padding);
  const rightSpace = Math.max(0, viewport.width - parent.right - gap - padding);
  const opensRight = rightSpace >= menu.width || (leftSpace < menu.width && rightSpace >= leftSpace);
  const sideWidth = Math.min(menu.width, opensRight ? rightSpace : leftSpace);
  const minSideWidth = Math.min(menu.width, 120 * scale);

  if (sideWidth >= minSideWidth) {
    return {
      left: opensRight ? parent.right + gap : parent.left - gap - sideWidth,
      top,
      width: sideWidth,
      maxHeight: viewportHeight
    };
  }

  const above = parent.top - gap - padding;
  const below = viewport.height - parent.bottom - gap - padding;
  const width = Math.min(menu.width, viewportWidth);
  const left = Math.max(padding, Math.min(parent.left, viewport.width - width - padding));
  const verticalSpace = Math.max(above, below);
  if (verticalSpace >= Math.min(menu.height, 80 * scale)) {
    return {
      left,
      top: below >= above ? parent.bottom + gap : parent.top - gap - Math.min(menu.height, above),
      width,
      maxHeight: verticalSpace
    };
  }

  // Keep the submenu usable when the viewport cannot show both panels separately.
  return { left, top, width, maxHeight: viewportHeight };
}

export function expandRect(rect, amount) {
  return {
    left: rect.left - amount,
    right: rect.right + amount,
    top: rect.top - amount,
    bottom: rect.bottom + amount
  };
}

export function pointInRect(x, y, rect) {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

export function rectsOverlap(a, b) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

const DOM_DELTA_LINE = typeof WheelEvent !== "undefined" ? WheelEvent.DOM_DELTA_LINE : 1;
const DOM_DELTA_PAGE = typeof WheelEvent !== "undefined" ? WheelEvent.DOM_DELTA_PAGE : 2;

export function normalizeWheelDelta(event, itemHeight) {
  const dominantDelta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX;

  if (event.deltaMode === DOM_DELTA_LINE) {
    return dominantDelta * itemHeight;
  }

  if (event.deltaMode === DOM_DELTA_PAGE) {
    return dominantDelta * itemHeight * 3;
  }

  return dominantDelta;
}

export function isPlainPrimaryClick(event) {
  return event.button === 0 && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}
