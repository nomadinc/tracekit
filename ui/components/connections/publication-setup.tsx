"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

export function ConnectionPublicationSetup({connectionId}:{connectionId:string}) {
  const router=useRouter(), key=useRef<string|null>(null);
  const [choices,setChoices]=useState<{provider:string;accounts:Array<{id:string;provider_account_external_id:string}>;contexts:Array<{id:string;name:string}>;enabled:boolean}|null>(null);
  const [purpose,setPurpose]=useState("");
  const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const path=`/api/commerce/connections/${encodeURIComponent(connectionId)}/publication`;
  async function open() {
    setBusy(true);
    try { const response=await fetch(path); const result=await response.json(); if(!response.ok||!result.ok)throw Error();setChoices(result);setMessage(""); }
    catch {setMessage("Workspace setup is unavailable.");} finally {setBusy(false);}
  }
  async function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();if(busy)return;setBusy(true);
    const data=new FormData(event.currentTarget);key.current ||= crypto.randomUUID();
    try {
      const response=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json","Idempotency-Key":key.current},body:JSON.stringify({businessContextId:data.get("context"),providerAccountId:data.get("store"),importFrom:data.get("from"),financialPurpose:data.get("purpose")})});
      const result=await response.json();if(!response.ok||!result.ok)throw Error(result.message||"Workspace setup did not complete.");
      setMessage((result.publication.purpose==="fulfillment"?"Workspace linked for fulfillment; excluded from revenue.":result.publication.state==="scheduler_held"?"Workspace linked. Automatic sync remains paused by an existing control.":"Workspace linked. Approved eligible orders will synchronize automatically.")+(result.publication.historical_publication_requires_approval?" The existing publication cutoff is preserved. Earlier imported records require separate historical approval.":""));
      key.current=null;router.refresh();
    } catch(error) {setMessage(error instanceof Error?error.message:"Workspace setup did not complete.");} finally {setBusy(false);}
  }
  return <div><button type="button" onClick={open} disabled={busy} className="text-xs text-blue-300">Set up workspace</button>
    {choices?<form onSubmit={submit} className="mt-3 space-y-2 text-xs">
      <label className="block">Workspace<select required name="context" className="input"><option value="">Choose workspace</option>{choices.contexts.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      <label className="block">Store<select required name="store" className="input"><option value="">Choose store</option>{choices.accounts.map(a=><option key={a.id} value={a.id}>{a.provider_account_external_id}</option>)}</select></label>
      <label className="block">Financial source<select required name="purpose" value={purpose} onChange={e=>setPurpose(e.target.value)} className="input"><option value="">Choose the verified account role</option><option value="sales">Originating sales source</option><option value="fulfillment">Fulfillment mirror of an existing sales source</option></select></label>
      {(choices.provider==="shopify"&&purpose==="sales")||(choices.provider==="next29"&&purpose==="fulfillment")?<p role="alert">This configuration has no supported guarded publication path. Shopify-originating sales are not enabled; they will not be relabeled as fulfillment.</p>:null}
      <label className="block">Import orders from<input required name="from" type="date" min="2000-01-01" max={new Date().toISOString().slice(0,10)} defaultValue={new Date(Date.now()-30*86400000).toISOString().slice(0,10)} className="input"/></label>
      <p>Existing workspace assignments, cutoffs and paused synchronization are preserved.</p>
      <button disabled={busy||!choices.enabled||(choices.provider==="shopify"&&purpose==="sales")||(choices.provider==="next29"&&purpose==="fulfillment")} className="rounded border px-3 py-2">Verify source role and link workspace</button>
      {!choices.enabled?<p>Workspace onboarding is awaiting release approval.</p>:null}
    </form>:null}{message?<p role="status" className="mt-2 text-xs">{message}</p>:null}</div>;
}
