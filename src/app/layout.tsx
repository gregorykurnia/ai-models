import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk } from "next/font/google";
import { FrameFacts } from "@/atlas/frame";
import { IconSprite } from "@/atlas/icons";
import { Toast } from "@/atlas/toast";
import { HEAD_SCRIPT } from "@/lib/filters";
import { getSiteFacts } from "@/lib/site-facts";
import "./atlas.css";

const hanken = Hanken_Grotesk({ variable: "--font-hanken", subsets: ["latin"], display: "swap" });

export const revalidate = 300;

export async function generateMetadata(): Promise<Metadata> {
  const facts = await getSiteFacts();
  return {
    title: { default: "Model Atlas", template: "%s – Model Atlas" },
    description: `Browse how AI models rank across ${facts ? facts.evaluations : "many"} evaluations.`,
    icons: { icon: "/icon.svg" },
    // Point AI assistants at the plain-text copy of the data (see /llms.txt).
    alternates: { types: { "text/markdown": "/llms-full.txt" } },
  };
}

// The browser's own bar takes the page's colour, --bg in atlas.css.
export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#14151b" }],
};

export default async function Layout({ children }: { children: React.ReactNode }) {
  // The script marks <html>, which React would otherwise report as a difference.
  return <html lang="en" className={hanken.variable} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} /></head><body>
    <IconSprite />
    <FrameFacts value={await getSiteFacts()}>{children}</FrameFacts>
    <Toast />
  </body></html>;
}
