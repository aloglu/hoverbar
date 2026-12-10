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
