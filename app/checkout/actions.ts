"use server";

import { headers } from "next/headers";
import { after } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendCheckoutEmail } from "@/lib/email";
import { SITE_ORIGINS, SITE_URL } from "@/lib/env";
import { buildCartWhatsAppUrl } from "@/lib/contact";
import { formatOrderRef } from "@/lib/orderRef";
import type {
  CartItemIssue,
  CheckoutIntentResult,
  VerifiedCartItem,
} from "@/lib/checkout-types";

const MAX_ITEMS = 50;
const MAX_NAME = 200;
const MAX_QTY = 999;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 5 intents per IP per 60s. Backed by the rate_limit_check Postgres RPC so the
// limit is consistent across serverless instances.
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_SECONDS = 60;

type SanitizedInput = {
  items: VerifiedCartItem[];
  invalidItems: Array<{ id: string; name: string }>;
};

async function rateLimitOk(ip: string): Promise<boolean> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("rate_limit_check", {
    p_bucket: "checkout_intent",
    p_key: ip,
    p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
    p_max: RATE_LIMIT_MAX,
  });
  if (error) {
    // Fail closed: a flaky RPC must not become a bypass for the limiter.
    console.error("rate_limit_check failed; failing closed", error);
    return false;
  }
  return data === true;
}

function clientIp(h: Headers): string {
  const xff = h.get("x-forwarded-for");
  if (xff) return xff.split(",")[0]!.trim();
  return h.get("x-real-ip") ?? "unknown";
}

function originAllowed(h: Headers): boolean {
  const origin = h.get("origin");
  if (!origin) return false;
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }

  if (SITE_ORIGINS.includes(parsed.origin)) return true;

  // Allow localhost in development so local testing works without mutating SITE_URL.
  if (
    process.env.NODE_ENV !== "production" &&
    (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
  ) {
    return true;
  }

  // Allow Vercel preview deployment hosts when running in preview environments.
  if (process.env.VERCEL_ENV === "preview") {
    const previewHosts = [
      process.env.VERCEL_URL,
      process.env.VERCEL_BRANCH_URL,
    ].filter((v): v is string => Boolean(v));
    if (previewHosts.includes(parsed.host)) return true;
  }

  return false;
}

function sanitize(input: unknown): SanitizedInput | null {
  if (!input || typeof input !== "object") return null;
  const obj = input as Record<string, unknown>;
  const rawItems = Array.isArray(obj.items) ? obj.items : null;
  if (!rawItems || rawItems.length === 0 || rawItems.length > MAX_ITEMS) {
    return null;
  }

  // Collapse duplicate product IDs by summing qty while preserving insertion
  // order. Separate malformed non-UUID IDs so Postgres .in("id", ids) never
  // errors with 22P02 and the buyer still gets a clean cart_changed response.
  const byId = new Map<string, VerifiedCartItem>();
  const invalidItems: Array<{ id: string; name: string }> = [];

  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const id = typeof r.id === "string" ? r.id.trim().slice(0, 64) : null;
    const slug =
      typeof r.slug === "string" && r.slug.trim().length > 0
        ? r.slug.trim().slice(0, 200)
        : null;
    const name =
      typeof r.name === "string" ? r.name.trim().slice(0, MAX_NAME) : null;
    const lineName =
      typeof r.lineName === "string" ? r.lineName.trim().slice(0, MAX_NAME) : "";
    const price =
      typeof r.price === "number" && Number.isFinite(r.price) ? r.price : null;
    const currency =
      r.currency === "USD" || r.currency === "ARS" ? r.currency : null;
    const qty =
      typeof r.qty === "number" &&
      Number.isInteger(r.qty) &&
      r.qty > 0 &&
      r.qty <= MAX_QTY
        ? r.qty
        : null;

    if (!id || !name || price == null || !currency || qty == null) return null;

    if (!UUID_RE.test(id)) {
      invalidItems.push({ id, name });
      continue;
    }

    const existing = byId.get(id);
    if (existing) {
      const mergedQty = existing.qty + qty;
      if (mergedQty > MAX_QTY) return null;
      existing.qty = mergedQty;
    } else {
      byId.set(id, { id, slug, name, lineName, price, currency, qty });
    }
  }

  return { items: Array.from(byId.values()), invalidItems };
}

type ProductRow = {
  id: string;
  slug: string | null;
  name: string;
  price: number | string;
  currency: "ARS" | "USD";
  status: "draft" | "available" | "reserved" | "sold";
  stock_qty: number | null;
  product_line: { name: string } | { name: string }[] | null;
};

function getLineName(rel: ProductRow["product_line"]): string {
  if (!rel) return "";
  const one = Array.isArray(rel) ? rel[0] : rel;
  return one?.name ?? "";
}

type VerifyResult =
  | {
      ok: true;
      items: VerifiedCartItem[];
      totals: Record<string, number>;
    }
  | {
      ok: false;
      code: "cart_changed";
      issues: CartItemIssue[];
      syncedItems: VerifiedCartItem[];
      totals: Record<string, number>;
    }
  | {
      ok: false;
      code: "server_error";
    };

// Re-validate the entire cart against Postgres in one pass. Returns all
// unavailable, stock-clamped, or repriced items together so the buyer can
// review and confirm their updated cart in a single step.
async function verifyAgainstDb(client: SanitizedInput): Promise<VerifyResult> {
  const issues: CartItemIssue[] = [];
  for (const bad of client.invalidItems) {
    issues.push({ id: bad.id, name: bad.name, kind: "removed" });
  }

  const ids = client.items.map((i) => i.id);
  const byId = new Map<string, ProductRow>();

  if (ids.length > 0) {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("products")
      .select(
        "id, slug, name, price, currency, status, stock_qty, product_line:product_lines(name)",
      )
      .in("id", ids);
    if (error || !data) {
      console.error("checkout: product lookup failed", error);
      return { ok: false, code: "server_error" };
    }
    for (const row of data as unknown as ProductRow[]) {
      byId.set(row.id, row);
    }
  }

  const syncedItems: VerifiedCartItem[] = [];
  const totals: Record<string, number> = {};

  for (const it of client.items) {
    const p = byId.get(it.id);
    if (!p) {
      issues.push({ id: it.id, name: it.name, kind: "removed" });
      continue;
    }

    const availableStock =
      typeof p.stock_qty === "number" && Number.isFinite(p.stock_qty)
        ? Math.max(0, Math.floor(p.stock_qty))
        : 0;

    if (p.status !== "available" || availableStock <= 0) {
      issues.push({
        id: p.id,
        name: p.name,
        kind: "unavailable",
        status: p.status === "available" ? undefined : p.status,
      });
      continue;
    }

    const dbPrice = Number(p.price);
    if (!Number.isFinite(dbPrice) || dbPrice <= 0) {
      issues.push({ id: p.id, name: p.name, kind: "no_price" });
      continue;
    }

    let verifiedQty = it.qty;
    if (it.qty > availableStock) {
      verifiedQty = availableStock;
      issues.push({
        id: p.id,
        name: p.name,
        kind: "insufficient_stock",
        requestedQty: it.qty,
        availableQty: availableStock,
      });
    }

    if (Math.abs(dbPrice - it.price) > 0.001 || p.currency !== it.currency) {
      issues.push({
        id: p.id,
        name: p.name,
        kind: "price_changed",
        oldPrice: it.price,
        oldCurrency: it.currency,
        newPrice: dbPrice,
        newCurrency: p.currency,
      });
    }

    syncedItems.push({
      id: p.id,
      slug: p.slug,
      name: p.name,
      lineName: getLineName(p.product_line),
      price: dbPrice,
      currency: p.currency,
      qty: verifiedQty,
    });
    totals[p.currency] = (totals[p.currency] ?? 0) + dbPrice * verifiedQty;
  }

  if (issues.length > 0 || syncedItems.length === 0) {
    return {
      ok: false,
      code: "cart_changed",
      issues,
      syncedItems,
      totals,
    };
  }

  return { ok: true, items: syncedItems, totals };
}

function isUndefinedColumnError(err: { code?: string } | null): boolean {
  return err?.code === "42703";
}

async function deliverCheckoutNotification(
  payload: { items: VerifiedCartItem[]; totals: Record<string, number> },
  intentId: string,
  ref: string,
): Promise<void> {
  const emailRes = await sendCheckoutEmail(payload, intentId, {
    idempotencyKey: `checkout-intent-${intentId}`,
  });

  if (emailRes.ok) {
    const admin = createAdminClient();
    const sentAt = new Date().toISOString();
    const { error } = await admin
      .from("checkout_intents")
      .update({ email_sent_at: sentAt, email_error: null })
      .eq("id", intentId);

    if (error && isUndefinedColumnError(error)) {
      const { error: fallbackErr } = await admin
        .from("checkout_intents")
        .update({ email_sent_at: sentAt })
        .eq("id", intentId);
      if (fallbackErr) {
        console.error("checkout_intents email_sent_at update failed", {
          intentId,
          ref,
          emailId: emailRes.emailId,
          error: fallbackErr,
        });
      }
    } else if (error) {
      console.error("checkout_intents email_sent_at update failed", {
        intentId,
        ref,
        emailId: emailRes.emailId,
        error,
      });
    }
    return;
  }

  if (emailRes.skipped) return;

  console.error("checkout_intents email send failed", {
    intentId,
    ref,
    error: emailRes.error,
    raw: emailRes.raw,
  });

  const admin = createAdminClient();
  const { error: recordErr } = await admin
    .from("checkout_intents")
    .update({ email_error: emailRes.error.slice(0, 500) })
    .eq("id", intentId);

  if (recordErr && !isUndefinedColumnError(recordErr)) {
    console.error("checkout_intents email_error update failed", {
      intentId,
      ref,
      error: recordErr,
    });
  }
}

export async function recordCheckoutIntent(
  raw: unknown,
): Promise<CheckoutIntentResult> {
  const client = sanitize(raw);
  if (!client) return { ok: false, code: "invalid_payload" };

  const h = await headers();
  if (!originAllowed(h)) {
    return { ok: false, code: "forbidden_origin" };
  }
  const ip = clientIp(h);
  if (!(await rateLimitOk(ip))) {
    return { ok: false, code: "rate_limited" };
  }

  const verified = await verifyAgainstDb(client);
  if (!verified.ok) return verified;

  const userAgent = h.get("user-agent")?.slice(0, 500) ?? null;
  const referrer = h.get("referer")?.slice(0, 500) ?? null;

  const admin = createAdminClient();
  const { data: inserted, error } = await admin
    .from("checkout_intents")
    .insert({
      items: verified.items,
      totals: verified.totals,
      user_agent: userAgent,
      referrer,
    })
    .select("id")
    .single();

  if (error || !inserted) {
    console.error("checkout_intents insert failed", error);
    return { ok: false, code: "server_error" };
  }

  const id = (inserted as { id: string }).id;
  const ref = formatOrderRef(id);
  const waUrl = buildCartWhatsAppUrl(
    verified.items,
    verified.totals,
    SITE_URL,
    ref,
  );

  // Send notification email post-response via Next.js after() so WhatsApp
  // handoff isn't delayed by Resend latency while waitUntil guarantees delivery.
  after(async () => {
    await deliverCheckoutNotification(
      { items: verified.items, totals: verified.totals },
      id,
      ref,
    );
  });

  return {
    ok: true,
    id,
    ref,
    items: verified.items,
    totals: verified.totals,
    waUrl,
  };
}
