import { NextRequest, NextResponse } from "next/server";
import { deleteSession } from "@/lib/sessions";
import { isHttpsRequest } from "@/lib/cookieSecurity";

export async function POST(req: NextRequest) {
  const token = req.cookies.get("arunika_session")?.value;
  if (token) deleteSession(token);

  const res = NextResponse.json({ ok: true });
  res.cookies.set("arunika_session", "", {
    httpOnly: true,
    secure: isHttpsRequest(req.headers, req.nextUrl),
    path: "/",
    maxAge: 0,
  });
  return res;
}
