type Read = (path:string)=>Promise<Record<string,unknown>[]>;
/** Existing owner-controlled runtime latch; unavailable or ambiguous stays inert. */
export async function next29ProductionWebhookReady(read:Read,enabled:string|undefined,revision:string|undefined) {
  if(enabled!=="true" || !revision || !/^[0-9a-f]{40}$/.test(revision))return false;
  try {
    const rows=await read(`tracekit_publication_onboarding_runtime?singleton=eq.true&revision=eq.${revision}&enabled=eq.true&select=singleton,revision,enabled,allow_scheduler_controls&limit=2`);
    return rows.length===1 && rows[0].singleton===true && rows[0].revision===revision && rows[0].enabled===true && rows[0].allow_scheduler_controls===true;
  } catch {return false;}
}
