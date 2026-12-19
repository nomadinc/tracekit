import { signOut } from "@workos-inc/authkit-nextjs";
import { signedOutReturnUrl } from "@/lib/identity/auth-return-url";

export async function GET(request: Request) {
  // Reuse the trusted-origin policy, then fix the continuation on that origin.
  const signedOutUrl = signedOutReturnUrl(request.url);
  const returnTo = new URL("/auth/invitation-sign-in", signedOutUrl).href;

  // AuthKit clears its session cookie and redirects through WorkOS logout
  // for the active provider session. Let the SDK's redirect propagate.
  await signOut({ returnTo });
  return new Response("Account switch could not be completed.", { status: 503, headers: { "Cache-Control": "no-store" } });
}
