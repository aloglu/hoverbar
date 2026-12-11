import test from "node:test";
import assert from "node:assert/strict";
import {
  buildItemMap,
  buildPathChain,
  expandRect,
  findItemByPath,
  findPathById,
  isPlainPrimaryClick,
  normalizeWheelDelta,
  pointInRect,
  positionSubmenu,
  rectsOverlap,
  restoreFolderPath
} from "../src/ui/geometry.js";

const TREE = [
  { id: "1", type: "bookmark", title: "Home" },
  {
    id: "2",
    type: "folder",
    title: "Dev",
    children: [
      { id: "3", type: "bookmark", title: "Docs" },
      {
        id: "4",
        type: "folder",
        title: "Tools",
        children: [{ id: "5", type: "bookmark", title: "CI" }]
      }
    ]
  }
];

test("tree lookup and path helpers resolve nested items", () => {
  const map = buildItemMap(TREE);
  assert.equal(map.size, 5);
  assert.equal(map.get("5")?.title, "CI");

  assert.deepEqual(buildPathChain("1.1.0"), ["1", "1.1", "1.1.0"]);
  assert.equal(findItemByPath(TREE, "1.1.0")?.id, "5");
  assert.equal(findItemByPath(TREE, "9.0"), null);
  assert.equal(findPathById("5", TREE), "1.1.0");
  assert.equal(findPathById("missing", TREE), null);
});

test("open folders are restored by identity when bookmarks move", () => {
  const open = ["1", "1.1"];
  const inserted = { id: "6", type: "folder", children: [] };
  const moved = [inserted, ...TREE];
  assert.deepEqual(restoreFolderPath(open, TREE, moved), ["2", "2.1"]);
  const withoutSubfolder = [TREE[0], { ...TREE[1], children: [TREE[1].children[0]] }];
  assert.deepEqual(restoreFolderPath(open, TREE, withoutSubfolder), ["1"]);
  const emptiedSubfolder = [
    TREE[0],
    { ...TREE[1], children: [TREE[1].children[0], { ...TREE[1].children[1], children: [] }] }
  ];
  assert.deepEqual(restoreFolderPath(open, TREE, emptiedSubfolder), ["1"]);
  assert.deepEqual(restoreFolderPath(open, TREE, [inserted]), []);
});

test("submenus keep a gap from the parent panel on either side", () => {
  const rules = { gap: 8, padding: 8, scale: 1 };
  const menu = { width: 240, height: 120 };
  const parent = { left: 32, right: 252, top: 50, bottom: 230 };
  const viewport = { width: 680, height: 400 };
  assert.deepEqual(positionSubmenu(parent, 70, menu, viewport, rules), {
    left: 260, top: 70, width: 240, maxHeight: 384
  });

  const nearRight = { ...parent, left: 268, right: 488 };
  const onLeft = positionSubmenu(nearRight, 70, menu, viewport, rules);
  assert.equal(nearRight.left - onLeft.left - onLeft.width, rules.gap);
  assert.equal(onLeft.width, menu.width);

  const compact = { width: 496, height: 400 };
  const centered = { ...parent, left: 251, right: 471 };
  const squeezed = positionSubmenu(centered, 70, menu, compact, rules);
  assert.equal(centered.left - squeezed.left - squeezed.width, rules.gap);
  assert.equal(squeezed.width, 235);

  const portrait = { width: 280, height: 550 };
  const narrow = positionSubmenu(parent, 70, menu, portrait, rules);
  assert.equal(narrow.top - parent.bottom, rules.gap);
  assert.equal(narrow.width, menu.width);
});

test("rect, wheel, and click helpers compute expected values", () => {
  const rect = expandRect({ left: 10, right: 50, top: 20, bottom: 40 }, 5);
  assert.deepEqual(rect, { left: 5, right: 55, top: 15, bottom: 45 });
  assert.equal(pointInRect(5, 15, rect), true);
  assert.equal(pointInRect(4, 15, rect), false);
  assert.equal(rectsOverlap(rect, { left: 8, right: 12, top: 30, bottom: 45 }), true);
  assert.equal(rectsOverlap(rect, { left: rect.right, right: rect.right + 4, top: 15, bottom: 30 }), false);
  assert.equal(rectsOverlap(rect, { left: 8, right: 12, top: -10, bottom: rect.top }), false);

  assert.equal(normalizeWheelDelta({ deltaX: 2, deltaY: 12, deltaMode: 0 }, 36), 12);
  assert.equal(normalizeWheelDelta({ deltaX: 0, deltaY: 2, deltaMode: 1 }, 36), 72);
  assert.equal(normalizeWheelDelta({ deltaX: 0, deltaY: -1, deltaMode: 2 }, 36), -108);

  assert.equal(isPlainPrimaryClick({ button: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }), true);
  assert.equal(isPlainPrimaryClick({ button: 0, altKey: false, ctrlKey: true, metaKey: false, shiftKey: false }), false);
  assert.equal(isPlainPrimaryClick({ button: 1, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }), false);
});
