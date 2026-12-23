/* Model Atlas prototype. Plain script, no build. Every page is drawn from the address after the #:
   e=<evaluation>  p=<style or trait>  m=<model>  compare  edit=<n>  saved  s=<n>  workflows  w=<slug>  table  about
   For looking at one state on its own, add &theme=dark or &state=loading|down|local|empty. Changes stay in this tab. */
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const listed = a => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1);
const day = iso => new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/* ---------- data ---------- */
const X = window.ATLAS_MORE, D = window.ATLAS;
const E = D.evals.map((e, i) => ({ ...e, i }));
const AZ = [...E].sort((a, b) => a.name.localeCompare(b.name));
const toModel = (a, i) => ({ i, name: a[0], set: a[1], full: a[2], co: a[3], avg: a[4] ?? null, avgN: a[5] ?? 0, cost: a[6] ?? null, time: a[7] ?? null, first: a[8] ?? null, c: a[9] || {} });
const M = D.models.map(toModel), ALL = [...M, ...X.extra.map((a, k) => toModel(a, M.length + k))];
for (const m of ALL) { m.label = m.name + (m.set ? " " + m.set : ""); m.find = (m.label + " " + m.full).toLowerCase(); }
/* Personality: a style is one of the 8 indexes, a trait is one of the 30 under them. Slop has a single trait, so the trait's own page stands for both. */
const STYLES = X.personality.indexes, TRAITS = STYLES.flatMap(s => s.traits.map(t => ({ ...t, of: s })));
const VOICE = new Map(X.personality.models.map(([i, styles, traits]) => [i, { styles, traits }]));
const solo = s => s.traits.length === 1;
let C = X.comparisons.map((c, id) => ({ ...c, id })), CATS = [...X.categories];

/* ---------- how values read ---------- */
const score = (e, v) => e.unit === "elo" ? Math.round(v).toLocaleString("en-US") : (v * e.mul).toFixed(1).replace("-", "−") + (e.unit === "pct" ? "%" : "");
const seen = (e, v) => e.unit === "elo" ? Math.round(v) : Math.round(+(v * e.mul).toFixed(1) * 10) / 10;
const apart = (e, a, b) => { const x = seen(e, a) - seen(e, b); return e.unit === "elo" ? x.toLocaleString("en-US") : x < .05 ? "less than 0.1" : x.toFixed(1); };
const cost = (c, dec = 2) => c == null ? "–" : c === 0 ? "Free" : c < 10 ** -dec ? "<$" + (10 ** -dec).toFixed(dec) : "$" + c.toFixed(dec);
const costIn = (m, e) => m.c[e.i]?.[2];
const pct = v => v == null ? "–" : String(Math.round(v));
const costNote = e => e.cost === "index" && e.id !== "intelligence-index" ? "This evaluation has no cost of its own, so costs are for one Intelligence Index task." : e.cost === "aa-omniscience-index" ? "Costs are for one task in the full Omniscience set." : "";

/* ---------- what's chosen ---------- */
const KEY = "meridian-stars";
let stars = new Set(); try { stars = new Set(JSON.parse(localStorage.getItem(KEY) || "[]")); } catch {}
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify([...stars])); } catch {} };
const f = { q: "", cos: new Set(), star: false, sort: "score", show: 25 };       // the filters over a ranking
const last = { e: "intelligence-index", p: "expressiveness" };
const lib = { q: "", cat: "", shut: new Set() };                                 // the saved list
const tab = { what: "ranks", by: "avg", up: true, show: 50 };                    // the full table
const blank = () => ({ id: null, title: "", about: "", category: null, pick: null, w: [], m: new Set(), sort: "score", full: false });
let cmp = blank(), draft = blank(), state = "", open = new Set();

/* ---------- pieces ---------- */
const starBtn = m => { const on = stars.has(m.full); return `<button class="st" type="button" data-do="star" data-a="${m.i}" aria-pressed="${on}" aria-label="Star ${esc(m.label)}">${ic("star")}</button>`; };
/* One row of any ranking. g: how far from the line, 0 to 1; more than 1 is past the end of the strip. */
function row(o) {
  const cls = ["row", o.first && "first", o.ref && "ref", !o.first && o.g > 1 && "over", o.part && "part"].filter(Boolean).join(" ");
  const name = o.why !== undefined ? `<button type="button" data-do="why" data-a="${o.why}">${esc(o.m.name)}</button>` : `<a href="#m=${o.m.i}">${esc(o.m.name)}</a>`;
  return `<li class="${cls}" style="--g:${Math.min(o.first ? 0 : Math.max(o.g, .03), 1).toFixed(4)}"><span class="n">${o.n}</span><span class="way"><i>${o.g > 1 && o.behind ? `<em>${o.behind}<span> behind</span></em>` : ""}</i><span class="who"><span class="nm"><b>${name}</b>${o.m.set ? `<span class="set">${esc(o.m.set)}</span>` : ""}${o.tag ? `<span class="tag">${esc(o.tag)}</span>` : ""}</span><span class="co" title="${esc(o.m.co)}">${esc(o.m.co)}</span>${o.far ? `<span class="far">${esc(o.far)}</span>` : ""}</span></span><span class="v"><span class="s">${o.s}</span><span class="c"${o.c === "–" ? ' aria-label="No cost"' : ""}>${o.c ?? ""}</span></span>${o.end ?? starBtn(o.m)}</li>`;
}
const note = (text, plain) => `<li class="note${plain ? " plain" : ""}"><span><em>${esc(text)}</em></span></li>`;
const tools = (sorts, extra = "") => `<div class="tools" id="tools" role="search">
  <label class="find">${ic("find")}<input id="q" type="search" value="${esc(f.q)}" aria-label="Find models by name, several at once" placeholder="Names, split by commas" autocomplete="off"></label>
  <button type="button" data-do="filters"><span id="colabel"></span>${ic("down")}</button>
  ${sorts ? `<span class="sel"><select id="sort" aria-label="Order">${sorts.map(([v, l]) => `<option value="${v}">${l}</option>`).join("")}</select>${ic("down")}</span>` : ""}
  <button type="button" id="starred" data-do="starred" aria-pressed="false">${ic("star")}Starred</button>${extra}</div>`;
const cap = (c0, c1) => `<p class="cap"><span><span id="count" aria-live="polite"></span><button class="clear" type="button" id="clear" data-do="clear" hidden>Clear</button></span><span class="cols">${c0 ? `<span class="c0">${c0}</span>` : ""}${c1 ? ` <span class="c1">${c1}</span>` : ""}</span></p>`;
const shell = (title, list, body, cls = "") => `<div class="stage ${cls}"><section aria-labelledby="h">${body}</section>${list ? `<nav class="side" aria-label="${esc(title)}" id="side"><div class="list">${list}</div></nav>` : ""}</div>`;
const bar = (title, done = "Close") => `<div class="bar"><h2 class="sub" id="box-h">${title}</h2><button type="button" data-do="close">${done}</button></div>`;
const li = (href, name, extra, now) => `<li><a href="${href}"${now ? ' aria-current="page"' : ""}>${esc(name)}${extra === undefined ? "" : `<span>${esc(extra)}</span>`}</a></li>`;
const ghost = `<ol class="ghost" aria-hidden="true">${[0, .2, .24, .3, .42, .5, .55, .62].map(g => `<li style="--g:${g}"></li>`).join("")}</ol>`;
const down = (what, stay = "") => `<div class="none-found in"><p>${what} didn’t load. Check your connection, then try again.${stay ? " " + stay : ""}</p><button class="act" type="button" data-do="retry">Try again</button></div>`;

const terms = q => q.toLowerCase().split(",").map(t => t.trim().split(/\s+/).filter(Boolean)).filter(t => t.length);
const finds = (text, ts) => !ts.length || ts.some(t => t.every(w => text.includes(w)));
const hit = () => { const ts = terms(f.q); return m => finds(m.find, ts) && (!f.cos.size || f.cos.has(m.co)) && (!f.star || stars.has(m.full)); };
const filtering = () => !!(terms(f.q).length || f.cos.size || f.star);
function filterMarks(live) {
  const n = f.cos.size; if ($("colabel")) $("colabel").textContent = n === 0 ? "All companies" : n === 1 ? [...f.cos][0] : `${n} companies`;
  $("starred")?.setAttribute("aria-pressed", f.star); $("starred")?.classList.toggle("on", f.star);
  if ($("sort")) $("sort").value = f.sort;
  $("dfilter")?.classList.toggle("live", !!(n || f.star || live)); $("dfind")?.classList.toggle("live", !!terms(f.q).length);
}
const emptyList = all => `<div class="none-found"><p>${f.star && !stars.size ? "Nothing starred yet. Tap the star beside a model to keep it here." : "No models match. Try a shorter name or fewer filters."}</p><button class="link" type="button" data-do="clear">Show all ${all} models</button></div>`;
const moreRows = (left, all) => left > 0 ? `<button class="link" type="button" data-do="more" data-a="25">Show ${Math.min(25, left)} more</button>${left > 25 ? `<button class="link soft" type="button" data-do="more" data-a="9999">Show all ${all}</button>` : ""}` : "";

/* ---------- rankings: the 21 evaluations ---------- */
const evalList = now => `<h3>In the average rank</h3><ul>${AZ.filter(x => x.avg).map(x => li("#e=" + x.id, x.name, x.n, x.id === now)).join("")}</ul><h3>Not in the average rank</h3><ul>${AZ.filter(x => !x.avg).map(x => li("#e=" + x.id, x.name, x.n, x.id === now)).join("")}</ul>`;
const ranking = {
  open(id) {
    const e = E.find(x => x.id === id); last.e = e.id; if (!["score", "cost"].includes(f.sort)) f.sort = "score";
    return { nav: "e", title: e.name, list: `<h2 class="sub">21 evaluations <small>models</small></h2>${evalList(e.id)}`, sheet: "21 evaluations", stage: "",
      dock: { small: "One of 21 evaluations", name: e.name, taps: ["find", "filter"] }, filters: { sorts: [["score", "Best first"], ["cost", "Cheapest first"]] },
      body: `<div class="head in"><h1 id="h" tabindex="-1"><span class="wide">${esc(e.name)}</span><button class="narrow" type="button" data-do="sheet" aria-label="${esc(e.name)}. Choose another evaluation">${esc(e.name)}${ic("down")}</button></h1>
        <p class="say" id="say"></p>${tools([["score", "Best first"], ["cost", "Cheapest first"]])}${cap(e.unit === "elo" ? "Elo score" : "Score", "Cost per task")}</div><ol id="rows" class="rows"></ol><div class="in" id="after"></div>` };
  },
  fill() {
    const e = E.find(x => x.id === last.e), flat = f.sort === "cost";
    const all = M.filter(m => m.c[e.i]).sort((a, b) => a.c[e.i][0] - b.c[e.i][0] || a.label.localeCompare(b.label));
    const top = all[0].c[e.i][1], span = top - all[Math.min(24, all.length - 1)].c[e.i][1] || 1;
    let list = all.filter(hit()); if (flat) list = [...list].sort((a, b) => (costIn(a, e) ?? 1e9) - (costIn(b, e) ?? 1e9) || a.c[e.i][0] - b.c[e.i][0]);
    $("say").textContent = (flat ? "Cheapest first. The number on the left is still each model’s rank." : `${all[0].label} leads by ${apart(e, top, all[1].c[e.i][1])}${e.unit === "elo" || e.mul === 1 && e.unit === "pts" ? " points" : " percentage points"}. Dots further right are further behind.`) + (costNote(e) ? " " + costNote(e) : "");
    const shown = list.slice(0, f.show), bare = flat ? list.filter(m => costIn(m, e) == null).length : 0;
    const one = (m, o = {}) => { const [n, v] = m.c[e.i]; return row({ m, n, g: flat ? 0 : (top - v) / span, first: m === all[0] && !flat, behind: apart(e, top, v), s: score(e, v), c: cost(costIn(m, e), e.dec), ...o }); };
    let h = "", noted = false, none = false;
    if (!flat && filtering() && shown.length && shown[0] !== all[0]) h += one(all[0], { ref: true, far: "The leader, for reference" });
    for (const m of shown) {
      if (!flat && !noted && m !== all[0] && (top - m.c[e.i][1]) / span > 1) { noted = true; h += note("From here on, the number shows how far behind the leader each model is."); }
      if (flat && !none && costIn(m, e) == null) { none = true; h += note(bare === 1 ? "This model has no published cost." : `These ${bare} models have no published cost. They’re in rank order.`, true); }
      h += one(m);
    }
    $("rows").className = "rows" + (flat ? " flat" : ""); $("rows").innerHTML = h;
    $("count").textContent = filtering() ? `${list.length} of ${all.length}` : `${all.length} models`; $("clear").hidden = !filtering();
    $("after").innerHTML = (list.length ? `<div class="rest">${moreRows(list.length - shown.length, list.length)}<a class="link soft" href="#table=${e.id}">Open as a full table</a></div>` : emptyList(all.length))
      + `<p class="small source">Captured ${day(e.captured)} from <a href="${esc(X.sources[e.i])}" target="_blank" rel="noreferrer">Artificial Analysis</a>.</p>`;
    filterMarks(flat);
  },
};

/* ---------- personality: 8 styles, 30 traits ---------- */
const voiceOf = key => { const s = STYLES.find(x => x.key === key); if (s && !solo(s)) return { kind: "style", key, label: s.label, about: s.about + ".", style: s, low: false }; const t = TRAITS.find(x => x.key === key); return t && { kind: "trait", key, label: t.label, about: t.about, style: t.of, low: t.low, k: TRAITS.indexOf(t) }; };
const styleList = (now, all) => `<ul>${STYLES.map(s => { const inside = now && now.style === s; return li("#p=" + s.key, s.label, plural(s.traits.length, "trait"), now?.key === s.key)
  + ((all || inside) && !solo(s) ? `<li><ul class="deep">${s.traits.map(t => li("#p=" + t.key, t.label, undefined, now?.key === t.key)).join("")}</ul></li>` : ""); }).join("")}</ul>`;
const personality = {
  open(key) {
    const v = voiceOf(key); last.p = key; if (!["score", "least"].includes(f.sort)) f.sort = "score";
    const sorts = v.low ? [["score", "Least first"], ["least", "Most first"]] : [["score", "Most first"], ["least", "Least first"]];
    return { nav: "p", title: v.label, list: `<h2 class="sub">8 styles</h2>${styleList(v)}`, sheet: "8 styles, 30 traits", sheetList: styleList(v, true), stage: "",
      dock: { small: v.kind === "style" ? "One of 8 styles" : solo(v.style) ? "One of 8 styles" : "A trait of " + v.style.label, name: v.label, taps: ["find", "filter"] }, filters: { sorts },
      body: `<div class="head in"><h1 id="h" tabindex="-1"><span class="wide">${esc(v.label)}</span><button class="narrow" type="button" data-do="sheet" aria-label="${esc(v.label)}. Choose another style">${esc(v.label)}${ic("down")}</button></h1>
        <p class="say" id="say"></p>${tools(sorts)}${v.kind === "style" ? cap("Percentile", "") : cap("Elo score", "Percentile")}</div><ol id="rows" class="rows"></ol><div class="in" id="after"></div>` };
  },
  fill() {
    const v = voiceOf(last.p), k = STYLES.indexOf(v.style), val = m => { const x = VOICE.get(m.i); return v.kind === "style" ? x.styles[k] : x.traits[v.k]?.[1] ?? null; };
    const have = ALL.filter(m => VOICE.has(m.i) && val(m) != null), flip = v.low !== (f.sort === "least") ? 1 : -1;
    const all = have.sort((a, b) => flip * (val(a) - val(b)) || a.label.localeCompare(b.label)), read = x => v.kind === "style" ? pct(x) : Math.round(x).toLocaleString("en-US");
    const top = val(all[0]), span = Math.abs(top - val(all[Math.min(24, all.length - 1)])) || 1, list = all.filter(hit()), shown = list.slice(0, f.show);
    const place = new Map(); all.forEach((m, i) => place.set(m, i && read(val(all[i - 1])) === read(val(m)) ? place.get(all[i - 1]) : i + 1));
    const most = f.sort === "score" ? !v.low : v.low, better = v.low ? (most ? "" : ", and less is better here") : "";
    $("say").textContent = `${v.about} ${all[0].label} shows ${most ? "the most" : "the least"}${better}. This is judged from their writing, separately from the rankings.`;
    const one = (m, o = {}) => { const x = val(m), t = v.kind === "trait" && VOICE.get(m.i).traits[v.k]; return row({ m, n: place.get(m), g: Math.abs(top - x) / span, first: m === all[0], behind: Math.abs(Math.round(top) - Math.round(x)).toLocaleString("en-US"), s: read(x), c: t ? pct(t[0]) : "", ...o }); };
    let h = "", noted = false;
    if (filtering() && shown.length && shown[0] !== all[0]) h += one(all[0], { ref: true, far: "First, for reference" });
    for (const m of shown) { if (!noted && m !== all[0] && Math.abs(top - val(m)) / span > 1) { noted = true; h += note("From here on, the number shows how far each model is from the first."); } h += one(m); }
    $("rows").innerHTML = h; $("count").textContent = filtering() ? `${list.length} of ${all.length}` : `${all.length} models`; $("clear").hidden = !filtering();
    $("after").innerHTML = (list.length ? `<div class="rest">${moreRows(list.length - shown.length, list.length)}${v.kind === "trait" ? `<a class="link soft" href="#table=${v.key}">Open as a full table</a>` : '<a class="link soft" href="#table=styles">All 8 styles in one table</a>'}</div>` : emptyList(all.length))
      + `<p class="small source">${v.kind === "style" ? "A percentile says how a model compares with the others tested: 90 means it shows more of this than about 90% of them." : `Elo comes from judging two answers at a time.${solo(v.style) ? "" : ` ${esc(v.label)} is part of <a href="#p=${v.style.key}">${esc(v.style.label)}</a>.`}`} Captured ${day(X.personality.captured)} from <a href="https://artificialanalysis.ai/" target="_blank" rel="noreferrer">Artificial Analysis</a>.</p>`;
    filterMarks(f.sort === "least");
  },
};

/* ---------- one model ---------- */
const modelPage = {
  open(i) {
    const m = ALL[+i], e = E.find(x => x.id === last.e), voice = VOICE.get(m.i);
    const alt = m.cost != null ? null : E.filter(x => x.cost === "own" && costIn(m, x) != null).sort((a, b) => b.costs - a.costs)[0];
    const at = E.filter(x => m.c[x.i]).map(x => { const r = m.c[x.i][0], b = x.n > 1 ? M.filter(o => o.c[x.i] && o.c[x.i][0] > r).length / (x.n - 1) : 1; return { x, r, b, p: r === 1 ? 0 : 1 - b }; }).sort((a, b) => a.p - b.p || a.r - b.r), no = E.filter(x => !m.c[x.i]);
    const kin = M.filter(o => o !== m && o.name === m.name && o.co === m.co && o.c[e.i]).sort((a, b) => a.c[e.i][0] - b.c[e.i][0]).slice(0, 6);
    const fact = (t, v, u) => `<div><dt>${t}</dt>${v == null ? '<dd class="na" aria-label="Not available">–</dd>' : `<dd>${v}${u ? ` <small>${u}</small>` : ""}</dd>`}</div>`;
    const b = at[0], w = at.at(-1), line = !at.length ? "Not ranked in any evaluation yet." : at.length === 1 ? `Ranked in one evaluation so far: ${b.x.name}.` : `Strongest in ${b.x.name}, weakest in ${w.x.name}. The further right, the smaller the share of models it beats.`;
    const on = stars.has(m.full);
    return { nav: "e", title: m.label, stage: "one", dock: { back: "#" + (back || "e=" + e.id), small: "Back to", name: backName(), taps: ["find"] }, raw: `<div class="head in"><a class="back" href="#${back || "e=" + e.id}">${ic("back")}${esc(backName())}</a><h1 id="h" tabindex="-1">${esc(m.name)}${m.set ? ` <span class="set">${esc(m.set)}</span>` : ""}</h1><p class="say">${esc(m.co)}. ${esc(line)}</p></div>
      <aside class="facts" aria-label="Cost and speed"><div class="fa in"><dl>${alt ? fact(`Cost per ${esc(alt.name)} task`, cost(costIn(m, alt), alt.dec)) : fact("Cost per task", m.cost == null ? null : cost(m.cost))}${fact("Time per task", m.time == null ? null : (m.time / 60).toFixed(1), "min")}${fact("First answer after", m.first == null ? null : m.first.toFixed(1), "s")}${fact(m.avgN && m.avgN < 9 ? `Average rank, from ${m.avgN} of 9` : "Average rank", m.avg == null ? null : m.avg.toFixed(1))}</dl>
      <button class="act${on ? " on" : ""}" type="button" data-do="star" data-a="${m.i}" data-big aria-pressed="${on}">${ic("star")}<span>${on ? "Starred" : "Star this model"}</span></button></div><div class="fb in">
      ${kin.length ? `<table class="sets"><caption>Other settings in ${esc(e.name)}</caption><thead><tr><th scope="col">Setting</th><th scope="col">Rank</th><th scope="col">Cost per task</th></tr></thead><tbody>${kin.map(o => `<tr><th scope="row"><a href="#m=${o.i}">${esc(o.set || "Standard")}</a></th><td>${o.c[e.i][0]}</td><td>${cost(costIn(o, e), e.dec)}</td></tr>`).join("")}</tbody></table>` : ""}
      ${X.released[m.i] ? `<p class="full">Released ${esc(X.released[m.i])}</p>` : ""}${m.full.replace(/[()]/g, "") !== m.label ? `<p class="full"${X.released[m.i] ? ' style="margin-top:8px"' : ""}>Full name: ${esc(m.full)}</p>` : ""}</div></aside>
      <section class="places" aria-labelledby="h">${at.length ? `<p class="in order">${at.length > 1 ? "Its rank is on the left, best first. Ties don’t count as beaten." : ""}</p><ol>${at.map(o => `<li class="row${o.r === 1 ? " best" : ""}" style="--g:${(o.r === 1 ? 0 : Math.max(o.p, .04)).toFixed(4)}"><span class="n">${o.r}</span><span class="way"><i></i><span class="who"><b><a href="#e=${o.x.id}">${esc(o.x.name)}</a></b></span></span><span class="v"><span class="s">${o.r === 1 ? "Leads" : "Beats " + Math.floor(o.b * 100) + "%"}</span><span class="c">of ${o.x.n}</span></span></li>`).join("")}</ol>` : ""}
      <p class="unranked in">${!at.length ? "" : no.length ? `No rank in ${no.length === 20 ? "the other 20 evaluations" : esc(listed(no.map(x => x.name)))}.` : ""}</p>
      ${voice ? `<div class="writes"><div class="in"><h2 class="sub">How it writes</h2><p class="order">Percentiles among ${X.personality.models.length} models. Closer to the line means more of it${"; for Slop, less"}.</p></div><ol>${STYLES.map((s, k) => {
        const line = (key, label, v, low, co, deep) => `<li class="row${deep ? " deep" : ""}" style="--g:${Math.min(1, Math.max(.04, (low ? v : 100 - v) / 100)).toFixed(4)}"><span class="n">${pct(v)}</span><span class="way"><i></i><span class="who"><b><a href="#p=${key}">${esc(label)}</a></b>${co ? `<span class="co">${esc(co)}</span>` : ""}</span></span><span class="v"></span></li>`;
        const own = s.traits.map(t => [t, voice.traits[TRAITS.findIndex(x => x.key === t.key && x.of === s)]]).filter(([, t]) => t);
        return (voice.styles[k] == null ? "" : line(s.key, s.label, voice.styles[k], solo(s) && s.traits[0].low, s.about)) + (open.has("traits") && !solo(s) ? own.map(([t, x]) => line(t.key, t.label, x[0], t.low, "", true)).join("") : "");
      }).join("")}</ol><div class="in rest"><button class="link soft" type="button" data-do="fold" data-a="traits">${open.has("traits") ? "Hide the traits" : "Show all 30 traits"}</button></div></div>` : ""}</section>` };
  },
};

/* ---------- compare ----------
   The same sum as the live site: each rank becomes 100 (first) to 0 (last), averaged with your weights.
   An evaluation that doesn't rank a model is left out of its average, and the model goes after the fully ranked ones. */
const points = (m, e) => { const r = m.c[e.i]?.[0]; return r == null ? null : Math.max(0, Math.min(100, 100 * (1 - (r - 1) / Math.max(1, e.n - 1)))); };
function match(m, w) {
  const parts = w.map(([i, weight]) => ({ e: E[i], weight, rank: m.c[i]?.[0] ?? null, p: points(m, E[i]) })), have = parts.filter(x => x.p != null), sum = have.reduce((a, x) => a + x.weight, 0), total = w.reduce((a, x) => a + x[1], 0);
  return { m, parts: parts.map(x => ({ ...x, adds: x.p == null || !sum ? null : x.p * x.weight / sum })), ranked: have.length, covered: total ? sum / total * 100 : 0, full: parts.every(x => x.weight === 0 || x.p != null),
    score: sum ? have.reduce((a, x) => a + x.p * x.weight / sum, 0) : null, avg: sum ? have.reduce((a, x) => a + x.rank * x.weight, 0) / sum : null };
}
const byMatch = (a, b) => b.full - a.full || (b.score ?? -1) - (a.score ?? -1) || b.covered - a.covered || (a.avg ?? 1e9) - (b.avg ?? 1e9) || a.m.full.localeCompare(b.m.full) || a.m.co.localeCompare(b.m.co);
const matches = c => [...c.m].map(i => match(ALL[i], c.w)).sort(byMatch);
const total = c => c.w.reduce((a, x) => a + (Number.isFinite(x[1]) ? x[1] : 0), 0);
const exact = c => Math.abs(total(c) - 100) < 1e-6 && c.w.every(x => Number.isFinite(x[1]) && x[1] >= 0);
const even = w => w.map(([i]) => [i, 100 / w.length]);
const nice = v => String(Math.round(v * 10) / 10);
const fromSaved = c => ({ ...blank(), ...c, w: c.weights.map(x => [...x]), m: new Set(c.models) });
const sumLine = c => exact(c) ? "Adds up to 100%" : `Adds up to ${nice(total(c))}%. It needs to be 100% to save.`;
const weights = (c, edit) => `<ul class="ws">${c.w.map(([i, w], k) => `<li style="--w:${w || 0}"><span>${esc(E[i].name)}</span>${edit ? `<label><input type="number" min="0" max="100" step="any" inputmode="decimal" value="${nice(w || 0)}" data-w="${k}" aria-label="How much ${esc(E[i].name)} counts, in percent">%</label>` : `<output>${nice(w)}%</output>`}</li>`).join("")}</ul>
  ${edit ? `<p class="sum${exact(c) ? "" : " off"}" data-sum>${sumLine(c)}</p><div class="mini"><button type="button" data-do="fix" data-fix${exact(c) ? " hidden" : ""}>Scale all to 100%</button><button type="button" data-do="evals">Change evaluations</button><button type="button" data-do="even">Make them equal</button></div>` : ""}`;
const howText = `<details class="how"><summary>How the match is worked out${ic("down")}</summary><p>In each evaluation, first place is worth 100 points and last place 0, with the rest spread evenly between them. The match is the average of a model’s points, using your percentages.</p><p>If an evaluation doesn’t rank a model, it’s left out of that model’s average. Those models are listed after the ones ranked everywhere.</p><p>Cost is what one Intelligence Index task cost, on average. It never changes the match.</p></details>`;
function matchRows(c) {
  let all = matches(c), list = c.full ? all.filter(r => r.full) : all; const flat = c.sort === "cost", best = all[0];
  if (flat) list = [...list].sort((a, b) => (a.m.cost ?? 1e9) - (b.m.cost ?? 1e9) || a.m.full.localeCompare(b.m.full));
  const whole = all.filter(r => r.full && r.score != null), top = best?.score ?? 0, span = whole.length > 1 ? top - whole[Math.min(24, whole.length - 1)].score || 1 : 1, at = new Map(all.map((r, i) => [r, i + 1])), part = list.filter(r => !r.full).length, bare = list.filter(r => r.m.cost == null).length;
  let h = "", noted = false, parted = false, none = false;
  for (const r of list) {
    const g = flat ? 0 : Math.max(0, (top - (r.score ?? 0)) / span);
    if (!flat && !r.full && !parted) { parted = true; h += note(part === 1 ? "This model isn’t ranked in every evaluation you chose, so its match covers only part of them." : `These ${part} models aren’t ranked in every evaluation you chose, so their match covers only part of them.`, true); }
    if (!flat && r.full && !noted && r !== best && g > 1) { noted = true; h += note("From here on, the number shows how far behind the best match each model is."); }
    if (flat && r.m.cost == null && !none) { none = true; h += note(bare === 1 ? "This model has no published cost." : `These ${bare} models have no published cost.`, true); }
    h += row({ m: r.m, why: r.m.i, n: r.full ? at.get(r) : "–", g, first: r === best && r.full && !flat, part: !r.full, behind: r.full ? (Math.round(top * 10) / 10 - Math.round(r.score * 10) / 10).toFixed(1) : "", s: r.score == null ? "–" : r.score.toFixed(1), c: cost(r.m.cost),
      tag: c.pick === r.m.i ? "Your pick" : "", far: r.full ? "" : `Ranked in ${r.ranked} of ${c.w.length}` });
  }
  return { html: h, flat, list, all };
}
function matchSay(c) {
  const all = matches(c).filter(r => r.full && r.score != null); if (!all.length) return "None of these models is ranked in every evaluation you chose.";
  const gap = all[1] && Math.round(all[0].score * 10) / 10 - Math.round(all[1].score * 10) / 10;
  const mine = c.pick != null && c.pick !== all[0].m.i && matches(c).find(r => r.m.i === c.pick), a = all[0].m.cost, b = mine && mine.m.cost;
  const yours = mine && !mine.full ? ` Your pick, ${mine.m.label}, is ranked in only ${mine.ranked} of the ${plural(c.w.length, "evaluation")}.` : mine ? ` Your pick, ${mine.m.label}, is ${(Math.round(all[0].score * 10) / 10 - Math.round(mine.score * 10) / 10).toFixed(1)} behind${a != null && b != null && b < a ? ` and costs ${cost(b)} a task instead of ${cost(a)}` : ""}.` : "";
  if (yours) return `${all[0].m.label} fits best.${yours} A match is out of 100.`;
  return `${all[0].m.label} fits best${!all[1] ? "" : gap < .05 ? `, level with ${all[1].m.label}` : `, ${gap.toFixed(1)} ahead of ${all[1].m.label}`}. A match of 100 would be first place in everything.`;
}
const orders = [["score", "Best match first"], ["cost", "Cheapest first"]];
const orderSel = c => `<span class="sel"><select id="csort" aria-label="Order">${orders.map(([v, l]) => `<option value="${v}"${c.sort === v ? " selected" : ""}>${l}</option>`).join("")}</select>${ic("down")}</span><label class="tick"><input type="checkbox" id="cfull"${c.full ? " checked" : ""}>Ranked in all of them</label>`;
const compare = {
  open(id) {
    cmp = id !== undefined ? (draft.id === +id ? draft : draft = fromSaved(C.find(c => c.id === +id))) : draft.id === null ? draft : draft = blank();
    const ready = cmp.w.length && cmp.m.size, editing = cmp.id !== null;
    const list = `<h2 class="sub">What matters</h2>${weights(cmp, true)}`;
    const head = `${editing ? `<a class="back" href="#s=${cmp.id}">${ic("back")}Leave without saving</a>` : ""}<h1 id="h" tabindex="-1">${editing ? esc(cmp.title) : "Compare models"}</h1>`;
    if (!ready) return { nav: "compare", title: "Compare models", stage: "", dock: cmp.w.length ? { small: "Step 2 of 2", name: "Choose models", up: "models", taps: [] } : { small: "Step 1 of 2", name: "Choose evaluations", up: "evals", taps: [] }, list: "",
      body: `<div class="head in">${head}<p class="say">Say what matters for a job, and see which models fit it best.</p></div><ol class="begin" style="padding-top:18px">
        <li class="row"><span class="n">1</span><div class="who"><b>What matters</b><p>${cmp.w.length ? esc(listed(cmp.w.map(([i]) => E[i].name))) + "." : "Choose the evaluations closest to the job. You decide how much each one counts."}</p><button class="${cmp.w.length ? "act" : "go"}" type="button" data-do="evals">${cmp.w.length ? "Change evaluations" : "Choose evaluations"}</button></div></li>
        <li class="row"><span class="n">2</span><div class="who"><b>Which models</b><p>${cmp.m.size ? plural(cmp.m.size, "model") + " chosen." : `Pick them by name or company${stars.size ? ", or use the ones you starred" : ""}.`}</p><div class="acts" style="margin:0"><button class="${cmp.m.size ? "act" : cmp.w.length ? "go" : "act"}" type="button" data-do="models">Choose models</button>${stars.size && !cmp.m.size ? `<button class="act" type="button" data-do="usestars">${ic("star")}Use my ${stars.size} starred</button>` : ""}</div></div></li></ol>
        <div class="in" style="padding-top:28px">${howText}</div>` };
    return { nav: "compare", title: editing ? cmp.title : "Compare models", stage: "weigh", list, sheet: "What matters", sheetList: weights(cmp, true), dock: { small: "What matters", name: plural(cmp.w.length, "evaluation"), taps: ["models", "order"] },
      body: `<div class="head in">${head}<p class="say" id="say"></p><div class="acts hide-wide"><button class="go" type="button" data-do="save" data-save>${editing ? "Save changes" : "Save"}</button>${editing ? "" : '<button class="act" type="button" data-do="fresh">Start over</button>'}</div>
        <div class="tools"><button type="button" data-do="models">${ic("pick")}<span data-n></span>${ic("down")}</button>${orderSel(cmp)}<button class="go" type="button" data-do="save" data-save style="margin-left:auto">${editing ? "Save changes" : "Save"}</button>${editing ? "" : '<button type="button" data-do="fresh">Start over</button>'}</div>
        ${cap("Match", "Cost per task")}</div><ol id="rows" class="rows"></ol><div class="in" id="after"></div>` };
  },
  fill() {
    if (!$("rows")) return; const zero = !(total(cmp) > 0), r = zero ? { html: "", flat: false, list: [], all: [] } : matchRows(cmp);
    $("rows").className = "rows" + (r.flat ? " flat" : ""); $("rows").innerHTML = r.html; $("say").textContent = zero ? "Every percentage is 0, so there’s nothing to rank by. Give at least one of them some weight." : matchSay(cmp);
    $("count").textContent = zero ? "" : r.list.length === r.all.length ? plural(r.all.length, "model") : `${r.list.length} of ${r.all.length}`;
    $("after").innerHTML = (r.list.length || zero ? "" : `<div class="none-found"><p>None of these models is ranked in all ${cmp.w.length} evaluations.</p><button class="link" type="button" data-do="showpart">Show them anyway</button></div>`) + `<div style="padding-top:28px">${howText}</div>`;
    document.querySelectorAll("[data-n]").forEach(n => n.textContent = plural(cmp.m.size, "model"));
    document.querySelectorAll("[data-sum]").forEach(n => { n.textContent = sumLine(cmp); n.classList.toggle("off", !exact(cmp)); });
    document.querySelectorAll("[data-fix]").forEach(n => n.hidden = exact(cmp));
    document.querySelectorAll("[data-save]").forEach(n => n.disabled = !exact(cmp));
    $("dorder")?.classList.toggle("live", cmp.sort === "cost" || cmp.full);
  },
};

/* ---------- saved comparisons ---------- */
const pickOf = c => { const r = matches(fromSaved(c)); return r.find(x => x.m.i === c.pick) ?? r[0]; };
const catName = c => c.category || "No category";
const groups = () => [...CATS, null].map(cat => ({ cat, name: cat || "No category", items: C.filter(c => (c.category || null) === cat) }));
const catList = () => `<ul><li><button type="button" data-do="cat" data-a=""${lib.cat === "" ? ' aria-current="true"' : ""}>All<span>${C.length}</span></button></li>${groups().filter(g => g.cat || g.items.length).map(g => `<li><button type="button" data-do="cat" data-a="${esc(g.name)}"${lib.cat === g.name ? ' aria-current="true"' : ""}>${esc(g.name)}<span>${g.items.length}</span></button></li>`).join("")}</ul><div class="mini" style="padding-top:10px"><button type="button" data-do="cats">Edit categories</button><button class="hide-wide" type="button" data-do="import">Import a backup</button></div>`;
const saved = {
  open() {
    const local = C.filter(c => c.local).length;
    const head = `<div class="head in"><h1 id="h" tabindex="-1">Saved comparisons</h1><p class="say">They move to the newest ranks after each data update. Ones kept only in this browser don’t. A match is out of 100. Anyone who opens this site can see this list.</p>`;
    const empty = !C.length;
    return { nav: "saved", title: "Saved comparisons", stage: "", list: empty || state === "loading" || state === "down" ? "" : `<h2 class="sub">Categories</h2>${catList()}`, sheet: "Categories", sheetList: catList(),
      dock: empty || state === "loading" || state === "down" ? { small: "Go to", name: "Menu", up: "menu", taps: ["new"] } : { small: lib.cat ? "Category" : "All categories", name: lib.cat || plural(C.length, "comparison"), taps: ["find", "new"] },
      body: `${head}${empty || state === "loading" ? "</div>" : `<div class="tools" id="tools" role="search"><label class="find">${ic("find")}<input id="lq" type="search" value="${esc(lib.q)}" aria-label="Search saved comparisons" placeholder="Search saved" autocomplete="off"></label><a class="go" href="#compare" data-do="new">${ic("plus")}New comparison</a><button type="button" data-do="import">Import a backup</button></div>`}${empty || state === "loading" ? "" : "</div>"}
        ${state === "down" ? `<div class="strip"><p>Your shared comparisons didn’t load. Only the ones kept in this browser are listed.</p><button class="link" type="button" data-do="retry">Try again</button></div>` : local ? `<div class="strip"><p>${local === 1 ? "One comparison is only in this browser." : `${local} comparisons are only in this browser.`} Share ${local === 1 ? "it" : "them"} to open ${local === 1 ? "it" : "them"} on your other devices.</p><button class="link" type="button" data-do="sync">Share ${local === 1 ? "it" : "them"} now</button></div>` : ""}
        ${state === "loading" ? `<div class="in cap">Loading your comparisons…</div>${ghost}` : empty ? `<div class="none-found in"><p>Nothing saved yet. Compare a few models for a job, then save it here.</p><div class="acts"><a class="go" href="#compare" data-do="new">${ic("plus")}New comparison</a><button class="act" type="button" data-do="import">Import a backup</button></div></div>` : `<p class="cap heads" aria-hidden="true"><span class="far">Comparison</span><span class="far">Model</span><span class="cols"><span class="c0">Match</span> <span class="c1">Cost per task</span></span></p><div id="rows"></div>`}<div style="height:56px"></div>` };
  },
  fill() {
    if (!$("rows")) return; const ts = terms(lib.q), want = c => (state !== "down" || c.local || c.gone) && finds((c.title + " " + c.about).toLowerCase(), ts) && (!lib.cat || catName(c) === lib.cat);
    const shown = groups().map(g => ({ ...g, items: g.items.filter(want) })).filter(g => g.items.length);
    $("rows").innerHTML = shown.map(g => { const shut = lib.shut.has(g.name) && !lib.q; return `<section class="group"><h2><button type="button" data-do="shut" data-a="${esc(g.name)}" aria-expanded="${!shut}">${esc(g.name)} <span>${g.items.length}</span>${ic("down")}</button></h2>${shut ? "" : `<ul>${g.items.map(c => { const r = pickOf(c); return `<li class="keep"><div class="t"><div><b><a href="#s=${c.id}">${esc(c.title)}</a></b><p>${esc(c.about)}</p>${c.local ? '<span class="only">Only in this browser</span>' : c.gone ? '<span class="only">Deleted from the shared list, kept in this browser</span>' : ""}</div><div class="mod">${esc(r.m.name)} <i>${esc(r.m.set)}</i><small>${r.m.i === c.pick ? "Your pick" : "Best match"}${r.full ? "" : `, ranked in ${r.ranked} of ${c.weights.length}`}</small></div></div><span class="v"><span class="s">${r.score.toFixed(1)}</span><span class="c">${cost(r.m.cost)}</span></span><button class="st" type="button" data-do="options" data-a="${c.id}" aria-label="Options for ${esc(c.title)}">${ic("dots")}</button></li>`; }).join("")}</ul>`}</section>`; }).join("")
      || `<div class="none-found in"><p>${state === "down" ? "Nothing is kept in this browser." : lib.cat && !lib.q ? `Nothing in ${esc(lib.cat)} yet.` : "Nothing saved matches that."}</p>${state === "down" ? "" : '<button class="link" type="button" data-do="cat" data-a="">Show everything</button>'}</div>`;
    $("dfind")?.classList.toggle("live", !!lib.q);
  },
};
const one = {
  open(id) {
    const c = Object.assign(fromSaved(C.find(x => x.id === +id)), view?.id === +id ? { sort: view.sort, full: view.full } : {}); cmp = view = c;
    return { nav: "saved", title: c.title, stage: "weigh", list: `<h2 class="sub">What matters</h2>${weights(c)}<p class="small" style="padding-top:14px">${plural(c.m.size, "model")}. Saved ${day(c.updated)}. ${esc(catName(c))}.</p>`, sheet: "What matters", sheetList: weights(c), dock: { small: "What matters", name: plural(c.w.length, "evaluation"), taps: ["edit", "options"] },
      body: `<div class="head in"><a class="back" href="#saved">${ic("back")}Saved comparisons</a><h1 id="h" tabindex="-1">${esc(c.title)}</h1><p class="say">${esc(c.about)}</p><p class="say" id="say" style="margin-top:4px"></p>
        <div class="tools">${orderSel(c)}<a class="act" style="min-height:44px;margin-left:auto" href="#edit=${c.id}">${ic("edit")}Edit</a><button type="button" data-do="options" data-a="${c.id}">${ic("dots")}Options</button></div>${cap("Match", "Cost per task")}</div><ol id="rows" class="rows"></ol><div class="in" id="after"></div>` };
  },
  fill() { compare.fill(); },
};
let view = null;

/* ---------- workflows ---------- */
const missing = X.mine.models.filter(m => !m[1]).map(m => m[0]);
const mine = `<ul class="plain-list">${[...X.mine.providers.map(p => `Any ${p} model`), ...X.mine.models.map(m => m[0])].map(x => `<li>${esc(x)}</li>`).join("")}</ul>${missing.length ? `<p class="small" style="padding-top:12px">No personality scores yet for ${esc(listed(missing))}.</p>` : ""}`;
const flowsPage = { open: () => ({ nav: "workflows", title: "Workflows", stage: "", list: `<h2 class="sub">Your models</h2>${mine}`, sheet: "Your models", sheetList: mine, dock: { small: "Picks come from", name: "Your models", taps: [] },
  body: `<div class="head in"><h1 id="h" tabindex="-1">Workflows</h1><p class="say">A job, step by step, with the model that suits each step. Picks come only from the models you use.</p></div><div style="padding:18px 0 72px">${X.flows.map(w => `<a class="flow" href="#w=${w.slug}"><h2>${esc(w.title)}</h2><p>${esc(w.about)}</p><p class="small">${plural(w.steps.length, "step")}, updated ${day(w.updated)}</p></a>`).join("")}</div>` }) };
const flow = {
  open(slug) {
    const w = X.flows.find(x => x.slug === slug);
    const steps = `<ul>${w.steps.map((s, k) => `<li class="two"><button type="button" data-do="jump" data-a="step-${k}"><i>${esc(s.id)}</i>${esc(s.title)}<span>${s.picks[0] ? esc(ALL[s.picks[0].m].label) : "No pick"}</span></button></li>`).join("")}</ul>`;
    const want = { high: "Strong on", moderate: "Balanced on", low: "Low on" };
    const line = (r, n, top) => row({ m: ALL[r.m], why: `${slug}|${w.steps.indexOf(top.step)}|${r.m}`, n: "", g: (top.fit - r.fit) / 30, first: n === 1, behind: (Math.round(top.fit) - Math.round(r.fit)).toString(), s: pct(r.fit), c: n === 1 ? "Fit" : "" });
    const names = a => esc(listed(a.map(r => `${ALL[r.m].label} (${pct(r.fit)})`)));
    return { nav: "workflows", title: w.title, stage: "", list: `<h2 class="sub">${plural(w.steps.length, "step")}</h2>${steps}`, sheet: plural(w.steps.length, "step"), sheetList: steps, dock: { small: "Steps and picks", name: w.title, taps: [] },
      body: `<div class="head in"><a class="back" href="#workflows">${ic("back")}Workflows</a><h1 id="h" tabindex="-1">${esc(w.title)}</h1><p class="say">${esc(w.about)}</p><p class="small" style="margin-top:12px">Fit is how closely a model’s <a href="#p=${last.p}">writing style</a> suits a step, out of 100. A pick must also be in the top 25% of every evaluation the step names. Updated ${day(w.updated)}.</p></div>
      ${w.steps.map((s, k) => { const all = open.has(slug + k), list = all ? s.top : s.picks, top = { step: s, fit: list[0]?.fit };
        return `<section class="step" id="step-${k}" aria-labelledby="sh-${k}"><header><span class="n">${esc(s.id)}</span><div><h2 id="sh-${k}">${esc(s.title)}</h2><p>${esc(s.goal)}${/[.!?]$/.test(s.goal) ? "" : "."}</p>
          <dl class="look">${["high", "moderate", "low"].map(a => { const t = s.wants.filter(x => x[1] === a).map(x => x[0]); return t.length ? `<dt>${want[a]}</dt><dd>${esc(t.join(", "))}</dd>` : ""; }).join("")}${s.evals.length ? `<dt>Top 25% in</dt><dd>${esc(s.evals.map(([i]) => E[i].name).join(", "))}</dd>` : ""}</dl></div></header>
          ${list.length ? `<ol class="rows">${list.map((r, n) => line(r, n + 1, top)).join("")}</ol>` : `<div class="none-found in" style="padding:20px 0 0"><p>None of your models ranks high enough for this step.</p></div>`}
          <div class="in tail">${s.top.map(r => r.m).join() === s.picks.map(r => r.m).join() ? "" : `<button class="link soft" type="button" data-do="fold" data-a="${slug + k}">${all ? "Show fewer" : `Show the top ${s.top.length}`}</button>`}
          ${s.below.length ? `<p class="small"><b>Fit as well or better, but rank too low:</b> ${names(s.below)}.</p>` : ""}${s.off.length ? `<p class="small"><b>Fit as well or better, but not on your list:</b> ${names(s.off)}.</p>` : ""}${s.skipped.length ? `<p class="small"><b>Evaluations with no ranks yet:</b> ${esc(listed(s.skipped.map(i => E[i].name)))}.</p>` : ""}${s.check ? `<p class="small"><b>Check elsewhere:</b> ${esc(s.check)}</p>` : ""}${s.note ? `<p class="small"><b>Tip:</b> ${esc(s.note)}</p>` : ""}</div></section>`; }).join("")}<div style="height:72px"></div>` };
  },
  fill() { spy(); },
};
function spy() { const marks = [...document.querySelectorAll("section[id^=step-],section[id^=part-]")]; if (!marks.length) return; let now = marks[0]; for (const s of marks) if (s.getBoundingClientRect().top < innerHeight * .4) now = s;
  for (const b of document.querySelectorAll('[data-do="jump"]')) b.dataset.a === now.id ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current");
  const b = document.querySelector('.side [aria-current]'), s = $("side"); if (b && s && s.scrollHeight > s.clientHeight) { const r = b.getBoundingClientRect(), o = s.getBoundingClientRect(); if (r.bottom > o.bottom - 40 || r.top < o.top + 40) s.scrollTop += r.top - o.top - o.height / 2; } }

/* ---------- full table ---------- */
const traitOf = key => TRAITS.find(t => t.key === key), voiced = () => tab.what === "styles" || !!traitOf(tab.what);
const colsOf = () => tab.what === "styles"
  ? STYLES.map((s, k) => ({ id: s.key, name: s.label, get: m => VOICE.get(m.i)?.styles[k] ?? null, show: pct, high: !(solo(s) && s.traits[0].low) }))
  : traitOf(tab.what) ? (k => { const x = m => VOICE.get(m.i)?.traits[k]; return [{ id: "pc", name: "Percentile", get: m => x(m)?.[0] ?? null, show: pct, high: true }, { id: "elo", name: "Elo score", get: m => x(m)?.[1] ?? null, show: v => Math.round(v).toLocaleString("en-US"), high: true, lead: true }, { id: "ci", name: "95% interval", get: m => x(m)?.[2] ?? null, show: (v, m) => `${Math.round(v).toLocaleString("en-US")} to ${Math.round(x(m)[3]).toLocaleString("en-US")}`, high: true }]; })(TRAITS.findIndex(t => t.key === tab.what))
  : tab.what === "ranks" ? [{ id: "avg", name: "Average rank", get: m => m.avg, show: v => v.toFixed(1), sub: m => plural(m.avgN, "rank"), lead: true }, { id: "cost", name: "Cost per task", get: m => m.cost, show: v => cost(v) }, { id: "time", name: "Time per task", get: m => m.time, show: v => v == null ? "–" : (v / 60).toFixed(1) + " min" }, { id: "first", name: "First answer", get: m => m.first, show: v => v == null ? "–" : v.toFixed(1) + " s" }, ...AZ.map(e => ({ id: e.id, name: e.name, get: m => m.c[e.i]?.[0] ?? null, show: v => v ?? "–", rank: true }))]
  : (e => [{ id: "rank", name: "Rank", get: m => m.c[e.i]?.[0] ?? null, show: v => v, rank: true }, { id: "score", name: e.metric, get: m => m.c[e.i]?.[1] ?? null, show: v => score(e, v), high: true, lead: true }, ...(Object.values(X.detail[e.i]).some(d => d[0]) ? [{ id: "ci", name: "95% interval", get: m => X.detail[e.i][m.i]?.[0] ?? null, show: v => v.split(" / ").map(x => (x[0] === "-" ? "−" : "+") + Math.abs(parseFloat(x)).toFixed(1)).join(" / ") }] : []),
    { id: "cost", name: "Cost per task", get: m => costIn(m, e) ?? null, show: v => cost(v, e.dec) }, { id: "time", name: "Time per task", get: m => X.detail[e.i][m.i]?.[1] ?? null, show: v => v == null ? "–" : (v / 60).toFixed(1) + " min" }, { id: "first", name: "First answer", get: m => m.first, show: v => v == null ? "–" : v.toFixed(1) + " s" },
    { id: "out", name: "Released", get: m => { const d = Date.parse(X.released[m.i]); return Number.isNaN(d) ? null : d; }, show: (v, m) => X.released[m.i] ?? "–", high: true }, ...(Object.values(X.detail[e.i]).some(d => d[2]) ? [{ id: "how", name: "Scoring", get: m => X.detail[e.i][m.i]?.[2] ?? null, show: v => v ? "Independent" : "–" }] : [])])(E.find(x => x.id === tab.what));
const table = {
  open(what) {
    const t = traitOf(what), next = what === "styles" || t || E.some(e => e.id === what) ? what : "ranks"; if (tab.what !== next) Object.assign(tab, { what: next, by: next === "ranks" ? "avg" : next === "styles" ? "expressiveness" : t ? "elo" : "rank", up: t ? t.low : next !== "styles", show: 50 });
    const named = next === "ranks" ? "All ranks" : next === "styles" ? "Personality" : t ? t.label : E.find(e => e.id === next).name;
    const pickWhat = `<span class="sel"><select id="twhat" aria-label="What the table shows"><option value="ranks">All ranks</option><option value="styles">Personality</option><optgroup label="One evaluation">${AZ.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join("")}</optgroup><optgroup label="One trait">${TRAITS.map(x => `<option value="${x.key}">${esc(x.label)}</option>`).join("")}</optgroup></select>${ic("down")}</span>`;
    return { nav: "table", title: "Full table", stage: "wide", list: "", dock: { small: "Showing", name: named, up: "what", taps: ["find", "filter"] }, filters: { sorts: null, csv: true },
      body: `<div class="head in"><h1 id="h" tabindex="-1">Full table</h1><p class="say">${next === "ranks" ? "Every model’s rank in all 21 evaluations. The average covers up to nine of them, and lower is better." : next === "styles" ? "How every tested model writes, in percentiles. For Slop, lower is better." : t ? `<b style="font-weight:600">${esc(t.label)}</b>. ${esc(t.about)}${t.low ? " Lower is better." : ""}` : `Everything we have on ${esc(E.find(e => e.id === next).name)}.${costNote(E.find(e => e.id === next)) ? " " + costNote(E.find(e => e.id === next)) : ""}`} Tap a heading to sort by it.</p>${tools(null, `${pickWhat}<button type="button" data-do="csv">${ic("get")}Export as CSV</button>`)}${cap("", "")}</div><div class="side-on"><div class="tw" tabindex="0" role="region" aria-label="Full table, scrolls sideways"><table class="big" id="big"></table></div></div><div class="in" id="after"></div>` };
  },
  fill() {
    const cols = colsOf(), by = tab.by === "name" ? null : cols.find(c => c.id === tab.by) ?? cols[0], sign = tab.up ? 1 : -1, pool = voiced() ? ALL.filter(m => VOICE.has(m.i)) : tab.what === "ranks" ? M : M.filter(m => cols[0].get(m) != null);
    const list = pool.filter(hit()).sort((a, b) => { if (!by) return sign * a.label.localeCompare(b.label); const x = by.get(a), y = by.get(b); return x == null && y == null ? a.label.localeCompare(b.label) : x == null ? 1 : y == null ? -1 : sign * (typeof x === "string" ? x.localeCompare(y) : x - y) || a.label.localeCompare(b.label); });
    const th = (id, name) => { const on = tab.by === id; return `<th scope="col" aria-sort="${on ? tab.up ? "ascending" : "descending" : "none"}"><button type="button" data-do="tsort" data-a="${id}">${esc(name)}${on ? ic(tab.up ? "up" : "down") : ""}</button></th>`; };
    $("big").innerHTML = `<thead><tr>${th("name", "Model")}${cols.map(c => th(c.id, c.name)).join("")}</tr></thead><tbody>${list.slice(0, tab.show).map(m => `<tr><th scope="row"><a href="#m=${m.i}"><b>${esc(m.name)}</b><small>${esc([m.set, m.co].filter(Boolean).join(", "))}</small></a></th>${cols.map(c => { const v = c.get(m); return `<td${v == null ? ' class="no"' : c.rank && v === 1 ? ' class="top1"' : c.lead ? ' class="lead"' : ""}>${v == null ? "–" : esc(c.show(v, m))}${v != null && c.sub ? `<small>${c.sub(m)}</small>` : ""}</td>`; }).join("")}</tr>`).join("")}</tbody>`;
    $("count").textContent = filtering() ? `${list.length} of ${pool.length}` : `${pool.length} models`; $("clear").hidden = !filtering(); $("twhat").value = tab.what;
    const left = list.length - tab.show; $("after").innerHTML = list.length ? `<div class="rest" style="padding-bottom:56px">${left > 0 ? `<button class="link" type="button" data-do="tmore" data-a="50">Show ${Math.min(50, left)} more</button><button class="link soft" type="button" data-do="tmore" data-a="9999">Show all ${list.length}</button>` : ""}</div>` : emptyList(pool.length); filterMarks(false); edge();
  },
};
const edge = () => { const t = document.querySelector(".tw"); if (t) t.parentNode.classList.toggle("more", t.scrollLeft + t.clientWidth < t.scrollWidth - 2); };

/* ---------- about the data ---------- */
const nine = listed(AZ.filter(e => e.avg).map(e => e.name)), AAURL = "https://artificialanalysis.ai/methodology/";
const PARTS = [
  ["Ranks and scores", `<p>A <b>rank</b> is a model’s place in one evaluation. Lower is better, and models can tie. A <b>score</b> is what that evaluation measured: points, a percentage or an Elo rating. Scores from different evaluations can’t be compared with each other. In SWE-Atlas QnA, each model was tested inside a coding agent.</p><p>Settings such as Max or High are ranked as separate models, because they score and cost differently.</p>`],
  ["The average rank", `<p>The average covers nine of the 21 evaluations: ${esc(nine)}.</p><p>It’s the plain average of the ranks a model has. If one is missing, the rest are averaged, so check how many ranks it’s based on. It isn’t an overall score.</p>`],
  ["Costs", `<p>In a ranking, cost is what one task in that evaluation cost to run, on average, in US dollars. The four Briefcase rankings share one cost, because they come from the same run. Omniscience Business shows the cost of the full Omniscience set. SWE-Atlas QnA has no cost of its own, so it shows the cost of one Intelligence Index task.</p><p>Compare, saved comparisons and the full table of all ranks use the cost of one Intelligence Index task. A dash means no cost was published. If Artificial Analysis stops listing a cost, the last one stays. Cost never changes a rank.</p>`],
  ["Speed", `<p><b>Time per task</b> is in minutes. <b>First answer</b> is how many seconds pass before a model starts to answer, measured on its maker’s own service. A dash means it wasn’t measured.</p>`],
  ["The match in Compare", `<p>In each evaluation, first place is worth 100 points and last place 0. The match is the average of a model’s points, using the percentages you chose. An evaluation that doesn’t rank a model is left out of its average, and that model is listed after the ones ranked everywhere.</p><p>Shared comparisons move to the newest ranks and costs after each data update. One kept only in your browser stays as you saved it.</p>`],
  ["Personality", `<p>Artificial Analysis gives models 900 prompts and has a panel of AI judges compare the answers two at a time. That makes a score for each of 30 traits, grouped into 8 styles. A percentile compares a model with the ${X.personality.models.length} tested.</p><p>It describes how a model writes, not how good it is, and it doesn’t change any rank.</p>`],
  ["Where it comes from", `<p>Everything is copied from <a href="${AAURL}" target="_blank" rel="noreferrer">Artificial Analysis</a>. This copy is from 22 Dec 2026. Each new copy is added beside the older ones, so earlier results are never overwritten.</p><p>The 22 Dec copy added five settings each of Claude Opus 5.6 and Claude Sonnet 5.6, SubQ Savant 1.5, and two settings of Muse Ember 1.1.</p>`],
];
const about = { open: () => { const list = `<ul>${PARTS.map(([t], k) => `<li><button type="button" data-do="jump" data-a="part-${k}">${esc(t)}</button></li>`).join("")}</ul>`; return { nav: "about", title: "About the data", stage: "", list: `<h2 class="sub">On this page</h2>${list}`, sheet: "On this page", sheetList: list, dock: { small: "On this page", name: "About the data", taps: [] },
  body: `<div class="head in"><h1 id="h" tabindex="-1">About the data</h1><p class="say">Where the numbers come from, and what each one means.</p></div><div class="prose in">${PARTS.map(([t, b], k) => `<section id="part-${k}"><h2>${esc(t)}</h2>${b}</section>`).join("")}</div>` }; }, fill() { spy(); } };
const lost = { open: () => ({ nav: "", title: "Page not found", stage: "", list: "", dock: { small: "Go to", name: "Menu", up: "menu", taps: [] }, body: `<div class="head in"><h1 id="h" tabindex="-1">There’s nothing here</h1><p class="say">The link may be old, or the comparison was deleted.</p><div class="acts"><a class="go" href="#e=intelligence-index">See the rankings</a><a class="act" href="#saved">Saved comparisons</a></div></div>` }) };

/* ---------- sheets ---------- */
const box = $("box"), sheet = $("sheet");
const show = html => { box.innerHTML = html; if (!box.open) box.showModal(); box.scrollTop = 0; };
const NAV = [["e", "Rankings", () => "#e=" + last.e], ["compare", "Compare", () => "#compare"], ["workflows", "Workflows", () => "#workflows"], ["p", "Personality", () => "#p=" + last.p], ["saved", "Saved", () => "#saved"], ["table", "Full table", () => "#table"], ["about", "About the data", () => "#about"]];
let now = {};
const B = {
  menu: () => show(`${bar("Model Atlas")}<div class="list"><ul>${NAV.map(([k, n, h]) => li(h(), n, undefined, now.nav === k)).join("")}</ul></div>`),
  filters() {
    const n = {}, pool = now.nav === "p" || voiced() && now.nav === "table" ? ALL.filter(m => VOICE.has(m.i)) : M; for (const m of pool) n[m.co] = (n[m.co] || 0) + 1;
    show(`${bar(now.filters.sorts ? "Filter and order" : "Filter", "Done")}<div class="pickrow">${(now.filters.sorts || []).map(([v, l]) => `<button type="button" data-do="sort" data-a="${v}" aria-pressed="${f.sort === v}">${l}</button>`).join("")}<button type="button" data-do="starred" aria-pressed="${f.star}">Starred only</button>${now.filters.csv ? '<button type="button" data-do="csv">Export as CSV</button>' : ""}</div><h2 class="sub">Companies</h2><div class="cos duo" id="cos">${Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b)).map(c => `<label><input type="checkbox" value="${esc(c)}"${f.cos.has(c) ? " checked" : ""}>${esc(c)}<span>${n[c]}</span></label>`).join("")}</div>`);
  },
  order: () => show(`${bar("Order", "Done")}<div class="pickrow">${orders.map(([v, l]) => `<button type="button" data-do="corder" data-a="${v}" aria-pressed="${cmp.sort === v}">${l}</button>`).join("")}<button type="button" data-do="cwhole" aria-pressed="${cmp.full}">Ranked in all of them</button></div>`),
  what: () => show(`${bar("What the table shows")}<div class="list"><ul>${li("#table", "All ranks", undefined, tab.what === "ranks")}${li("#table=styles", "Personality", undefined, tab.what === "styles")}</ul><h3>One evaluation</h3><ul>${AZ.map(e => li("#table=" + e.id, e.name, e.n, tab.what === e.id)).join("")}</ul><h3>One trait</h3><ul>${TRAITS.map(x => li("#table=" + x.key, x.label, solo(x.of) ? undefined : x.of.label, tab.what === x.key)).join("")}</ul></div>`),
  evals: () => show(`${bar("What matters", "Done")}<p class="lead-in">Choose what’s closest to the job. The number is how many models each one ranks. Adding or removing one makes them all count equally again.</p><div class="cos duo" id="pe">${AZ.map(e => `<label><input type="checkbox" value="${e.i}"${cmp.w.some(x => x[0] === e.i) ? " checked" : ""}>${esc(e.name)}<span>${e.n}</span></label>`).join("")}</div>`),
  models() { show(`${bar(`<span id="mc"></span>`, "Done")}<label class="find" style="margin-bottom:12px">${ic("find")}<input id="mq" type="search" aria-label="Find models or companies" placeholder="Models or companies, split by commas" autocomplete="off"></label><div class="mini" id="mb"></div><div class="cos" id="pm"></div>`); B.modelRows(); },
  modelRows() {
    const ts = terms($("mq").value), pool = M.filter(m => finds(m.find + " " + m.co.toLowerCase(), ts)), ii = E.find(e => e.id === "intelligence-index").i, key = m => (cmp.m.has(m.i) ? 0 : stars.has(m.full) ? 1e4 : 2e4) + (m.c[ii]?.[0] ?? 500 + (m.avg ?? 900)); if (!B.order0) B.order0 = new Map(M.map(m => [m, key(m)]));
    const list = pool.sort((a, b) => B.order0.get(a) - B.order0.get(b)); B.found = list;
    $("mc").textContent = cmp.m.size ? plural(cmp.m.size, "model") + " chosen" : "Choose models"; const open = list.filter(m => !cmp.m.has(m.i)).length, inn = list.length - open;
    $("mb").innerHTML = `${ts.length && open ? `<button type="button" data-do="addall">Add ${open === 1 ? "it" : open + " matches"}</button>` : ""}${ts.length && inn ? `<button type="button" data-do="dropall">Remove ${inn === 1 ? "it" : inn + " matches"}</button>` : ""}${!ts.length && stars.size ? `<button type="button" data-do="addstars">Add my ${stars.size} starred</button>` : ""}${!ts.length && cmp.m.size ? '<button type="button" data-do="dropall">Remove all</button>' : ""}`;
    $("pm").innerHTML = list.slice(0, 60).map(m => `<label><input type="checkbox" value="${m.i}"${cmp.m.has(m.i) ? " checked" : ""}><b style="font-weight:500">${esc(m.name)} <em style="font-weight:400">${esc(m.set)}</em></b><span>${esc(m.co)}</span></label>`).join("") + (list.length > 60 ? `<p class="small" style="padding:16px 0">${list.length - 60} more. Type a name to find one.</p>` : list.length ? "" : '<p class="small" style="padding:16px 0">No models match. Try a shorter name.</p>');
  },
  save() {
    const rows = matches(cmp);
    show(`${bar(cmp.id === null ? "Save this comparison" : "Save changes", "Cancel")}<form id="saver" novalidate><label class="fld"><span>Name</span><input id="f-title" maxlength="80" value="${esc(cmp.title)}" placeholder="For example, Analyse company accounts"><span class="why" id="f-title-why" hidden>Give it a name first.</span></label><label class="fld"><span>What’s the job?</span><textarea id="f-about" rows="3" placeholder="What the model has to do">${esc(cmp.about)}</textarea><span class="why" id="f-about-why" hidden>Add a line about the job.</span></label>
      <label class="fld"><span>Category</span><select id="f-cat"><option value="">No category</option>${CATS.map(c => `<option${cmp.category === c ? " selected" : ""}>${esc(c)}</option>`).join("")}<option value="+">New category…</option></select></label><label class="fld" id="f-new" hidden><span>New category</span><input id="f-newcat" maxlength="60"></label>
      <label class="fld"><span>Your pick <small>shown in the saved list</small></span><select id="f-pick"><option value="">Whichever fits best</option>${rows.map(r => `<option value="${r.m.i}"${cmp.pick === r.m.i ? " selected" : ""}>${esc(r.m.label)}</option>`).join("")}</select></label>
      <p class="lead-in" style="margin:4px 0 0">${cmp.id === null ? "Anyone who opens this site can see what you save. Keep it in this browser if you’d rather they didn’t." : "Saving changes it for everyone who opens this site. If you keep your changes in this browser, the shared one stays as it is."}</p><div class="acts" style="margin-top:16px"><button class="go" type="submit">${cmp.id === null ? "Save" : "Save for everyone"}</button><button class="act" type="button" data-do="savehere">Keep in this browser</button><button class="act" type="button" data-do="backup">${ic("get")}Backup</button></div></form>`);
    $("f-title").focus();
  },
  options(id) {
    const c = C.find(x => x.id === +id), g = groups().find(g => g.items.includes(c)).items, k = g.indexOf(c);
    show(`${bar(esc(c.title))}<label class="fld"><span>Category</span><select data-move="${c.id}"><option value="">No category</option>${CATS.map(n => `<option${c.category === n ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label><div class="opts"><a href="#edit=${c.id}">${ic("edit")}Edit</a>${now.key?.startsWith("s=") ? "" : `<button type="button" data-do="nudge" data-a="${c.id}|-1"${k === 0 || lib.q ? " disabled" : ""}>${ic("up")}Move up</button><button type="button" data-do="nudge" data-a="${c.id}|1"${k === g.length - 1 || lib.q ? " disabled" : ""}>${ic("down")}Move down</button>`}<button type="button" data-do="backup">${ic("get")}Download a backup</button><button type="button" data-do="ask" data-a="${c.id}">${ic("bin")}Delete</button></div>`);
  },
  ask(id) { const c = C.find(x => x.id === +id); show(`${bar("Delete this comparison?", "Cancel")}<p class="lead-in">“${esc(c.title)}” will be deleted for everyone who uses this site. You can’t undo this.</p><div class="acts"><button class="go" type="button" data-do="delete" data-a="${c.id}">Delete</button><button class="act" type="button" data-do="backup">${ic("get")}Download a backup first</button></div>`); },
  cats: () => show(`${bar("Categories", "Done")}${CATS.map((c, k) => `<div class="cat"><input value="${esc(c)}" maxlength="60" data-cat="${k}" aria-label="Rename ${esc(c)}"><button type="button" data-do="rename" data-a="${k}" disabled>Rename</button><button type="button" data-do="askcat" data-a="${k}">Delete</button></div>`).join("") || '<p class="lead-in">No categories yet.</p>'}<form class="cat" id="addcat" style="margin-top:20px;grid-template-columns:minmax(0,1fr) auto"><input id="newcat" maxlength="60" placeholder="New category" aria-label="New category"><button class="go" type="submit" style="padding:0 18px">Add</button></form>`),
  askcat(k) { const n = C.filter(c => c.category === CATS[k]).length; show(`${bar(`Delete “${esc(CATS[k])}”?`, "Cancel")}<p class="lead-in">${n ? `Its ${n === 1 ? "comparison moves" : n + " comparisons move"} to “No category”. Nothing else is deleted.` : "It’s empty, so nothing else changes."}</p><button class="go" type="button" data-do="dropcat" data-a="${k}">Delete category</button>`); },
  /* Why a model got its number: in a comparison, or in a step of a workflow. */
  why(a) {
    const head = m => `${bar(esc(m.label))}`, foot = (m, pick = "") => `<div class="acts">${pick}<a class="act" href="#m=${m.i}">See all its ranks</a></div>`;
    if (String(a).includes("|")) {
      const [slug, k, i] = a.split("|"), s = X.flows.find(x => x.slug === slug).steps[+k], r = [...s.top, ...s.picks].find(x => x.m === +i), m = ALL[+i];
      const got = (v, aim) => aim === "high" ? v : aim === "low" ? 100 - v : 100 - 2 * Math.abs(v - 50);
      return show(`${head(m)}<p class="lead-in">Fit ${pct(r.fit)} for “${esc(s.title)}”. That’s the average of the points below.</p><table class="sets" style="margin-top:0"><thead><tr><th scope="col">Style</th><th scope="col">Percentile</th><th scope="col">Wanted</th><th scope="col">Points</th></tr></thead><tbody>${s.wants.map(([t, aim], n) => `<tr><th scope="row">${esc(t)}</th><td>${pct(r.parts[n])}</td><td>${{ high: "High", moderate: "Middle", low: "Low" }[aim]}</td><td>${r.parts[n] == null ? "–" : pct(got(r.parts[n], aim))}</td></tr>`).join("")}</tbody></table>${s.evals.length ? `<table class="sets" style="margin-top:20px"><thead><tr><th scope="col">Evaluation</th><th scope="col">Rank</th><th scope="col">Needs</th></tr></thead><tbody>${s.evals.map(([e, need], n) => `<tr><th scope="row">${esc(E[e].name)}</th><td>${r.ranks[n] ? `${r.ranks[n][0]} of ${r.ranks[n][1]}` : "–"}</td><td>Top ${need}</td></tr>`).join("")}</tbody></table>` : ""}${foot(m)}`);
    }
    const r = match(ALL[+a], cmp.w), m = r.m, missed = r.parts.filter(x => x.rank == null), isPick = cmp.pick === m.i;
    show(`${head(m)}<p class="lead-in">${r.score == null ? "It isn’t ranked in any of these evaluations." : `Match ${r.score.toFixed(1)} out of 100. Its average rank, weighted the same way, is ${r.avg.toFixed(1)}.`}${missed.length && r.score != null ? ` ${esc(listed(missed.map(x => x.e.name)))} ${missed.length === 1 ? "doesn’t" : "don’t"} rank it, so the others count for more.` : ""}</p><table class="sets" style="margin-top:0"><thead><tr><th scope="col">Evaluation</th><th scope="col">Rank</th><th scope="col">Weight</th><th scope="col">Points</th></tr></thead><tbody>${r.parts.map(x => `<tr><th scope="row"><a href="#e=${x.e.id}">${esc(x.e.name)}</a></th><td>${x.rank == null ? "–" : `${x.rank} of ${x.e.n}`}</td><td>${nice(x.weight)}%</td><td>${x.adds == null ? "–" : x.adds.toFixed(1)}</td></tr>`).join("")}</tbody>${r.score == null ? "" : `<tfoot><tr><th scope="row">Match</th><td></td><td></td><td>${r.score.toFixed(1)}</td></tr></tfoot>`}</table>${foot(m, cmp.id === null && !cmp.pick && !cmp.w.length ? "" : `<button class="act${isPick ? " on" : ""}" type="button" data-do="choose" data-a="${m.i}"${isPick ? " disabled" : ""}>${ic("tick")}${isPick ? "Your pick" : "Make it your pick"}</button>`)}`);
  },
};

/* ---------- moving around ---------- */
const PAGES = { e: [ranking, v => E.some(e => e.id === v)], p: [personality, v => !!voiceOf(v)], m: [modelPage, v => !!ALL[+v]], compare: [compare, () => true], edit: [compare, v => C.some(c => c.id === +v)], saved: [saved, () => true], s: [one, v => C.some(c => c.id === +v)], workflows: [flowsPage, () => true], w: [flow, v => X.flows.some(x => x.slug === v)], table: [table, () => true], about: [about, () => true] };
const pos = {}; let was = "", back = "";
function backName() { const [k, v] = (back || "e=" + last.e).split("="); return k === "e" ? E.find(e => e.id === v)?.name ?? "Rankings" : k === "p" ? voiceOf(v)?.label ?? "Personality" : { compare: "Compare", edit: "Compare", saved: "Saved comparisons", s: C.find(c => c.id === +v)?.title ?? "Saved comparisons", workflows: "Workflows", w: X.flows.find(x => x.slug === v)?.title, table: "Full table" }[k] ?? "Rankings"; }
const TAPS = { find: () => ["dfind", "find", "Search", "find"], filter: () => ["dfilter", "filters", "Filter", "tune"], models: () => ["dmodels", "models", "Models", "pick"], order: () => ["dorder", "order", "Order", "tune"], edit: () => ["dedit", "edit", "Edit", "edit"], options: () => ["dopt", "options", "Options", "dots"], new: () => ["dnew", "new", "New", "plus"] };
function dock(d) {
  $("dock").innerHTML = (d.back ? `<a class="pick bk" href="${d.back}"><small>${esc(d.small)}</small><b>${esc(d.name)}</b>${ic("back")}</a>` : `<button class="pick" type="button" data-do="${d.up ?? "sheet"}"><small>${esc(d.small)}</small><b>${esc(d.name)}</b>${ic("up")}</button>`)
    + d.taps.map(t => { const [id, act, name, icon] = TAPS[t](); return `<button class="tap" type="button" id="${id}" data-do="${act}"${now.id !== undefined ? ` data-a="${now.id}"` : ""}>${ic(icon)}${name}</button>`; }).join("") + `<button class="tap" type="button" data-do="menu">${ic("menu")}Menu</button>`;
}
function draw(stay) {
  const raw = decodeURIComponent(location.hash.slice(1)), [key, ...extras] = raw.split("&"), at = key || "e=intelligence-index", [k, v] = at.split("=");
  if (!stay) for (const x of extras) { const [n, y] = x.split("="); if (n === "theme") document.documentElement.dataset.theme = y; if (n === "state") { state = y; if (y === "local") { C.slice(0, 2).forEach(c => c.local = true); C[2].gone = true; } if (y === "empty") C = []; } if (n === "show") f.show = +y; if (n === "stars") stars = new Set(M.filter(m => m.c[10]).slice(0, +y).map(m => m.full)); }
  const [page, ok] = PAGES[k] ?? [lost, () => true], P = ok(v) ? page : lost, first = was === "";
  if (!stay) { pos[was] = scrollY; if (at !== was) { if (was && k === "m" && !was.startsWith("m=")) back = was; f.show = Math.max(25, first ? f.show : 25); if (was.split("=")[0] !== k && !(k === "m" || was.startsWith("m="))) { f.q = ""; f.star = false; f.cos.clear(); f.sort = "score"; } } box.close(); sheet.close(); }
  now = P.open(v); now.key = at; if (k === "s") now.id = v; now.P = P;
  const waiting = state === "loading" && P !== saved, broken = state === "down" && ![saved, about, lost].includes(P);
  $("main").innerHTML = waiting || broken ? `<div class="stage"><section><div class="head in"><h1 id="h" tabindex="-1">${esc(now.title)}</h1>${waiting ? '<p class="say">Loading…</p>' : ""}</div>${waiting ? `<div style="height:28px"></div>${ghost}` : down("This page")}</section></div>`
    : now.raw ? `<div class="stage ${now.stage}">${now.raw}</div>` : shell(now.sheet || now.title, now.list, now.body, now.stage);
  sheet.innerHTML = `<div class="bar"><h2 class="sub" id="sheet-h">${esc(now.sheet || "")}</h2><button type="button" data-do="close">${now.stage === "weigh" ? "Done" : "Close"}</button></div>${now.sheetList ?? (now.list || "").replace(/^<h2.*?<\/h2>/, "")}`;
  dock(waiting || broken ? { small: "Go to", name: "Menu", up: "menu", taps: [] } : now.dock); $("site").innerHTML = NAV.filter(n => n[0] !== "table").map(([n, l, h]) => `<a href="${h()}"${now.nav === n ? ' aria-current="page"' : ""}>${l}</a>`).join("");
  document.title = (now.title === "Model Atlas" ? "" : now.title + " – ") + "Model Atlas";
  if (!waiting && !broken) P.fill?.();
  if (!stay) { was = at; scrollTo(0, k === "m" ? 0 : pos[at] || 0); if (!first) $("h")?.focus({ preventScroll: true }); }
}
const redraw = () => { const y = scrollY; draw(true); scrollTo(0, y); };
let tid; const say = text => { $("toast").textContent = text; $("toast").hidden = false; clearTimeout(tid); tid = setTimeout(() => $("toast").hidden = true, 3200); };
const setW = w => { cmp.w = w; const wasOpen = sheet.open; redraw(); if (wasOpen && !sheet.open) sheet.showModal(); };

/* ---------- what each control does ---------- */
const A = {
  close: (_, t) => t.closest("dialog").close(), menu: B.menu, filters: B.filters, order: B.order, what: B.what, evals: () => { sheet.close(); B.evals(); }, models: () => { B.order0 = null; B.models(); }, save: B.save, options: B.options, ask: B.ask, cats: () => { sheet.close(); B.cats(); }, askcat: B.askcat, why: B.why,
  sheet: () => sheet.showModal(), retry: () => { state = ""; redraw(); },
  star(i, t) { const m = ALL[+i], on = !stars.has(m.full); on ? stars.add(m.full) : stars.delete(m.full); keep(); t.setAttribute("aria-pressed", on); if (t.dataset.big !== undefined) { t.classList.toggle("on", on); t.querySelector("span").textContent = on ? "Starred" : "Star this model"; } else if (f.star) now.P.fill(); },
  starred() { f.star = !f.star; f.show = 25; now.P.fill(); if (box.open) B.filters(); }, sort(v) { f.sort = v; f.show = 25; now.P.fill(); B.filters(); },
  clear() { f.q = ""; f.cos.clear(); f.star = false; f.sort = "score"; f.show = 25; $("q").value = ""; $("tools").classList.remove("finding"); now.P.fill(); },
  more(n) { f.show += +n; now.P.fill(); }, tmore(n) { tab.show += +n; now.P.fill(); }, tsort(id) { const c = colsOf().find(x => x.id === id); if (tab.by === id) tab.up = !tab.up; else { tab.by = id; tab.up = !c?.high; } const x = document.querySelector(".tw").scrollLeft; now.P.fill(); document.querySelector(".tw").scrollLeft = x; document.querySelector(`[data-do="tsort"][data-a="${id}"]`)?.focus(); },
  csv: () => say("On the site, this downloads the table as a CSV file."), backup: () => say("On the site, this downloads a backup file."), import: () => say("On the site, this asks for a backup file."),
  find() { if (now.key.startsWith("m=")) { location.hash = "e=" + last.e; setTimeout(A.find, 40); return; } $("tools").classList.add("finding"); scrollTo(0, 0); ($("q") ?? $("lq")).focus(); },
  fold(id) { open.has(id) ? open.delete(id) : open.add(id); redraw(); document.querySelector(`[data-do="fold"][data-a="${id}"]`)?.focus({ preventScroll: true }); },
  jump(id) { sheet.close(); $(id).scrollIntoView({ block: "start" }); $(id).querySelector("h2").tabIndex = -1; $(id).querySelector("h2").focus({ preventScroll: true }); },
  even() { setW(even(cmp.w)); }, fix() { const t = total(cmp); if (!t) return setW(even(cmp.w)); const w = cmp.w.map(([i, x]) => [i, Math.round((x || 0) / t * 100)]), big = w.reduce((a, x) => x[1] > a[1] ? x : a); big[1] += 100 - w.reduce((a, x) => a + x[1], 0); setW(w); },
  usestars() { for (const m of M) if (stars.has(m.full)) cmp.m.add(m.i); redraw(); }, addstars() { for (const m of M) if (stars.has(m.full)) cmp.m.add(m.i); B.modelRows(); }, addall() { for (const m of B.found) cmp.m.add(m.i); B.modelRows(); }, dropall() { for (const m of B.found) cmp.m.delete(m.i); if (!cmp.m.has(cmp.pick)) cmp.pick = null; B.modelRows(); },
  corder(v) { cmp.sort = v; redraw(); B.order(); }, cwhole() { cmp.full = !cmp.full; redraw(); B.order(); }, showpart() { cmp.full = false; redraw(); },
  fresh() { draft = blank(); draw(); }, new() { draft = blank(); if (location.hash === "#compare") draw(); else location.hash = "compare"; }, edit(id) { location.hash = "edit=" + id; },
  choose(i) { cmp.pick = +i; if (now.key.startsWith("s=")) { C.find(c => c.id === cmp.id).pick = +i; say(`${ALL[+i].label} is now your pick.`); } box.close(); redraw(); },
  savehere: () => store(true), cat(name) { lib.cat = name; if (!name) lib.q = ""; sheet.close(); redraw(); }, shut(n) { lib.shut.has(n) ? lib.shut.delete(n) : lib.shut.add(n); saved.fill(); document.querySelector(`[data-do="shut"][data-a="${CSS.escape(n)}"]`)?.focus(); },
  sync() { C.forEach(c => delete c.local); redraw(); say("Shared. They’re on every device now."); },
  nudge(a) { const [id, by] = a.split("|").map(Number), c = C.find(x => x.id === id), g = C.filter(x => (x.category || null) === (c.category || null)), o = g[g.indexOf(c) + by]; const i = C.indexOf(c), j = C.indexOf(o); [C[i], C[j]] = [C[j], C[i]]; saved.fill(); B.options(id); },
  delete(id) { const c = C.find(x => x.id === +id); C = C.filter(x => x !== c); box.close(); say(`Deleted “${c.title}”.`); if (now.key === "saved") redraw(); else location.hash = "saved"; },
  rename(k) { const v = box.querySelector(`[data-cat="${k}"]`).value.trim(); if (!v) return; C.forEach(c => { if (c.category === CATS[k]) c.category = v; }); if (lib.cat === CATS[k]) lib.cat = v; CATS[k] = v; CATS.sort(); redraw(); B.cats(); }, dropcat(k) { C.forEach(c => { if (c.category === CATS[k]) c.category = null; }); if (lib.cat === CATS[k]) lib.cat = ""; CATS.splice(k, 1); redraw(); B.cats(); },
};
function store(local) {
  const title = $("f-title").value.trim(), about = $("f-about").value.trim(); let cat = $("f-cat").value; if (cat === "+") { cat = $("f-newcat").value.trim(); if (cat && !CATS.includes(cat)) { CATS.push(cat); CATS.sort(); } }
  for (const [id, bad] of [["f-title", !title], ["f-about", !about]]) { $(id).classList.toggle("bad", bad); $(id).setAttribute("aria-invalid", bad); $(id + "-why").hidden = !bad; } if (!title || !about) return $(title ? "f-about" : "f-title").focus();
  const id = cmp.id ?? Math.max(-1, ...C.map(c => c.id)) + 1, pick = $("f-pick").value, c = { id, title, about, category: cat || null, updated: "2026-12-23", weights: cmp.w.map(x => [...x]), models: [...cmp.m], pick: pick === "" ? null : +pick, ...(local ? { local: true } : {}) };
  const k = C.findIndex(x => x.id === id); k < 0 ? C.unshift(c) : C[k] = c; draft = blank(); box.close(); location.hash = "s=" + id; say(local ? "Saved in this browser." : "Saved.");
}
document.addEventListener("click", ev => {
  if (ev.target.tagName === "DIALOG") return ev.target.close();
  const t = ev.target.closest("[data-do],a"); if (!t || t.disabled) return;
  if (t.dataset.do) { if (t.tagName === "A") ev.preventDefault(); return A[t.dataset.do](t.dataset.a, t); }
  if (t.getAttribute("href") === "#" + was) { ev.preventDefault(); sheet.close(); box.close(); }
});
let qt; const soon = fn => { clearTimeout(qt); qt = setTimeout(fn, 120); };
document.addEventListener("input", ev => {
  const t = ev.target;
  if (t.id === "q") soon(() => { f.q = t.value; f.show = 25; now.P.fill(); }); else if (t.id === "lq") soon(() => { lib.q = t.value; saved.fill(); }); else if (t.id === "mq") soon(B.modelRows);
  else if (t.dataset.w) { const v = t.value === "" ? NaN : Number(t.value); cmp.w[t.dataset.w][1] = v < 0 ? 0 : v; t.closest("li").style.setProperty("--w", v || 0); compare.fill(); }
  else if (t.dataset.cat) t.nextElementSibling.disabled = !t.value.trim() || t.value.trim() === CATS[t.dataset.cat];
});
document.addEventListener("change", ev => {
  const t = ev.target;
  if (t.id === "sort") { f.sort = t.value; f.show = 25; now.P.fill(); } else if (t.id === "csort") { cmp.sort = t.value; compare.fill(); } else if (t.id === "cfull") { cmp.full = t.checked; compare.fill(); } else if (t.id === "twhat") location.hash = t.value === "ranks" ? "table" : "table=" + t.value;
  else if (t.closest("#cos")) { t.checked ? f.cos.add(t.value) : f.cos.delete(t.value); f.show = 25; now.P.fill(); }
  else if (t.closest("#pe")) { const i = +t.value; cmp.w = even(t.checked ? [...cmp.w, [i, 0]] : cmp.w.filter(x => x[0] !== i)); }
  else if (t.closest("#pm")) { t.checked ? cmp.m.add(+t.value) : cmp.m.delete(+t.value); if (!cmp.m.has(cmp.pick)) cmp.pick = null; $("mc").textContent = cmp.m.size ? plural(cmp.m.size, "model") + " chosen" : "Choose models"; }
  else if (t.id === "f-cat") $("f-new").hidden = t.value !== "+"; else if (t.dataset.move) { C.find(c => c.id === +t.dataset.move).category = t.value || null; redraw(); B.options(t.dataset.move); }
});
document.addEventListener("submit", ev => { ev.preventDefault(); if (ev.target.id === "saver") store(false); if (ev.target.id === "addcat") { const v = $("newcat").value.trim(); if (v && !CATS.includes(v)) { CATS.push(v); CATS.sort(); redraw(); B.cats(); } } });
box.addEventListener("close", () => { if (now.P === compare && ["compare"].includes(now.nav)) redraw(); });
document.addEventListener("scroll", ev => { if (ev.target.className === "tw") edge(); }, { passive: true, capture: true });
addEventListener("resize", edge);
addEventListener("scroll", () => { if (now.P === flow || now.P === about) requestAnimationFrame(spy); }, { passive: true });
addEventListener("hashchange", () => draw());
$("more").innerHTML = [["#compare", "Compare models"], ["#saved", "Saved comparisons"], ["#workflows", "Models for each step of a job"], ["#p=expressiveness", "Personality and writing style"], ["#table", "Full table and export"], ["#about", "How the data was collected"]].map(([h, n]) => `<li><a href="${h}">${n}</a></li>`).join("");
$("src").textContent = `${M.length} models from ${new Set(M.map(m => m.co)).size} companies. Rankings captured from Artificial Analysis on 22 Dec 2026. In a ranking, cost is what one task in that evaluation cost to run, on average. Anywhere else, it’s one Intelligence Index task unless another is named.`;
draw();
