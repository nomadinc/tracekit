"""Test helper only. Fixed accepted LOCAL adapter; never installed in production."""
import os
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from private_operation import LocalSession
root=Path(sys.argv[1])
db=LocalSession('/private/tmp/tracekit-585/op01-native/socket','issue585_ops',root/'deadline.private-stderr')
db.sql("SET client_connection_check_interval='1s'; SET statement_timeout='2s'; BEGIN; SELECT pg_advisory_xact_lock(582585)")
(root/'held.json').write_text('{"held":true}')
db.sql('SELECT pg_sleep(20)')

