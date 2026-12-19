"use client";

import * as React from "react";
import { PRODUCT_COST_CURRENCIES, isProductCostCurrency } from "@/lib/product-costs/currencies";
import { useIdentity } from "@/components/identity/identity-provider";
import { authorize } from "@/lib/identity/authorization";
import { AccessBoundary } from "@/components/identity/access-control";

type ProductType =
  | "physical"
  | "digital"
  | "service"
  | "warranty"
  | "shipping"
  | "upsell"
  | "order_bump";

type CatalogProduct = {
  id: string | number;
  currency?: string | null;
  platform: string;
  external_product_id: string | null;
  sku: string | null;
  name: string | null;
  campaign_id: string | null;
  campaign_name: string | null;
  order_count: number;
  applied_product_cost?: number;
  revenue: number;
  resolved: boolean;
};

type ProductCostRule = {
  id: number;
  platform: string | null;
  product_name: string | null;
  sku: string | null;
  product_type: ProductType;
  package_quantity: number;
  package_cost: number;
  shipping_cost?: number;
  shipping_basis?: "per_order" | null;
  allow_unit_fallback: boolean;
  currency: string;
  is_active: boolean;
};

export default function ProductCostsPage() {
  const { session } = useIdentity();
  const organizationId = session.activeOrganizationId;
  const canManage = authorize(session.identity, "product_costs.manage", organizationId).allowed;
  return <AccessBoundary permission="product_costs.view" variants={["client", "agency"]}>{organizationId ? <ProductCostsContent key={organizationId} organizationId={organizationId} canManage={canManage} /> : <p>Select an Organization to view product costs.</p>}</AccessBoundary>;
}

function ProductCostsContent({ organizationId, canManage }: { organizationId: string; canManage: boolean }) {
  const [products, setProducts] = React.useState<CatalogProduct[]>([]);
  const [rules, setRules] = React.useState<ProductCostRule[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [mutationError, setMutationError] = React.useState<string | null>(null);
  const [currency, setCurrency] = React.useState("USD");

  const [selectedProduct, setSelectedProduct] =
    React.useState<CatalogProduct | null>(null);

  const [productType, setProductType] =
    React.useState<ProductType>("physical");

  const [editingRule, setEditingRule] =
  	React.useState<ProductCostRule | null>(null);	

  const [packageQuantity, setPackageQuantity] = React.useState(1);
  const [packageCost, setPackageCost] = React.useState("");
  const [shippingCost, setShippingCost] = React.useState("");
  const [shippingPerOrder, setShippingPerOrder] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [csvText, setCsvText] = React.useState("");
  const [csvPreview, setCsvPreview] = React.useState<any | null>(null);
  const [csvError, setCsvError] = React.useState<string | null>(null);
  const [csvImporting, setCsvImporting] = React.useState(false);

  function downloadCsvTemplate() {
	  const csv = [
	    "platform,product_name,sku,product_type,package_quantity,package_cost,shipping_cost,shipping_basis,currency",
	    "shopify,3x NAD+ Spray,NAD-3X,physical,3,12.50,4.95,per_order,USD",
	    "shopify,1x NAD+ Spray,NAD-1X,physical,1,4.50,4.95,per_order,USD",
	    "everflow,Warranty,,warranty,1,9.99,0,per_order,USD",
	  ].join("\n");


	  const blob = new Blob([csv], { type: "text/csv" });

	  const url = URL.createObjectURL(blob);

	  const a = document.createElement("a");
	  a.href = url;
	  a.download = "tracekit-product-cost-template.csv";
	  a.click();

	  URL.revokeObjectURL(url);
	}

	function openEditRule(rule: ProductCostRule) {
	  setEditingRule(rule);
      setCurrency(rule.currency);
      setMutationError(null);
	  setSelectedProduct(null);

	  setProductType(rule.product_type);
	  setPackageQuantity(rule.package_quantity);
	  setPackageCost(String(rule.package_cost ?? ""));
	  setShippingCost(String(rule.shipping_cost ?? ""));
    setShippingPerOrder(rule.shipping_basis === "per_order");
	}
  function detectPackageQuantity(name?: string | null, sku?: string | null) {
	  const text = `${name || ""} ${sku || ""}`.toLowerCase();

	  const nameMatch = text.match(/\b([1-5])\s*x\b/);
	  if (nameMatch) return Number(nameMatch[1]);

	  const dashMatch = text.match(/[-_]([1-5])\b/);
	  if (dashMatch) return Number(dashMatch[1]);

	  return 1;
	}

	function normalizeBaseProductName(name?: string | null) {
	  return String(name || "Unknown Product")
	    .replace(/^\(\d+\)\s*/i, "")
	    .replace(/^\d+\s*x\s+/i, "")
	    .replace(/\s+-\s+[1-5]$/i, "")
	    .replace(/\s{2,}/g, " ")
	    .trim();
	}

	function findCostRule(product: CatalogProduct, rules: ProductCostRule[]) {
	  const qty = detectPackageQuantity(product.name, product.sku);
	  const baseName = normalizeBaseProductName(product.name);

	  return rules.find((r) => {
	    const platformMatch = r.platform === product.platform;
	    const qtyMatch = Number(r.package_quantity || 1) === qty;

	    const skuMatch =
	      r.sku &&
	      product.sku &&
	      r.sku.toLowerCase() === product.sku.toLowerCase();

	    const nameMatch =
	      r.product_name &&
	      (
	        r.product_name.toLowerCase() === String(product.name || "").toLowerCase() ||
	        r.product_name.toLowerCase() === baseName.toLowerCase()
	      );

	    return platformMatch && qtyMatch && (skuMatch || nameMatch);
	  });
	}

	function money(n: number) {
	  return `$${Number(n || 0).toFixed(2)}`;
	}

	async function handleCsvFile(file: File) {
	  const text = await file.text();

	  setCsvText(text);
	  setCsvPreview(null);
	  setCsvError(null);
	}

async function previewCsvImport() {
  if (!canManage) return;
  if (!csvText.trim()) {
    setCsvError("Upload a CSV first.");
    return;
  }

  try {
    setCsvError(null);

    const res = await fetchApi("/v1/product-costs/import/preview", {
      method: "POST",
      body: JSON.stringify({
        csv: csvText,
      }),
    });

    setCsvPreview(res);
  } catch (err: any) {
    setCsvError(err.message || "Preview failed");
  }
}

async function importCsvCosts() {
  if (!canManage) return;
  if (!csvText.trim()) {
    setCsvError("Upload a CSV first.");
    return;
  }

  try {
    setCsvImporting(true);
    setCsvError(null);

    await fetchApi("/v1/product-costs/import", {
      method: "POST",
      body: JSON.stringify({
        csv: csvText,
      }),
    });

    setCsvText("");
    setCsvPreview(null);

    await load();
  } catch (err: any) {
    setCsvError(err.message || "Import failed");
  } finally {
    setCsvImporting(false);
  }
}

  const fetchApi = React.useCallback(async (path: string, init?: RequestInit) => {
    const suffix = path === "/v1/product-catalog" ? "catalog" : path.replace("/v1/product-costs/", "");
    const res = await fetch(`/api/product-costs/${suffix}?organization_id=${encodeURIComponent(organizationId)}`, { ...init, cache: "no-store", credentials: "same-origin", headers: { "content-type": "application/json" } });
    const data = await res.json();
    if (!res.ok || data?.ok !== true || data.organizationId !== organizationId) throw new Error("Organization product costs are unavailable. No successful save has been confirmed.");
    return data;
  }, [organizationId]);
  const load = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const result = await fetchApi("/v1/product-catalog");
      setProducts(result.products);
      setRules(result.rules);
    } catch {
      setProducts([]);
      setRules([]);
      setLoadError("Organization product costs are unavailable. No shared or unassigned rules have been substituted.");
    } finally { setLoading(false); }
  }, [fetchApi]);
  React.useEffect(() => { void load(); }, [load]);

  const configuredProducts = new Set(
    rules.map((r) => `${r.platform || ""}|${r.sku || ""}|${r.product_name || ""}`),
  );

  const totalProducts = products.length;

  const configuredCount = products.filter((p) =>
    configuredProducts.has(`${p.platform}|${p.sku || ""}|${p.name || ""}`),
  ).length;

  const missingCount = totalProducts - configuredCount;

  const productsWithCosts = products.map(p => ({ ...p, base_name: normalizeBaseProductName(p.name), package_quantity: detectPackageQuantity(p.name, p.sku), cost_rule: findCostRule(p, rules) }));

const groupedProducts = productsWithCosts.reduce((acc: any[], p) => {
  const key = `${p.platform}|${p.sku || ""}|${p.base_name}`;

  let group = acc.find((g) => g.key === key);

  if (!group) {
    group = {
      key,
      platform: p.platform,
      name: p.base_name,
      sku: p.sku,
      products: [],
      has_cost: false,
    };

    acc.push(group);
  }

  group.products.push(p);
  group.has_cost = group.has_cost || Boolean(p.cost_rule);

  return acc;
}, []);

  function openCostModal(product: CatalogProduct) {
    setEditingRule(null);
    setSelectedProduct(product);
    setCurrency("USD");
    setMutationError(null);
    setProductType(inferProductType(product));
    setPackageQuantity(inferPackageQuantity(product.name || ""));
    setPackageCost("");
    setShippingCost("");
    setShippingPerOrder(false);
  }

  async function saveCostRule() {
    if (!canManage) return;
    setMutationError(null);
    if (!packageCost.trim() || !Number.isFinite(Number(packageCost)) || Number(packageCost) < 0 || !isProductCostCurrency(currency)) { setMutationError("Enter a valid package cost and currency. Missing costs cannot be saved as zero."); return; }
    if (!shippingCost.trim() || !Number.isFinite(Number(shippingCost)) || Number(shippingCost) < 0) {
      setMutationError("Enter an explicit shipping cost, including 0 when verified. Blank shipping is unavailable and cannot be saved as zero."); return;
    }
    if (!Number.isSafeInteger(packageQuantity) || packageQuantity <= 0) { setMutationError("Enter a positive whole package quantity."); return; }
	  if (!selectedProduct && !editingRule) return;

	  setSaving(true);

	  try {
	    const isEditing = Boolean(editingRule);

	    await fetchApi(
	      isEditing
	        ? "/v1/product-costs/rules/update"
	        : "/v1/product-costs/rules",
	      {
	        method: "POST",
	        body: JSON.stringify({
	          id: editingRule?.id,
	          platform: selectedProduct?.platform || editingRule?.platform,
	          product_name: selectedProduct?.name || editingRule?.product_name,
	          sku: selectedProduct?.sku || editingRule?.sku,
	          product_type: productType,
	          package_quantity: packageQuantity,
	          package_cost: Number(packageCost || 0),
	          shipping_cost: Number(shippingCost),
              shipping_basis: shippingPerOrder ? "per_order" : null,
	          allow_unit_fallback: false,
	          currency,
	          is_active: true,
	        }),
	      },
	    );

	    setSelectedProduct(null);
	    setEditingRule(null);
	    await load();
	  } catch { setMutationError("Cost save failed or its outcome is unconfirmed. No automatic retry was made."); } finally {
	    setSaving(false);
	  }
	}

  async function deleteCostRule(id: number) {
    if (!canManage) return;
	  const confirmed = window.confirm(
	    "Delete this cost rule? This cannot be undone.",
	  );

	  if (!confirmed) return;

	  await fetchApi("/v1/product-costs/rules/delete", {
	    method: "POST",
	    body: JSON.stringify({ id }),
	  });

	  await load();
	}

  return (
    <fieldset disabled={!canManage} className="p-6 space-y-6 min-w-0">
      <div>
        <h1 className="text-2xl font-semibold">Product Costs</h1>
        <p className="text-sm text-slate-500">
          Maintain organization-owned product and package cost inputs. These inputs do not certify profit or financial completeness.
        </p>
      </div>

      {mutationError && !selectedProduct && !editingRule && <p role="alert">{mutationError}</p>}
      {!canManage && <p>Read-only product costs. Cost management requires an explicit Organization permission.</p>}
      {loadError ? <p role="alert">{loadError}</p> : loading ? (
        <div className="rounded-xl border p-6">Loading...</div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <MetricCard label="Products Discovered" value={totalProducts} />
            <MetricCard label="With Cost Rules" value={configuredCount} />
            <MetricCard label="Missing Cost Rules" value={missingCount} />
            <MetricCard label="Existing Cost Rules" value={rules.length} />
          </div>

		  <div className="rounded-xl border p-4">
			  <div className="flex items-center justify-between">
			    <div>
			      <h2 className="text-lg font-semibold">
			        Bulk Import Product Costs
			      </h2>

			      <p className="text-sm text-slate-500">
			        Upload a CSV and import hundreds of product
			        cost rules at once.
			      </p>
			    </div>

			    <button
			      className="rounded-md border px-3 py-2 text-sm"
			      onClick={downloadCsvTemplate}
			    >
			      Download Template
			    </button>
			  </div>

			  <div className="mt-4">
			    <input
			      type="file"
			      accept=".csv"
			      onChange={(e) => {
			        const file = e.target.files?.[0];
			        if (file) {
			          handleCsvFile(file);
			        }
			      }}
			    />
			  </div>

			  {csvError && (
			    <div className="mt-4 rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-700">
			      {csvError}
			    </div>
			  )}

			  {csvText && (
			    <div className="mt-4 flex gap-2">
			      <button
			        className="rounded-md border px-3 py-2 text-sm"
			        onClick={previewCsvImport}
			      >
			        Preview Import
			      </button>

			      <button
			        className="rounded-md bg-black px-3 py-2 text-sm text-white"
			        onClick={importCsvCosts}
			        disabled={csvImporting}
			      >
			        {csvImporting ? "Importing..." : "Import Costs"}
			      </button>
			    </div>
			  )}

			  {csvPreview && (
			    <div className="mt-4 rounded-md border p-3 text-sm">
			      <div>
			        Rows Found:{" "}
			        <strong>{csvPreview.total_rows}</strong>
			      </div>

			      <div>
			        New Rules:{" "}
			        <strong>{csvPreview.new_rules}</strong>
			      </div>

			      <div>
			        Updates:{" "}
			        <strong>{csvPreview.updates}</strong>
			      </div>
			    </div>
			  )}
			</div>

          <div className="rounded-xl border p-4">
            <h2 className="mb-1 text-lg font-semibold">Product Catalog</h2>
            <p className="mb-4 text-sm text-slate-500">
              Organization-scoped observed products. Costs are inputs; financial results require separate reconciliation.
            </p>

            <div className="overflow-auto">
              <table className="min-w-full text-sm">
                <thead>
				  <tr>
				    <th className="text-left p-2">Platform</th>
				    <th className="text-left p-2">Product</th>
				    <th className="text-left p-2">SKU</th>


				    <th className="text-left p-2">Package Cost</th>
				    <th className="text-left p-2">Shipping</th>


				    <th className="text-left p-2">Status</th>
				    <th className="text-left p-2">Action</th>
				  </tr>
				</thead>

                <tbody>
                  {groupedProducts.map((p) => {

				  return (
                      <tr
						  key={p.key || `${p.platform}-${p.sku || ""}-${p.name || ""}`}
						  className="border-t"
						>
                        <td className="p-2">{p.platform}</td>
						<td className="p-2">{p.name}</td>
						<td className="p-2">{p.sku || "—"}</td>


						<td className="p-2">{p.products[0]?.cost_rule ? `${p.products[0].cost_rule.currency} ${p.products[0].cost_rule.package_cost}` : "Unavailable"}</td>
						<td className="p-2">{p.products[0]?.cost_rule ? `${p.products[0].cost_rule.currency} ${p.products[0].cost_rule.shipping_cost ?? "Unavailable"}` : "Unavailable"}</td>


						<td className="p-2">
						  {p.has_cost ? (
						    <span className="rounded-full bg-green-100 px-2 py-1 text-xs text-green-700">
						      Cost Set
						    </span>
						  ) : (
						    <span className="rounded-full bg-yellow-100 px-2 py-1 text-xs text-yellow-700">
						      Missing Cost
						    </span>
						  )}
						</td>
                        <td className="p-2">
                          <button
							  className="rounded-md border px-3 py-1 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
							  onClick={() => {
                              const configured = p.products.find((product: any) => product.cost_rule)?.cost_rule;
                              if (configured) openEditRule(configured); else openCostModal(p.products[0]);
                            }}
							>
							  {p.has_cost ? "Edit Cost" : "Set Cost"}
						  </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border p-4">
            <h2 className="mb-4 text-lg font-semibold">Existing Cost Rules</h2>
            <p>Only organization-owned rules are shown. Unassigned legacy rules are not included.</p>

            <div className="overflow-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr>
                    <th className="text-left p-2">Product</th>
                    <th className="text-left p-2">SKU</th>
                    <th className="text-left p-2">Type</th>
                    <th className="text-left p-2">Qty</th>
                    <th className="text-left p-2">Cost</th>
                    <th className="text-left p-2">Shipping</th>
                    <th className="text-left p-2">Action</th>
                  </tr>
                </thead>

                <tbody>
                  {rules.map((rule) => (
				  <tr key={rule.id} className="border-t">
				    <td className="p-2">{rule.product_name}</td>
				    <td className="p-2">{rule.sku || "—"}</td>
				    <td className="p-2">{formatProductType(rule.product_type)}</td>
				    <td className="p-2">{rule.package_quantity}x</td>
				    <td className="p-2">{rule.currency} {Number(rule.package_cost).toFixed(2)}</td>
				    <td className="p-2">{rule.currency} {rule.shipping_cost == null ? "Unavailable" : Number(rule.shipping_cost).toFixed(2)}</td>
				    <td className="p-2">
					  <button
					    className="mr-2 rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-100 dark:border-slate-600 dark:hover:bg-slate-800"
					    onClick={() => openEditRule(rule)}
					  >
					    Edit
					  </button>

					  <button
					    className="rounded-md border border-red-300 px-3 py-1 text-sm text-red-600 hover:bg-red-50"
					    onClick={() => deleteCostRule(rule.id)}
					  >
					    Delete
					  </button>
					</td>
				  </tr>
				))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {(selectedProduct || editingRule) && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div role="dialog" aria-modal="true" aria-label="Product cost" className="w-full max-w-xl rounded-xl border bg-white p-6 shadow-xl dark:bg-ink">
            <div className="mb-4">
              <h2 className="text-xl font-semibold">
				  {editingRule ? "Edit Product Cost" : "Set Product Cost"}
			  </h2>
              <p className="text-sm text-slate-500">
                Create a cost rule for this product.
              </p>
            </div>

            <label className="mb-4 grid gap-1 text-sm">
              Currency
              <select aria-label="Currency" className="rounded-md border px-3 py-2 dark:bg-ink" value={isProductCostCurrency(currency) ? currency : ""} onChange={event => setCurrency(event.target.value)}>
                {!isProductCostCurrency(currency) && <option value="" disabled>Select a supported currency</option>}
                {PRODUCT_COST_CURRENCIES.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
              </select>
              {!isProductCostCurrency(currency) && <span>Saved currency: {currency || "Unavailable"}. It has not been changed. Select USD, GBP or EUR to save an edit.</span>}
            </label>
            {mutationError && <p role="alert" className="mb-4 text-sm text-red-600">{mutationError}</p>}
            <div className="mb-4 rounded-lg border p-3 text-sm">
              <div className="font-semibold">
				  {selectedProduct?.name ||
				    editingRule?.product_name ||
				    "—"}
			  </div>
              <div className="mt-1 text-slate-500">
				  Platform: {selectedProduct?.platform || editingRule?.platform || "—"} · SKU:{" "}
				  {selectedProduct?.sku || editingRule?.sku || "—"} · Product ID:{" "}
				  {selectedProduct?.external_product_id || "—"}
			  </div>
            </div>

            <div className="grid gap-4">
              <label className="grid gap-1 text-sm">
                Product Type
                <select
                  className="rounded-md border bg-white px-3 py-2 dark:bg-slate-900"
                  value={productType}
                  onChange={(e) => setProductType(e.target.value as ProductType)}
                >
                  <option value="physical">Physical Product</option>
                  <option value="digital">Digital Product</option>
                  <option value="warranty">Warranty</option>
                  <option value="shipping">Shipping</option>
                  <option value="upsell">Upsell</option>
                  <option value="order_bump">Order Bump</option>
                  <option value="service">Service</option>
                </select>
              </label>

              <label className="grid gap-1 text-sm">
                Package Quantity
                <input
                  className="rounded-md border px-3 py-2"
                  type="number"
                  min="1"
                  value={packageQuantity}
                  onChange={(e) => setPackageQuantity(Number(e.target.value || 1))}
                />
              </label>

              <label className="grid gap-1 text-sm">
                Product Cost
                <input
                  className="rounded-md border px-3 py-2"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="0.00"
                  value={packageCost}
                  onChange={(e) => setPackageCost(e.target.value)}
                />
              </label>

              {(
                <label className="grid gap-1 text-sm">
                  Shipping expense per order
                  <input
                    className="rounded-md border px-3 py-2"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Required; enter 0 only when verified"
                    value={shippingCost}
                    onChange={(e) => setShippingCost(e.target.value)}
                  />
                </label>
              )}
              <label className="text-sm">
                    <input type="checkbox" checked={shippingPerOrder} onChange={(e) => setShippingPerOrder(e.target.checked)} />{" "}
                    Apply this expense once per order
              </label>
              <p className="text-xs">A positive expense needs a confirmed basis to appear in reporting. For orders with multiple products, the highest configured shipping expense applies once.</p>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
				  className="rounded-md border px-4 py-2"
				  onClick={() => {
				    setSelectedProduct(null);
				    setEditingRule(null);
				  }}
				  disabled={saving}
				>
				  Cancel
			</button>

              <button
                className="rounded-md bg-black px-4 py-2 text-white disabled:opacity-60 dark:bg-white dark:text-black"
                onClick={saveCostRule}
                disabled={saving}
              >
                {saving
				  ? "Saving..."
				  : editingRule
				    ? "Save Changes"
				    : "Save Rule"}
              </button>
            </div>
          </div>
        </div>
      )}
    </fieldset>
  );
}

function MetricCard({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="rounded-xl border p-4">
      <div className="text-sm text-slate-500">{label}</div>
      <div className="mt-2 text-2xl font-semibold">{value}</div>
    </div>
  );
}

function shouldShowShipping(type: ProductType) {
  return type === "physical" || type === "upsell" || type === "order_bump";
}

function inferPackageQuantity(name: string) {
  const match = name.match(/^\s*(\d+)\s*x/i);
  return match ? Number(match[1]) : 1;
}

function inferProductType(product: CatalogProduct): ProductType {
  const name = `${product.name || ""} ${product.sku || ""}`.toLowerCase();

  if (name.includes("warranty")) return "warranty";
  if (name.includes("shipping")) return "shipping";
  if (name.includes("digital")) return "digital";
  if (name.includes("bump")) return "order_bump";
  if (name.includes("upsell")) return "upsell";

  return "physical";
}

function formatProductType(type: ProductType) {
  return type
    .replace("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

