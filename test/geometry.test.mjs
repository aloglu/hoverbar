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
  pointInRect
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

test("rect, wheel, and click helpers compute expected values", () => {
  const rect = expandRect({ left: 10, right: 50, top: 20, bottom: 40 }, 5);
  assert.deepEqual(rect, { left: 5, right: 55, top: 15, bottom: 45 });
  assert.equal(pointInRect(5, 15, rect), true);
  assert.equal(pointInRect(4, 15, rect), false);

  assert.equal(normalizeWheelDelta({ deltaX: 2, deltaY: 12, deltaMode: 0 }, 36), 12);
  assert.equal(normalizeWheelDelta({ deltaX: 0, deltaY: 2, deltaMode: 1 }, 36), 72);
  assert.equal(normalizeWheelDelta({ deltaX: 0, deltaY: -1, deltaMode: 2 }, 36), -108);

  assert.equal(isPlainPrimaryClick({ button: 0, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }), true);
  assert.equal(isPlainPrimaryClick({ button: 0, altKey: false, ctrlKey: true, metaKey: false, shiftKey: false }), false);
  assert.equal(isPlainPrimaryClick({ button: 1, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }), false);
});
