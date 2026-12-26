import "server-only";
import { NextResponse } from "next/server";

export function verifySameOrigin(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") return false;

  const origin = request.headers.get("origin");
  if (!origin) return true; // Non-browser clients (e.g. curl) omit Origin.

  try {
    const originUrl = new URL(origin);
    const configuredAppUrl = process.env.APP_URL?.trim();
    if (configuredAppUrl) {
      let expectedOrigin: string;
      try {
        expectedOrigin = new URL(configuredAppUrl).origin;
      } catch {
        console.warn("[auth/security] Invalid APP_URL configuration.");
        return false;
      }
      return originUrl.origin === expectedOrigin;
    }

    const hostHeader =
      request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (!hostHeader) return false;

    const expectedHost = hostHeader.split(",")[0].trim();
    return originUrl.host === expectedHost;
  } catch {
    return false;
  }
}

export function isJsonRequest(request: Request): boolean {
  const contentType = request.headers.get("content-type") ?? "";
  return contentType.toLowerCase().includes("application/json");
}

export function isSafeDocId(id: string): boolean {
  return (
    id.length > 0 &&
    id.length <= 254 &&
    !id.includes("/") &&
    id !== "." &&
    id !== ".."
  );
}

export function jsonNoStore(
  body: Record<string, unknown>,
  init: { status?: number } = {},
): NextResponse {
  return NextResponse.json(body, {
    status: init.status ?? 200,
    headers: { "Cache-Control": "no-store" },
  });
}
