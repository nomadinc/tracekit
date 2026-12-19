import { financialCommitment, sealedSyntheticPolicy, type SyntheticFinancialAuthority } from '../../lib/mission-control/retained-financial-reconciliation';

/** Test server authority is a separate input, captured before any payload mutation. */
export function authorizeSyntheticTestBody(body:Record<string,any>):SyntheticFinancialAuthority {
  Object.assign(body.provenance,{authorityId:'test-authority-'+body.scope.connectionId,datasetId:'synthetic-test-dataset',
    provisioningRunUuid:'synthetic-test-provisioning',provisioningReceiptSha256:'c'.repeat(64)});
  return {schema:'synthetic_financial_authority_v1',authorityId:body.provenance.authorityId,datasetId:body.provenance.datasetId,
    datasetKind:'synthetic',state:'approved',scope:structuredClone(body.scope),policyId:sealedSyntheticPolicy,
    authorizedAt:body.authoredAt,notBefore:body.authoredAt,notAfter:body.policy.expiresAt,
    sourceInventorySha256:financialCommitment(body.inventory),configurationSha256:financialCommitment(body.configuration),
    provisioning:{runUuid:body.provenance.provisioningRunUuid,receiptSha256:body.provenance.provisioningReceiptSha256,
      nativeRowsSha256:body.provenance.sealedNativeRowsSha256,storageManifestSha256:body.provenance.sealedStorageManifestSha256},
    reviewReceiptSha256:'d'.repeat(64),verificationReceiptSha256:'e'.repeat(64),ownerAuthorizationSha256:'f'.repeat(64)};
}
