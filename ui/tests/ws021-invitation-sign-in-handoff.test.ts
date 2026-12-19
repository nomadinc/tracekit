import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createRequire } from "node:module";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { signedOutReturnUrl } from "../lib/identity/auth-return-url";

const requireModule = createRequire(import.meta.url);
function load(path: string, imports: Record<string, unknown>) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} as Record<string, (...args: any[]) => any> };
  new Function("require", "module", "exports", compiled)(
    (name: string) => name in imports ? imports[name] : requireModule(name), module, module.exports,
  );
  return module.exports;
}

test("invitation sign-in establishes a fresh AuthKit flow with a fixed return destination", async () => {
  const options: unknown[] = [];
  const route = load("../app/auth/invitation-sign-in/route.ts", {
    "@workos-inc/authkit-nextjs": { getSignInUrl: async (value: unknown) => {
      options.push(value);
      return "https://authkit.example.test/authorize";
    } },
    "next/server": { NextResponse: { redirect: (url: string, init: ResponseInit) =>
      new Response(null, { ...init, status: 307, headers: { ...init.headers, Location: url } }) } },
  });
  const response = await route.GET(new Request("https://ui.example.test/auth/invitation-sign-in?returnTo=https://other.example"));
  assert.deepEqual(options, [{ returnTo: "/invitations", maxAge: 0 }]);
  assert.equal(response.headers.get("location"), "https://authkit.example.test/authorize");
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("invitation page queries only the active verified session email and offers wrong-account recovery", async () => {
  const lookups: string[] = [];
  const targetEmail = "invited@example.test";
  const pending = [{ id: "fixture-invitation" }];
  let identity: null | { user: { primaryEmail: string; status: string }; emailVerified: boolean } = null;
  const view = load("../app/invitations/page.tsx", {
    "next/link": { default: "a" },
    "next/navigation": { redirect: (path: string) => { throw Error(path); } },
    "@/lib/identity/application-session": { resolveAuthenticatedPersistentIdentity: async () => identity },
    "@/lib/identity/supabase-identity-repository": { SupabaseIdentityTenancyRepository: class {
      async pendingInvitationsForVerifiedEmail(email: string) {
        lookups.push(email);
        return email === targetEmail ? pending : [];
      }
    } },
  });
  await assert.rejects(view.default(), /\/auth\/invitation-sign-in/);
  identity = { user: { primaryEmail: "different@example.test", status: "active" }, emailVerified: true };
  const wrong = renderToStaticMarkup(await view.default());
  assert.match(wrong, /different@example\.test/);
  assert.match(wrong, /href="\/auth\/invitation-switch-account">Switch account/);
  assert.doesNotMatch(wrong, /fixture-invitation|invited@example\.test/);
  identity = { user: { primaryEmail: targetEmail, status: "active" }, emailVerified: false };
  assert.match(renderToStaticMarkup(await view.default()), /verify the email address/);
  assert.deepEqual(lookups, ["different@example.test"]);
  identity.emailVerified = true;
  const switched = renderToStaticMarkup(await view.default());
  assert.match(switched, /\/invitations\/fixture-invitation/);
  assert.match(switched, /invited@example\.test/);
  assert.doesNotMatch(switched, /different@example\.test/);
  pending.length = 0;
  assert.match(renderToStaticMarkup(await view.default()), /If it expired/);
  assert.deepEqual(lookups, ["different@example.test", targetEmail, targetEmail]);
});

test("Switch account delegates to AuthKit logout and preserves its redirect", async () => {
  const providerRedirect = new Error("AuthKit provider logout redirect");
  const calls: unknown[] = [];
  const route = load("../app/auth/invitation-switch-account/route.ts", {
    "@workos-inc/authkit-nextjs": { signOut: async (options: unknown) => {
      calls.push(options);
      throw providerRedirect;
    } },
    "@/lib/identity/auth-return-url": { signedOutReturnUrl: (url: string) =>
      signedOutReturnUrl(url, { NODE_ENV: "production" }) },
  });
  await assert.rejects(route.GET(new Request(
    "https://app.trace-kit.io/auth/invitation-switch-account?returnTo=https://other.example",
  )), error => error === providerRedirect);
  assert.deepEqual(calls, [{ returnTo: "https://app.trace-kit.io/auth/invitation-sign-in" }]);
  await assert.rejects(route.GET(new Request("https://other.example/auth/invitation-switch-account")), /Untrusted/);
  assert.equal(calls.length, 1);
});
