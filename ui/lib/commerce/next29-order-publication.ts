import { commerceOrderPublicationBody } from '../../../api/src/context-publication.ts';

// Producer eligibility is narrower than the catalog. Existing canceled records
// can remain visible as orders; new incomplete/test sales get no publication.
export async function publishCompletedNext29Order(
  request:(path:string,init?:RequestInit)=>Promise<unknown>,
  input:{organizationId:string;connectionId:string;providerAccountId:string;canonicalOrderId:string;evidenceId:string;publicationEligible?:boolean},
) {
  if(input.publicationEligible!==true)return;
  await request('rpc/tracekit_publish_commerce_order',{method:'POST',body:commerceOrderPublicationBody(input)});
}
