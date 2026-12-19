import Link from "next/link";
import { redirect } from "next/navigation";
import { resolveAuthenticatedPersistentIdentity } from "@/lib/identity/application-session";
import { SupabaseIdentityTenancyRepository } from "@/lib/identity/supabase-identity-repository";

export const dynamic = "force-dynamic";

const invitationSignIn = "/auth/invitation-sign-in";

export default async function PendingInvitationsPage() {
  const identity = await resolveAuthenticatedPersistentIdentity();
  if (!identity) redirect(invitationSignIn);

  const canReview = identity.emailVerified && identity.user.status === "active";
  const invitations = canReview
    ? await new SupabaseIdentityTenancyRepository().pendingInvitationsForVerifiedEmail(identity.user.primaryEmail)
    : [];

  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-2xl font-semibold">Pending customer invitations</h1>
      <p>Signed in as <strong>{identity.user.primaryEmail}</strong>.</p>
      <a className="underline" href="/auth/invitation-switch-account">Switch account</a>
      {!canReview ? (
        <p>Use an active account and verify the email address that received the invitation before reviewing it.</p>
      ) : invitations.length ? (
        <>
          <p>Review and explicitly accept an invitation to create your scoped customer access.</p>
          <ul>
            {invitations.map(invitation => (
              <li key={invitation.id}>
                <Link className="underline" href={`/invitations/${invitation.id}`}>Review customer invitation</Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>No pending, unexpired invitations match this email. Switch accounts if the invitation was sent to a different address. If you already accepted it, <Link className="underline" href="/">open TraceKit</Link>. If it expired, ask the workspace administrator for a new invitation.</p>
      )}
    </main>
  );
}
