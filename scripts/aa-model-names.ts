export function canonicalModelName(name: string) {
  // Evaluation sources abbreviate fallback configurations that the master spells out.
  const fallback = name.match(/^(.*) \((Max|Xhigh|High|Medium|Low), Default Fallback\)$/);
  if (fallback) return `${fallback[1]} (Adaptive Reasoning, ${fallback[2]} Effort, Default Fallback)`;
  // Some AA pages omit Haiku's default fallback suffix.
  const haiku = name.match(/^(Claude Haiku 5\.5) \((Max|Xhigh|High|Medium|Low)\)$/);
  if (haiku) return `${haiku[1]} (Adaptive Reasoning, ${haiku[2]} Effort, Default Fallback)`;
  const opusFallback = name.match(/^(Claude Fable 5) \((Max|Xhigh|High|Medium|Low), Opus 4\.8 Fallback\)$/);
  if (opusFallback) return `${opusFallback[1]} (Adaptive Reasoning, ${opusFallback[2]} Effort, Opus 4.8 Fallback)`;
  // On 25 Nov 2026 AA added "(Max)" to GLM-5.3-Flash under the same model ID; the master keeps its row and key.
  if (name === "GLM-5.3-Flash (Max)") return "GLM-5.3-Flash";
  // On 22 Dec 2026 AA did the same to Kimi K3.1 Pro.
  if (name === "Kimi K3.1 Pro (Max)") return "Kimi K3.1 Pro";
  // Some chart labels can use lowercase effort names while AA model records use title case.
  if (/^(?:GPT-6(?:\.\d+)? |(?:DeepSeek V4\.1 Flash 1214|Mistral 5 (?:Flash|Nano)|Gemini Helium|Muse Glimmer 1\.5) \()/i.test(name)) {
    return name.replace(/ \((minimal|low|medium|high|xhigh|max|persistent)\)$/i,
      (_, effort: string) => ` (${effort[0].toUpperCase()}${effort.slice(1).toLowerCase()})`);
  }
  return name;
}
