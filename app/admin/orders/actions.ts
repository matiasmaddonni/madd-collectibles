"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/auth";
import { isEmailConfigured, sendCheckoutEmail } from "@/lib/email";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type IntentItem = {
  id: string;
  slug: string | null;
  name: string;
  lineName?: string;
  price: number;             // asking price at the time the cart was created
  salePrice?: number | null; // negotiated price; falls back to `price` when null
  currency: "ARS" | "USD";
  qty: number;
};

export type OrderConflict = {
  product_id: string;
  name?: string;
  issue: "missing" | "already_sold" | "draft" | "insufficient_stock";
  available?: number;
  requested?: number;
};

export type ActionResult =
  | { ok: true }
  | {
      ok: false;
      reason: string;
      code?: "conflict";
      conflicts?: OrderConflict[];
    };

type ApproveRpcResponse = {
  ok?: boolean;
  code?: string;
  reason?: string;
  slugs?: string[];
  conflicts?: OrderConflict[];
};

function revalidateOrderPaths(slugs: string[]): void {
  revalidatePath("/admin/orders");
  revalidatePath("/admin");
  revalidatePath("/admin/products");
  revalidatePath("/");
  revalidatePath("/catalogo");
  for (const slug of slugs) {
    if (slug) revalidatePath(`/products/${slug}`);
  }
}

function isUndefinedColumnError(err: { code?: string } | null): boolean {
  return err?.code === "42703";
}

// Approve a WhatsApp order atomically via the Postgres RPC
// `public.approve_checkout_intent` (migration 021). Locks the intent and all
// referenced products in deterministic UUID order inside a single transaction.
export async function approveOrder(
  intentId: string,
  allowConflicts = false,
): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!UUID_RE.test(intentId)) return { ok: false, reason: "Invalid id" };

  const admin = createAdminClient();
  const { data, error } = await admin.rpc("approve_checkout_intent", {
    p_intent_id: intentId,
    p_admin_id: user.id,
    p_allow_conflicts: allowConflicts,
  });

  if (error) {
    console.error("approveOrder RPC failed", error);
    return { ok: false, reason: "Could not approve order. Check server logs." };
  }

  const res = (data ?? {}) as ApproveRpcResponse;
  if (!res.ok) {
    return {
      ok: false,
      reason: res.reason ?? "Could not approve order",
      ...(res.code === "conflict"
        ? { code: "conflict" as const, conflicts: res.conflicts ?? [] }
        : {}),
    };
  }

  const slugs = Array.isArray(res.slugs)
    ? res.slugs.filter((s): s is string => typeof s === "string" && s.length > 0)
    : [];
  revalidateOrderPaths(slugs);
  return { ok: true };
}

// Apply admin-edited per-item sale prices on a pending or approved order.
// Asking price (`items[].price`) is preserved as the historical list price,
// while `salePrice` records the negotiated unit amount used by /admin revenue
// reconciliation once the order is approved. Totals are recomputed to stay in sync.
//
// Each row is `pricing__<intent_item_index>` in FormData, parsed as a
// non-negative number. Empty / NaN clears salePrice (reverts to asking price).
export async function updateOrderPricing(fd: FormData): Promise<ActionResult> {
  await requireAdmin();
  const intentId = String(fd.get("intentId") ?? "");
  if (!UUID_RE.test(intentId)) return { ok: false, reason: "Invalid id" };

  const admin = createAdminClient();
  const { data: row, error: getErr } = await admin
    .from("checkout_intents")
    .select("id, items, totals, status")
    .eq("id", intentId)
    .maybeSingle();
  if (getErr) {
    console.error("updateOrderPricing lookup failed", getErr);
    return { ok: false, reason: "Lookup failed" };
  }
  const intent = row as
    | {
        id: string;
        items: IntentItem[];
        totals: Record<string, number>;
        status: string;
      }
    | null;
  if (!intent) return { ok: false, reason: "Order not found" };
  // Allow editing pending OR approved orders so late-breaking discounts can be
  // recorded for the dashboard. Cancelled orders stay frozen.
  if (intent.status !== "pending" && intent.status !== "approved")
    return { ok: false, reason: `Order is ${intent.status}` };

  const items = (intent.items ?? []).map((it, i) => {
    const raw = fd.get(`pricing__${i}`);
    let salePrice: number | null = null;
    if (typeof raw === "string" && raw.trim() !== "") {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0) salePrice = n;
    }
    return { ...it, salePrice };
  });

  // Recompute per-currency totals using sale price × qty (fall back to
  // asking when salePrice is null).
  const totals: Record<string, number> = {};
  for (const it of items) {
    const unit = it.salePrice ?? it.price;
    const qty = it.qty || 1;
    const cur = it.currency;
    totals[cur] = (totals[cur] ?? 0) + unit * qty;
  }

  const { data: updated, error: upErr } = await admin
    .from("checkout_intents")
    .update({ items, totals })
    .eq("id", intentId)
    .in("status", ["pending", "approved"])
    .select("id")
    .maybeSingle();
  if (upErr) {
    console.error("updateOrderPricing save failed", upErr);
    return { ok: false, reason: "Could not save prices" };
  }
  if (!updated) {
    return { ok: false, reason: "Order is no longer editable" };
  }
  revalidateOrderPaths([]);
  return { ok: true };
}

// Cancel a pending order without touching inventory.
export async function cancelOrder(intentId: string): Promise<ActionResult> {
  const user = await requireAdmin();
  if (!UUID_RE.test(intentId)) return { ok: false, reason: "Invalid id" };

  const admin = createAdminClient();
  const { data: updated, error } = await admin
    .from("checkout_intents")
    .update({
      status: "cancelled",
      decided_at: new Date().toISOString(),
      decided_by: user.id,
    })
    .eq("id", intentId)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (error) {
    console.error("cancelOrder failed", error);
    return { ok: false, reason: "Could not cancel" };
  }
  if (!updated) {
    const { data: existing } = await admin
      .from("checkout_intents")
      .select("status")
      .eq("id", intentId)
      .maybeSingle();
    const status = (existing as { status?: string } | null)?.status;
    return {
      ok: false,
      reason: status ? `Order already ${status}` : "Order not found",
    };
  }
  revalidateOrderPaths([]);
  return { ok: true };
}

// Retry sending the owner notification email for an order whose email was not
// delivered (or failed via Resend).
export async function retryOrderEmail(intentId: string): Promise<ActionResult> {
  await requireAdmin();
  if (!UUID_RE.test(intentId)) return { ok: false, reason: "Invalid id" };
  if (!isEmailConfigured()) {
    return { ok: false, reason: "Email sending is not configured" };
  }

  const admin = createAdminClient();
  const { data: row, error: getErr } = await admin
    .from("checkout_intents")
    .select("id, items, totals")
    .eq("id", intentId)
    .maybeSingle();
  if (getErr || !row) {
    return { ok: false, reason: "Order not found" };
  }

  const intent = row as {
    id: string;
    items: IntentItem[];
    totals: Record<string, number>;
  };

  const minuteBucket = Math.floor(Date.now() / 60_000);
  const res = await sendCheckoutEmail(
    { items: intent.items ?? [], totals: intent.totals ?? {} },
    intent.id,
    { idempotencyKey: `checkout-intent-${intent.id}-retry-${minuteBucket}` },
  );

  if (res.ok) {
    const sentAt = new Date().toISOString();
    const { error: upErr } = await admin
      .from("checkout_intents")
      .update({ email_sent_at: sentAt, email_error: null })
      .eq("id", intent.id);
    if (upErr && isUndefinedColumnError(upErr)) {
      await admin
        .from("checkout_intents")
        .update({ email_sent_at: sentAt })
        .eq("id", intent.id);
    } else if (upErr) {
      console.error("retryOrderEmail email_sent_at update failed", upErr);
    }
    revalidatePath("/admin/orders");
    return { ok: true };
  }

  if (res.skipped) {
    return { ok: false, reason: "Email sending is disabled" };
  }

  const { error: errUpdate } = await admin
    .from("checkout_intents")
    .update({ email_error: res.error.slice(0, 500) })
    .eq("id", intent.id);
  if (errUpdate && !isUndefinedColumnError(errUpdate)) {
    console.error("retryOrderEmail email_error update failed", errUpdate);
  }
  revalidatePath("/admin/orders");
  return { ok: false, reason: res.error };
}
