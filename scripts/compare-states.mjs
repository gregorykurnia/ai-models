// Both pages go through the real pickers, including the prototype's debounced search.
export async function prepareCompare(page, state) {
  const box = page.locator("dialog[open]");
  const done = async () => {
    await box.locator(".bar button").click();
    await box.waitFor({ state: "hidden" });
  };
  await page.locator(".begin li").first().locator("button").click();
  for (const text of ["Intelligence Index", "Terminal-Bench"]) {
    await box.locator(".cos label", { hasText: text }).locator("input").check();
  }
  await done();
  await page.locator(".begin .go").waitFor();
  if (state === "chosen") return;
  await page.locator(".begin li").last().locator("button").first().click();
  await box.locator("input[type=search]").fill(state === "none" ? "gpt-4o" : "opus 5.6 max, astra max, astra persistent, gemini 4 hydrogen low, gpt-4o mini");
  await box.locator(".mini button", { hasText: /^Add \d+ matches/ }).click();
  await done();
  await page.locator(".weigh").waitFor();
  const phone = await page.locator(".dock").isVisible();
  if (state === "off" || state === "zero") {
    if (phone) await page.locator(".dock .pick").click();
    const fields = (phone ? box : page.locator(".side")).locator(".ws input");
    await fields.first().fill(state === "off" ? "10" : "0");
    if (state === "zero") {
      await fields.last().fill("0");
      if (phone) await done();
    }
  }
  if (state === "cost" || state === "none") {
    if (phone) {
      await page.locator(".dock button", { hasText: "Order" }).click();
      await box.locator(".pickrow button", { hasText: state === "cost" ? "Cheapest first" : "Ranked in all" }).click();
      await done();
    } else if (state === "cost") await page.locator(".tools select").selectOption("cost");
    else await page.locator(".tick input").check();
  }
  await page.evaluate(() => scrollTo(0, 0));
}

export const compareStates = Object.fromEntries(["chosen", "live", "off", "zero", "cost", "none"].map(state =>
  [state, { act: page => prepareCompare(page, state) }]));
