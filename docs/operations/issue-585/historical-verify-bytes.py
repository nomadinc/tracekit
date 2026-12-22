#!/usr/bin/env python3
"""OFFLINE only. Verify locally downloaded PRIVATE Supabase Storage bytes; no network or secrets."""
import argparse,csv,hashlib,json,sys
from pathlib import Path

def main():
 p=argparse.ArgumentParser(description=__doc__)
 p.add_argument('--metadata-csv',required=True,type=Path)
 p.add_argument('--private-root',required=True,type=Path)
 a=p.parse_args();root=a.private_root.resolve();out=[];fail=[]
 with a.metadata_csv.open(newline='') as f:
  for n,row in enumerate(csv.DictReader(f),start=2):
   ref=row['storage_reference'];expected=row['payload_hash'].lower();bucket='commerce-evidence/'
   if not ref.startswith(bucket):fail.append((n,'invalid_bucket'));continue
   local=(root/ref[len(bucket):]).resolve()
   if not local.is_relative_to(root):fail.append((n,'unsafe_path'));continue
   try:data=local.read_bytes()
   except OSError:fail.append((n,'unavailable_private_bytes'));continue
   digest=hashlib.sha256(data).hexdigest();size=int(row['byte_size'])
   if digest!=expected:fail.append((n,'sha256_mismatch'));continue
   if len(data)!=size:fail.append((n,'byte_size_mismatch'));continue
   try:envelope=json.loads(data)
   except Exception:fail.append((n,'invalid_json'));continue
   if envelope.get('provider')!='next29' or envelope.get('resource')!='order' or str(envelope.get('sourceObjectId'))!=str(row['source_object_id']):fail.append((n,'provider_identity_mismatch'));continue
   out.append((str(row['source_object_id']),str(row['sync_run_id']),str(row['evidence_id']),digest,envelope.get('observedAt'),envelope.get('payload')))
 groups={}
 for source,run,eid,hashv,ts,payload in out:
  groups.setdefault(source,[]).append((run,eid,hashv,ts,payload))
 # Compare old/new provider content for repeated observations, without printing PII.
 changed=0
 for items in groups.values():
  if len(items)>1:
   variants={hashlib.sha256(json.dumps(x[4],sort_keys=True,separators=(',',':'),ensure_ascii=False).encode('utf-8')).hexdigest() for x in items}
   if len(variants)>1:changed+=1
 print(json.dumps({'verified_objects':len(out),'distinct_provider_order_ids':len(groups),'provider_payload_changed_across_same_order_count':changed,'failures_count':len(fail),'failure_categories':sorted(set(c for _,c in fail))},sort_keys=True))
 if fail:return 2
 return 0
if __name__=='__main__':sys.exit(main())
