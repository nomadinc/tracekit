import { nmiCredential } from "../../../api/src/connectors/payments/nmi-adapter.ts";
/** Server-only keyed duplicate guard. Never used as merchant identity or returned to the browser.
 * Live host aliases share the provider's canonical endpoint. Key rotation needs an explicit rekey plan. */
export async function nmiKeyFingerprint(secret: string, environment: "live" | "sandbox", bytes: Uint8Array) {
  const c = nmiCredential(secret, environment);
  const endpoint = environment === "live" ? "https://secure.networkmerchants.com/api/query.php" : "https://sandbox.nmi.com/api/query.php";
  const key = await crypto.subtle.importKey("raw", new Uint8Array(bytes).buffer, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signed = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(JSON.stringify(["tracekit:nmi-access:v1", "nmi", environment, endpoint, c.securityKey])));
  return Array.from(new Uint8Array(signed), v => v.toString(16).padStart(2, "0")).join("");
}
