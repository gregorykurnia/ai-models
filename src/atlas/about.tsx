"use client";
import type { ReactNode } from "react";
import { Dock } from "./dock";
import { Page } from "./frame";
import { useScrollSpy } from "./scroll-spy";
import { Sheet, useSheet } from "./sheet";
import { Side } from "./side-list";

/** What the numbers mean, in sections with a list of links to them. */
export function AboutPage({ parts }: { parts: readonly { id: string; title: string; body: ReactNode }[] }) {
  const sheet = useSheet(), link = useScrollSpy(parts.map(({ id }) => id));
  const links = <ul>{parts.map(({ id, title }) => <li key={id}><a {...link(id)}>{title}</a></li>)}</ul>;
  return <Page dock={<>
    <Dock small="On this page" name="About the data" onPick={sheet.open} />
    <Sheet sheet={sheet} title="On this page"><div className="list">{links}</div></Sheet>
  </>}>
    <div className="stage">
      <section aria-labelledby="h">
        <div className="head in">
          <h1 id="h" tabIndex={-1}>About the data</h1>
          <p className="say">Where the numbers come from, and what each one means.</p>
        </div>
        <div className="prose in">{parts.map(({ id, title, body }) =>
          <section key={id} id={id} aria-labelledby={`title-${id}`}><h2 id={`title-${id}`} tabIndex={-1}>{title}</h2>{body}</section>)}</div>
      </section>
      <Side title="On this page">{links}</Side>
    </div>
  </Page>;
}
