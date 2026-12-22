SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s';
SELECT singleton FROM public.tracekit_publication_onboarding_runtime WHERE singleton FOR UPDATE;
CREATE TEMP TABLE issue585_readiness_before ON COMMIT DROP AS SELECT to_jsonb(r) pre FROM public.tracekit_publication_onboarding_runtime r;
DO $$ BEGIN IF (SELECT count(*) FROM issue585_readiness_before)<>1 OR (SELECT pre FROM issue585_readiness_before) IS DISTINCT FROM '{"singleton":true,"revision":"ee97c6671d81413626fa38d1e22a539326d0f916","enabled":true,"allow_scheduler_controls":true}'::jsonb OR EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.tracekit_publication_onboarding_runtime'::regclass AND NOT tgisinternal) THEN RAISE EXCEPTION 'Readiness preimage/trigger drift'; END IF; END $$;
CREATE TEMP TABLE issue585_readiness_capture ON COMMIT DROP AS WITH changed AS (UPDATE public.tracekit_publication_onboarding_runtime r SET enabled=false FROM issue585_readiness_before b WHERE to_jsonb(r)=b.pre RETURNING to_jsonb(r) post) SELECT b.pre,c.post FROM issue585_readiness_before b CROSS JOIN changed c;
DO $$ BEGIN IF (SELECT count(*) FROM issue585_readiness_capture)<>1 OR EXISTS(SELECT 1 FROM issue585_readiness_capture WHERE post IS DISTINCT FROM jsonb_set(pre,'{enabled}','false'::jsonb)) THEN RAISE EXCEPTION 'Readiness hold side effect'; END IF; END $$;
SELECT jsonb_agg(to_jsonb(c)) FROM issue585_readiness_capture c;
