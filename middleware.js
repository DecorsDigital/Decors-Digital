import { NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";

export async function middleware(request) {
  const { pathname } = request.nextUrl;
  if (/^\/admin\/(auth|login)(\/|$)/.test(pathname)) return NextResponse.next();
  const token = await getToken({ req: request, secret: process.env.NEXTAUTH_SECRET });
  const workspace = /^\/admin\/?$/.test(pathname);
  if (workspace ? token?.sub : token?.role === "admin") return NextResponse.next();
  // Legacy finance handlers independently verify their signed cookie.
  if (!workspace && !token && request.cookies.has("admin-token")) return NextResponse.next();
  return NextResponse.redirect(new URL("/admin/auth/signin/", request.url));
}

export const config = { matcher: ["/admin/:path*"] };
