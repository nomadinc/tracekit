export const PRODUCT_COST_CURRENCIES = [
  { code: "USD", label: "USD — US Dollar ($)" },
  { code: "GBP", label: "GBP — British Pound (£)" },
  { code: "EUR", label: "EUR — Euro (€)" },
] as const;
export function isProductCostCurrency(value: unknown): value is "USD" | "GBP" | "EUR" {
  return typeof value === "string" && PRODUCT_COST_CURRENCIES.some(option => option.code === value);
}
