import { createHash, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

/**
 * Rejects requests that did not come from this app's own page. The Host check stops DNS
 * rebinding (a website pointing its own name at 127.0.0.1); the Origin check stops
 * other sites from posting to us.
 */
export function createLocalOnlyGuard(port: number): RequestHandler {
  const suffix = port === 80 ? "" : `:${port}`;
  const hosts = new Set([`127.0.0.1${suffix}`, `localhost${suffix}`]);

  return (req, res, next) => {
    const { host, origin } = req.headers;
    const safeMethod = req.method === "GET" || req.method === "HEAD";
    // Browsers omit Origin on same-origin GETs but always send it on writes
    const originOk = origin === undefined ? safeMethod : hosts.has(origin.replace(/^http:\/\//, ""));
    if (!host || !hosts.has(host.toLowerCase()) || !originOk) {
      res.status(403).json({ code: "FORBIDDEN_ORIGIN", error: "Request blocked." });
      return;
    }
    next();
  };
}

/**
 * Loopback is reachable by every account on the machine, so file data also needs the
 * token that only the terminal which started the server has seen.
 */
export function createTokenGuard(token: string): RequestHandler {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const expected = digest(token);

  return (req, res, next) => {
    const given = req.headers["x-stratafs-token"];
    if (typeof given !== "string" || !timingSafeEqual(digest(given), expected)) {
      res.status(401).json({
        code: "TOKEN_INVALID",
        error: "Open the link printed in the terminal where StrataFS is running.",
      });
      return;
    }
    next();
  };
}
