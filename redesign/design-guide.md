# Model Atlas design guide: Meridian

The look and behaviour of every page. The working reference is `prototype/` (open `prototype/index.html`): real data,
every page, light and dark. Where this guide and the prototype differ, the prototype wins. Colours, sizes and spacing
live in `prototype/atlas.css` and aren't copied here.

## The idea
One red line runs down from the logo. **In a ranking it is first place**: each model's dot sits as far from it as its
score is behind. The same line carries every other page: a gutter on its left, the content on its right.
- Red at full strength means first place, the current place in a list, or a control under the pointer. Nothing else is
  red except a form error.
- Names always share one column. Only the dot moves.
- 25th place reaches the end of the strip. Past it the dot opens and a number says how far behind the model is.
- Rows are separated by hairlines. No cards, no boxes in boxes, no shadows.

## Rules that hold everywhere
- **Type:** Hanken Grotesk only. Body 16px, nothing under 13px. Figures are tabular.
- **Colour:** every colour is a `light-dark()` pair in `:root`, so there is one set of rules for both modes. The site
  follows the device. There is no switch.
- **Widths:** phone up to 719, tablet from 720, header links from 960, side list from 1120, company column from 1360.
- **Phone:** the bar at the bottom holds the page's main choice (dark button), its one or two controls, and Menu.
  It stays until the side list appears at 1120, where the same controls sit above the list.
- **Side list (1120 and up) and bottom sheet (below) are the same content:** evaluations, styles, steps, weights,
  categories, page sections. The red dot marks where you are.
- **Sheets:** from the bottom on a phone, in the middle from 720 px, clear of the bar where there is one. There, a row
  cut by the bottom edge fades out over a small arrow until the end is reached. Never one on top of another.
- **Missing value:** a quiet dash, never a zero. A cost of zero reads "Free". Missing values sort last both ways.
- **Words:** plain, short, a little warm. One sentence under the title says what the numbers mean, with the real names
  and figures in it.
- **Motion:** only the chevrons and the waiting rows, and none under reduced motion.
- **Contrast:** AA on every ground. Focus is a 2px red outline. After a page change the focus moves to its title.

## Pages
| Page (prototype address) | What it does | Side list / phone button |
|---|---|---|
| Ranking (`#e=<id>`), the home page | Score, own cost, star. Search several names, companies, starred, cheapest first | 21 evaluations |
| Model (`#m=<n>`) | Cost, speed, average, place in every evaluation, other settings, 8 styles and 30 traits | facts / Back |
| Personality (`#p=<key>`) | The ranking again, by one of 8 styles (percentile) or 30 traits (Elo and percentile). Slop and Sycophantic start with the least | styles and traits |
| Compare (`#compare`) | Two steps, then a live ranking by match that follows every change. Tap a model to see why | what matters, with percentages |
| Saved (`#saved`) | By category: the pick, its match and cost. A ⋯ menu holds the rest | categories |
| One saved comparison (`#s=<n>`) | The same ranking, read-only weights, and one sentence on how the pick compares with the best match | what matters |
| Workflows (`#workflows`, `#w=<slug>`) | Each step: what it needs, the pick on the line, runners-up behind it. Tap one to see why | your models / steps with picks |
| Full table (`#table`, `=styles`, `=<evaluation>`, `=<trait>`) | All ranks and the average rank, all styles, or everything on one evaluation or trait. Sort by any heading, export. Pick evaluations (added after the prototype) keeps those and averages them | none / what it shows |
| About the data (`#about`) | What each number means | sections |

## States (add to the address)
`&state=loading` waiting rows · `&state=down` didn't load, with Try again · `&state=local` comparisons only in this
browser, and one deleted elsewhere · `&state=empty` nothing saved · any unknown address: page not found ·
`&theme=dark` or `light` forces a mode. Empty search, no models chosen, percentages that don't add up, a missing name
when saving, and both delete questions are reached by using the page.
Other messages (categories or the saved order didn't load, a comparison that keeps older model matching, a save that
only reached this browser) use the same strip as `&state=local`, with one sentence and one action.

## Where today's features went
| Today | New place |
|---|---|
| Home: master table, aggregate score, CSV | Full table, opens on the average rank |
| Home: feature cards and 21 evaluation cards | Side list and menu |
| Evaluation page: interval, time, first answer, release date, scoring label | "Open as a full table" under each ranking |
| Evaluation page: source link | Line under the ranking. The import notes are dropped, and About keeps the ones a reader needs |
| Pages of 25, 50, 100 | Show 25 more, Show all |
| "Link to this view" | The address keeps the filters by itself |
| Personality: chips, trait definitions, all indexes, Elo interval | Styles list, sentence under the title, Full table |
| Task suitability: four-step form | Compare: two choices, live result, name asked when saving |
| Implementor | Your pick |
| Provider filter while choosing models | The same search box finds companies |
| Saved: review in place, model details | Open the comparison, tap a model |
| Saved: category filter (several at once) | Categories list (one at a time) |
| Saved: move, category, backup, delete on every card | ⋯ menu |
| Saved: sync, import, collapse, order | Kept |
| Workflow overview table | Side list: every step with its pick |
| Workflow target columns | Tap a model: percentile, what's wanted, points, ranks and the rank needed |

## New, not in today's site
A page per model; each evaluation's own cost in its ranking; "Your pick is 9.2 behind and costs $4.17 a task instead of
$12.22"; "Ranked in 2 of 5" on saved comparisons; dark mode.

## Not changing
How ranks, matches and workflow picks are calculated; what a saved comparison stores, and that shared ones move to new data after each update; who can see it; the data files;
`llms.txt`. The match in the prototype was checked against `calculateSuitability` on 1,676 rows (2026-12-23).
