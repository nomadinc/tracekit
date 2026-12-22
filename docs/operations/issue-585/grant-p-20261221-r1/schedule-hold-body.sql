-- FIXED PROPOSED CONTROL TRANSACTION BODY; not executed. Trusted administrator
-- opens BEGIN, executes this body, fsyncs/checksums/readbacks returned3private
-- pre/postimages, then dispatches COMMIT once. Any error => ROLLBACK. Lost ACK
-- => UNKNOWN and read-only CAS reconciliation, never retry. No GUC is authority.
SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s';
SELECT id FROM public.commerce_sync_schedules
 WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND id IN ('25690c9f-e251-4716-b75f-3b8f789a7a48','5cd312a5-8905-4fbc-a748-b79030a21e58','e03a8074-049b-4cda-9388-c8b670d47bff') ORDER BY id FOR UPDATE;
CREATE TEMP TABLE issue585_schedule_before ON COMMIT DROP AS
 SELECT id,to_jsonb(s) pre FROM public.commerce_sync_schedules s
 WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND id IN ('25690c9f-e251-4716-b75f-3b8f789a7a48','5cd312a5-8905-4fbc-a748-b79030a21e58','e03a8074-049b-4cda-9388-c8b670d47bff');
DO $check$ DECLARE expected jsonb:='{"25690c9f-e251-4716-b75f-3b8f789a7a48":"ad21916f9f6f2d5b80c637b017178574de58d2cba2a9f9f01ab0c70f93b2272e","5cd312a5-8905-4fbc-a748-b79030a21e58":"a5ad09faa75e251e4088f205e015dc379f7b1b001198995bdbd058a066423218","e03a8074-049b-4cda-9388-c8b670d47bff":"e5380f3539a423aff7ef623c792ae6c34019efcae694b733ba210791363c5460"}'::jsonb; BEGIN
 IF (SELECT count(*) FROM issue585_schedule_before)<>3
 OR EXISTS(SELECT 1 FROM issue585_schedule_before WHERE encode(sha256(convert_to(pre::text,'UTF8')),'hex') IS DISTINCT FROM expected->>id::text)
 THEN RAISE EXCEPTION 'Exact schedule preimage drift'; END IF;
END $check$;
CREATE TEMP TABLE issue585_schedule_capture ON COMMIT DROP AS
 WITH changed AS (UPDATE public.commerce_sync_schedules s SET enabled=false FROM issue585_schedule_before b
 WHERE s.id=b.id AND to_jsonb(s)=b.pre RETURNING s.id,to_jsonb(s) post)
 SELECT b.id,b.pre,c.post FROM issue585_schedule_before b JOIN changed c USING(id);
DO $check$ BEGIN
 IF (SELECT count(*) FROM issue585_schedule_capture)<>3 OR EXISTS(SELECT 1 FROM issue585_schedule_capture WHERE post IS DISTINCT FROM jsonb_set(pre,'{enabled}','false'::jsonb))
 THEN RAISE EXCEPTION 'Hold count or side-effect drift'; END IF;
END $check$;
SELECT jsonb_agg(to_jsonb(c) ORDER BY id) FROM issue585_schedule_capture c;
