import "server-only";
import { Resend } from "resend";
import { formatPrice, type SupportedCurrency } from "@/lib/format";
import { formatOrderRef } from "@/lib/orderRef";
import { SITE_URL } from "@/lib/env";

let cached: Resend | null = null;

function trimmedEnv(value: string | undefined): string {
  return value ? value.trim() : "";
}

export function getResend(): Resend | null {
  if (cached) return cached;
  const key = trimmedEnv(process.env.RESEND_API_KEY);
  if (!key) return null;
  cached = new Resend(key);
  return cached;
}

export function isEmailConfigured(): boolean {
  return Boolean(
    trimmedEnv(process.env.RESEND_API_KEY) &&
      trimmedEnv(process.env.CHECKOUT_NOTIFY_EMAIL),
  );
}

export const EMAIL_FROM =
  trimmedEnv(process.env.RESEND_FROM) || "MADD <onboarding@resend.dev>";

export function getEmailTo(): string {
  return trimmedEnv(process.env.CHECKOUT_NOTIFY_EMAIL);
}

export type EmailOrderItem = {
  id: string;
  slug: string | null;
  name: string;
  lineName?: string;
  price: number;
  salePrice?: number | null;
  currency: SupportedCurrency;
  qty: number;
};

export type EmailOrderPayload = {
  items: EmailOrderItem[];
  totals: Record<string, number>;
};

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function renderCheckoutEmail(
  intent: EmailOrderPayload,
  intentId: string,
): { subject: string; html: string; text: string; ref: string } {
  const ref = formatOrderRef(intentId);
  const totalUnits = intent.items.reduce((sum, i) => sum + (i.qty || 1), 0);
  const unitLabel = totalUnits === 1 ? "figura" : "figuras";

  const lines = intent.items
    .map((i) => {
      const qty = i.qty || 1;
      const unitPrice = i.salePrice ?? i.price;
      const subtotal = formatPrice(unitPrice * qty, i.currency);
      const head =
        qty > 1
          ? `• ${i.name} ×${qty}: ${subtotal} (${formatPrice(unitPrice, i.currency)} c/u)`
          : `• ${i.name}: ${subtotal}`;
      const url = i.slug
        ? `\n  ${SITE_URL}/products/${encodeURIComponent(i.slug)}`
        : "";
      return `${head}${url}`;
    })
    .join("\n");

  const totalsEntries = Object.entries(intent.totals).filter(
    ([, amt]) => typeof amt === "number" && Number.isFinite(amt) && amt > 0,
  );
  const totalsStr =
    totalsEntries.length > 0
      ? totalsEntries
          .map(([cur, amt]) => formatPrice(amt, cur as SupportedCurrency))
          .join(" + ")
      : "Sin total";

  const adminUrl = `${SITE_URL}/admin/orders`;
  const subject = `Pedido #${ref} (${totalUnits} ${unitLabel})`;
  const text = `Nuevo pedido #${ref}\nRef: ${ref} · ID: ${intentId}\n\n${lines}\n\nTotal: ${totalsStr}\n\nAdministrar pedidos: ${adminUrl}`;

  const htmlLines = intent.items
    .map((i) => {
      const qty = i.qty || 1;
      const unitPrice = i.salePrice ?? i.price;
      const subtotal = formatPrice(unitPrice * qty, i.currency);
      const nameHtml = i.slug
        ? `<a href="${escapeHtml(`${SITE_URL}/products/${encodeURIComponent(i.slug)}`)}" style="color:#111;text-decoration:underline">${escapeHtml(i.name)}</a>`
        : escapeHtml(i.name);
      const lineSub = i.lineName
        ? ` <span style="color:#666;font-size:12px">(${escapeHtml(i.lineName)})</span>`
        : "";
      const qtySuffix =
        qty > 1
          ? ` ×${qty}: ${escapeHtml(subtotal)} <span style="color:#666;font-size:12px">(${escapeHtml(formatPrice(unitPrice, i.currency))} c/u)</span>`
          : `: ${escapeHtml(subtotal)}`;
      return `<li style="margin-bottom:6px"><strong>${nameHtml}</strong>${lineSub}${qtySuffix}</li>`;
    })
    .join("");

  const html = `
    <div style="font-family:system-ui,sans-serif;color:#111;line-height:1.5">
      <h2 style="margin:0 0 4px">Nuevo pedido #${escapeHtml(ref)}</h2>
      <p style="color:#666;font-size:12px;margin:0 0 16px">Ref: ${escapeHtml(ref)} · ID: ${escapeHtml(intentId)}</p>
      <ul style="padding-left:20px;margin:0 0 16px">${htmlLines}</ul>
      <p style="margin:0 0 16px"><strong>Total:</strong> ${escapeHtml(totalsStr)}</p>
      <p style="margin:0"><a href="${escapeHtml(adminUrl)}" style="color:#111">Abrir cola de pedidos en /admin/orders</a></p>
    </div>
  `;

  return { subject, html, text, ref };
}

export type SendCheckoutEmailResult =
  | { ok: true; emailId: string }
  | { ok: false; skipped: true }
  | { ok: false; skipped?: false; error: string; raw?: unknown };

function formatResendError(err: {
  statusCode?: number | null;
  name?: string;
  message?: string;
}): string {
  const status = err.statusCode != null ? `[${err.statusCode}] ` : "";
  const name = err.name ? `${err.name}: ` : "";
  const msg = err.message || "Unknown Resend error";
  return `${status}${name}${msg}`;
}

export async function sendCheckoutEmail(
  intent: EmailOrderPayload,
  intentId: string,
  opts?: { idempotencyKey?: string },
): Promise<SendCheckoutEmailResult> {
  const resend = getResend();
  if (!resend) return { ok: false, skipped: true };

  const to = getEmailTo();
  if (!to) {
    return {
      ok: false,
      error: "CHECKOUT_NOTIFY_EMAIL is not configured while RESEND_API_KEY is set",
    };
  }

  try {
    const { subject, html, text } = renderCheckoutEmail(intent, intentId);
    const { data, error } = await resend.emails.send(
      {
        from: EMAIL_FROM,
        to,
        subject,
        html,
        text,
      },
      opts?.idempotencyKey ? { idempotencyKey: opts.idempotencyKey } : undefined,
    );

    if (error || !data?.id) {
      return {
        ok: false,
        error: error ? formatResendError(error) : "Resend returned no email id",
        raw: error,
      };
    }

    return { ok: true, emailId: data.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
      raw: err,
    };
  }
}
