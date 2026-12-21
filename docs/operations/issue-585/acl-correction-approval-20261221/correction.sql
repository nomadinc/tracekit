-- Supabase default ACL compatibility correction, scoped to accepted publication objects.
-- No default privileges, source ACLs, function bodies, routes or customer rows change.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='10s';
DO $check$
BEGIN
 IF current_user<>'postgres' OR session_user<>'postgres' THEN
  RAISE EXCEPTION 'Exact trusted postgres schema operator required' USING ERRCODE='42501';
 END IF;
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND c.relname IN(
      'tracekit_context_publication_routes','tracekit_historical_publication_approvals',
      'tracekit_published_orders','tracekit_published_journey_records',
      'tracekit_active_publication_routes','tracekit_current_published_orders',
      'tracekit_publication_people','tracekit_explorer_published_people',
      'tracekit_explorer_published_orders','tracekit_explorer_published_journeys',
      'tracekit_explorer_published_journey_events','tracekit_financial_published_orders',
      'tracekit_financial_publication_gaps') AND c.relowner='postgres'::regrole)<>13
 THEN RAISE EXCEPTION 'Exact accepted publication installation required'; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid)'::regprocedure
   AND NOT prosecdef AND proowner='postgres'::regrole
   AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='a3e00da13d5b58ededea326aebe9aa7ccc9eb5c4dee052ecf35023395ef6c43a')
 OR NOT EXISTS(SELECT 1 FROM pg_proc WHERE oid='public.tracekit_latch_publication_route()'::regprocedure
   AND NOT prosecdef AND proowner='postgres'::regrole
   AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='d930de3ca83848c9dbd85ab0e30365ba64152a0537e3112f77136de39ca69d8a')
 THEN RAISE EXCEPTION 'Frozen publication function identity mismatch'; END IF;
END $check$;
REVOKE ALL ON public.tracekit_context_publication_routes,
 public.tracekit_historical_publication_approvals,public.tracekit_published_orders,
 public.tracekit_published_journey_records,public.tracekit_active_publication_routes,
 public.tracekit_current_published_orders,public.tracekit_publication_people,
 public.tracekit_explorer_published_people,public.tracekit_explorer_published_orders,
 public.tracekit_explorer_published_journeys,public.tracekit_explorer_published_journey_events,
 public.tracekit_financial_published_orders,public.tracekit_financial_publication_gaps
 FROM service_role;
GRANT SELECT ON public.tracekit_context_publication_routes,public.tracekit_active_publication_routes,
 public.tracekit_current_published_orders,public.tracekit_publication_people,
 public.tracekit_explorer_published_people,public.tracekit_explorer_published_orders,
 public.tracekit_explorer_published_journeys,public.tracekit_explorer_published_journey_events,
 public.tracekit_financial_published_orders,public.tracekit_financial_publication_gaps
 TO service_role;
GRANT SELECT,INSERT,UPDATE ON public.tracekit_published_orders TO service_role;
GRANT SELECT ON public.tracekit_published_journey_records,
 public.tracekit_historical_publication_approvals TO service_role;
REVOKE ALL ON FUNCTION public.tracekit_latch_publication_route() FROM service_role;
REVOKE ALL ON FUNCTION public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid) FROM service_role;
GRANT EXECUTE ON FUNCTION public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid) TO service_role;
DO $verify$
BEGIN
 IF has_table_privilege('service_role','public.tracekit_context_publication_routes','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 OR has_table_privilege('service_role','public.tracekit_historical_publication_approvals','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 OR has_table_privilege('service_role','public.tracekit_published_journey_records','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 OR has_table_privilege('service_role','public.tracekit_published_orders','DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 OR has_function_privilege('service_role','public.tracekit_latch_publication_route()','EXECUTE')
 THEN RAISE EXCEPTION 'Inherited service authority prevents exact publication ACL boundary' USING ERRCODE='42501'; END IF;
END $verify$;
COMMIT;

