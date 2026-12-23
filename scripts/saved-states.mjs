// Each picture opens a fresh window. Keep collapse and example browser copies out of the shared seed.
const tasks = "**/api/suitability/tasks";
const categories = async page => {
  await page.locator(".keep").first().waitFor();
  if (await page.locator(".dock").isVisible()) await page.locator(".dock .pick").click();
};
async function editor(page) {
  await categories(page);
  await page.getByRole("button", { name: "Edit categories" }).click();
  await page.locator("dialog[open] .cat").first().waitFor();
}
export const savedStates = {
  category: { act: async page => {
    await categories(page);
    await page.locator(".list li button:visible", { hasText: "Development" }).first().click();
    await page.locator(".group h2", { hasText: "Business Related" }).waitFor({ state: "detached" });
  } },
  collapsed: {
    before: async (page, side) => {
      if (side !== "site") return;
      await page.route("**/api/suitability/layout", async route => {
        if (route.request().method() !== "PATCH") return route.continue();
        const { category_id } = route.request().postDataJSON();
        await route.fulfill({ json: { revision: 1, categories: { [category_id]: { collapsed: true, task_ids: [] } } } });
      });
    },
    act: async page => {
      await page.locator(".group h2 button").first().click();
      await page.locator(".group [aria-expanded=false]").first().waitFor();
    },
  },
  unmatched: { act: async page => {
    if (await page.locator(".dock").isVisible()) await page.locator(".dock .tap", { hasText: "Search" }).click();
    await page.locator(".find input").fill("no such comparison");
    await page.locator(".none-found").waitFor();
  } },
  emptySaved: { proto: "&state=empty", before: (page, side) => side === "site" && page.route(tasks, route => route.fulfill({ json: [] })) },
  waitingSaved: { proto: "&state=loading", before: (page, side) => side === "site" && page.addInitScript(() => {
    const request = window.fetch;
    window.fetch = (url, init) => url === "/api/suitability/tasks" ? new Promise(() => {}) : request(url, init);
  }) },
  downSaved: { proto: "&state=down", before: (page, side) => side === "site" && page.route(tasks, route => route.fulfill({ json: {} })) },
  localSaved: { proto: "&state=local", before: async (page, side) => {
    if (side !== "site") return;
    const copies = await Promise.all([0, 1, 2].map(async i => (await page.request.get(new URL("/api/suitability/tasks?taskId=sample-" + i, process.env.BASE_URL).href)).json()));
    copies[2].shared_deleted_at = new Date().toISOString();
    await page.addInitScript(data => localStorage.setItem("model-benchmarks:suitability:v1", JSON.stringify(data)), copies);
    await page.route(tasks, async route => {
      const rows = await (await route.fetch()).json();
      await route.fulfill({ json: rows.filter(row => !copies.some(c => c.task.id === row.task.id)) });
    });
  } },
  categories: { act: editor },
  askcat: { act: async page => {
    await editor(page);
    await page.locator("dialog[open] .cat button", { hasText: "Delete" }).first().click();
    await page.locator("dialog[open] .lead-in").waitFor();
  } },
};
