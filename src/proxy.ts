import { NextResponse, type NextRequest } from "next/server";
import { terminalBenchRedirect } from "./lib/leaderboard-redirects";
import { newAddress } from "./lib/old-addresses";

export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  try {
    decodeURI(pathname);
  } catch {
    // Handle undecodable slugs before Next.js tries the prerendered route.
    return NextResponse.rewrite(new URL("/404", request.url));
  }

  const next = newAddress(pathname, searchParams);
  if (!next) return NextResponse.next();
  // Only the old slug change survives a rollback. A config redirect runs too early to spot repeated searches.
  const permanent = pathname === `/leaderboards/${terminalBenchRedirect.from}` && searchParams.getAll("q").length <= 1
    && !["sort", "direction", "page", "size"].some(key => searchParams.has(key));
  return NextResponse.redirect(new URL(next, request.url), permanent ? 308 : 307);
}

// Next.js reads this without running it, so every address is written out. `/` and `/personality` are here only with a key of
// the site before the redesign: a plain visit skips the proxy.
export const config = {
  matcher: [
    "/workflows", "/workflows/:slug", "/personality/:key", "/leaderboards/:slug", "/models/:slug", "/table/:view", "/saved/:id", "/saved/:id/edit",
    "/suitability", "/suitability/:id",
    { source: "/", has: [{ type: "query", key: "mq" }] },
    { source: "/", has: [{ type: "query", key: "mp" }] },
    { source: "/", has: [{ type: "query", key: "mf" }] },
    { source: "/", has: [{ type: "query", key: "ms" }] },
    { source: "/", has: [{ type: "query", key: "md" }] },
    { source: "/", has: [{ type: "query", key: "mi" }] },
    { source: "/", has: [{ type: "query", key: "mz" }] },
    { source: "/", has: [{ type: "query", key: "mview" }] },
    { source: "/personality", has: [{ type: "query", key: "index" }] },
    { source: "/personality", has: [{ type: "query", key: "trait" }] },
    { source: "/personality", has: [{ type: "query", key: "s" }] },
    { source: "/personality", has: [{ type: "query", key: "d" }] },
    { source: "/personality", has: [{ type: "query", key: "p" }] },
    { source: "/personality", has: [{ type: "query", key: "f" }] },
    { source: "/personality", has: [{ type: "query", key: "i" }] },
    { source: "/personality", has: [{ type: "query", key: "z" }] },
  ],
};
