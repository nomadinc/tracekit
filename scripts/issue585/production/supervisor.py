"""Independent parent deadline; kills worker AND its psql descendants."""
import json
import multiprocessing
import os
import signal
import subprocess
import time

def cleanup_bounded(callback):
    if callback is None:return {'status':'BACKEND_RECONCILIATION_REQUIRED'}
    read_fd,write_fd=os.pipe()
    def run():
        os.close(read_fd);os.setsid()
        try:result=callback()
        except Exception:result={'status':'BACKEND_RECONCILIATION_REQUIRED'}
        os.write(write_fd,json.dumps(result).encode()[:4000]);os.close(write_fd)
    child=multiprocessing.get_context('fork').Process(target=run);child.start();os.close(write_fd);child.join(timeout=10)
    if child.is_alive():os.killpg(child.pid,signal.SIGKILL);child.join(timeout=2);os.close(read_fd);return {'status':'CLEANUP_DEADLINE_RECONCILE_REQUIRED'}
    raw=os.read(read_fd,4000);os.close(read_fd)
    return json.loads(raw) if raw else {'status':'BACKEND_RECONCILIATION_REQUIRED'}

def supervise(command,seconds,private_stdout,private_stderr,on_timeout=None,stop_requested=lambda:False):
    if not 0<seconds<=90:raise ValueError('invalid_supervisor_deadline')
    start=time.monotonic()
    process=subprocess.Popen(command,start_new_session=True,stdout=private_stdout,stderr=private_stderr,close_fds=True)
    try:
        while True:
            if stop_requested():raise subprocess.TimeoutExpired(command,seconds)
            remaining=start+seconds-time.monotonic()
            if remaining<=0:raise subprocess.TimeoutExpired(command,seconds)
            try:code=process.wait(timeout=min(.1,remaining));break
            except subprocess.TimeoutExpired:continue
        return {'status':'WORKER_EXITED' if code==0 else 'WORKER_FAILED_COMMIT_UNKNOWN_NO_RETRY','exit_code':code,'elapsed_seconds':round(time.monotonic()-start,3)}
    except subprocess.TimeoutExpired:
        os.killpg(process.pid,signal.SIGKILL);process.wait(timeout=5)
        cleanup=cleanup_bounded(on_timeout)
        return {'status':'DEADLINE_EXCEEDED_COMMIT_UNKNOWN_NO_RETRY','elapsed_seconds':round(time.monotonic()-start,3),'cleanup':cleanup}
