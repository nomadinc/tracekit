-- Proposal only. Run outside any transaction, after explicit owner authorization.
-- No IF NOT EXISTS: unexpected same-name objects require inspection, not adoption.
SET lock_timeout = '2s';
SET statement_timeout = '60s';
CREATE INDEX CONCURRENTLY person_source_identities_person_id_idx
  ON public.person_source_identities USING btree (person_id);
-- Verify exact pg_get_indexdef, indisvalid/indisready and no predicate/expressions.
-- Failure/uncertainty: inspect pg_index read-only; no retry or automatic DROP.
-- Publication statement_timeout remains 10s; supervisor deadline remains 90s.
