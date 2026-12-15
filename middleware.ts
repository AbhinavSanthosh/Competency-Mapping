import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PUBLIC_PREFIXES = ["/auth/", "/_next", "/backend"];
const PUBLIC_FILES = ["/favicon.ico"];

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;

  if (
    PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    PUBLIC_FILES.includes(pathname)
  ) {
    return NextResponse.next();
  }

  const hasSession =
    Boolean(req.cookies.get("cmp_session")?.value) ||
    Boolean(req.cookies.get("accessToken")?.value);

  if (hasSession) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = "/auth/login";
  url.search = "";
  if (pathname !== "/") {
    url.searchParams.set("next", `${pathname}${search}`);
  }
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\..*).*)"],
};
