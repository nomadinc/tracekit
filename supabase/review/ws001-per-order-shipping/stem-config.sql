BEGIN;
DO $configuration$
DECLARE affected integer;
BEGIN
  UPDATE public.tracekit_product_cost_rules SET shipping_basis = 'per_order'
    WHERE id IS NOT DISTINCT FROM '5' AND organization_id IS NOT DISTINCT FROM '8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND platform IS NOT DISTINCT FROM 'next29' AND sku IS NOT DISTINCT FROM NULL AND product_name IS NOT DISTINCT FROM '12 Treatments (3)' AND package_quantity IS NOT DISTINCT FROM '1' AND package_cost IS NOT DISTINCT FROM '11.4' AND shipping_cost IS NOT DISTINCT FROM '9.65' AND currency IS NOT DISTINCT FROM 'USD' AND is_active = true AND allow_unit_fallback = false AND shipping_basis IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 1 THEN RAISE EXCEPTION 'Rule 5 preimage changed'; END IF;
  UPDATE public.tracekit_product_cost_rules SET shipping_basis = 'per_order'
    WHERE id IS NOT DISTINCT FROM '6' AND organization_id IS NOT DISTINCT FROM '8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND platform IS NOT DISTINCT FROM 'next29' AND sku IS NOT DISTINCT FROM NULL AND product_name IS NOT DISTINCT FROM '20 Treatments (5)' AND package_quantity IS NOT DISTINCT FROM '1' AND package_cost IS NOT DISTINCT FROM '19' AND shipping_cost IS NOT DISTINCT FROM '13.44' AND currency IS NOT DISTINCT FROM 'USD' AND is_active = true AND allow_unit_fallback = false AND shipping_basis IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 1 THEN RAISE EXCEPTION 'Rule 6 preimage changed'; END IF;
  UPDATE public.tracekit_product_cost_rules SET shipping_basis = 'per_order'
    WHERE id IS NOT DISTINCT FROM '7' AND organization_id IS NOT DISTINCT FROM '8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND platform IS NOT DISTINCT FROM 'next29' AND sku IS NOT DISTINCT FROM NULL AND product_name IS NOT DISTINCT FROM '4 Treatments (1)' AND package_quantity IS NOT DISTINCT FROM '1' AND package_cost IS NOT DISTINCT FROM '3.8' AND shipping_cost IS NOT DISTINCT FROM '6.32' AND currency IS NOT DISTINCT FROM 'USD' AND is_active = true AND allow_unit_fallback = false AND shipping_basis IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 1 THEN RAISE EXCEPTION 'Rule 7 preimage changed'; END IF;
  UPDATE public.tracekit_product_cost_rules SET shipping_basis = 'per_order'
    WHERE id IS NOT DISTINCT FROM '14' AND organization_id IS NOT DISTINCT FROM '8f6bb14b-2126-49b8-bfdb-c60edbc3549b' AND platform IS NOT DISTINCT FROM 'next29' AND sku IS NOT DISTINCT FROM 'pep-patch' AND product_name IS NOT DISTINCT FROM 'Peptide Collagen Hydrogel Eye Patches (1)' AND package_quantity IS NOT DISTINCT FROM '1' AND package_cost IS NOT DISTINCT FROM '3.8' AND shipping_cost IS NOT DISTINCT FROM '6.7' AND currency IS NOT DISTINCT FROM 'USD' AND is_active = true AND allow_unit_fallback = false AND shipping_basis IS NULL;
  GET DIAGNOSTICS affected = ROW_COUNT;
  IF affected <> 1 THEN RAISE EXCEPTION 'Rule 14 preimage changed'; END IF;
END;
$configuration$;
COMMIT;
