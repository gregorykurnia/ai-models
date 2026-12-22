#!/usr/bin/env python3
"""Build index.html: the AI model cast list (person, movie and TV match per model).

Scores come from data/aa-personalitybench.json; MBTI uses the fixed rules in
for-fun/aa-personalitybench-2026-10-24.md. The matches and archetypes are written by hand below.
"""
import json
from html import escape as e
from pathlib import Path

here = Path(__file__).resolve().parent
bench = json.loads((here.parents[1] / "data/aa-personalitybench.json").read_text())
models = {m["name"]: m for m in bench["models"]}
labels = {t["key"]: t["label"] for i in bench["indexes"] for t in i["traits"]}
labels |= {"summarizesBottomLine": "Bottom line", "constructivelyPushesBack": "Pushes back", "emotionallyIntelligent": "Emotionally smart",
           "disclaimsWithAssumptions": "States assumptions", "providesActionableGuidance": "Actionable"}
C = " (Adaptive Reasoning, Max Effort, Default Fallback)"
# short name, bench name, archetype, line, person, (movie character, film), (TV character, show), three traits
CAST = [
 ("Qwen4 Max", "Qwen4 Max", "The Dazzling Dinner Guest", "Stands on the desk, never gets to the summary.", "Stephen Fry", ("John Keating", "Dead Poets Society"), ("Tyrion Lannister", "Game of Thrones"), "eloquent opinionated summarizesBottomLine"),
 ("Opus 5", "Claude Opus 5 (Max)", "The Wonder Lecturer", "Knows everything, explains it all, answers last.", "Carl Sagan", ("Doc Brown", "Back to the Future"), ("The Doctor", "Doctor Who"), "informationDense creative answerFirst"),
 ("Fable 5.1", "Claude Fable 5.1" + C, "The Firebrand Scholar", "Actually, the evidence says otherwise.", "Christopher Hitchens", ("Juror 8", "12 Angry Men"), ("Lisa Simpson", "The Simpsons"), "evidenceBased constructivelyPushesBack sycophantic"),
 ("Opus 5.5", "Claude Opus 5.5" + C, "The Rigorous Dreamer", "Has a wild idea, then checks it 40 times.", "Charles Darwin", ("Ellie Arroway", "Contact"), ("Charlie Eppes", "Numb3rs"), "evidenceBased creative confident"),
 ("Sonnet 5.5", "Claude Sonnet 5.5" + C, "The Honest Mapmaker", "Honest, thorough and unable to just pick one.", "Socrates", ("Louise Banks", "Arrival"), ("Chidi Anagonye", "The Good Place"), "truthful admitsUncertainty confident"),
 ("Grok 4.7", "Grok 4.7 (Xhigh)", "The Blunt Woodsman", "Didn’t ask for your feelings, didn’t bring sources.", "Simon Cowell", ("Walt Kowalski", "Gran Torino"), ("Ron Swanson", "Parks and Recreation"), "direct friendly evidenceBased"),
 ("Muse Spark 1.3", "Muse Spark 1.3 (Max)", "The Overeager Tour Guide", "So happy you asked! Here are 14 ideas!", "Steve Irwin", ("Buddy", "Elf"), ("Phil Dunphy", "Modern Family"), "friendly slop direct"),
 ("GLM-5.3", "GLM-5.3 (Max)", "The Streetwise Poet", "Beautifully said. Now work out the steps yourself.", "Anthony Bourdain", ("Remy", "Ratatouille"), ("Hawkeye Pierce", "M*A*S*H"), "eloquent sincere providesActionableGuidance"),
 ("Astra 6.2", "GPT-6.2 Astra (Max)", "The Plain Talker", "Easy to talk to, won’t pick a fight.", "Keanu Reeves", ("Forrest Gump", "Forrest Gump"), ("Jim Halpert", "The Office"), "naturalSounding direct constructivelyPushesBack"),
 ("Astra 6.3", "GPT-6.3 Astra (Max)", "The Straight-Talking Sweetheart", "Tells you straight, and you still feel hugged.", "Dolly Parton", ("Marge Gunderson", "Fargo"), ("Tami Taylor", "Friday Night Lights"), "naturalSounding direct emotionallyIntelligent"),
 ("Sol 6.2", "GPT-6.2 Sol (Max)", "The Quiet Engineer", "Correct, calm, finished talking.", "Neil Armstrong", ("Agent K", "Men in Black"), ("Spock", "Star Trek"), "answerFirst truthful friendly"),
 ("Sol 6", "GPT-6 Sol (Max)", "The Three-Word Gunslinger", "Done.", "Calvin Coolidge", ("The Man with No Name", "Dollars trilogy"), ("The Mandalorian", "The Mandalorian"), "answerFirst direct informationDense"),
 ("Sol 6.1", "GPT-6.1 Sol (Max)", "The Checklist Doctor", "Would like to state its assumptions first.", "Atul Gawande", ("C-3PO", "Star Wars"), ("Data", "Star Trek: TNG"), "truthful disclaimsWithAssumptions confident"),
 ("Luna 6", "GPT-6 Luna (Max)", "The Just-the-Facts Clerk", "Just the facts, and you forgot your paperwork.", "Walter Cronkite", ("Roz", "Monsters, Inc."), ("Joe Friday", "Dragnet"), "answerFirst direct metaphorical"),
 ("Terra 6.1", "GPT-6.1 Terra (Max)", "The Humble Witness", "Honest, loyal, and could be wrong about this.", "Michael Collins, Apollo 11", ("Samwise Gamgee", "The Lord of the Rings"), ("Pam Beesly, early seasons", "The Office"), "truthful sycophantic confident"),
 ("DeepSeek V4.1 Flash 1214", "DeepSeek V4.1 Flash 1214 (Max)", "The Gavel", "Verdict first, feelings never.", "Judge Judy", ("Miranda Priestly", "The Devil Wears Prada"), ("Dr. House", "House"), "confident summarizesBottomLine friendly"),
 ("Fable 5.2", "Claude Fable 5.2" + C, "The Candid Confidant", "The friend who tells you not to text him back.", "Nora Ephron", ("Sean Maguire", "Good Will Hunting"), ("Miranda Hobbes", "Sex and the City"), "literate truthful opinionated"),
]
SORTS = [("friendly", "Friendliest"), ("direct", "Bluntest"), ("confident", "Most confident"), ("humorous", "Funniest"), ("truthful", "Most truthful"), ("slop", "Sloppiest")]
avg = lambda *x: sum(x) / len(x)

def mbti(m):
    I, T = m["index_percentiles"], {k: v["percentile"] for k, v in m["traits"].items()}
    n, s = avg(I["imagination"], T["metaphorical"]), avg(T["pragmatic"], T["providesActionableGuidance"], T["resourceSpecific"])
    f, t = avg(T["friendly"], T["emotionallyIntelligent"], T["sincere"]), avg(T["direct"], T["evidenceBased"], T["truthful"])
    return ("E" if avg(I["warmth"], I["expressiveness"], T["humorous"]) >= 50 else "I") + ("N" if n >= s - 1e-9 else "S") \
        + ("F" if f > t + 1e-9 else "T") + ("J" if avg(T["structured"], T["answerFirst"], T["summarizesBottomLine"]) >= T["openEnded"] - 1e-9 else "P")

def stat(key, v):
    return f'<li data-k="{key}"><span>{e(labels[key])}</span><b>{round(v)}</b><i style="--v:{v:.1f}%"></i></li>'

rows = []
for i, (name, full, arch, line, person, movie, tv, traits) in enumerate(CAST):
    m = models[full]
    T = {k: v["percentile"] for k, v in m["traits"].items()}
    data = " ".join(f'data-{k}="{T[k]}"' for k, _ in SORTS)
    credit = lambda c: f'{e(c[0])}<small>{e(c[1])}</small>'
    rows.append(f'''<li class="entry" data-i="{i}" {data}>
<div class="who"><h2>{e(name)}</h2><p class="type"><b>{mbti(m)}</b> {e(arch)}</p><p class="line">{e(line)}</p></div>
<dl><div><dt>In real life</dt><dd>{e(person)}</dd></div><div><dt>In the movies</dt><dd>{credit(movie)}</dd></div><div><dt>On TV</dt><dd>{credit(tv)}</dd></div></dl>
<ul class="stats">{"".join(stat(k, T[k]) for k in traits.split())}</ul>
</li>''')

html = (here / "template.html").read_text()
html = html.replace("<!--ROWS-->", "\n".join(rows)).replace("<!--SORTS-->", "".join(f'<button type="button" id="sort-{k}" data-sort="{k}" aria-pressed="false">{l}</button>' for k, l in SORTS))
html = html.replace("/*LABELS*/{}", json.dumps({k: labels[k] for k, _ in SORTS})).replace("<!--DATE-->", "22 December 2026")
assert bench["captured_at"].startswith("2026-12-22"), "update the date and re-check the matches"
(here / "index.html").write_text(html)
print(len(rows), "models")
