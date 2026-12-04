export type SupportedCurrency = "ARS" | "USD";

// Both currencies display as whole units. Normalize floating-point noise to 2
// decimals before ceiling USD (99.99 -> 100, while 100.00000000000001 stays
// 100 instead of jumping to 101).
export function formatPrice(amount: number, currency: SupportedCurrency) {
  const normalized = Math.round(amount * 100) / 100;
  const value =
    currency === "USD" ? Math.ceil(normalized) : Math.round(normalized);
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}
