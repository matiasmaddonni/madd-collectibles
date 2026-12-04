"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  approveOrder,
  cancelOrder,
  retryOrderEmail,
  type ActionResult,
  type OrderConflict,
} from "./actions";

function formatConflict(c: OrderConflict): string {
  const label = c.name || c.product_id.slice(0, 8);
  switch (c.issue) {
    case "already_sold":
      return `${label} is already sold`;
    case "draft":
      return `${label} is in draft`;
    case "missing":
      return `${label} no longer exists`;
    case "insufficient_stock":
      return `${label} has ${c.available ?? 0} in stock (order requested ${c.requested ?? 1})`;
  }
}

export function OrderActions({
  intentId,
  orderRef,
}: {
  intentId: string;
  orderRef: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<OrderConflict[] | null>(null);
  const inFlightRef = useRef(false);

  const run = (fn: () => Promise<ActionResult>, confirmMsg?: string) => {
    if (inFlightRef.current) return;
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    inFlightRef.current = true;
    setError(null);
    setConflicts(null);
    startTransition(async () => {
      try {
        const res = await fn();
        if (!res.ok) {
          setError(res.reason);
          if (res.code === "conflict" && res.conflicts?.length) {
            setConflicts(res.conflicts);
          }
          return;
        }
        router.refresh();
      } finally {
        inFlightRef.current = false;
      }
    });
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          className="ah-btn ah-btn--ok"
          disabled={pending}
          onClick={() =>
            run(
              () => approveOrder(intentId, false),
              `Approve order #${orderRef}? The items will be marked SOLD.`,
            )
          }
        >
          {pending && <span className="ah-spinner ah-spinner--sm" />}
          Approve · mark sold
        </button>
        <button
          type="button"
          className="ah-btn ah-btn--danger-ghost"
          disabled={pending}
          onClick={() =>
            run(() => cancelOrder(intentId), `Cancel order #${orderRef}?`)
          }
        >
          Cancel
        </button>
      </div>

      {error && (
        <span style={{ fontSize: 12, color: "var(--ah-danger)", textAlign: "right" }}>
          {error}
        </span>
      )}

      {conflicts && conflicts.length > 0 && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            alignItems: "flex-end",
            fontSize: 12,
            color: "var(--ah-text-2)",
          }}
        >
          <ul style={{ margin: 0, paddingLeft: 16, textAlign: "left" }}>
            {conflicts.map((c, idx) => (
              <li key={`${c.product_id}-${c.issue}-${idx}`}>
                {formatConflict(c)}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="ah-btn ah-btn--ghost"
            disabled={pending}
            onClick={() =>
              run(
                () => approveOrder(intentId, true),
                `Approve order #${orderRef} anyway? Sold or draft items will be skipped.`,
              )
            }
          >
            Approve anyway (skip sold/draft)
          </button>
        </div>
      )}
    </div>
  );
}

export function RetryEmailButton({ intentId }: { intentId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const onRetry = () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setError(null);
    startTransition(async () => {
      try {
        const res = await retryOrderEmail(intentId);
        if (!res.ok) {
          setError(res.reason);
          return;
        }
        router.refresh();
      } finally {
        inFlightRef.current = false;
      }
    });
  };

  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <button
        type="button"
        className="ah-btn ah-btn--ghost"
        style={{ padding: "2px 8px", fontSize: 11, height: "auto" }}
        disabled={pending}
        onClick={onRetry}
      >
        {pending ? "Sending..." : "Retry email"}
      </button>
      {error && (
        <span style={{ fontSize: 11, color: "var(--ah-danger)" }}>{error}</span>
      )}
    </span>
  );
}
