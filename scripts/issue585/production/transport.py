"""Exact direct libpq transport. Constructed only AFTER offline signed authorization."""
import configparser
import os
import queue
import subprocess
import threading
from pathlib import Path
from authorization import HOST,Denied,private_file,sha
from lock_broker import validate_observation

class ProductionSession:
    def __init__(self,context,kernel,private_log,private_reader=private_file):
        b=context['binding'];service=configparser.ConfigParser(interpolation=None)
        service.read_string(private_reader(b['service_file']).decode())
        if service.sections()!=[b['service_name']]:raise Denied('single_exact_service_required')
        c=dict(service[b['service_name']])
        required={'host':HOST,'port':'5432','dbname':'postgres','user':b['database_role'],'sslmode':'verify-full','sslrootcert':b['ca_file'],'passfile':b['passfile'],'connect_timeout':'5'}
        if c!=required:raise Denied('libpq_service_policy_mismatch')
        if sha(private_reader(b['ca_file']))!=b['ca_sha256']:raise Denied('ca_pin_mismatch')
        private_reader(b['passfile'])  # custody check only; libpq consumes existing credentials
        self.error_path=Path(private_log)
        self.err=os.fdopen(os.open(private_log,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600),'wb')
        env={'PATH':'/usr/bin:/bin:/usr/local/bin','LANG':'C.UTF-8','PGSERVICEFILE':b['service_file'],'PGPASSFILE':b['passfile']}
        self.p=subprocess.Popen([b['psql'],'-XqAt','--no-password','-v','ON_ERROR_STOP=1','-v','VERBOSITY=sqlstate','service='+b['service_name']],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=self.err,text=True,bufsize=1,env=env)
        self.lines=queue.Queue()
        def read():
            for line in self.p.stdout:self.lines.put(line.rstrip('\n'))
            self.lines.put(None)
        threading.Thread(target=read,daemon=True).start()
        self._kernel=kernel
        self.sql("SET standard_conforming_strings=on; SET search_path=pg_catalog,public; SET row_security=on; SET statement_timeout='10s'; SET lock_timeout='2s'; SET idle_in_transaction_session_timeout='15s'; SET client_connection_check_interval='1s'")
        self.sql('SET application_name='+kernel.literal('issue585-'+context['grant']['nonce']))
    def sql(self,sql):return self._kernel.LocalSession.sql(self,sql)
    def value(self,sql):return self._kernel.LocalSession.value(self,sql)
    def close(self):return self._kernel.LocalSession.close(self)

def validate_preflight(observation,context):
    b=context['binding']
    if observation['database']!='postgres' or observation['current_user']!=b['database_role'] or observation['session_user']!=b['database_role']:raise Denied('database_identity_mismatch')
    if not all(observation[k] is True for k in ['origin','row_security','tls','scope_matches','table_lock_permissions','lock_permissions','publication_permissions']):raise Denied('production_catalog_or_transport_gate_failed')
    if any(observation[k] for k in ['privileged_roles','owned_source_tables','rls_missing']):raise Denied('privileged_or_rls_bypass_forbidden')
    if observation.get('can_set_replication_role',True):raise Denied('replication_parameter_grant_forbidden')
    if observation['catalog_fingerprint']!=b.get('catalog_fingerprint') or observation['server_version_num']!=b.get('server_version_num'):raise Denied('production_catalog_fingerprint_mismatch')
    validate_observation(observation.get('lock_broker',{}),context)
    return {'pid':observation['backend_pid'],'backend_start':observation['backend_start'],'role':b['database_role'],'application_name':'issue585-'+context['grant']['nonce']}
