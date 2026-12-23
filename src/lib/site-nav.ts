/** The site's sections, in the order of the menu. The header has all but the full table. */
export const SECTIONS = [
  { key: "rankings", label: "Rankings", href: "/" },
  { key: "compare", label: "Compare", href: "/compare" },
  { key: "workflows", label: "Workflows", href: "/workflows" },
  { key: "personality", label: "Personality", href: "/personality" },
  { key: "saved", label: "Saved", href: "/saved" },
  { key: "table", label: "Full table", href: "/table" },
  { key: "about", label: "About the data", href: "/about/data" },
] as const;

export type Section = (typeof SECTIONS)[number];
export type SectionKey = Section["key"];

const FIRST_PART: Record<string, SectionKey> = {
  "": "rankings", leaderboards: "rankings", models: "rankings", compare: "compare", workflows: "workflows",
  personality: "personality", saved: "saved", table: "table", about: "about",
};

/** The section an address belongs to, or null for one the site doesn't have. */
export function sectionOf(pathname: string | null): Section | null {
  if (pathname === null) return null;
  const [, part = "", , page] = pathname.split("/");
  // Editing a saved comparison happens on the Compare page.
  const key = part === "saved" && page === "edit" ? "compare" : Object.hasOwn(FIRST_PART, part) ? FIRST_PART[part] : null;
  return SECTIONS.find(section => section.key === key) ?? null;
}
