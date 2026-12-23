export function modelName(full: string) {
  const text = full.trim();
  const match = /^(.+)\(([^()]*)\)$/.exec(text);
  const name = match ? match[1].trim() : text;
  const bracket = match?.[2].trim() ?? "";
  const parts = bracket.split(",").map(part => part.trim())
    .filter(part => part && !/^(adaptive reasoning|default fallback)$/i.test(part));
  const setting = parts
    .filter(part => !(/^reasoning$/i.test(part) && parts.some(p => /\beffort$/i.test(p))))
    .map(part => part.replace(/\s+effort$/i, "").replace(/ fallback$/i, " fallback")
      .replace(/^[a-z]/, letter => letter.toUpperCase()))
    .join(", ");
  return { name, setting, bracket };
}

export function modelSlug(label: string) {
  return label.toLowerCase().replace(/\+/g, " plus ").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
}

type SearchModel = { name: string; setting: string; full: string };

export function modelSearch(models: readonly SearchModel[], query: string) {
  const text = query.trim().toLowerCase();
  if (text && models.some(m => m.full.trim().toLowerCase() === text)) {
    return (m: SearchModel) => m.full.trim().toLowerCase() === text;
  }
  const terms = text.split(",").map(t => t.trim()).filter(Boolean).map(t => t.split(/\s+/));
  return (m: SearchModel) => {
    const haystack = [m.name, m.setting, m.full].join(" ").toLowerCase();
    return !terms.length || terms.some(words => words.every(word => haystack.includes(word)));
  };
}
