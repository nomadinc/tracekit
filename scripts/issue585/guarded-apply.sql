-- Existing reviewed guard/application block, independently wrapped by private_operation.py.
DO $guard$
DECLARE c jsonb; p jsonb; ie jsonb; actual text; n integer; authority text:=current_setting('tracekit.issue585.authority_sha256');
BEGIN
 IF (SELECT count(*) FROM issue585_guard)<>158 OR (SELECT count(*) FROM issue585_rollback)<>158 THEN RAISE EXCEPTION 'Cohort count changed'; END IF;
 IF EXISTS(SELECT 1 FROM public.tracekit_context_publication_routes WHERE organization_id='8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND provider_account_id='e7c2b1e5-8465-4341-8f8c-89bc05cca367') THEN RAISE EXCEPTION 'Route already exists; no adoption or overwrite'; END IF;
 IF EXISTS(SELECT 1 FROM public.tracekit_published_orders WHERE order_id IN(SELECT (g->>'id')::bigint FROM issue585_guard)) OR EXISTS(SELECT 1 FROM public.tracekit_historical_publication_approvals WHERE order_id IN(SELECT (g->>'id')::bigint FROM issue585_guard)) THEN RAISE EXCEPTION 'Publication/approval preimage not empty'; END IF;
 IF (SELECT count(*) FROM public.commerce_sync_schedules WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26')<>3 OR (SELECT count(*) FROM public.commerce_sync_schedules WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND id IN('25690c9f-e251-4716-b75f-3b8f789a7a48','5cd312a5-8905-4fbc-a748-b79030a21e58','e03a8074-049b-4cda-9388-c8b670d47bff'))<>3 OR EXISTS(SELECT 1 FROM public.commerce_sync_schedules WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND (enabled OR lease_owner IS NOT NULL OR lease_expires_at IS NOT NULL)) OR EXISTS(SELECT 1 FROM public.commerce_sync_runs WHERE connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND status IN('queued','running')) THEN RAISE EXCEPTION 'Writer hold/drain absent'; END IF;
 FOR c IN SELECT g FROM issue585_guard LOOP
   p:=c->'customer_associations'->0; ie:=p->'identity_evidence';
   SELECT encode(sha256(convert_to(to_jsonb(o)::text,'UTF8')),'hex') INTO actual FROM public.platform_orders o WHERE o.id=(c->>'id')::bigint;
   IF actual IS DISTINCT FROM c->>'full_order_preimage_sha256' THEN RAISE EXCEPTION 'Order guard changed: %',c->>'id'; END IF;
   SELECT count(*) INTO n FROM public.platform_orders o WHERE o.organization_id='8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND o.account_id='4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d' AND o.connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND o.provider_account_id='e7c2b1e5-8465-4341-8f8c-89bc05cca367' AND (o.canonical_order_id=(c->>'canonical_order_id')::uuid OR (o.platform='next29' AND o.provider_order_id=c->>'provider_order_id'));
   IF n<>1 THEN RAISE EXCEPTION 'Duplicate canonical/provider key'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(m)::text,'UTF8')),'hex') INTO actual FROM public.commerce_source_mappings m WHERE m.id=(c->>'source_mapping_id')::uuid;
   IF actual IS DISTINCT FROM c->>'mapping_preimage_sha256' THEN RAISE EXCEPTION 'Mapping changed'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex') INTO actual FROM public.commerce_evidence_records e WHERE e.id=(c->>'evidence_id')::uuid;
   IF actual IS DISTINCT FROM c->>'evidence_preimage_sha256' THEN RAISE EXCEPTION 'Order evidence changed'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') INTO actual FROM public.commerce_sync_runs r WHERE r.id=(c->>'sync_run_id')::uuid;
   IF actual IS DISTINCT FROM c->>'run_preimage_sha256' THEN RAISE EXCEPTION 'Order source run changed'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(person)::text,'UTF8')),'hex') INTO actual FROM public.people person WHERE person.id=(p->>'person_id')::uuid;
   IF actual IS DISTINCT FROM p->>'person_preimage_sha256' THEN RAISE EXCEPTION 'Person changed'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex') INTO actual FROM public.commerce_evidence_records e WHERE e.id=(ie->>'id')::uuid;
   IF actual IS DISTINCT FROM ie->>'evidence_preimage_sha256' THEN RAISE EXCEPTION 'Identity evidence changed'; END IF;
   SELECT encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') INTO actual FROM public.commerce_sync_runs r JOIN public.commerce_evidence_records e ON e.sync_run_id=r.id WHERE e.id=(ie->>'id')::uuid;
   IF actual IS DISTINCT FROM ie->>'run_preimage_sha256' THEN RAISE EXCEPTION 'Identity source run changed'; END IF;
   SELECT encode(sha256(convert_to(coalesce(string_agg(to_jsonb(i)::text,E'\n' ORDER BY i.id),''),'UTF8')),'hex') INTO actual FROM public.person_source_identities i WHERE i.person_id=(p->>'person_id')::uuid;
   IF actual IS DISTINCT FROM p->>'membership_preimage_sha256' THEN RAISE EXCEPTION 'Identity membership changed'; END IF;
   SELECT count(*) INTO n FROM public.person_source_identities i WHERE i.organization_id='8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND i.connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND i.provider_account_id='e7c2b1e5-8465-4341-8f8c-89bc05cca367' AND i.source_type='provider_customer_id' AND encode(sha256(convert_to(i.source_id,'UTF8')),'hex')=c->>'provider_customer_id_sha256' AND encode(sha256(convert_to(to_jsonb(i)::text,'UTF8')),'hex')=p->>'identity_preimage_sha256';
   IF n<>1 THEN RAISE EXCEPTION 'Exact identity changed'; END IF;
 END LOOP;
 INSERT INTO public.tracekit_context_publication_routes(organization_id,account_id,business_context_id,connection_id,provider_account_id,purpose,enabled,forward_from,authority_sha256)
 VALUES('8f6bb14b-2126-49b8-bfdb-c60edbc3549b','4dcad1a0-48af-4c5c-8b32-15c1c89ccd1d','stem-labs-8f6bb14b','4e644c93-7839-4a82-8470-1c6f25825f26','e7c2b1e5-8465-4341-8f8c-89bc05cca367','sales',false,'2026-12-18T09:00:00Z',authority);
 UPDATE public.tracekit_context_publication_routes SET enabled=true WHERE organization_id='8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND connection_id='4e644c93-7839-4a82-8470-1c6f25825f26' AND provider_account_id='e7c2b1e5-8465-4341-8f8c-89bc05cca367';
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Activation count mismatch'; END IF;
 INSERT INTO public.tracekit_historical_publication_approvals(order_id,organization_id,business_context_id,evidence_id,order_preimage_sha256,authority_sha256)
 SELECT (g->>'id')::bigint,'8f6bb14b-2126-49b8-bfdb-c60edbc3549b','stem-labs-8f6bb14b',(g->>'evidence_id')::uuid,g->>'full_order_preimage_sha256',authority FROM issue585_guard;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>158 THEN RAISE EXCEPTION 'Approval count mismatch'; END IF;
 FOR c IN SELECT g FROM issue585_guard LOOP
  IF public.tracekit_publish_commerce_order('8f6bb14b-2126-49b8-bfdb-c60edbc3549b','4e644c93-7839-4a82-8470-1c6f25825f26','e7c2b1e5-8465-4341-8f8c-89bc05cca367',(c->>'canonical_order_id')::uuid,(c->>'evidence_id')::uuid) IS DISTINCT FROM true THEN RAISE EXCEPTION 'Publication refused: %',c->>'id'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM public.tracekit_published_orders WHERE order_id IN(SELECT (g->>'id')::bigint FROM issue585_guard))<>158 OR (SELECT count(DISTINCT person_id) FROM public.tracekit_published_orders WHERE order_id IN(SELECT (g->>'id')::bigint FROM issue585_guard))<>155 THEN RAISE EXCEPTION 'Publication final counts mismatch'; END IF;
 IF (SELECT count(*) FROM public.tracekit_current_published_orders WHERE order_id IN(SELECT (g->>'id')::bigint FROM issue585_guard))<>158 THEN RAISE EXCEPTION 'Current publication projection count mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM public.platform_orders o JOIN issue585_rollback r USING(id) WHERE to_jsonb(o) IS DISTINCT FROM jsonb_set(r.order_before,'{business_context_id}',to_jsonb('stem-labs-8f6bb14b'::text))) THEN RAISE EXCEPTION 'Unexpected order trigger side effect; transaction aborted'; END IF;
 UPDATE issue585_rollback r SET order_after=to_jsonb(o) FROM public.platform_orders o WHERE o.id=r.id;
END $guard$;
