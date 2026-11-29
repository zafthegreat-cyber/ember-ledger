// Request tracing (tracker #95, Nov 29 2026): every request gets an id, a server failure answers
// with that id, and the log line names the id, the route and the kind of error. Request bodies,
// query strings and full error messages (database errors can repeat the data sent) are never logged.
import { randomUUID } from "crypto";
import type { NextFunction, Request, Response } from "express";

type TracedRequest = Request & { requestId?: string };

export function requestIdOf(req: Request): string {
  return (req as TracedRequest).requestId || "";
}

export function assignRequestId(req: Request, res: Response, next: NextFunction): void {
  const id = randomUUID();
  (req as TracedRequest).requestId = id;
  res.setHeader("X-Request-Id", id);
  const json = res.json.bind(res);
  res.json = ((body?: unknown) => json(
    res.statusCode >= 500 && body && typeof body === "object" && !Array.isArray(body) && !("requestId" in body)
      ? { ...(body as Record<string, unknown>), requestId: id }
      : body,
  )) as Response["json"];
  next();
}

/** The error's kind and code only: names and codes never carry the data that was sent. */
export function safeErrorSummary(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  const code = (error as Error & { code?: unknown }).code;
  return typeof code === "string" && /^[A-Za-z0-9_.-]{1,40}$/.test(code) ? `${error.name} (${code})` : error.name;
}

export function logRequestError(req: Request, error: unknown): void {
  const route = `${req.baseUrl || ""}${req.route?.path || ""}` || "unknown route";
  console.error(`[request ${requestIdOf(req) || "untracked"}] ${req.method} ${route} failed: ${safeErrorSummary(error)}`);
}
