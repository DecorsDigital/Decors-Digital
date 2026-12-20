import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";

function signIn(request) {
  // Use the canonical public origin, not Hostinger's internal proxy address.
  const configured = process.env.NEXTAUTH_URL;
  let origin = request.nextUrl.origin;
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.protocol === "http:") origin = url.origin;
    } catch {
      // A malformed setting must not prevent signed-out users reaching sign-in.
    }
  }
  const response = NextResponse.redirect(new URL("/admin/auth/signin/", origin));
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}

export async function proxy(request) {
  const { pathname } = request.nextUrl;
  if (/^\/admin\/(auth|login)(\/|$)/.test(pathname)) return NextResponse.next();

  let token;
  try {
    token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
  } catch (error) {
    // Fail closed if session decoding or the auth runtime fails.
    console.error("Admin page session check failed", error instanceof Error ? error.name : "UnknownError");
    return signIn(request);
  }
  const workspace = /^\/admin\/?$/.test(pathname);
  if (workspace ? token?.sub : token?.role === "admin") return NextResponse.next();
  // Legacy finance handlers independently verify their signed cookie.
  if (!workspace && !token && request.cookies.has("admin-token")) return NextResponse.next();
  return signIn(request);
}

export const config = { matcher: ["/admin/:path*"] };
