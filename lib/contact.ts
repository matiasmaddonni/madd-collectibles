import { formatPrice, type SupportedCurrency } from "@/lib/format";

const PLACEHOLDER_WA_NUMBER = "5491100000000";
const VALID_WA_RE = /^[0-9]{10,15}$/;

let warnedInvalidWa = false;

function resolveWaNumber(): string {
  // Direct dot-access so Next.js inlines NEXT_PUBLIC_WA_NUMBER in client builds.
  const digits = (process.env.NEXT_PUBLIC_WA_NUMBER ?? "").replace(/[^0-9]/g, "");
  const valid = VALID_WA_RE.test(digits) && digits !== PLACEHOLDER_WA_NUMBER;
  if (valid) return digits;

  const isVercelProd =
    process.env.VERCEL_ENV === "production" ||
    process.env.NEXT_PUBLIC_VERCEL_ENV === "production";

  if (isVercelProd) {
    throw new Error(
      "NEXT_PUBLIC_WA_NUMBER must be configured as a 10-15 digit phone number (not the placeholder 5491100000000)",
    );
  }
  if (!warnedInvalidWa) {
    warnedInvalidWa = true;
    console.warn(
      "[contact] NEXT_PUBLIC_WA_NUMBER is missing or still set to the placeholder. WhatsApp links are disabled in non-production builds.",
    );
  }
  return "";
}

export const WA_NUMBER = resolveWaNumber();

export function waLink(text?: string): string {
  if (!WA_NUMBER) return "#whatsapp-not-configured";
  const base = `https://wa.me/${WA_NUMBER}`;
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

export type WhatsAppCartItem = {
  name: string;
  slug: string | null;
  price: number;
  currency: SupportedCurrency;
  qty: number;
};

export function buildCartWhatsAppMessage(
  items: WhatsAppCartItem[],
  totals: Record<string, number>,
  siteUrl: string,
  orderRef?: string,
): string {
  const lines = items
    .map((i) => {
      const subtotal = formatPrice(i.price * i.qty, i.currency);
      const head =
        i.qty > 1
          ? `• ${i.name} ×${i.qty}: ${subtotal} (${formatPrice(i.price, i.currency)} c/u)`
          : `• ${i.name}: ${subtotal}`;
      const url = i.slug ? `\n  ${siteUrl}/products/${i.slug}` : "";
      return `${head}${url}`;
    })
    .join("\n");

  const totalsStr = Object.entries(totals)
    .filter(([, amt]) => typeof amt === "number" && amt > 0)
    .map(([cur, amt]) => formatPrice(amt, cur as SupportedCurrency))
    .join(" + ");

  const greeting = orderRef
    ? `Hola MADD! Quiero coordinar la compra del pedido #${orderRef}:`
    : "Hola MADD! Quiero coordinar la compra de:";

  return `${greeting}\n\n${lines}\n\nTotal: ${totalsStr}`;
}

export function buildCartWhatsAppUrl(
  items: WhatsAppCartItem[],
  totals: Record<string, number>,
  siteUrl: string,
  orderRef?: string,
): string {
  return waLink(buildCartWhatsAppMessage(items, totals, siteUrl, orderRef));
}
