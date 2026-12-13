-- Additive, service-only. No production routes or historical rows seeded.
begin;
create table public.tracekit_context_publication_routes (
  organization_id uuid not null,
  account_id uuid not null,
  business_context_id text not null,
  connection_id uuid not null,
  provider_account_id uuid not null,
  purpose text not null check (purpose in ('sales','fulfillment')),
  enabled boolean not null default false,
  activated_at timestamptz,
  forward_from timestamptz not null default now(),
  authority_sha256 text not null check(authority_sha256 ~ '^[0-9a-f]{64}$'),
  primary key (organization_id, connection_id, provider_account_id),
  foreign key (organization_id, business_context_id)
    references public.tracekit_business_contexts (organization_id,id),
  foreign key (organization_id,connection_id,provider_account_id)
    references public.commerce_provider_accounts (organization_id,connection_id,id)
);

-- A disabled draft is inert. Once activated, disabling keeps the reader
-- fence in place until the applications and exact canonical preimages are restored.
create function public.tracekit_latch_publication_route()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public as $$
begin
  if tg_op='UPDATE' and (new.organization_id,new.connection_id,new.provider_account_id)
    is distinct from (old.organization_id,old.connection_id,old.provider_account_id)
    then raise exception 'Publication route identity is immutable'; end if;
  if tg_op='DELETE' then
    perform pg_advisory_xact_lock(hashtextextended('context-publication:'||
      old.organization_id::text||':'||old.connection_id::text||':'||old.provider_account_id::text,0));
    if old.activated_at is not null then raise exception 'Activated publication route must be retained'; end if;
    return old;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('context-publication:'||
    new.organization_id::text||':'||new.connection_id::text||':'||new.provider_account_id::text,0));
  if new.enabled and not exists (
    select 1 from public.tracekit_business_contexts b
    join public.commerce_provider_connections c on c.organization_id=b.organization_id and c.account_id=b.account_id
    join public.commerce_provider_accounts a on a.organization_id=c.organization_id and a.connection_id=c.id
    where b.id=new.business_context_id and b.organization_id=new.organization_id and b.account_id=new.account_id
      and c.id=new.connection_id and a.id=new.provider_account_id
      and b.status='active' and c.status='connected' and a.status='active'
      and (c.provider='next29' and new.purpose='sales' or c.provider='shopify' and new.purpose='fulfillment')
  ) then raise exception 'Publication route authority unavailable'; end if;
  if tg_op='UPDATE' and old.activated_at is not null then
    if (new.account_id,new.business_context_id,new.purpose)
      is distinct from (old.account_id,old.business_context_id,old.purpose)
      then raise exception 'Activated publication route scope is immutable'; end if;
    new.activated_at:=old.activated_at;
  else
    new.activated_at:=case when new.enabled then statement_timestamp() end;
  end if;
  return new;
end;
$$;
create trigger tracekit_latch_publication_route
before insert or update or delete on public.tracekit_context_publication_routes
for each row execute function public.tracekit_latch_publication_route();
revoke all on function public.tracekit_latch_publication_route() from public,anon,authenticated;

create view public.tracekit_active_publication_routes with (security_invoker=true) as
select r.* from public.tracekit_context_publication_routes r
join public.tracekit_business_contexts b on b.id=r.business_context_id and
  b.organization_id=r.organization_id and b.account_id=r.account_id and b.status='active'
join public.commerce_provider_connections c on c.id=r.connection_id and
  c.organization_id=r.organization_id and c.account_id=r.account_id and c.status='connected'
join public.commerce_provider_accounts a on a.id=r.provider_account_id and
  a.connection_id=r.connection_id and a.organization_id=r.organization_id and a.status='active'
where r.enabled and ((c.provider='next29' and r.purpose='sales') or
                     (c.provider='shopify' and r.purpose='fulfillment'));

-- Only a separately authorized operator may install historical CAS receipts.
create table public.tracekit_historical_publication_approvals (
  order_id bigint primary key references public.platform_orders(id),
  organization_id uuid not null,
  business_context_id text not null,
  evidence_id uuid not null,
  order_preimage_sha256 text not null check(order_preimage_sha256 ~ '^[0-9a-f]{64}$'),
  authority_sha256 text not null check(authority_sha256 ~ '^[0-9a-f]{64}$'),
  foreign key (organization_id,business_context_id)
    references public.tracekit_business_contexts (organization_id,id)
);

create table public.tracekit_published_orders (
  order_id bigint primary key references public.platform_orders(id),
  organization_id uuid not null,
  account_id uuid not null,
  business_context_id text not null,
  connection_id uuid not null,
  provider_account_id uuid not null,
  canonical_order_id uuid not null,
  source_mapping_id uuid not null,
  evidence_id uuid not null,
  payload_hash text not null,
  authority_sha256 text not null check(authority_sha256 ~ '^[0-9a-f]{64}$'),
  historical boolean not null,
  person_id uuid references public.people(id),
  foreign key (organization_id,business_context_id)
    references public.tracekit_business_contexts (organization_id,id)
);
create index tracekit_published_orders_context on public.tracekit_published_orders
  (organization_id,business_context_id,order_id);
create index tracekit_published_orders_person on public.tracekit_published_orders
  (person_id,business_context_id);

-- Exact current source identities and evidence; on partially persisted replay the
-- previous publication disappears until the new snapshot is fully confirmed.
create view public.tracekit_current_published_orders with (security_invoker=true) as
select p.* from public.tracekit_published_orders p
join public.tracekit_active_publication_routes r using
  (organization_id,account_id,business_context_id,connection_id,provider_account_id)
join public.platform_orders o on o.id=p.order_id and o.organization_id=p.organization_id
  and o.account_id=p.account_id and o.workspace_id=p.organization_id::text
  and o.business_context_id=p.business_context_id
  and o.connection_id=p.connection_id and o.provider_account_id=p.provider_account_id
  and o.canonical_order_id=p.canonical_order_id and o.source_mapping_id=p.source_mapping_id
  and o.evidence_id=p.evidence_id
join public.commerce_source_mappings m on m.id=p.source_mapping_id
  and m.organization_id=p.organization_id and m.connection_id=p.connection_id
  and m.provider_account_id=p.provider_account_id and m.canonical_object_type='order'
  and m.canonical_object_id=p.canonical_order_id and m.source_object_id=o.provider_order_id
  and m.source_object_type=case when o.platform='next29' then 'next29_order' else 'order' end
  and m.state='active' and m.payload_hash=p.payload_hash
join public.commerce_evidence_records e on e.id=p.evidence_id and e.deleted_at is null
  and e.organization_id=p.organization_id and e.connection_id=p.connection_id
  and e.provider_account_id=p.provider_account_id and e.source_object_id=o.provider_order_id
  and e.source_object_type=o.platform||'_order' and e.payload_hash=p.payload_hash
where p.authority_sha256=r.authority_sha256
  and (o.platform='next29' and r.purpose='sales' or o.platform='shopify' and r.purpose='fulfillment')
  and coalesce(o.raw_json->>'is_test','')<>'true' and coalesce(o.raw_json->>'test','')<>'true';

-- Called only after the canonical persistence stages, or in a separately
-- authorized writer-held historical operation with exact reviewed evidence IDs.
create function public.tracekit_publish_commerce_order(
  p_organization uuid, p_connection uuid, p_provider_account uuid,
  p_canonical_order uuid, p_evidence uuid
) returns boolean language plpgsql security invoker set search_path=pg_catalog,public as $$
declare
  route public.tracekit_active_publication_routes%rowtype;
  source_order public.platform_orders%rowtype;
  target_person uuid;
  source_hash text;
  previous_publication public.tracekit_published_orders%rowtype;
  historical_order boolean;
  matches uuid[];
begin
  -- Serialize authority decisions without granting the service role route writes.
  perform pg_advisory_xact_lock(hashtextextended('context-publication:'||
    p_organization::text||':'||p_connection::text||':'||p_provider_account::text,0));
  select * into route from public.tracekit_active_publication_routes
    where organization_id=p_organization and connection_id=p_connection
      and provider_account_id=p_provider_account;
  if not found then return false; end if;
  select * into strict source_order from public.platform_orders
    where organization_id=route.organization_id and account_id=route.account_id
      and connection_id=route.connection_id and provider_account_id=route.provider_account_id
      and canonical_order_id=p_canonical_order
    for update;
  if source_order.evidence_id is distinct from p_evidence
    or source_order.workspace_id<>route.organization_id::text
    or (source_order.business_context_id is not null and source_order.business_context_id<>route.business_context_id)
    or not (source_order.platform='next29' and route.purpose='sales' or
            source_order.platform='shopify' and route.purpose='fulfillment')
  then raise exception 'Publication source preimage mismatch'; end if;
  select * into previous_publication from public.tracekit_published_orders
    where order_id=source_order.id for update;
  if previous_publication.order_id is not null and
    (previous_publication.organization_id,previous_publication.account_id,previous_publication.business_context_id,
     previous_publication.connection_id,previous_publication.provider_account_id,previous_publication.canonical_order_id,
     previous_publication.source_mapping_id)
    is distinct from (route.organization_id,route.account_id,route.business_context_id,
      route.connection_id,route.provider_account_id,p_canonical_order,source_order.source_mapping_id)
    then raise exception 'Publication identity conflict'; end if;

  historical_order := coalesce(previous_publication.historical,false)
    or source_order.created_at is null or source_order.created_at < route.forward_from
    or source_order.order_ts is null or source_order.order_ts < route.forward_from;
  if historical_order
    and (previous_publication.historical is distinct from true
      or previous_publication.authority_sha256 is distinct from route.authority_sha256)
    and not exists (select 1 from public.tracekit_historical_publication_approvals h
      where h.order_id=source_order.id and h.organization_id=route.organization_id
        and h.business_context_id=route.business_context_id and h.evidence_id=p_evidence
        and h.authority_sha256=route.authority_sha256
        and h.order_preimage_sha256=encode(sha256(convert_to(to_jsonb(source_order)::text,'UTF8')),'hex'))
    then return false; end if;
  if coalesce(source_order.raw_json->>'is_test','')='true' or coalesce(source_order.raw_json->>'test','')='true'
    then return false; end if;

  select e.payload_hash into strict source_hash
    from public.commerce_evidence_records e
    join public.commerce_source_mappings m on m.id=source_order.source_mapping_id
      and m.organization_id=route.organization_id and m.connection_id=route.connection_id
      and m.provider_account_id=route.provider_account_id and m.state='active'
      and m.canonical_object_type='order' and m.canonical_object_id=p_canonical_order
      and m.source_object_id=source_order.provider_order_id and m.payload_hash=e.payload_hash
      and m.source_object_type=case when source_order.platform='next29' then 'next29_order' else 'order' end
    where e.id=p_evidence and e.deleted_at is null and e.organization_id=route.organization_id
      and e.connection_id=route.connection_id and e.provider_account_id=route.provider_account_id
      and e.source_object_id=source_order.provider_order_id and e.source_object_type=source_order.platform||'_order' for share of e,m;
  if source_hash !~ '^[0-9a-f]{64}$' then raise exception 'Publication evidence hash invalid'; end if;

  -- Resolve the provider-backed person independently. No email or singleton org inference.
  if source_order.platform='next29' then
    select array(select person.id
      from public.person_source_identities i
      join public.people person on person.id=i.person_id and person.organization_id=route.organization_id
        and person.workspace_id=source_order.workspace_id and person.status='active'
      join public.commerce_evidence_records pe on pe.id=i.evidence_id
        and pe.organization_id=route.organization_id and pe.connection_id=route.connection_id
        and pe.provider_account_id=route.provider_account_id and pe.deleted_at is null
      where i.organization_id=route.organization_id and i.connection_id=route.connection_id
        and i.provider_account_id=route.provider_account_id and i.status='observed'
        and i.source_type='provider_customer_id' and i.source_id=source_order.raw_json->'user'->>'id'
      order by person.id limit 2 for share of i,person,pe) into matches;
    if cardinality(matches)>1 then raise exception 'Publication person identity ambiguous'; end if;
    target_person := matches[1];
    if target_person is not null and (
      exists(select 1 from public.person_source_identities other where other.person_id=target_person
        and other.status in ('observed','verified') and
        (other.organization_id,other.connection_id,other.provider_account_id)
          is distinct from (route.organization_id,route.connection_id,route.provider_account_id))
      or exists(select 1 from public.tracekit_current_published_orders other where other.person_id=target_person
        and other.business_context_id<>route.business_context_id))
      then raise exception 'Publication person identity conflict'; end if;
    if source_order.person_id is not null and source_order.person_id is distinct from target_person
      then raise exception 'Publication person identity conflict'; end if;
  end if;
  if previous_publication.person_id is not null and previous_publication.person_id is distinct from target_person
    then raise exception 'Publication identity conflict'; end if;

  update public.platform_orders set business_context_id=route.business_context_id
    where id=source_order.id and business_context_id is null;
  if previous_publication.order_id is null then
    insert into public.tracekit_published_orders (order_id,organization_id,account_id,business_context_id,
      connection_id,provider_account_id,canonical_order_id,source_mapping_id,evidence_id,payload_hash,
      authority_sha256,historical,person_id)
    values (source_order.id,route.organization_id,route.account_id,route.business_context_id,
      route.connection_id,route.provider_account_id,p_canonical_order,source_order.source_mapping_id,
      p_evidence,source_hash,route.authority_sha256,historical_order,target_person);
  elsif (previous_publication.evidence_id,previous_publication.payload_hash,previous_publication.authority_sha256,
         previous_publication.historical,previous_publication.person_id)
    is distinct from (p_evidence,source_hash,route.authority_sha256,historical_order,target_person) then
    update public.tracekit_published_orders set evidence_id=p_evidence,payload_hash=source_hash,
      authority_sha256=route.authority_sha256,historical=historical_order,person_id=target_person
    where order_id=source_order.id and person_id is not distinct from previous_publication.person_id;
    if not found then raise exception 'Publication replay preimage mismatch'; end if;
  end if;
  return true;
end;
$$;

create view public.tracekit_publication_people with (security_invoker=true) as
select distinct person.id, p.organization_id, p.business_context_id
from public.tracekit_current_published_orders p
join public.platform_orders o on o.id=p.order_id
join public.people person on person.id=p.person_id and person.organization_id=p.organization_id
  and person.workspace_id=p.organization_id::text and person.status='active'
join public.person_source_identities i on i.person_id=person.id and i.organization_id=p.organization_id
  and i.connection_id=p.connection_id and i.provider_account_id=p.provider_account_id
  and i.source_type='provider_customer_id' and i.source_id=o.raw_json->'user'->>'id'
  and i.status='observed'
join public.commerce_evidence_records pe on pe.id=i.evidence_id and pe.organization_id=p.organization_id
  and pe.connection_id=p.connection_id and pe.provider_account_id=p.provider_account_id and pe.deleted_at is null
where (o.person_id is null or o.person_id=person.id)
  and not exists (select 1 from public.person_source_identities other where other.person_id=person.id
    and other.status in ('observed','verified') and (other.organization_id,other.connection_id,other.provider_account_id)
      is distinct from (p.organization_id,p.connection_id,p.provider_account_id))
  and not exists (select 1 from public.tracekit_current_published_orders other where other.person_id=person.id
    and other.business_context_id<>p.business_context_id);

-- Individual Journey and event ownership requires separate reviewed receipts.
-- Canonical updates invalidate the receipt. No inheritance from a person link.
create table public.tracekit_published_journey_records (
  organization_id uuid not null,
  business_context_id text not null,
  account_id uuid not null,
  connection_id uuid not null,
  provider_account_id uuid not null,
  journey_id uuid not null references public.journeys(id),
  event_id uuid references public.journey_events(id),
  preimage_sha256 text not null check(preimage_sha256 ~ '^[0-9a-f]{64}$'),
  authority_sha256 text not null check(authority_sha256 ~ '^[0-9a-f]{64}$'),
  unique nulls not distinct (journey_id,event_id),
  foreign key (organization_id,business_context_id)
    references public.tracekit_business_contexts (organization_id,id)
);
create view public.tracekit_explorer_published_people with (security_invoker=true) as
select (jsonb_populate_record(null::public.people,to_jsonb(person)||
  jsonb_build_object('workspace_id',p.business_context_id))).*
from public.tracekit_publication_people p join public.people person using(id);

create view public.tracekit_explorer_published_orders with (security_invoker=true) as
select (jsonb_populate_record(null::public.tracekit_customer_order_read_model,to_jsonb(o)||
  jsonb_build_object('workspace_id',p.business_context_id,'person_id',person.id,
    'resolved_person_id',person.id,'identity_resolution',case when person.id is null then 'unresolved' else 'linked' end))).*
from public.tracekit_current_published_orders p
join public.platform_orders o on o.id=p.order_id
left join public.tracekit_publication_people person on person.id=p.person_id
  and person.organization_id=p.organization_id and person.business_context_id=p.business_context_id;

create view public.tracekit_explorer_published_journeys with (security_invoker=true, security_barrier=true) as
select (jsonb_populate_record(null::public.journeys,to_jsonb(j)||
  jsonb_build_object('workspace_id',p.business_context_id,'entry_event_id',null,
    'conversion_event_id',null,'event_count',null,'purchase_count',null,'conversion_count',null,
    'total_revenue',null,'metadata','{}'::jsonb))).*
from public.tracekit_published_journey_records p
join public.tracekit_active_publication_routes r using
  (organization_id,account_id,business_context_id,connection_id,provider_account_id)
join public.journeys j on j.id=p.journey_id and j.workspace_id=p.organization_id::text
join public.tracekit_publication_people person on person.id=j.person_id
  and person.organization_id=p.organization_id and person.business_context_id=p.business_context_id
where p.event_id is null and p.authority_sha256=r.authority_sha256
  and exists(select 1 from public.tracekit_current_published_orders o where o.person_id=j.person_id
    and (o.organization_id,o.account_id,o.business_context_id,o.connection_id,o.provider_account_id)
      =(p.organization_id,p.account_id,p.business_context_id,p.connection_id,p.provider_account_id)
    offset 0)
  and p.preimage_sha256=encode(sha256(convert_to(to_jsonb(j)::text,'UTF8')),'hex');

create view public.tracekit_explorer_published_journey_events with (security_invoker=true) as
select (jsonb_populate_record(null::public.journey_events,to_jsonb(e)||
  jsonb_build_object('workspace_id',p.business_context_id,'metadata','{}'::jsonb))).*
from public.tracekit_published_journey_records p
join public.tracekit_active_publication_routes r using
  (organization_id,account_id,business_context_id,connection_id,provider_account_id)
join public.tracekit_explorer_published_journeys j on j.id=p.journey_id and j.workspace_id=p.business_context_id
join public.journey_events e on e.id=p.event_id and e.journey_id=p.journey_id
  and e.person_id=j.person_id and e.workspace_id=p.organization_id::text
where p.authority_sha256=r.authority_sha256
  and exists(select 1 from public.tracekit_published_journey_records parent
    where parent.journey_id=p.journey_id and parent.event_id is null
      and (parent.organization_id,parent.account_id,parent.business_context_id,parent.connection_id,
        parent.provider_account_id,parent.authority_sha256)
      =(p.organization_id,p.account_id,p.business_context_id,p.connection_id,
        p.provider_account_id,p.authority_sha256))
  and p.preimage_sha256=encode(sha256(convert_to(to_jsonb(e)::text,'UTF8')),'hex')
  and (e.platform_order_id is null or exists(select 1 from public.tracekit_current_published_orders o
    join public.platform_orders source_order on source_order.id=o.order_id
    where source_order.platform_order_id=e.platform_order_id and o.person_id=e.person_id
      and (o.organization_id,o.account_id,o.business_context_id,o.connection_id,o.provider_account_id)
        =(p.organization_id,p.account_id,p.business_context_id,p.connection_id,p.provider_account_id)
    offset 0));

-- Use original financial row shape and exclude fulfillment sources from sales.
create view public.tracekit_financial_published_orders with (security_invoker=true) as
select o.* from public.platform_orders o join public.tracekit_current_published_orders p on p.order_id=o.id
where o.platform='next29';

-- Count candidate orders omitted from publication, so a partially published
-- period cannot be mistaken for complete published inventory.
create view public.tracekit_financial_publication_gaps with (security_invoker=true) as
select o.id,o.organization_id,r.business_context_id,o.platform
from public.tracekit_context_publication_routes r
join public.platform_orders o using (organization_id,account_id,connection_id,provider_account_id)
where r.purpose='sales' and o.platform='next29'
  and coalesce(o.raw_json->>'is_test','')<>'true' and coalesce(o.raw_json->>'test','')<>'true'
  and not exists(select 1 from public.tracekit_current_published_orders p where p.order_id=o.id
    and p.business_context_id=r.business_context_id);

alter table public.tracekit_context_publication_routes enable row level security;
alter table public.tracekit_historical_publication_approvals enable row level security;
alter table public.tracekit_published_orders enable row level security;
alter table public.tracekit_published_journey_records enable row level security;
revoke all on public.tracekit_historical_publication_approvals,public.tracekit_context_publication_routes,public.tracekit_active_publication_routes,
  public.tracekit_published_orders,public.tracekit_current_published_orders,public.tracekit_publication_people,
  public.tracekit_published_journey_records,public.tracekit_explorer_published_people,public.tracekit_explorer_published_orders,
  public.tracekit_explorer_published_journeys,public.tracekit_explorer_published_journey_events,
  public.tracekit_financial_published_orders,public.tracekit_financial_publication_gaps from public,anon,authenticated;
grant select on public.tracekit_context_publication_routes,public.tracekit_active_publication_routes,
  public.tracekit_current_published_orders,public.tracekit_publication_people,public.tracekit_explorer_published_people,
  public.tracekit_explorer_published_orders,public.tracekit_explorer_published_journeys,
  public.tracekit_explorer_published_journey_events,public.tracekit_financial_published_orders,
  public.tracekit_financial_publication_gaps to service_role;
grant select,insert,update on public.tracekit_published_orders to service_role;
grant select on public.tracekit_published_journey_records,public.tracekit_historical_publication_approvals to service_role;
revoke all on function public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.tracekit_publish_commerce_order(uuid,uuid,uuid,uuid,uuid) to service_role;
commit;
