-- Separately reviewed rollback stage, invoked only after private checksum validation.
DO $restore$
DECLARE x jsonb; actual jsonb; n integer;
BEGIN
 IF (SELECT count(*) FROM issue585_restore)<>475 THEN RAISE EXCEPTION 'Rollback capture incomplete'; END IF;
 IF EXISTS(SELECT 1 FROM public.tracekit_published_orders p WHERE p.organization_id='8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND p.connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND p.provider_account_id='e7c2b1e5-8465-4341-8f8c-89bc05cca367' AND NOT EXISTS(SELECT 1 FROM issue585_restore x WHERE x.r->>'kind'='publications' AND (x.r->>'key')::bigint=p.order_id)) THEN RAISE EXCEPTION 'Uncaptured publication present; extend reviewed rollback scope'; END IF;
 -- ALL postimages are checked before the first rollback write.
 FOR x IN SELECT r FROM issue585_restore LOOP
  actual:=NULL;
  CASE x->>'kind'
   WHEN 'orders' THEN SELECT to_jsonb(o) INTO actual FROM public.platform_orders o WHERE o.id=(x->>'key')::bigint;
   WHEN 'approvals' THEN SELECT to_jsonb(a) INTO actual FROM public.tracekit_historical_publication_approvals a WHERE a.order_id=(x->>'key')::bigint;
   WHEN 'publications' THEN SELECT to_jsonb(p) INTO actual FROM public.tracekit_published_orders p WHERE p.order_id=(x->>'key')::bigint;
   WHEN 'route' THEN SELECT to_jsonb(r) INTO actual FROM public.tracekit_context_publication_routes r WHERE r.organization_id=((x->>'post_text')::jsonb->>'organization_id')::uuid AND r.connection_id=((x->>'post_text')::jsonb->>'connection_id')::uuid AND r.provider_account_id=((x->>'post_text')::jsonb->>'provider_account_id')::uuid;
   ELSE RAISE EXCEPTION 'Unknown rollback relation';
  END CASE;
  IF actual IS DISTINCT FROM (x->>'post_text')::jsonb THEN RAISE EXCEPTION 'Rollback postimage CAS failed'; END IF;
 END LOOP;
 UPDATE public.tracekit_context_publication_routes route_row SET enabled=false FROM issue585_restore x WHERE x.r->>'kind'='route' AND route_row.organization_id=((x.r->>'post_text')::jsonb->>'organization_id')::uuid AND route_row.connection_id=((x.r->>'post_text')::jsonb->>'connection_id')::uuid AND route_row.provider_account_id=((x.r->>'post_text')::jsonb->>'provider_account_id')::uuid;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Rollback route count mismatch'; END IF;
 DELETE FROM public.tracekit_published_orders p USING issue585_restore x WHERE x.r->>'kind'='publications' AND p.order_id=(x.r->>'key')::bigint;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>158 THEN RAISE EXCEPTION 'Rollback publication count mismatch'; END IF;
 DELETE FROM public.tracekit_historical_publication_approvals a USING issue585_restore x WHERE x.r->>'kind'='approvals' AND a.order_id=(x.r->>'key')::bigint;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>158 THEN RAISE EXCEPTION 'Rollback approval count mismatch'; END IF;
 UPDATE public.platform_orders o SET business_context_id=NULL FROM issue585_restore x WHERE x.r->>'kind'='orders' AND o.id=(x.r->>'key')::bigint;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>158 THEN RAISE EXCEPTION 'Rollback order count mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.platform_orders o JOIN issue585_restore x ON x.r->>'kind'='orders' AND o.id=(x.r->>'key')::bigint WHERE to_jsonb(o) IS DISTINCT FROM (x.r->>'pre_text')::jsonb) THEN RAISE EXCEPTION 'Exact order restoration failed'; END IF;
 IF EXISTS(SELECT 1 FROM public.tracekit_context_publication_routes route_row JOIN issue585_restore x ON x.r->>'kind'='route' AND route_row.connection_id=((x.r->>'post_text')::jsonb->>'connection_id')::uuid WHERE to_jsonb(route_row) IS DISTINCT FROM jsonb_set((x.r->>'post_text')::jsonb,'{enabled}','false'::jsonb)) THEN RAISE EXCEPTION 'Sticky route restoration failed'; END IF;
END $restore$;
