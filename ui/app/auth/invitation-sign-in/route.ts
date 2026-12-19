import { getSignInUrl } from "@workos-inc/authkit-nextjs";
import { NextResponse } from "next/server";

// Use as the AuthKit initiate-login URI. Start a fresh application-owned
// authorization flow and carry the invitation destination in AuthKit state.
export async function GET() {
  try {
    const url = await getSignInUrl({ returnTo: "/invitations", maxAge: 0 });
    return NextResponse.redirect(url, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Authentication is temporarily unavailable." }, { status: 503 });
  }
}
