-- REVIEW ONLY. Separate exact owner grant required; no COMMIT in this file.
-- First independently verify serving/protected Vercel webhook runtime=disabled (404),
-- canary disabled, production live-validation denied and Core maintenance write gate=true.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='10s';
-- The operator must privately retain these exact preimages before a future hold commit.
SELECT id,enabled,activation_state,lease_owner,lease_expires_at,
 encode(sha256(convert_to(to_jsonb(s)::text,'UTF8')),'hex') AS preimage_sha256
FROM public.commerce_sync_schedules s
WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26'
AND id IN('25690c9f-e251-4716-b75f-3b8f789a7a48','5cd312a5-8905-4fbc-a748-b79030a21e58','e03a8074-049b-4cda-9388-c8b670d47bff')
ORDER BY id FOR UPDATE;
-- Future checksum-bound hold transaction: exactly three CAS updates enabled=false,
-- preserve activation_state and cursor fields, RETURNING private pre/postimages.
-- Refuse missing IDs/changed full hashes, then drain existing runs/leases without
-- forcibly clearing them. Two zero-inflight observations at least one lease/cron
-- boundary apart; no claim from a single zero count. Hold manual operators too.
-- The accepted publish guard independently checks all three IDs disabled and
-- no queued/running source runs before it inserts the one route.
ROLLBACK;

-- Exact optional hold stage for a future reviewed execution wrapper. Still no COMMIT.
BEGIN;
SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s';
CREATE TEMP TABLE issue585_schedule_before ON COMMIT DROP AS
 SELECT id,to_jsonb(s) AS pre FROM public.commerce_sync_schedules s
 WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26'
 AND id IN('25690c9f-e251-4716-b75f-3b8f789a7a48','5cd312a5-8905-4fbc-a748-b79030a21e58','e03a8074-049b-4cda-9388-c8b670d47bff');
DO $hold_gate$ DECLARE expected jsonb; BEGIN
 IF current_setting('tracekit.issue585.hold_authorized',true) IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Separate exact hold authorization required'; END IF;
 expected:=current_setting('tracekit.issue585.schedule_preimage_hashes',true)::jsonb;
 IF expected IS NULL OR (SELECT count(*) FROM jsonb_object_keys(expected))<>3 OR (SELECT count(*) FROM issue585_schedule_before)<>3 THEN RAISE EXCEPTION 'Three fresh schedule guards required'; END IF;
 IF EXISTS(SELECT 1 FROM issue585_schedule_before b WHERE encode(sha256(convert_to(b.pre::text,'UTF8')),'hex') IS DISTINCT FROM expected->>b.id::text) THEN RAISE EXCEPTION 'Schedule CAS changed'; END IF;
END $hold_gate$;
CREATE TEMP TABLE issue585_schedule_capture ON COMMIT DROP AS
 WITH changed AS (
  UPDATE public.commerce_sync_schedules s SET enabled=false FROM issue585_schedule_before b
  WHERE s.id=b.id AND to_jsonb(s)=b.pre
  RETURNING s.id,to_jsonb(s) AS post
 ) SELECT b.id,b.pre,c.post FROM issue585_schedule_before b JOIN changed c USING(id);
DO $hold_count$ BEGIN
 IF (SELECT count(*) FROM issue585_schedule_capture)<>3 THEN RAISE EXCEPTION 'Hold count mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM issue585_schedule_capture WHERE post IS DISTINCT FROM jsonb_set(pre,'{enabled}','false'::jsonb)) THEN RAISE EXCEPTION 'Unexpected hold trigger side effect'; END IF;
END $hold_count$;
-- Future wrapper must privately fsync/checksum/read back all3captured pre/postimages
-- before a separately reviewed commit. Drain without clearing leases or forcing runs.
ROLLBACK;
