# SWE-Atlas-QnA capture

Captured on 2026-11-19 UTC. At **Performance → Score by Benchmark**, **Select all** changed the selector to **40 of 40 models**. The capture holds one score for each of those setups. The page redirects from `/agents/coding` to `/agents/coding-agents`, the URL recorded in the capture. AA lists the mixed-model Devin Fusion CLI setup behind the separate **Router models** toggle. [Artificial Analysis Coding Agent Index](https://artificialanalysis.ai/agents/coding-agents)

The capture reads the chart's `items[].components[]` entry with `key === "swe-atlas-qna"` and stores its `meanReward` fraction as `value` in the `SWE-Atlas-QnA-AA: Score` chart. Each score and setup name come from the same chart item. FrontierCode and Terminal-Bench have separate keys, `frontiercode-v2.0` and `terminal-bench-v4`. The composite score appears on the **Index** tab. The inventory converts the raw fraction to a percentage. [Capture JSON](../data/aa-captures/swe-atlas-qna-aa.json)

In the 18 Nov capture, hovering each matching bar on the **SWE-Atlas-QnA-AA** tab confirmed AA's whole-number score. Claude Code showed **66** for Opus 5.5 Max (Default Fallback), **64** for Sonnet 5.5 Max (Default Fallback), and **34** for Haiku 5.5 Max. The same check showed **36** for Codex with GPT-6.2 Astra Low, **46** for Codex with GPT-6.2 Sol Max, **60** for Antigravity CLI with Gemini 4 Hydrogen Xhigh, and **69** for Muse Code with Muse Wonder Full Max. [Artificial Analysis Coding Agent Index](https://artificialanalysis.ai/agents/coding-agents)

**25 Nov 2026:** **Select all** shows **65 of 65 models**. The 40 earlier setups keep their scores under the same AA setup IDs; AA now spells Opencode as OpenCode. AA added GPT-6 Luna (Max) in 12 more agents and GLM-5.3-Flash (Max) in 13 agents. Each model keeps one setup: GPT-6 Luna stays on Codex, and GLM-5.3-Flash maps through OpenCode like GLM-5.3. The importer skips the other 24 setups. AA also renamed GLM-5.3-Flash to GLM-5.3-Flash (Max) under the same model ID; the master keeps the GLM-5.3-Flash row.

**1 Dec 2026.** **Select all** shows **67 of 67 models**. The two new setups run GPT-6 Luna (Max) and GLM-5.3-Flash (Max) in ZCode. The 65 earlier scores are unchanged, and the same 41 setups map to the master. Step 5 Preview remains the only StepFun setup in the capture.

**10 Dec 2026.** **Select all** shows **42 of 42 models**. AA dropped the alternate-agent runs of GPT-6 Luna (Max) and GLM-5.3-Flash (Max), keeping one setup each: Codex for GPT-6 Luna and ZCode for GLM-5.3-Flash, so GLM-5.3-Flash now maps through ZCode (54.5699%) instead of OpenCode. AA added Muse Code with Muse Ember 1.1 (Max). All 42 setups map to master rows. The 41 setups also in the 1 Dec capture keep their scores.

**11 Dec 2026.** **Select all** shows **49 of 49 models**. All 42 previous setups keep their scores. Five new Codex runs map to GPT-6.3 Astra Low, Medium, High, Xhigh and Max. The source has no Persistent run for this benchmark. The two new GitHub Copilot runs use Microsoft MAI Code models that appear only in the Coding Agent Index. Their scores are in the capture and the table below. The 47 mapped setups determine the leaderboard ranks.

**19 Dec 2026.** AA lists 63 setups. The 49 previous scores are unchanged, with DeepSeek Harness renamed DSH. Of the 14 additions, 13 have a matching master row. Kimi K3.1 Pro (High) appears only on the agent chart, so it stays separate from the original Kimi K3.1 Pro. The 60 mapped setups determine ranks.

**22 Dec 2026.** **Select all** shows **75 of 75 models**. The 63 earlier setups keep their names and scores. All 12 additions map to master rows: five Claude Code runs each of Claude Opus 5.6 and Claude Sonnet 5.6, Claude Code with SubQ Savant 1.5, and Muse Code with Muse Glimmer 1.5 (Xhigh). The 72 mapped setups determine ranks.

**24 Dec 2026.** **Select all** still shows **75 of 75 models**. Mistral Vibe has new setup IDs and scores with Mistral 5 Flash (57.5269% to 62.9032%) and Mistral 5 Nano (48.3871% to 61.5591%), moved Gemini 4 Neon (High) from 59.4086% to 59.6774%, and relabelled Kimi Code CLI's Kimi K3.1 Pro as "(Max)" under the same setup ID. The other scores are unchanged, and the same 72 setups map to master rows.

**All 40 setups map to distinct master rows by model and effort.** The 19 Nov capture adds Neon Xhigh and retains the 39 earlier scores. Step 5 Preview, Qwen3.8 Max, and Beam 1.0 use the same names on AA and the master. AA reports Max effort for Kimi Code CLI's Kimi K3.1 Pro, whose master row uses the model name without an effort suffix. Max is the model's API default. [AA run settings](https://artificialanalysis.ai/agents/coding-agents/comparisons/deepseek-harness-vs-kimi-code-cli), [Moonshot model card](https://huggingface.co/moonshotai/Kimi-K3.1-Pro/blob/main/README.md)

| AA setup (agent and model) | SWE-Atlas-QnA pass rate | Master row |
| --- | ---: | --- |
| Claude Code - Claude Opus 5.6 (Max, Default Fallback) | 57.5269% | Claude Opus 5.6 (Adaptive Reasoning, Max Effort, Default Fallback) |
| Claude Code - Claude Opus 5.6 (Xhigh, Default Fallback) | 58.0645% | Claude Opus 5.6 (Adaptive Reasoning, Xhigh Effort, Default Fallback) |
| Claude Code - Claude Opus 5.6 (High, Default Fallback) | 57.7957% | Claude Opus 5.6 (Adaptive Reasoning, High Effort, Default Fallback) |
| Claude Code - Claude Opus 5.6 (Medium, Default Fallback) | 57.2581% | Claude Opus 5.6 (Adaptive Reasoning, Medium Effort, Default Fallback) |
| Claude Code - Claude Opus 5.6 (Low, Default Fallback) | 59.9462% | Claude Opus 5.6 (Adaptive Reasoning, Low Effort, Default Fallback) |
| Claude Code - Claude Sonnet 5.6 (Max, Default Fallback) | 54.3011% | Claude Sonnet 5.6 (Adaptive Reasoning, Max Effort, Default Fallback) |
| Claude Code - Claude Sonnet 5.6 (Xhigh, Default Fallback) | 55.6452% | Claude Sonnet 5.6 (Adaptive Reasoning, Xhigh Effort, Default Fallback) |
| Claude Code - Claude Sonnet 5.6 (High, Default Fallback) | 51.6129% | Claude Sonnet 5.6 (Adaptive Reasoning, High Effort, Default Fallback) |
| Claude Code - SubQ Savant 1.5 | 73.6559% | SubQ Savant 1.5 |
| Claude Code - Claude Sonnet 5.6 (Medium, Default Fallback) | 51.3441% | Claude Sonnet 5.6 (Adaptive Reasoning, Medium Effort, Default Fallback) |
| Claude Code - Claude Sonnet 5.6 (Low, Default Fallback) | 48.3871% | Claude Sonnet 5.6 (Adaptive Reasoning, Low Effort, Default Fallback) |
| Muse Code - Muse Glimmer 1.5 (Xhigh) | 54.3011% | Muse Glimmer 1.5 (Xhigh) |
| Antigravity CLI - Gemini 4 Neon (High) | 59.6774% | Gemini 4 Neon (High) |
| Antigravity CLI - Gemini 4 Hydrogen (High) | 54.5699% | Gemini 4 Hydrogen (High) |
| Antigravity CLI - Gemini Helium (Xhigh) | 51.0753% | Gemini Helium (Xhigh) |
| DSH - DeepSeek V4.1 Flash 1214 (Max) | 63.4409% | DeepSeek V4.1 Flash 1214 (Max) |
| Antigravity CLI - Gemini Helium (High) | 45.9677% | Gemini Helium (High) |
| Claude Code - Claude Opus 5.5 (Medium, Default Fallback) | 60.4839% | Claude Opus 5.5 (Adaptive Reasoning, Medium Effort, Default Fallback) |
| DSH - DeepSeek V4.1 Flash 1214 (High) | 59.4086% | DeepSeek V4.1 Flash 1214 (High) |
| Mistral Vibe - Mistral 5 Flash (Max) | 62.9032% | Mistral 5 Flash (Max) |
| Kimi Code CLI - Kimi K3.1 Pro (High) | 57.2581% | — |
| Claude Code - ERNIE 5.5 Flash Preview | 54.8387% | ERNIE 5.5 Flash Preview |
| Antigravity CLI - Gemini Helium (Medium) | 30.6452% | Gemini Helium (Medium) |
| Mistral Vibe - Mistral 5 Nano (Max) | 61.5591% | Mistral 5 Nano (Max) |
| Claude Code - Claude Sonnet 5.5 (Medium, Default Fallback) | 42.4731% | Claude Sonnet 5.5 (Adaptive Reasoning, Medium Effort, Default Fallback) |
| Antigravity CLI - Gemini Helium (Low) | 19.0860% | Gemini Helium (Low) |
| Antigravity CLI - Gemini 4 Neon (Xhigh) | 67.7419% | Gemini 4 Neon (Xhigh) |
| Claude Code - Claude Fable 5.2 (Xhigh, Default Fallback) | 62.0968% | Claude Fable 5.2 (Adaptive Reasoning, Xhigh Effort, Default Fallback) |
| Claude Code - Claude Fable 5.2 (High, Default Fallback) | 61.8280% | Claude Fable 5.2 (Adaptive Reasoning, High Effort, Default Fallback) |
| Claude Code - Claude Opus 5.5 (Max, Default Fallback) | 65.8602% | Claude Opus 5.5 (Adaptive Reasoning, Max Effort, Default Fallback) |
| Claude Code - Claude Sonnet 5.5 (Max, Default Fallback) | 64.2473% | Claude Sonnet 5.5 (Adaptive Reasoning, Max Effort, Default Fallback) |
| Claude Code - Claude Fable 5.2 (Max, Default Fallback) | 60.4839% | Claude Fable 5.2 (Adaptive Reasoning, Max Effort, Default Fallback) |
| Antigravity CLI - Gemini 4 Carbon (High) | 63.7097% | Gemini 4 Carbon (High) |
| Codex - GPT-6.3 Astra (Max) | 55.1075% | GPT-6.3 Astra (Max) |
| Muse Code - Muse Wonder Full (Max) | 68.8172% | Muse Wonder Full (Max) |
| Codex - GPT-6.3 Astra (Xhigh) | 52.4194% | GPT-6.3 Astra (Xhigh) |
| Codex - GPT-6.3 Astra (High) | 49.7312% | GPT-6.3 Astra (High) |
| GitHub Copilot - MAI Code 2.1 (Max) | 67.7419% | — |
| Codex - GPT-6.2 Astra (Max) | 55.1075% | GPT-6.2 Astra (Max) |
| Codex - GPT-6.2 Astra (Xhigh) | 53.7634% | GPT-6.2 Astra (Xhigh) |
| Codex - GPT-6 Astra (Max) | 59.1398% | GPT-6 Astra (Max) |
| Claude Code - Claude Fable 5.2 (Medium, Default Fallback) | 63.7097% | Claude Fable 5.2 (Adaptive Reasoning, Medium Effort, Default Fallback) |
| Claude Code - Claude Fable 5.1 (Max, Default Fallback) | 66.3978% | Claude Fable 5.1 (Adaptive Reasoning, Max Effort, Default Fallback) |
| Antigravity CLI - Gemini 4 Hydrogen (Xhigh) | 60.2151% | Gemini 4 Hydrogen (Xhigh) |
| Codex - GPT-6.2 Astra (High) | 54.5699% | GPT-6.2 Astra (High) |
| Codex - GPT-6.1 Sol (Max) | 59.9462% | GPT-6.1 Sol (Max) |
| Codex - GPT-6.3 Astra (Medium) | 46.7742% | GPT-6.3 Astra (Medium) |
| Codex - GPT-6.2 Sol (Xhigh) | 51.3441% | GPT-6.2 Sol (Xhigh) |
| Codex - GPT-6.2 Astra (Medium) | 53.7634% | GPT-6.2 Astra (Medium) |
| Codex - GPT-6.1 Terra (Max) | 54.0323% | GPT-6.1 Terra (Max) |
| Kimi Code CLI - Kimi K3.1 Pro (Max) | 56.7204% | Kimi K3.1 Pro |
| Codex - GPT-6.2 Sol (Max) | 46.2366% | GPT-6.2 Sol (Max) |
| Claude Code - Claude Fable 5.2 (Low, Default Fallback) | 59.9462% | Claude Fable 5.2 (Adaptive Reasoning, Low Effort, Default Fallback) |
| Codex - GPT-6.2 Sol (High) | 50.5376% | GPT-6.2 Sol (High) |
| Antigravity CLI - Gemini 4 Argon (High) | 55.1075% | Gemini 4 Argon (High) |
| Codex - GPT-6.2 Sol (Medium) | 50.2688% | GPT-6.2 Sol (Medium) |
| Muse Code - Muse Wonder (Max) | 61.5591% | Muse Wonder (Max) |
| Grok Build - Grok 4.7 (Xhigh) | 62.9032% | Grok 4.7 (Xhigh) |
| Mistral Vibe - Mistral Large 4 (High) | 58.8710% | Mistral Large 4 (High) |
| OpenCode - GLM-5.3 (Max) | 58.6022% | GLM-5.3 (Max) |
| ZCode - GLM-5.3-Flash (Max) | 54.5699% | GLM-5.3-Flash |
| Muse Code - Muse Ember (Max) | 54.8387% | Muse Ember (Max) |
| Muse Code - Muse Ember 1.1 (Max) | 61.2903% | Muse Ember 1.1 (Max) |
| GitHub Copilot - MAI Code 2 | 56.4516% | — |
| Codex - GPT-6.2 Sol (Low) | 42.4731% | GPT-6.2 Sol (Low) |
| DSH - DeepSeek V4.1 Flash 1017 (Max) | 61.5591% | DeepSeek V4.1 Flash 1017 (Max) |
| Muse Code - Muse Spark 1.3 (Max) | 58.6022% | Muse Spark 1.3 (Max) |
| Claude Code - Step 5 Preview | 58.6022% | Step 5 Preview |
| Codex - GPT-6.2 Astra (Low) | 36.2903% | GPT-6.2 Astra (Low) |
| Codex - GPT-6.3 Astra (Low) | 32.7957% | GPT-6.3 Astra (Low) |
| Claude Code - Qwen3.8 Max | 56.1828% | Qwen3.8 Max |
| Mistral Vibe - Mistral Large 4 (Medium) | 44.6237% | Mistral Large 4 (Medium) |
| Claude Code - Claude Haiku 5.5 (Max) | 33.8710% | Claude Haiku 5.5 (Adaptive Reasoning, Max Effort, Default Fallback) |
| Codex - GPT-6 Luna (Max) | 38.4409% | GPT-6 Luna (Max) |
| Mirror - Beam 1.0 | 37.6344% | Beam 1.0 |
