-- Trusted adapter must verify exact private capture SHA before substituting its JSON.
-- issue585_restore(r jsonb) is populated from the sealed 3-record capture, not caller-selected rows.
LOCK TABLE public.commerce_sync_schedules IN ROW EXCLUSIVE MODE;
CREATE TEMP TABLE issue585_resumed ON COMMIT DROP AS
WITH changed AS (
 UPDATE public.commerce_sync_schedules s SET enabled=(r->'pre'->>'enabled')::boolean
 FROM issue585_restore
 WHERE s.id=(r->>'id')::uuid AND to_jsonb(s)=r->'post'
 RETURNING s.id,to_jsonb(s) post
)
SELECT r,c.post FROM issue585_restore JOIN changed c ON c.id=(r->>'id')::uuid;
DO $$ BEGIN
 IF (SELECT count(*) FROM issue585_restore)<>3 OR (SELECT count(*) FROM issue585_resumed)<>3
 OR EXISTS(SELECT 1 FROM issue585_resumed WHERE post IS DISTINCT FROM
 jsonb_set(jsonb_set(r->'post','{enabled}',r->'pre'->'enabled'),'{schedule_version}',to_jsonb((r->'post'->>'schedule_version')::bigint+1)))
 THEN RAISE EXCEPTION 'Exact schedule restore CAS/version mismatch'; END IF;
END $$;
SELECT jsonb_agg(jsonb_build_object('id',r->>'id','pre',r->'post','post',post) ORDER BY r->>'id') FROM issue585_resumed;
-- No COMMIT here. Private fsync/checksum/readback and exact signed owner authority required first.
