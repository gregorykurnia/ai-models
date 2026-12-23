# Model Atlas: design brief

Status: FILLED (owner, 2026-12-23)

## What it is
Model Atlas is a website for browsing how AI models rank. It holds 703 models from 58 companies, ranked by 21
evaluations captured from Artificial Analysis. It also has the cost, time per task and time to first answer for many
models.

## Who it's for
Mainly one person who follows AI models closely and isn't an engineer. Other people can open it.
It should look good enough that they'd be glad to show it to someone.

## What people do here, most often first
1. **Browse the rankings.** Who is on top now? How far ahead are they? How does a model I know do across everything?
   This is the reason the site is opened. It's relaxed, curious reading, a bit like a good sports or music chart.
2. **Switch to another evaluation** and see its ranking. There are 21, so finding one must be easy.
3. **See one model across all 21 evaluations:** where it's strong, where it's weak, what it costs, how fast it is.
4. **Narrow down:** search by name (several names at once), choose companies, show only starred models, change the sort
   order, open a plain full table, export it.
5. **Occasionally:** read about models' personality and writing style, look at recommended models for work steps
   (workflows), compare models for a task, open saved comparisons, read how the data was collected. These stay easy to
   reach but quiet.

## What makes it hard
- 21 evaluations don't fit side by side. Don't solve it by shrinking the text or by relying on sideways scrolling to
  reach the main answer. Decide what deserves to be seen first and give the rest a clear place.
- One model comes in several effort settings (Max, Xhigh, High, Medium, Low) that rank separately. `short_name` and
  `setting` are how a person would say it. `full_name` is the long official name and is only needed in the detail.
- A rank is "lower is better", and models can tie. The score behind the Intelligence Index is "higher is better".
- The average rank covers nine of the evaluations (`in_average`). Lower is better.
- Some values are missing. Show a quiet dash, never a zero.
- It must still work with 703 models.

## Look and feel (the owner's taste)
In one line: modern, light and visually striking, with room to breathe. It looks like a good human designer made it for
this subject, never like a template or an AI default.

Wants:
- A modern look and modern fonts. Visually stunning: people notice the design. The effect comes from layout, type,
  space and finished details, not from more colour.
- Room to breathe. If a screen fills up, show fewer things; never shrink the spacing. (10–12px card padding and 54px
  rows felt crammed.)
- Light: white or a soft off-white background and dark, readable text. Neutrals plus one accent chosen for this app. A
  second colour only if it's needed. The accent is at full strength only on the main action, the current place and one
  or two highlights.
- One modern sans-serif family from Google Fonts, chosen for this app. A second family only for big headings or numbers,
  and only if it's modern too. At most 6–7 sizes on a screen, with confident headings. On a big number only the figure
  is bold; its unit is lighter and smaller. Tabular figures for numbers.
- Body text at least 16px on phones, nothing under 13px. Text contrast passes WCAG AA.
- One clear focus per screen. Flat: no boxes inside boxes. One consistent spacing scale.
- Clean, credible data: aligned numbers, few colours, and one plain sentence that says what the numbers mean.
- The phone is designed first, with controls within thumb reach. Laptop second, making real use of the width.
- One consistent set of line icons, only where they name a thing. Hairlines or soft shadows, never heavy ones.
- Words are plain, clear, short and a little warm.

Doesn't want:
- Old-fashioned looks or fonts. No classic serifs, script, typewriter, rounded bubbly or novelty fonts.
- Anything experimental, wacky, gimmicky, childish or colourful.
- Anything so generic it looks like an AI made it.
- Light-blue gradient backgrounds with frosted glass, or Plus Jakarta Sans. The owner has had enough of that look.

Signs of AI-made design, all to avoid:
- Purple-to-blue gradients, gradient text, glowing blobs, frosted glass on panels.
- Grids of identical cards with an icon in a coloured tile, a bold title and a grey line.
- A centred hero with a big headline, a grey subtitle and two buttons, then three feature cards.
- Emoji or sparkle icons, "Welcome back" greetings, a dashboard that opens on four stat tiles.
- Small uppercase labels above every heading.
- The same radius, border and shadow on everything; everything very rounded.
- Inter or the system font at default sizes.
- Filler: made-up statistics, slogans, badges and counters that say nothing.

What makes it look human-made instead: one deliberate idea carried through the screen, real content, a clear hierarchy,
sizes and spacing that vary on purpose, and finished details.

## Fixed
- The name **Model Atlas** and its logo (`logo.svg`). Keep the logo's shape. The accent colour is open, but it must sit
  well next to the logo.
- Every number and name comes from `data.json`. Never invent one.

## Open
Everything else: how people move around, what comes first, how a ranking is drawn, type, colour, density.
