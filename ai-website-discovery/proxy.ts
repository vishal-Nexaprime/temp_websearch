import { NextResponse, type NextRequest } from "next/server";

export function proxy(req: NextRequest) {
  if (req.nextUrl.pathname === "/api/tick") return NextResponse.next(); // has its own secret
  const password = process.env.APP_PASSWORD;
  if (!password && process.env.NODE_ENV !== "production") return NextResponse.next();
  if (password && req.headers.get("authorization") === `Basic ${btoa(`admin:${password}`)}`) return NextResponse.next();
  return new NextResponse("Login required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Discoverly"' },
  });
}