-- Metadata candidates only. This never calls the publisher or certifies bytes.
WITH source_rows AS (
 SELECT c.account_id,c.organization_id,c.id AS connection_id,a.id AS provider_account_id,
 o.id,o.order_ts,o.business_context_id,o.status_norm,o.status,
 coalesce(o.raw_json->>'test','')='true' OR coalesce(o.raw_json->>'is_test','')='true' AS test_order,
 r.business_context_id AS route_context,r.forward_from,r.enabled AS route_enabled,
 p.order_id IS NOT NULL AS published,
 (m.state='active' AND m.canonical_object_type='order' AND m.canonical_object_id=o.canonical_order_id
 AND m.source_object_type='next29_order' AND m.source_object_id=o.provider_order_id
 AND (m.organization_id,m.connection_id,m.provider_account_id)=(c.organization_id,c.id,a.id)
 AND e.deleted_at IS NULL AND e.source_object_type='next29_order' AND e.source_object_id=o.provider_order_id
 AND (e.organization_id,e.connection_id,e.provider_account_id)=(c.organization_id,c.id,a.id)
 AND m.payload_hash=e.payload_hash AND sr.status='completed'
 AND (sr.organization_id,sr.connection_id,sr.provider_account_id)=(c.organization_id,c.id,a.id)
 AND o.account_id=c.account_id AND o.organization_id=c.organization_id) AS retained_lineage_metadata_valid
 FROM commerce_provider_connections c JOIN commerce_provider_accounts a ON a.connection_id=c.id AND a.organization_id=c.organization_id AND a.status='active'
 JOIN platform_orders o ON o.connection_id=c.id AND o.provider_account_id=a.id AND o.platform='next29'
 LEFT JOIN commerce_source_mappings m ON m.id=o.source_mapping_id
 LEFT JOIN commerce_evidence_records e ON e.id=o.evidence_id
 LEFT JOIN commerce_sync_runs sr ON sr.id=e.sync_run_id
 LEFT JOIN tracekit_context_publication_routes r ON (r.organization_id,r.connection_id,r.provider_account_id)=(c.organization_id,c.id,a.id)
 LEFT JOIN tracekit_current_published_orders p ON p.order_id=o.id
 WHERE c.status='connected' AND c.provider='next29' AND c.environment='production'
)
SELECT coalesce(jsonb_agg(x),'[]') FROM (
 SELECT account_id,organization_id,connection_id,provider_account_id,count(*) AS source_orders,
 count(*) FILTER(WHERE published) AS published_orders,
 count(*) FILTER(WHERE test_order) AS excluded_test,
 count(*) FILTER(WHERE NOT published AND NOT test_order AND status_norm='completed' AND status !~* 'cancel|void' AND retained_lineage_metadata_valid AND route_enabled AND order_ts>=forward_from AND (business_context_id IS NULL OR business_context_id=route_context)) AS forward_metadata_candidates,
 count(*) FILTER(WHERE NOT published AND NOT test_order AND status_norm='completed' AND status !~* 'cancel|void' AND retained_lineage_metadata_valid AND route_enabled AND order_ts<forward_from) AS historical_metadata_candidates_requiring_approval,
 count(*) FILTER(WHERE NOT published AND NOT test_order AND status_norm='completed' AND NOT coalesce(retained_lineage_metadata_valid,false)) AS incomplete_or_failed_source_evidence,
 count(*) FILTER(WHERE NOT published AND route_context IS NULL) AS records_without_publication_authority
 FROM source_rows GROUP BY account_id,organization_id,connection_id,provider_account_id
)x;
