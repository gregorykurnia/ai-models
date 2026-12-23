// Moves the running site's clock ahead, so a check doesn't sit through the five minutes a page or a read is kept.
// The runner preloads it into the site (NODE_OPTIONS=--require); a check calls advance(), which leaves the hours alone
// everywhere else. Only the time of day moves: timers still run at their own pace.
const fs = require("node:fs");

const read = () => { try { return Number(fs.readFileSync(process.env.SITE_CLOCK, "utf8")) || 0; } catch { return 0; } };

/** Moves the site's clock ahead by so many seconds, on top of earlier moves, and waits until the site has it. */
async function advance(seconds) {
  if (!process.env.SITE_CLOCK) throw new Error("Start this through the runner: only its site has a clock that can be moved.");
  fs.writeFileSync(process.env.SITE_CLOCK, String(read() + seconds * 1000));
  await new Promise(resolve => setTimeout(resolve, 500));
}

function install() {
  let ahead = read();
  setInterval(() => { ahead = read(); }, 100).unref();
  const RealDate = Date, now = Date.now, tick = performance.now.bind(performance);
  RealDate.now = () => now() + ahead;
  performance.now = () => tick() + ahead;
  globalThis.Date = new Proxy(RealDate, {
    construct: (target, args, made) => Reflect.construct(target, args.length ? args : [RealDate.now()], made),
    apply: () => new RealDate(RealDate.now()).toString(),
  });
}

if (process.env.SITE_CLOCK && module.parent?.id === "internal/preload") install();
module.exports = { advance };
