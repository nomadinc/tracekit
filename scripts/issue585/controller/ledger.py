"""Issuer-only, single-writer/fenced durable decision custody. No database secrets."""
import contextlib,fcntl,hashlib,json,os,sqlite3,time,uuid
from pathlib import Path
class Denied(Exception):pass
def canonical(v):return json.dumps(v,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()
def sha(v):return hashlib.sha256(v).hexdigest()
class Ledger:
 def __init__(self,path,clock=time.time):
  self.path=Path(path);self.clock=clock
  if self.path.is_symlink() or self.path.parent.stat().st_mode&0o077:raise Denied('private_ledger_directory')
  self.lock=os.open(str(path)+'.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
  try:fcntl.flock(self.lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
  except OSError:os.close(self.lock);raise Denied('issuer_already_active')
  if self.path.exists() and self.path.stat().st_mode&0o077:raise Denied('private_ledger')
  old=os.umask(0o077)
  try:self.db=sqlite3.connect(path,timeout=2,isolation_level=None)
  finally:os.umask(old)
  self.db.execute('PRAGMA journal_mode=WAL');self.db.execute('PRAGMA synchronous=FULL');self.db.execute('PRAGMA foreign_keys=ON')
  self.db.executescript('CREATE TABLE IF NOT EXISTS operations(nonce TEXT PRIMARY KEY,binding TEXT NOT NULL,state TEXT NOT NULL,epoch TEXT NOT NULL,decision TEXT); CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY,nonce TEXT NOT NULL,event TEXT NOT NULL,body TEXT NOT NULL,previous TEXT NOT NULL,digest TEXT NOT NULL); CREATE TABLE IF NOT EXISTS control(id INTEGER PRIMARY KEY CHECK(id=1),stopped INTEGER NOT NULL); INSERT OR IGNORE INTO control VALUES(1,0);')
  self.epoch=uuid.uuid4().hex;self.verify()
  with self.tx():
   for nonce, in self.db.execute("SELECT nonce FROM operations WHERE state NOT IN('COMMITTED','ROLLED_BACK','RECONCILED','ABORTED','REVOKED','UNKNOWN')").fetchall():self._state(nonce,'UNKNOWN',{'reason':'issuer_restart_no_retry'})
   self._audit('*','ISSUER_START',{'epoch':self.epoch})
 def verify(self):
  prev='0'*64
  for n,nonce,event,body,previous,digest in self.db.execute('SELECT * FROM events ORDER BY seq'):
   if previous!=prev or digest!=sha(canonical([n,nonce,event,json.loads(body),previous])):raise Denied('audit_chain_invalid')
   prev=digest
 @contextlib.contextmanager
 def tx(self):
  self.db.execute('BEGIN IMMEDIATE')
  try:yield;self.db.execute('COMMIT');fd=os.open(self.path.parent,os.O_RDONLY);os.fsync(fd);os.close(fd)
  except BaseException:
   if self.db.in_transaction:self.db.execute('ROLLBACK')
   raise
 def _audit(self,nonce,event,body):
  last=self.db.execute('SELECT seq,digest FROM events ORDER BY seq DESC LIMIT 1').fetchone();n=(last[0]+1) if last else 1;prev=last[1] if last else '0'*64
  digest=sha(canonical([n,nonce,event,body,prev]));self.db.execute('INSERT INTO events VALUES(?,?,?,?,?,?)',(n,nonce,event,canonical(body).decode(),prev,digest));return digest
 def _state(self,nonce,state,body):
  self.db.execute('UPDATE operations SET state=? WHERE nonce=?',(state,nonce));return self._audit(nonce,state,body)
 def status(self,nonce):
  row=self.db.execute('SELECT binding,state,epoch,decision FROM operations WHERE nonce=?',(nonce,)).fetchone()
  if not row:raise Denied('unknown_nonce')
  return {'binding':json.loads(row[0]),'state':row[1],'epoch':row[2],'decision':json.loads(row[3]) if row[3] else None}
 def register(self,binding):
  nonce=binding['nonce']
  with self.tx():
   if self.db.execute('SELECT 1 FROM operations WHERE nonce=?',(nonce,)).fetchone():raise Denied('duplicate_no_retry')
   if self.db.execute('SELECT stopped FROM control').fetchone()[0]:raise Denied('STOP')
   self.db.execute('INSERT INTO operations VALUES(?,?,?,?,NULL)',(nonce,canonical(binding).decode(),'AUTHORIZED',self.epoch));self._audit(nonce,'AUTHORIZED',binding)
  return self.status(nonce)
 def revoke(self,nonce,reason='REVOKED'):
  with self.tx():
   s=self.status(nonce)
   if s['state'] in ('COMMIT_DECISION_DURABLE','COMMIT_DISPATCHED','COMMITTED','ROLLED_BACK','RECONCILED','UNKNOWN'):
    self._audit(nonce,'LATE_'+reason,{'disposition':'TOO_LATE_OR_UNKNOWN','state':s['state']});return {'disposition':'TOO_LATE_OR_UNKNOWN','state':s['state']}
   if s['state'] in ('ABORTED','REVOKED'):return {'disposition':'ALREADY_ABORTED','state':s['state']}
   self._state(nonce,'REVOKED',{'reason':reason});return {'disposition':'EFFECTIVE_BEFORE_DECISION','state':'REVOKED'}
 def stop(self):
  with self.tx():
   self.db.execute('UPDATE control SET stopped=1');self._audit('*','STOP',{'effective':True})
   late=[]
   for nonce,state in self.db.execute('SELECT nonce,state FROM operations').fetchall():
    if state=='AUTHORIZED':self._state(nonce,'REVOKED',{'reason':'STOP'})
    elif state in ('COMMIT_DECISION_DURABLE','COMMIT_DISPATCHED','UNKNOWN'):late.append(nonce)
  return {'disposition':'STOP_DURABLE','late_or_unknown':late}
 def decide(self,nonce,receipt,check):
  # check is trusted issuer code, never a request callback. All issuer ingress
  # (including STOP/revoke) is serialized through this one fenced ledger owner.
  with self.tx():
   s=self.status(nonce);b=s['binding']
   if s['state']!='AUTHORIZED' or s['epoch']!=self.epoch:raise Denied('decision_not_authorized')
   facts=check(b,receipt)
   if self.db.execute('SELECT stopped FROM control').fetchone()[0] or not facts['stop_clear'] or not facts['valid'] or self.clock()+1>=b['expires_at']:
    self._state(nonce,'ABORTED',{'reason':'gate_or_expiry'});decision=None
   else:
    decision={**b,'receipt_sha256':receipt,'epoch':self.epoch,'decision_id':uuid.uuid4().hex,'decision_time':self.clock(),'facts_sha256':sha(canonical(facts))}
    self.db.execute('UPDATE operations SET decision=? WHERE nonce=?',(canonical(decision).decode(),nonce));self._state(nonce,'COMMIT_DECISION_DURABLE',decision)
  if decision is None:raise Denied('predecision_gate_denied')
  # Never acknowledge a decision whose durable return crosses expiry. Retain
  # UNKNOWN, never issue a usable certificate or resend after restart.
  if self.clock()>=b['expires_at']:
   self.outcome(nonce,'UNKNOWN',{'reason':'decision_durability_crossed_expiry'});raise Denied('decision_expired_no_dispatch')
  return {'decision':decision,'decision_sha256':sha(canonical(decision))}
 def dispatch(self,nonce,decision_sha):
  with self.tx():
   s=self.status(nonce)
   if s['state']!='COMMIT_DECISION_DURABLE' or s['epoch']!=self.epoch or sha(canonical(s['decision']))!=decision_sha:raise Denied('dispatch_fence_denied')
   self._state(nonce,'COMMIT_DISPATCHED',{'decision_sha256':decision_sha})
  return {'state':'COMMIT_DISPATCHED','epoch':self.epoch,'decision_sha256':decision_sha}
 def outcome(self,nonce,state,evidence):
  if state not in ('COMMITTED','ROLLED_BACK','RECONCILED','UNKNOWN','ABORTED'):raise Denied('invalid_outcome')
  with self.tx():
   s=self.status(nonce)
   if state in ('COMMITTED','ROLLED_BACK') and s['state']!='COMMIT_DISPATCHED':raise Denied('outcome_fence')
   if state=='ABORTED' and s['state'] in ('COMMIT_DECISION_DURABLE','COMMIT_DISPATCHED','UNKNOWN'):raise Denied('cannot_retroactively_abort')
   if state=='RECONCILED' and s['binding'].get('action')!='reconcile':raise Denied('reconcile_action')
   if s['state'] in ('COMMITTED','ROLLED_BACK','RECONCILED'):raise Denied('terminal_no_retry')
   self._state(nonce,state,evidence)
  return {'state':state}
 def close(self):self.db.close();fcntl.flock(self.lock,fcntl.LOCK_UN);os.close(self.lock)
