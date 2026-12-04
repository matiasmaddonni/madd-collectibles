import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatPrice } from "@/lib/format";
import { formatOrderRef } from "@/lib/orderRef";
import { isEmailConfigured } from "@/lib/email";
import { formatRelative } from "../products/_components/relativeTime";
import { Pager } from "../products/_components/Pager";
import { OrderActions, RetryEmailButton } from "./OrderActions";
import { OrderPricingForm } from "./OrderPricingForm";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

type IntentItem = {
  id: string;
  slug: string | null;
  name: string;
  lineName?: string;
  price: number;
  salePrice?: number | null;
  currency: "ARS" | "USD";
  qty: number;
};

type OrderStatus = "pending" | "approved" | "cancelled";
type TabKey = OrderStatus | "all";

type IntentRow = {
  id: string;
  created_at: string;
  items: IntentItem[];
  totals: Record<string, number>;
  status?: OrderStatus;
  decided_at?: string | null;
  email_sent_at?: string | null;
  email_error?: string | null;
};

type SearchParams = {
  status?: string | string[];
  page?: string | string[];
};

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "pending", label: "Pending" },
  { key: "approved", label: "Approved" },
  { key: "cancelled", label: "Cancelled" },
  { key: "all", label: "All" },
];

const STATUS_TAG: Record<OrderStatus, { cls: string; label: string }> = {
  pending: { cls: "ah-tag--new", label: "PENDING" },
  approved: { cls: "ah-tag--ok", label: "APPROVED" },
  cancelled: { cls: "ah-tag--off", label: "CANCELLED" },
};

function firstParam(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

function fmtTotals(totals: Record<string, number>): string {
  const parts = Object.entries(totals)
    .filter(([, v]) => typeof v === "number" && v > 0)
    .map(([cur, amt]) => formatPrice(amt, cur as "ARS" | "USD"));
  return parts.length > 0 ? parts.join(" + ") : "-";
}

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const rawStatus = firstParam(sp.status);
  const active: TabKey = (
    ["pending", "approved", "cancelled", "all"] as const
  ).includes(rawStatus as TabKey)
    ? (rawStatus as TabKey)
    : "pending";

  const rawPage = firstParam(sp.page);
  const parsedPage = Number.parseInt(rawPage ?? "0", 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 0;
  const start = page * PAGE_SIZE;

  const admin = createAdminClient();
  const emailConfigured = isEmailConfigured();

  let listQuery = admin
    .from("checkout_intents")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false });
  if (active !== "all") {
    listQuery = listQuery.eq("status", active);
  }
  listQuery = listQuery.range(start, start + PAGE_SIZE - 1);

  const [pendingRes, approvedRes, cancelledRes, pageRes] = await Promise.all([
    admin
      .from("checkout_intents")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending"),
    admin
      .from("checkout_intents")
      .select("id", { count: "exact", head: true })
      .eq("status", "approved"),
    admin
      .from("checkout_intents")
      .select("id", { count: "exact", head: true })
      .eq("status", "cancelled"),
    listQuery,
  ]);

  const counts = {
    pending: pendingRes.error ? 0 : (pendingRes.count ?? 0),
    approved: approvedRes.error ? 0 : (approvedRes.count ?? 0),
    cancelled: cancelledRes.error ? 0 : (cancelledRes.count ?? 0),
    all:
      (pendingRes.error ? 0 : (pendingRes.count ?? 0)) +
      (approvedRes.error ? 0 : (approvedRes.count ?? 0)) +
      (cancelledRes.error ? 0 : (cancelledRes.count ?? 0)),
  };

  const visible = ((pageRes.data ?? []) as IntentRow[]).map((r) => ({
    ...r,
    status: (r.status ?? "pending") as OrderStatus,
  }));

  const totalInTab = pageRes.count ?? counts[active];
  const pageCount = Math.max(1, Math.ceil(totalInTab / PAGE_SIZE));
  const baseParams = new URLSearchParams();
  if (active !== "pending") baseParams.set("status", active);

  return (
    <div className="ah-page">
      <div className="ah-page-title">
        <h1 className="ah-h1">
          Orders <span className="ah-h1-count">({counts.pending} pending)</span>
        </h1>
      </div>

      <nav className="ah-subnav">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/admin/orders?status=${t.key}`}
            className={`ah-subnav-item${active === t.key ? " is-active" : ""}`}
          >
            {t.label}
            <span className="ah-subnav-count">{counts[t.key]}</span>
          </Link>
        ))}
      </nav>

      {visible.length === 0 ? (
        <div className="ah-card">
          <div className="ah-list-empty">
            {page > 0 ? (
              <>
                No orders on page {page + 1}.{" "}
                <Link
                  href={`/admin/orders?status=${active}`}
                  className="ah-row-name"
                >
                  Back to page 1
                </Link>
              </>
            ) : (
              "No orders in this view."
            )}
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {visible.map((order) => {
            const tag = STATUS_TAG[order.status];
            const orderRef = formatOrderRef(order.id);
            const itemCount = (order.items ?? []).reduce(
              (n, i) => n + (i.qty || 1),
              0,
            );
            return (
              <section key={order.id} className="ah-card" style={{ marginBottom: 0 }}>
                <div className="ah-card-head">
                  <div>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span className={`ah-tag ${tag.cls}`}>{tag.label}</span>
                      <span
                        className="ah-tag ah-tag--key"
                        title={order.id}
                      >
                        #{orderRef}
                      </span>
                      {!order.email_sent_at && order.email_error ? (
                        <span
                          className="ah-tag ah-tag--new"
                          title={order.email_error}
                        >
                          EMAIL FAILED
                        </span>
                      ) : !order.email_sent_at ? (
                        <span className="ah-tag ah-tag--off">
                          EMAIL NOT SENT
                        </span>
                      ) : null}
                      <span className="ah-card-title">
                        {itemCount} {itemCount === 1 ? "item" : "items"} ·{" "}
                        {fmtTotals(order.totals)}
                      </span>
                    </div>
                    <div
                      className="ah-card-sub"
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <span>
                        {formatRelative(order.created_at)}
                        {order.decided_at
                          ? ` · decided ${formatRelative(order.decided_at)}`
                          : ""}
                        {order.email_sent_at
                          ? ` · email sent ${formatRelative(order.email_sent_at)}`
                          : ""}
                      </span>
                      {!order.email_sent_at &&
                        emailConfigured &&
                        order.status !== "cancelled" && (
                          <RetryEmailButton intentId={order.id} />
                        )}
                    </div>
                    {!order.email_sent_at && order.email_error && (
                      <div
                        className="ah-card-sub"
                        style={{ color: "var(--ah-danger)", marginTop: 2 }}
                      >
                        Email error: {order.email_error}
                      </div>
                    )}
                  </div>
                  {order.status === "pending" && (
                    <OrderActions intentId={order.id} orderRef={orderRef} />
                  )}
                </div>

                {order.status === "pending" || order.status === "approved" ? (
                  <OrderPricingForm
                    intentId={order.id}
                    items={order.items ?? []}
                  />
                ) : (
                  <div className="ah-list">
                    {(order.items ?? []).map((it, i) => {
                      const qty = it.qty || 1;
                      const sale =
                        it.salePrice != null && it.salePrice !== it.price
                          ? it.salePrice
                          : null;
                      return (
                        <div key={`${it.id}-${i}`} className="ah-list-row">
                          <div>
                            <div className="ah-list-name">
                              {it.slug ? (
                                <Link
                                  href={`/admin/products/${it.id}`}
                                  className="ah-row-name"
                                >
                                  {it.name}
                                </Link>
                              ) : (
                                it.name
                              )}
                              {qty > 1 ? ` ×${qty}` : ""}
                            </div>
                            {it.lineName && (
                              <div className="ah-list-sub">{it.lineName}</div>
                            )}
                          </div>
                          <div
                            className="ah-list-meta"
                            style={{ display: "flex", gap: 10, alignItems: "center" }}
                          >
                            {sale != null ? (
                              <>
                                <span
                                  style={{
                                    color: "var(--ah-text-3)",
                                    textDecoration: "line-through",
                                    fontSize: 12,
                                  }}
                                >
                                  {formatPrice(it.price * qty, it.currency)}
                                </span>
                                <span>{formatPrice(sale * qty, it.currency)}</span>
                              </>
                            ) : (
                              <span>{formatPrice(it.price * qty, it.currency)}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <Pager
        page={page}
        pageCount={pageCount}
        baseParams={baseParams}
        basePath="/admin/orders"
      />
    </div>
  );
}
