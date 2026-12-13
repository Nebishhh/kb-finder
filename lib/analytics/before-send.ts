import type { BeforeSendEvent } from "@vercel/analytics";

// Every event passes through here before it leaves the browser. Only page
// views are sent, and every URL is reduced to one of three fixed paths, with
// no query string and no hash. Our own URLs never carry user input; this also
// covers URLs typed or pasted by hand.
export const OTHER_PATH = "/other";

export function reducePath(pathname: string): string {
  return pathname === "/" || pathname === "/gate" ? pathname : OTHER_PATH;
}

export function beforeSend(event: BeforeSendEvent): BeforeSendEvent | null {
  // Custom events are never sent, whatever calls them.
  if (event.type !== "pageview") return null;
  let url: URL;
  try {
    url = new URL(event.url);
  } catch {
    // A same-site relative URL keeps only its reduced path; anything else
    // that does not parse is dropped.
    if (!event.url.startsWith("/")) return null;
    return { type: "pageview", url: reducePath(event.url.split(/[?#]/)[0]) };
  }
  return { type: "pageview", url: `${url.origin}${reducePath(url.pathname)}` };
}
