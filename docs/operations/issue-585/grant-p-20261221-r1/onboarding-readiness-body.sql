-- Proposed fixed one-row control body; no execution or COMMIT here.
-- Only after compatible serving UI/Core, guarded publication and acceptance.
-- Seal returned private pre/postimage before one explicit administrator COMMIT.
SET LOCAL lock_timeout='2s'; SET LOCAL statement_timeout='10s';
LOCK TABLE public.tracekit_publication_onboarding_runtime IN SHARE ROW EXCLUSIVE MODE;
DO $guard$ BEGIN IF EXISTS(SELECT 1 FROM public.tracekit_publication_onboarding_runtime) THEN RAISE EXCEPTION 'Readiness preimage not empty'; END IF; END $guard$;
INSERT INTO public.tracekit_publication_onboarding_runtime(singleton,revision,enabled,allow_scheduler_controls)
VALUES(true,'ee97c6671d81413626fa38d1e22a539326d0f916',true,true) RETURNING to_jsonb(tracekit_publication_onboarding_runtime);
