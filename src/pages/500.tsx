import Head from "next/head";
import { useSyncExternalStore } from "react";
import { DidNotLoad } from "@/atlas/did-not-load";
import { hanken } from "@/atlas/font";
import { IconSprite } from "@/atlas/icons";
import { sectionOf } from "@/lib/site-nav";

const never = () => () => {};

/**
 * The answer to a first visit whose page can't be built. Next.js takes it only from src/pages: without this file such a
 * visit gets the bare words "Internal Server Error". It's built once for every address, so the browser fills in the
 * section, and it reads no data, so it can't fail as well.
 */
export default function ServerError() {
  const section = useSyncExternalStore(never, () => sectionOf(location.pathname), () => null);
  return <>
    <Head>
      <title>{section ? `${section.label} – Model Atlas` : "Model Atlas"}</title>
      <link rel="icon" href="/icon.svg" />
      {/* As in the layout: the font, and --bg in atlas.css */}
      <style>{`:root{--font-hanken:${hanken.style.fontFamily}}`}</style>
      <meta key="light" name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff" />
      <meta key="dark" name="theme-color" media="(prefers-color-scheme: dark)" content="#14151b" />
    </Head>
    <IconSprite />
    <DidNotLoad section={section} retry={() => location.reload()} />
  </>;
}
