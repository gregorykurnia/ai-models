// Looks for faults in an open page: cut text, covered controls, text under 13 px, and axe's accessibility rules.
// scripts/shoot.mjs runs it on every page and adds the console errors.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

const axeSource = readFile(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

/**
 * `what` names the fault and stays the same at every width; `detail` has the numbers.
 * @param {import("playwright").Page} page
 * @returns {Promise<{ kind: string, what: string, detail?: string }[]>}
 */
export async function audit(page) {
  const found = await page.evaluate(lookForFaults);
  await page.evaluate(await axeSource);
  const violations = await page.evaluate(async () => {
    const { violations } = await /** @type {any} */ (window).axe.run(document, { resultTypes: ["violations"] });
    return violations.map(({ id, help, nodes }) => ({ id, help, nodes: nodes.map(node => ({ target: node.target.join(" "), why: node.any[0]?.message ?? node.all[0]?.message ?? node.none[0]?.message ?? "" })) }));
  });
  return [...found, ...violations.map(({ id, help, nodes }) => ({ kind: "axe", what: `${id}: ${help}`, detail: `${nodes.length} × ${nodes[0].target}: ${nodes[0].why}`.slice(0, 300) }))];
}

/** Runs in the page. */
function lookForFaults() {
  const SMALLEST = 13, SLACK = 1;
  /** @type {{ kind: string, what: string, detail?: string }[]} */
  const faults = [];
  const said = new Set();
  const add = (kind, what, detail) => { if (!said.has(kind + what)) { said.add(kind + what); faults.push({ kind, what, detail }); } };
  const short = text => { const line = text.replace(/\s+/g, " ").trim(); return line.length > 60 ? `${line.slice(0, 60)}…` : line; };
  const name = el => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : [...el.classList].slice(0, 2).map(item => `.${item}`).join(""));
  const call = el => `${name(el)} “${short(el.getAttribute("aria-label") || el.innerText || el.value || el.placeholder || "")}”`;
  /** Hidden from sight, also when only screen readers get it: squeezed into a pixel. */
  const shown = el => {
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    for (let box = el; box && box !== document.body; box = box.parentElement) {
      const style = getComputedStyle(box), clips = style.overflowX !== "visible" || style.clipPath !== "none" || style.clip !== "auto";
      if (clips && style.display !== "inline" && (box.offsetWidth <= 1 || box.offsetHeight <= 1)) return false;
    }
    return true;
  };
  const inside = box => {
    const rect = box.getBoundingClientRect(), left = rect.left + box.clientLeft, top = rect.top + box.clientTop;
    return { left, right: left + box.clientWidth, top, bottom: top + box.clientHeight };
  };

  // ---- Text wider than its box
  const windowWidth = document.documentElement.clientWidth;
  const cutBy = (el, rects, size) => {
    const left = Math.min(...rects.map(rect => rect.left)), right = Math.max(...rects.map(rect => rect.right)), top = Math.min(...rects.map(rect => rect.top)), bottom = Math.max(...rects.map(rect => rect.bottom));
    let holder = false, position = "static";
    for (let box = el; box && box !== document.documentElement; box = box.parentElement) {
      const style = getComputedStyle(box);
      const block = !/^(inline|contents)$/.test(style.display);
      // Something placed absolutely isn't clipped by a box it isn't placed in.
      const skips = position === "fixed" || (position === "absolute" && style.position === "static");
      if (block && !skips) {
        const edge = inside(box);
        if (/auto|scroll/.test(style.overflowX)) return null; // it can be scrolled into view
        if (!holder || style.overflowX !== "visible") {
          const over = Math.max(edge.left - left, right - edge.right, !holder && style.overflowX !== "visible" ? box.scrollWidth - box.clientWidth : 0);
          if (over > SLACK) return `${Math.round(over)} px wider than ${name(box)}`;
        }
        if (/hidden|clip/.test(style.overflowY) && style.webkitLineClamp === "none") { // a set number of lines is on purpose
          const over = Math.max(edge.top - top, bottom - edge.bottom);
          if (over > size / 4) return `${Math.round(over)} px taller than ${name(box)}`;
        }
        holder = true;
      }
      if (style.position !== "static" && !skips) position = style.position;
      if (position === "fixed") break;
    }
    const over = Math.max(-left - scrollX, right - windowWidth);
    return over > SLACK ? `${Math.round(over)} px past the window` : null;
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode, el = node.parentElement;
    if (!node.nodeValue.trim() || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION|TEXTAREA|TITLE)$/i.test(el.tagName) || !shown(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter(rect => rect.width && rect.height);
    if (!rects.length) continue;
    const drawing = el instanceof SVGGraphicsElement;
    const size = parseFloat(getComputedStyle(el).fontSize) * (drawing ? Math.abs(el.getScreenCTM()?.a ?? 1) : 1);
    if (size < SMALLEST - 0.01) add("small", `${name(el)} “${short(node.nodeValue)}”`, `${+size.toFixed(1)} px`);
    const cut = drawing ? null : cutBy(el, rects, size);
    if (cut) add("cut", `${name(el)} “${short(node.nodeValue)}”`, cut);
  }
  for (const el of document.body.querySelectorAll("*")) for (const part of ["::before", "::after"]) {
    const style = getComputedStyle(el, part);
    if (/^".*[\p{L}\p{N}]/u.test(style.content) && parseFloat(style.fontSize) < SMALLEST - 0.01 && shown(el)) add("small", `${name(el)}${part} ${style.content}`, style.fontSize);
  }
  const pen = document.createElement("canvas").getContext("2d");
  for (const el of /** @type {NodeListOf<any>} */ (document.body.querySelectorAll("input, select, textarea"))) {
    if (/^(checkbox|radio|range|color|file|image|hidden)$/.test(el.type) || !shown(el)) continue;
    const style = getComputedStyle(el), text = el.tagName === "SELECT" ? el.selectedOptions[0]?.label ?? "" : el.value || el.placeholder || "";
    if (!text) continue;
    if (parseFloat(style.fontSize) < SMALLEST - 0.01) add("small", call(el), style.fontSize);
    if (el.tagName === "TEXTAREA") continue; // it wraps and scrolls
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    // Not clientWidth: a search field leaves its padding out of that.
    const over = pen.measureText(text).width - (el.offsetWidth - ["borderLeftWidth", "paddingLeft", "paddingRight", "borderRightWidth"].reduce((sum, side) => sum + parseFloat(style[side]), 0));
    if (over > SLACK) add("cut", `${name(el)} “${short(text)}”`, `${Math.round(over)} px wider than its field`);
  }
  const sideways = document.documentElement.scrollWidth - windowWidth;
  if (sideways > 0 && getComputedStyle(document.documentElement).overflowX !== "hidden") add("cut", "the page scrolls sideways", `${sideways} px`);

  // ---- Controls covered by something. Behind an open dialog nothing can be pressed, so only the dialog's own count.
  const dialog = [...document.querySelectorAll("dialog:modal")].at(-1);
  const start = [scrollX, scrollY];
  /** What lies on the control's middle or one of its four sides once it is scrolled into view, or null. */
  const coverOf = (el, where) => {
    el.scrollIntoView({ block: where, inline: where, behavior: "instant" });
    const rect = [...el.getClientRects()].sort((a, b) => b.width * b.height - a.width * a.height)[0];
    if (!rect || rect.width < 2 || rect.height < 2) return null;
    const middle = [rect.left + rect.width / 2, rect.top + rect.height / 2], edge = Math.min(4, rect.width / 4, rect.height / 4);
    const points = [middle, [rect.left + edge, middle[1]], [rect.right - edge, middle[1]], [middle[0], rect.top + edge], [middle[0], rect.bottom - edge]];
    return points.map(([x, y]) => document.elementFromPoint(x, y))
      .find(top => top && !el.contains(top) && !top.contains(el) && ![...el.labels ?? []].some(label => label.contains(top))) ?? null;
  };
  for (const el of /** @type {NodeListOf<any>} */ ((dialog ?? document.body).querySelectorAll("a[href], button, input, select, textarea, summary, [role=button], [role=tab], [role=switch]"))) {
    if (!shown(el) || el.closest("[inert]") || el.type === "hidden") continue;
    // Under a pinned column or bar at first, but free after scrolling a little further, is fine: covered means everywhere.
    let cover = null;
    for (const where of /** @type {const} */ (["center", "end", "start"])) if (!(cover = coverOf(el, where))) break;
    if (cover) add("covered", call(el), `by ${name(cover)}`);
  }
  scrollTo({ left: start[0], top: start[1], behavior: "instant" });
  return faults;
}
