'use client';
import {useRef,useState} from 'react';
import type {FinancialReaderState} from '@/lib/platform/order-financial-reader';
/** Platform administration only. No optimistic grants, implicit retries or role changes. */
export function OrderFinancialReaderControl({accountId,organizationId,membershipId}:{accountId:string;organizationId:string;membershipId:string}){
  const scope=JSON.stringify([accountId,organizationId,membershipId]);
  const [owner,setOwner]=useState({scope,generation:0});const changed=owner.scope!==scope;
  const generation=useRef(0);
  const [view,setView]=useState<{scope:string;state:FinancialReaderState;blocked:boolean}|null>(null);
  const [reason,setReason]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [uncertain,setUncertain]=useState<{scope:string;operationId:string;operation:'grant'|'revoke';expected:FinancialReaderState;reason:string}|null>(null);
  if(changed){generation.current++;setOwner({scope,generation:owner.generation+1});setBusy(false);setView(null);setUncertain(null);setMessage('');setReason('');}
  const visible=!changed&&view?.scope===scope?view:null,unknown=uncertain?.scope===scope?uncertain:null;
  async function send(operation:'inspect'|'grant'|'revoke'){
    if(busy||operation!=='inspect'&&(!visible||unknown||!reason.trim()))return;
    const stamp=generation.current,opId=operation==='inspect'?unknown?.operationId:crypto.randomUUID();
    setBusy(true);setMessage('');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
    try{
      const response=await fetch('/api/platform/admin',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({action:'order-financial-reader',operation,accountId,organizationId,membershipId,...(opId?{operationId:opId}:{}),...(operation==='inspect'?{}:{expectedCapabilityState:visible!.state,reason:reason.trim()})})});
      if(!response.ok)throw Error('Permission operation unavailable. Inspect before a new decision.');
      const body=await response.json();if(!body.ok)throw Error('Operation not acknowledged');
      if(generation.current!==stamp)return;
      if(operation==='inspect'){
        if(body.accountId!==accountId||body.organizationId!==organizationId||body.membershipId!==membershipId||body.capability!=='orders.view_financials'||!Array.isArray(body.state))throw Error('State mismatch');
        setView({scope,state:body.state,blocked:body.grantBlocked});
        const binding=body.operationReceipt?.request;
        const stateKey=(s:FinancialReaderState)=>JSON.stringify(s.map(x=>[x.id,x.effect,x.organizationId,x.resourceType,x.resourceId,x.managed]));
        if(unknown){if(body.operationReceipt?.operationId===unknown.operationId&&binding?.account===accountId&&binding?.organization===organizationId&&binding?.membership===membershipId&&binding?.operation===unknown.operation&&binding?.reason===unknown.reason&&Array.isArray(binding?.expectedState)&&stateKey(binding.expectedState)===stateKey(unknown.expected)){setUncertain(null);setMessage('Recorded audit outcome recovered. Current state shown; refresh the target session.');}
          else setMessage('UNKNOWN: no recorded receipt. Do not retry the mutation; request operator reconciliation.');}
        else setMessage('Current permission state verified. Explicit denials remain in force.');
      }else{
        if(body.operationId!==opId||typeof body.auditId!=='string'||!Array.isArray(body.currentState)||typeof body.changed!=='boolean'||body.affectedRows!==(body.changed?1:0))throw Error('Audit receipt missing');
        setView(null);setUncertain(null);setMessage(`Audit receipt ${body.auditId}. Inspect current state and refresh the target session; a receipt is not current access authority.`);
      }
    }catch(error){if(generation.current===stamp){setView(null);if(operation!=='inspect'&&opId)setUncertain({scope,operationId:opId,operation,expected:visible!.state,reason:reason.trim()});setMessage(operation==='inspect'?'Inspection unavailable. No mutation retried.':'UNKNOWN: mutation outcome requires independent audit/state readback. No automatic retry.');}}
    finally{clearTimeout(timer);if(generation.current===stamp)setBusy(false);}
  }
  return <section aria-label="Detailed financial read access" className="space-y-3 rounded-lg border border-white/10 p-3 text-xs">
    <h4>Detailed financial read access</h4><p>One organization-wide orders.view_financials grant. Existing financial denials and selected-context restrictions remain in force. No role change.</p>
    <button type="button" disabled={busy} onClick={()=>void send('inspect')}>{unknown?'Check recorded outcome':'Inspect current financial access'}</button>
    {visible&&<><p>{visible.blocked?'Explicit denial blocks enablement':visible.state.length?'Existing override state verified':'No financial-detail override'}</p><label>Approval reason<input aria-label="Financial permission approval reason" maxLength={300} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      <button type="button" disabled={busy||!!unknown||visible.blocked||!reason.trim()} onClick={()=>void send('grant')}>Grant detailed financial read</button>
      <button type="button" disabled={busy||!!unknown||!reason.trim()||!visible.state.some(s=>s.managed&&s.effect==='allow')} onClick={()=>void send('revoke')}>Revoke this workflow&apos;s grant</button></>}
    {!changed&&message&&<p role="status">{message}</p>}
    <p>Acceptance grants do not expire automatically. Revoke through this audited control and verify restoration after acceptance.</p>
  </section>;
}
