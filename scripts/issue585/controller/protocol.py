"""Bounded AF_UNIX messages. No SQL, paths, credentials, FDs or transactions API."""
import json,os,socket,struct,stat
from ledger import Denied,canonical,sha
MAX=16384
FIELDS={'submit':{'action','authorization_sha256'},'prepare':{'authorization_sha256','request_sha256'},'decide':{'nonce','receipt_sha256'},'dispatch':{'nonce','decision_sha256'},'outcome':{'nonce','state','evidence_sha256'},'status':{'nonce'},'revoke':{'nonce'},'stop':set()}
def validate(v,allowed):
 if not isinstance(v,dict) or set(v)!={'method','body','checksum'} or v['method'] not in allowed or not isinstance(v['body'],dict) or set(v['body'])!=FIELDS[v['method']]:raise Denied('fixed_api_only')
 if sha(canonical({'method':v['method'],'body':v['body']}))!=v['checksum']:raise Denied('request_checksum')
 if any(not isinstance(x,str) or len(x)>128 for x in v['body'].values()):raise Denied('scalar_only')
 for key,value in v['body'].items():
  if key.endswith('sha256') or key=='nonce':
   if len(value)!=64 or any(c not in '0123456789abcdef' for c in value):raise Denied('digest')
 if 'action' in v['body'] and v['body']['action'] not in ('publish','rollback','reconcile'):raise Denied('action')
 return v['method'],v['body']
def envelope(method,body):
 v={'method':method,'body':body};return {**v,'checksum':sha(canonical(v))}
def receive(s):
 data=b''
 while not data.endswith(b'\n'):
  b=s.recv(min(4096,MAX+1-len(data)))
  if not b or len(data)+len(b)>MAX:raise Denied('bounded_message')
  data+=b
 if data.count(b'\n')!=1:raise Denied('one_request')
 return json.loads(data)
def call(path,method,body,expected_uid=None):
 expected_uid=os.getuid() if expected_uid is None else expected_uid
 metadata=os.lstat(path)
 if not stat.S_ISSOCK(metadata.st_mode) or metadata.st_uid!=expected_uid:raise Denied('server_socket_identity')
 with socket.socket(socket.AF_UNIX) as s:
  s.settimeout(8);s.connect(str(path))
  if peer_uid(s)!=expected_uid:raise Denied('server_peer_identity')
  s.sendall(canonical(envelope(method,body))+b'\n');r=receive(s)
 if not r.get('ok'):raise Denied('remote_denied_or_unknown')
 return r['result']
def peer_uid(s):
 if hasattr(s,'getpeereid'):return s.getpeereid()[0]
 if hasattr(socket,'SO_PEERCRED'):return struct.unpack('3i',s.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))[1]
 import ctypes
 libc=ctypes.CDLL(None,use_errno=True);uid=ctypes.c_uint();gid=ctypes.c_uint()
 if libc.getpeereid(s.fileno(),ctypes.byref(uid),ctypes.byref(gid))!=0:raise Denied('peer_credentials_unavailable')
 return uid.value
def serve(path,handler,allowed,uid,ready=None,once=False):
 # Existing sockets are never adopted or silently unlinked.
 with socket.socket(socket.AF_UNIX) as server:
  server.bind(str(path));os.chmod(path,0o600);server.listen(4)
  if ready:ready.set()
  while True:
   client,_=server.accept()
   with client:
    client.settimeout(3)
    try:
     if peer_uid(client)!=uid:raise Denied('peer_uid')
     method,body=validate(receive(client),allowed);result=handler(method,body);reply={'ok':True,'result':result}
    except Exception:reply={'ok':False,'disposition':'DENIED_OR_UNKNOWN','retry':False}
    try:client.sendall(canonical(reply)+b'\n')
    except OSError:pass # State/decision remains durable; never resend COMMIT.
   if once:return reply

def serve_many(endpoints,ready=None):
 """One issuer event loop serializes controller and independently authorized
 control ingress. Each endpoint has a different socket ACL/peer/allowed methods.
 """
 import selectors
 selector=selectors.DefaultSelector();servers=[]
 try:
  for path,uid,methods,handler in endpoints:
   s=socket.socket(socket.AF_UNIX);s.bind(str(path));os.chmod(path,0o600);s.listen(4);servers.append(s);selector.register(s,selectors.EVENT_READ,(uid,methods,handler))
  if ready:ready.set()
  while True:
   for key,_ in selector.select():
    s,_=key.fileobj.accept();uid,allowed,handler=key.data
    with s:
     s.settimeout(3)
     try:
      if peer_uid(s)!=uid:raise Denied('peer_uid')
      method,body=validate(receive(s),allowed);reply={'ok':True,'result':handler(method,body)}
     except Exception:reply={'ok':False,'disposition':'DENIED_OR_UNKNOWN','retry':False}
     try:s.sendall(canonical(reply)+b'\n')
     except OSError:pass
 finally:
  for s in servers:s.close()
