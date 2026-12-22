"""Offline, single-literal specialization; accepted guarded SQL stays immutable."""
import datetime as dt
from pathlib import Path
from authorization import Denied,sha,utc
PREDECESSOR='d343ddda95c18acf3f80a125fe5c738da252cd040b3f3421033ab29cf7d008c0'
OLD="'2026-12-18T09:00:00Z'"
def cutoff(value):
 if not isinstance(value,str):raise Denied('EXACT_CUTOFF_REQUIRED')
 try:
  parsed=dt.datetime.fromisoformat(value.replace('Z','+00:00'))
  if not value.endswith('Z') or parsed.utcoffset()!=dt.timedelta(0):raise ValueError()
 except (ValueError,TypeError):raise Denied('EXACT_UTC_CUTOFF_REQUIRED') from None
 return value
def render(original,forward_from):
 cutoff(forward_from)
 if sha(original)!=PREDECESSOR or original.count(OLD.encode())!=1:raise Denied('GUARDED_PREDECESSOR_CHANGED')
 # Timestamp parser above excludes quotes/SQL. Only the fixed INSERT literal changes.
 return original.replace(OLD.encode(),("'"+forward_from+"'").encode())
def verify(context,now):
 a=context['authority'];forward=cutoff(a['forward_from']);package=Path(context['package'])
 if context['grant']['action']=='publish':
  # Cutoff is explicitly signed and prepared at most five minutes before the
  # immediately effective owner window. A historical rollback retains its cutoff.
  start=utc(a['window_start'])
  if not 0<=start-utc(forward)<=300 or not start<=now<utc(a['window_end']):raise Denied('STALE_OR_FUTURE_PUBLICATION_CUTOFF')
 original=(package/'kernel/guarded-apply.sql').read_bytes()
 actual=(package/'admin_release/guarded-apply.sql').read_bytes()
 if actual!=render(original,forward) or sha(actual)!=a.get('execution_sql_sha256'):raise Denied('EXECUTION_CUTOFF_OR_SQL_MISMATCH')
 return actual
