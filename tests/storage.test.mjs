import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const storageSource = readFileSync(
  new URL("../src/lib/storage.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(storageSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
});
const storageModule = { exports: {} };
new Function("module", "exports", outputText)(
  storageModule,
  storageModule.exports,
);

const {
  fetchRemoteData,
  getCustomGroups,
  reorderNavItems,
  saveCustomGroups,
  sortNavItems,
  syncToRemote,
} = storageModule.exports;

const items = [
  { id: "a", title: "A", url: "https://a.example", group: "test", defaultOrder: 0 },
  { id: "b", title: "B", url: "https://b.example", group: "test", defaultOrder: 1 },
  { id: "c", title: "C", url: "https://c.example", group: "test", defaultOrder: 2 },
];

const ids = (values) => values.map(item => item.id);

test("旧数据默认继续按点击次数优先排序", () => {
  const result = sortNavItems(items, { a: 2, b: 8, c: 1 });

  assert.deepEqual(ids(result), ["b", "a", "c"]);
});

test("自动模式在点击次数相同时按默认顺序排序", () => {
  const shuffledItems = [items[2], items[0], items[1]];
  const result = sortNavItems(shuffledItems, { a: 3, b: 3, c: 3 }, "frequency");

  assert.deepEqual(ids(result), ["a", "b", "c"]);
});

test("手动模式忽略点击次数并严格使用保存顺序", () => {
  const manualItems = [
    { ...items[0], defaultOrder: 2 },
    { ...items[1], defaultOrder: 0 },
    { ...items[2], defaultOrder: 1 },
  ];
  const result = sortNavItems(manualItems, { a: 100, b: 0, c: 50 }, "manual");

  assert.deepEqual(ids(result), ["b", "c", "a"]);
});

test("手动模式将未纳入排序的新卡片放在已有顺序之后", () => {
  const newItem = { id: "new", title: "New", url: "https://new.example", group: "test" };
  const result = sortNavItems([newItem, ...items], { new: 999 }, "manual");

  assert.deepEqual(ids(result), ["a", "b", "c", "new"]);
});

test("排序不会修改调用方传入的原数组", () => {
  const originalIds = ids(items);

  sortNavItems(items, { c: 100 });

  assert.deepEqual(ids(items), originalIds);
});

test("拖拽重排生成连续手动顺序且不修改原数组", () => {
  const result = reorderNavItems(items, "a", "c");

  assert.deepEqual(ids(result), ["b", "c", "a"]);
  assert.deepEqual(result.map(item => item.defaultOrder), [0, 1, 2]);
  assert.deepEqual(ids(items), ["a", "b", "c"]);
});

test("拖拽没有有效目标时不生成任何变更", () => {
  assert.equal(reorderNavItems(items, "a", null), null);
  assert.equal(reorderNavItems(items, "a", "a"), null);
  assert.equal(reorderNavItems(items, "missing", "b"), null);
  assert.equal(reorderNavItems(items, "a", "missing"), null);
});

test("手动排序模式通过 localStorage 刷新后仍然保留", () => {
  const originalWindow = globalThis.window;
  const originalLocalStorage = globalThis.localStorage;
  const values = new Map();
  globalThis.window = {};
  globalThis.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };

  try {
    const groups = [{ id: "test", title: "Test", sortMode: "manual" }];
    saveCustomGroups(groups);

    assert.deepEqual(getCustomGroups(), groups);
  } finally {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
    if (originalLocalStorage === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = originalLocalStorage;
  }
});

test("手动排序模式通过云端同步负载完整往返", async () => {
  const originalFetch = globalThis.fetch;
  const groups = [{ id: "test", title: "Test", sortMode: "manual" }];
  let uploadedPayload;

  try {
    globalThis.fetch = async (_url, options) => {
      uploadedPayload = JSON.parse(options.body);
      return { ok: true };
    };

    assert.equal(await syncToRemote(items, "token", groups), true);
    assert.deepEqual(uploadedPayload.groups, groups);

    globalThis.fetch = async () => ({
      ok: true,
      json: async () => ({ items, groups }),
    });

    assert.deepEqual(await fetchRemoteData(), { items, groups });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
