import assert from "node:assert/strict";
import test from "node:test";
import { ComparisonConflictError, NoAnswerError } from "../src/lib/comparison-api";
import { summarizeComparison } from "../src/lib/comparison-draft";
import { afterAssignment, createSavedLibrary } from "../src/lib/saved-categories";
import { validateCategoryName } from "../src/lib/suitability-categories";
import { SAVED_TASK_LAYOUT_STORAGE_KEY as key, type SavedTaskLayout, type SavedTaskLayoutOperation } from "../src/lib/suitability-layout";
import { build, draft, fakeServer, installBrowser, tab } from "./comparison-helpers";

const date = "2020-01-01T00:00:00.000Z";
const cat = { id: "real", name: "No category", normalized_name: "no category", created_at: date, updated_at: date };
const move = { type: "move", taskId: "a", direction: "down" } as const;
const collapse = { type: "collapse" } as const;
const fail = async (): Promise<never> => { throw new NoAnswerError("No answer."); };
function copy(id: string, named = true) {
  const value = build(draft(id, { category: named ? cat : null }));
  return { ...value, task: { ...value.task, id, updated_at: date } };
}

function setup(rows = [copy("a"), copy("b")], copies = [copy("c")]) {
  const db = installBrowser();
  copies.forEach(db.put);
  const calls: SavedTaskLayoutOperation[] = [];
  let layout: SavedTaskLayout = { revision: 4, categories: {} };
  let reads = 0;
  const api = {
    categories: async () => [cat], list: async () => rows.map(summarizeComparison),
    createCategory: async (name: string) => {
      const valid = validateCategoryName(name);
      if (valid.normalizedName === cat.normalized_name) throw new ComparisonConflictError("A category with this name already exists.");
      return { ...cat, id: "new", name: valid.name };
    },
    renameCategory: async (id: string, name: string) => ({ ...cat, id, name }),
    deleteCategory: async () => {}, assignCategory: async (_id: string, category_id: string | null, revision: number) =>
      ({ category_id, category_name: category_id ? cat.name : null, updated_at: "2021-01-01T00:00:00.000Z", category_revision: revision + 1 }),
    readLayout: async () => { reads++; return layout; },
    changeLayout: async (op: SavedTaskLayoutOperation) => {
      calls.push(op);
      if (layout.revision !== op.expected_revision) throw new ComparisonConflictError("Stale.");
      const entry = layout.categories.real ?? { task_ids: ["a", "b"], collapsed: false };
      return layout = { revision: layout.revision + 1, categories: { real: { ...entry,
        ...(op.type === "move" ? { task_ids: op.task_ids } : { collapsed: op.collapsed }) } } };
    },
  };
  const open = () => createSavedLibrary(rows.map(summarizeComparison), copies, { api });
  const library = open();
  return { db, api, calls, open, library, order: library.order, reads: () => reads,
    stale: () => { layout = { revision: 8, categories: { real: { task_ids: ["b", "a"], collapsed: true } } }; } };
}
const ids = (order: ReturnType<typeof setup>["order"]) => order.groups().groups[0].tasks.map(row => row.task.id);

for (const action of [move, collapse]) {
  test(action.type + " ignores search and overlap, writes both stores and survives reopening", async () => {
    const { order, calls, open, db, library } = setup();
    await library.loadCategories();
    await order.load();
    assert.equal(await order.change("real", action, "a"), false);
    const pending = order.change("real", action);
    const competing = await Promise.all([order.change("real", move), order.change("real", collapse), library.assign("a", null)]);
    assert.deepEqual(competing, [false, false, undefined]);
    assert.ok(await pending);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], { category_id: "real", expected_revision: 4, ...(action.type === "move"
      ? { type: "move", task_ids: ["b", "a"] } : { type: "collapse", collapsed: true }) });
    const saved = JSON.parse(db.old.get(key)!).categories.real;
    assert.deepEqual(saved.task_ids, action.type === "move" ? ["b", "a", "c"] : ["a", "b", "c"]);
    const reopened = open().order;
    await reopened.load();
    assert.deepEqual(ids(reopened), saved.task_ids);
    assert.equal(reopened.groups().groups[0].collapsed, action.type === "collapse");
    assert.equal(reopened.groups("a").groups[0].collapsed, false);
  });

  test(action.type + " rolls back on conflict, reloads and retries with the new revision", async () => {
    const { order, reads, calls, stale, db } = setup();
    await order.load();
    stale();
    assert.equal(await order.change("real", action), false);
    assert.equal(reads(), 2);
    assert.equal(db.old.has(key), false);
    assert.ok(order.error);
    assert.deepEqual(ids(order), ["b", "a", "c"]);
    assert.ok(order.groups().groups[0].collapsed);
    await order.change("real", collapse);
    assert.equal(calls[1].expected_revision, 8);
  });

  test(action.type + " refuses a full store before sending a mixed change", async () => {
    const { order, calls } = setup();
    await order.load();
    localStorage.setItem = () => { throw new Error("Full"); };
    assert.equal(await order.change("real", action), false);
    assert.match(order.error, /browser/);
    assert.deepEqual(ids(order), ["a", "b", "c"]);
    assert.equal(order.groups().groups[0].collapsed, false);
    assert.equal(calls.length, 0);
  });
}

test("a real No category stays separate through rename, order, collapse, reload and deletion", async () => {
  const { library, order, calls, open, db } = setup([copy("a", false), copy("b", false), copy("d"), copy("e")]);
  await library.loadCategories();
  await order.load();
  assert.deepEqual(order.groups().groups.map(g => g.name), ["No category", "No category"]);
  await order.change(null, move);
  await order.change(null, collapse);
  assert.equal(calls.length, 0);
  assert.equal(JSON.parse(db.old.get(key)!).categories.__uncategorized__.collapsed, true);
  await order.change("real", { ...move, taskId: "d" });
  await library.saveCategory("Renamed", "real");
  assert.equal(library.items().find(r => r.summary.task.id === "c")?.localComparison?.category_name, "Renamed");
  assert.deepEqual(order.groups().groups.map(g => g.name), ["Renamed", "No category"]);
  const again = open().order;
  await again.load();
  const group = again.groups().groups[1];
  assert.ok(group.collapsed);
  assert.deepEqual(group.tasks.map(t => t.task.id), ["b", "a"]);
  await library.deleteCategory("real");
  assert.equal(order.groups().groups.length, 1);
  assert.ok(library.items().every(r => r.summary.task.category_id === null));
});

test("separate load failures preserve carried names, newest first and retry", async () => {
  const newer = copy("z");
  newer.task.updated_at = "2022-01-01T00:00:00.000Z";
  const { library, api, order } = setup([copy("a"), newer], []);
  const original = { ...api };
  api.categories = api.readLayout = fail;
  await Promise.all([library.loadCategories(), order.load()]);
  assert.ok(library.error && order.error);
  assert.deepEqual(ids(order), ["z", "a"]);
  assert.equal(order.groups().groups[0].id, "real");
  assert.equal(order.groups().groups[0].name, cat.name);
  assert.equal(await library.assign("a", null), undefined);
  assert.equal(await order.change("real", collapse), false);
  Object.assign(api, original);
  await library.loadCategories();
  assert.ok(await library.assign("a", null));
  assert.ok(order.error);
  await order.load();
  assert.equal(order.error, "");
});

test("server name errors stay visible and a lost create reply reloads the confirmed list", async () => {
  const { library, api } = setup();
  await library.loadCategories();
  for (const [name, message] of [["  ", "Enter a category name."], ["a".repeat(61), "Category names must be 60 characters or fewer."],
    ["NO   Category", "A category with this name already exists."], ["Uncategorized", "Uncategorized is reserved for tasks without a category."]]) {
    await library.saveCategory(name);
    assert.equal(library.error, message);
  }
  const create = api.createCategory;
  api.createCategory = async name => {
    const added = await create(name);
    api.categories = async () => [cat, added];
    return fail();
  };
  const first = library.saveCategory("New");
  assert.equal(await library.saveCategory("New"), undefined);
  await first;
  assert.deepEqual(library.categories?.map(c => c.name), ["New", cat.name]);
  assert.ok(library.error);
});

for (const operation of ["save", "remove"]) test("assignment carries the new version and revision to " + operation, async () => {
  const original = copy("a");
  const { library, api } = setup([original], []);
  await library.loadCategories();
  const server = fakeServer(), flows = tab(server);
  const assign = api.assignCategory;
  api.assignCategory = async (...args) => {
    const { updated_at, ...fields } = await assign(...args);
    server.put({ ...original, ...fields, task: { ...original.task, updated_at } });
    return { ...fields, updated_at };
  };
  const row = await library.assign("a", null);
  assert.ok(row);
  const open = afterAssignment({ comparison: original, shared: date, inBrowser: null, place: "shared" }, row);
  assert.equal(open.comparison.category_revision, 1);
  assert.equal(open.shared, server.get("a")?.task.updated_at);
  if (operation === "save") assert.equal((await flows.save(open, open.comparison)).status, "shared");
  else assert.equal((await flows.remove(open)).status, "deleted");
  assert.equal(server.requests[0].body.expected_updated_at, open.shared);
});

test("browser assignment won't overwrite an edit, revive a deletion or report a failed save", async () => {
  const { library, db } = setup([], [copy("c")]);
  await library.loadCategories();
  db.full = true;
  assert.equal(await library.assign("c", null), undefined);
  assert.ok(library.error);
  assert.equal(library.items()[0].summary.task.category_id, "real");
  db.full = false;
  const newer = copy("c");
  newer.task.updated_at = "2022-01-01T00:00:00.000Z";
  db.put(newer);
  assert.equal(await library.assign("c", null), undefined);
  assert.deepEqual(db.get("c"), newer);
  const empty = installBrowser();
  assert.equal(await library.assign("c", null), undefined);
  assert.equal(empty.get("c"), undefined);
  empty.put(copy("c"));
  assert.ok(await library.assign("c", null));
  assert.equal(empty.get("c")?.category_id, null);
});

test("lost layout reply reloads confirmed state and a refused retry preserves the prior browser order", async () => {
  const { api, order, db, open, calls } = setup();
  await order.load();
  await order.change("real", { ...move, taskId: "b" });
  assert.deepEqual(ids(order), ["a", "c", "b"]);
  const before = db.old.get(key);
  const change = api.changeLayout;
  api.changeLayout = async op => { await change(op); return fail(); };
  assert.equal(await order.change("real", collapse), false);
  assert.equal(db.old.get(key), before);
  assert.ok(order.groups().groups[0].collapsed);
  const again = open().order;
  await again.load();
  assert.ok(again.groups().groups[0].collapsed);
  assert.deepEqual(ids(again), ["a", "c", "b"]);
  assert.equal(calls.length, 2);
  api.readLayout = api.changeLayout = fail;
  assert.equal(await again.change("real", move), false);
  assert.deepEqual(ids(again), ["a", "c", "b"]);
  assert.equal(db.old.get(key), before);
});

test("failed reads and late failures never erase another tab's layout", async () => {
  const { api, order, db } = setup();
  const other = JSON.stringify({ revision: 0, categories: { real: { task_ids: ["c", "a", "b"], collapsed: true } } });
  db.old.set(key, other);
  const get = localStorage.getItem;
  localStorage.getItem = () => { throw new Error("Blocked"); };
  await order.load();
  localStorage.getItem = get;
  assert.equal(await order.change("real", move), false);
  assert.equal(db.old.get(key), other);
  api.changeLayout = async () => { db.old.set(key, other); return fail(); };
  assert.equal(await order.change("real", move), false);
  assert.equal(db.old.get(key), other);
  assert.deepEqual(ids(order), ["c", "a", "b"]);
});

test("a lost assignment reply reloads before retry and doesn't write twice", async () => {
  const { api, library } = setup([copy("a")], []);
  await library.loadCategories();
  let writes = 0;
  api.assignCategory = async () => {
    writes++;
    api.list = async () => [summarizeComparison({ ...copy("a", false), category_revision: 1 })];
    return fail();
  };
  const pending = library.assign("a", null);
  assert.equal(await library.deleteCategory("real"), undefined);
  await pending;
  assert.ok(library.error);
  assert.equal((await library.assign("a", null))?.summary.task.category_revision, 1);
  assert.equal(writes, 1);
});

test("browser-only named groups restore duplicate-free order even without a shared layout", async () => {
  const { api, order, db, calls, open } = setup([], [copy("a"), copy("b")]);
  db.old.set(key, JSON.stringify({ revision: 0, categories: { real: { task_ids: ["a", "a", "gone"], collapsed: false } } }));
  api.readLayout = fail;
  await order.load();
  assert.deepEqual(ids(order), ["a", "b"]);
  await order.change("real", move);
  await order.change("real", collapse);
  const again = open().order;
  await again.load();
  assert.deepEqual(ids(again), ["b", "a"]);
  assert.ok(again.groups().groups[0].collapsed);
  assert.equal(calls.length, 0);
});

test("a missing carried name does not mask a name on another comparison with the same id", async () => {
  const { api, library, order } = setup([{ ...copy("a"), category_name: " " }, copy("b")], []);
  api.categories = fail;
  await library.loadCategories();
  assert.equal(order.groups().groups[0].name, cat.name);
  assert.equal(order.groups().groups.length, 1);
});

test("storage failure during rollback still restores the screen and reloads the server", async () => {
  const { order, api, reads } = setup();
  await order.load();
  api.changeLayout = async () => {
    localStorage.removeItem = () => { throw new Error("Blocked"); };
    return fail();
  };
  assert.equal(await order.change("real", move), false);
  assert.deepEqual(ids(order), ["a", "b", "c"]);
  assert.match(order.error, /restore/);
  assert.equal(reads(), 2);
});

test("Saved groups and the category picker put Shelf 2 before Shelf 10 even after a rename", async () => {
  const shelves = ["10", "2"].map(id => ({ ...cat, id, name: "Shelf " + id }));
  const { api, library, order } = setup(shelves.map(({ id, name }) =>
    ({ ...copy(id), category_id: id, category_name: name })), []);
  api.categories = async () => shelves;
  const names = () => order.groups().groups.map(group => group.name);
  assert.deepEqual(names(), ["Shelf 2", "Shelf 10"]);
  await library.loadCategories();
  assert.deepEqual(library.categories?.map(c => c.name), names());
  await library.saveCategory("Shelf 11", "2");
  assert.deepEqual(names(), ["Shelf 10", "Shelf 11"]);
  assert.deepEqual(library.categories?.map(c => c.name), names());
});

test("a damaged browser order starts over and can be changed, and the old bare form still counts", async () => {
  const { db, open, order } = setup([], [copy("a", false), copy("b", false)]);
  const none = "__uncategorized__";
  for (const damaged of ["{oops", "null", '{"revision":0,"categories":{"real":{"task_ids":"a"}}}']) {
    db.old.set(key, damaged);
    await order.load();
    assert.equal(order.error, "");
    assert.deepEqual(ids(order), ["a", "b"]);
    assert.equal(await order.change(null, move), true, damaged);
    assert.deepEqual(JSON.parse(db.old.get(key)!).categories[none].task_ids, ["b", "a"]);
  }
  db.old.set(key, JSON.stringify({ [none]: { task_ids: ["b", "a"], collapsed: true } }));
  const { order: bare } = open();
  await bare.load();
  assert.deepEqual([ids(bare), bare.groups().groups[0].collapsed], [["b", "a"], true]);
});

test("deleting a category again after a lost answer succeeds", async () => {
  const { api, library } = setup();
  await library.loadCategories();
  api.deleteCategory = async () => { api.categories = async () => []; return fail(); };
  assert.equal(await library.deleteCategory("real"), undefined);
  assert.equal(await library.deleteCategory("real"), true);
  assert.equal(library.error, "");
});
