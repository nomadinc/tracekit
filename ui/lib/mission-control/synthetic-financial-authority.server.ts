import 'server-only';
import { configuredSyntheticFinancialAuthority } from './retained-financial-reconciliation';

/** Existing server release configuration is the authority, not object-authored claims.
 * Empty by default. Entries require independent verification and exact owner approval.
 * No request parameter, cookie, client metadata or evidence payload supplies this data.
 */
export function syntheticFinancialAuthorityFromRelease() {
  return configuredSyntheticFinancialAuthority(process.env.TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY_JSON,
    process.env.TRACEKIT_SYNTHETIC_FINANCIAL_AUTHORITY_SHA256);
}
