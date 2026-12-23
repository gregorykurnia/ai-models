// Opens the browser for every check script and test. Requests that leave this machine are blocked and reported.
//   const { browser, blocked } = await openBrowser();          // or openBrowser("webkit")
// `blocked` fills with the address of each blocked request. Inside the runner they also fail the run.
import { appendFileSync } from "node:fs";
import * as playwright from "playwright";
import localHost from "./local-host.cjs";

/** @param {"chromium"|"webkit"|"firefox"} engine @param {import("playwright").LaunchOptions} options */
export async function openBrowser(engine = "chromium", options = {}) {
  /** @type {string[]} */
  const blocked = [];
  const report = address => {
    const url = new URL(address);
    if (!/^(https?|wss?):$/.test(url.protocol) || localHost.isLocalHost(url.hostname)) return;
    blocked.push(address);
    console.error(`[browser] blocked ${address}`);
    if (process.env.SITE_GUARD_LOG) appendFileSync(process.env.SITE_GUARD_LOG, `refused ${process.pid} browser ${address}\n`);
  };
  // Anything not on this machine goes to a proxy that doesn't exist. Unlike Playwright's routing, this also stops
  // redirects and background requests, and leaves the browser's cache on, which the page weights need.
  const browser = await playwright[engine].launch({ ...options, proxy: { server: "http://127.0.0.1:9", bypass: "127.0.0.1,localhost,[::1]" } });
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async settings => {
    const context = await newContext(settings);
    context.on("request", request => report(request.url()));
    context.on("page", page => page.on("websocket", socket => report(socket.url())));
    return context;
  };
  return { browser, blocked };
}
