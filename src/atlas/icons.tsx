/** Drawn once per page; each use points at it, so a star on every row costs a few bytes. */
const SHAPES = {
  down: <><path d="m5 7.8 5 5 5-5"/></>,
  up: <><path d="m5 12.2 5-5 5 5"/></>,
  back: <><path d="m12 5-5 5 5 5"/></>,
  find: <><circle cx="9" cy="9" r="5.6"/><path d="m13.2 13.2 3.8 3.8"/></>,
  star: <><path d="m10 2.9 2.2 4.5 4.9.7-3.55 3.45.85 4.9L10 14.15l-4.4 2.3.85-4.9L2.9 8.1l4.9-.7z"/></>,
  tune: <><path d="M3 6h7.8m4.4 0H17M3 14h1.8m4.4 0H17"/><circle cx="13" cy="6" r="2.2"/><circle cx="7" cy="14" r="2.2"/></>,
  menu: <><path d="M3 5.5h14M3 10h14M3 14.5h14"/></>,
  plus: <><path d="M10 4v12M4 10h12"/></>,
  dots: <><path d="M4.5 10h.01M10 10h.01M15.5 10h.01" strokeWidth="2.6"/></>,
  edit: <><path d="m4 16 .8-3.4 8.7-8.7a1.7 1.7 0 0 1 2.5 2.5l-8.7 8.7z"/></>,
  get: <><path d="M10 3.5v9m-3.6-3.4L10 12.7l3.6-3.6M4 16.5h12"/></>,
  bin: <><path d="M4 5.8h12M8 5.8V3.7h4v2.1M5.6 5.8l.7 10.5h7.4l.7-10.5"/></>,
  pick: <><path d="m3 5.6 1.5 1.5L7 4.4M3 13.6l1.5 1.5L7 12.4M10 6h7M10 14h7"/></>,
  tick: <><path d="m4.5 10.5 3.7 3.7 7.3-8"/></>,
};

export type IconName = keyof typeof SHAPES;

export function IconSprite() {
  return <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
    {Object.entries(SHAPES).map(([name, shape]) => <symbol key={name} id={`i-${name}`} viewBox="0 0 20 20">{shape}</symbol>)}
  </svg>;
}

export function Icon({ name }: { name: IconName }) {
  return <svg className="ic" aria-hidden="true"><use href={`#i-${name}`} /></svg>;
}
