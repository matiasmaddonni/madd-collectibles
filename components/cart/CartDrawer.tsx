"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useCart } from "./CartProvider";
import { formatPrice, type SupportedCurrency } from "@/lib/format";
import { recordCheckoutIntent } from "@/app/checkout/actions";
import { trackEvent, trackMetaEvent } from "@/lib/analytics";
import { useBodyScrollLock } from "@/components/hooks/useBodyScrollLock";
import { WhatsAppIcon } from "@/components/icons/WhatsAppIcon";
import type { CartItemIssue } from "@/lib/checkout-types";

function CloseIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M3 6h18" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

type DrawerNotice =
  | { kind: "cart_changed"; issues: CartItemIssue[] }
  | { kind: "error"; message: string };

function formatIssue(issue: CartItemIssue): string {
  switch (issue.kind) {
    case "unavailable":
      if (issue.status === "sold") {
        return `"${issue.name}" ya se vendió y la quitamos del carrito.`;
      }
      if (issue.status === "reserved") {
        return `"${issue.name}" está reservada y la quitamos del carrito.`;
      }
      return `"${issue.name}" ya no está disponible y la quitamos del carrito.`;
    case "removed":
      return `"${issue.name}" ya no está disponible y la quitamos del carrito.`;
    case "no_price":
      return `"${issue.name}" no tiene precio publicado en este momento y la quitamos del carrito.`;
    case "insufficient_stock":
      return issue.availableQty === 1
        ? `De "${issue.name}" queda 1 unidad disponible. Ajustamos la cantidad en tu carrito.`
        : `De "${issue.name}" quedan ${issue.availableQty} unidades disponibles. Ajustamos la cantidad en tu carrito.`;
    case "price_changed":
      return `El precio de "${issue.name}" cambió de ${formatPrice(issue.oldPrice, issue.oldCurrency)} a ${formatPrice(issue.newPrice, issue.newCurrency)}.`;
  }
}

function isMobileOrInAppBrowser(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  if (/Instagram|FBAN|FBAV|Android|iPhone|iPad|iPod/i.test(ua)) return true;
  return window.matchMedia?.("(pointer: coarse)").matches ?? false;
}

export function CartDrawer() {
  const {
    items,
    count,
    isOpen,
    lastOrder,
    close,
    remove,
    clear,
    reconcile,
    setLastOrder,
  } = useCart();

  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<DrawerNotice | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const submittingRef = useRef(false);

  useBodyScrollLock(isOpen);
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, close]);

  const totalsByCurrency = items.reduce<Record<string, number>>((acc, it) => {
    acc[it.currency] = (acc[it.currency] ?? 0) + it.price * it.qty;
    return acc;
  }, {});

  const handleRemove = (id: string) => {
    setNotice(null);
    remove(id);
  };

  const handleClear = () => {
    setNotice(null);
    clear();
  };

  const onCheckout = async () => {
    if (submittingRef.current || items.length === 0) return;
    submittingRef.current = true;
    setSubmitting(true);
    setNotice(null);
    setPopupBlocked(false);

    try {
      const res = await recordCheckoutIntent({
        items: items.map((i) => ({
          id: i.id,
          slug: i.slug,
          name: i.name,
          lineName: i.lineName,
          price: i.price,
          currency: i.currency,
          qty: i.qty,
        })),
        totals: totalsByCurrency,
      });

      if (!res.ok) {
        if (res.code === "cart_changed") {
          reconcile(res.syncedItems);
          setNotice({ kind: "cart_changed", issues: res.issues });
          return;
        }
        const errorMessages: Record<typeof res.code, string> = {
          rate_limited:
            "Hiciste varios intentos seguidos. Esperá un minuto y volvé a intentar.",
          forbidden_origin:
            "No pudimos validar el pedido desde esta dirección. Recargá la página e intentá de nuevo.",
          invalid_payload:
            "Tu carrito tiene datos desactualizados. Vacialo y volvé a agregar las figuras.",
          server_error:
            "Hubo un problema al registrar tu pedido. Volvé a intentar en unos segundos.",
        };
        setNotice({ kind: "error", message: errorMessages[res.code] });
        return;
      }

      const verifiedCount = res.items.reduce((n, it) => n + it.qty, 0);
      const totalUSD = Math.round((res.totals.USD ?? 0) * 100) / 100;
      const totalARS = Math.round((res.totals.ARS ?? 0) * 100) / 100;
      const cartCurrency: "USD" | "ARS" | "MIXED" =
        totalUSD > 0 && totalARS > 0
          ? "MIXED"
          : totalARS > 0
            ? "ARS"
            : "USD";
      const slugs = res.items.map((it) => it.slug || it.id);

      trackEvent("whatsapp_click_cart", {
        itemCount: verifiedCount,
        totalUSD,
        totalARS,
        currency: cartCurrency,
        slugs,
        orderRef: res.ref,
      });

      if (cartCurrency === "USD" && totalUSD > 0) {
        trackMetaEvent("InitiateCheckout", {
          content_ids: slugs,
          content_type: "product",
          value: totalUSD,
          currency: "USD",
          num_items: verifiedCount,
        });
      } else if (cartCurrency === "ARS" && totalARS > 0) {
        trackMetaEvent("InitiateCheckout", {
          content_ids: slugs,
          content_type: "product",
          value: totalARS,
          currency: "ARS",
          num_items: verifiedCount,
        });
      } else {
        // Mixed USD + ARS cart: omit value/currency per Meta Pixel spec.
        trackMetaEvent("InitiateCheckout", {
          content_ids: slugs,
          content_type: "product",
          num_items: verifiedCount,
        });
      }

      setLastOrder({
        id: res.id,
        ref: res.ref,
        waUrl: res.waUrl,
        items: res.items,
        totals: res.totals,
      });
      clear();

      if (isMobileOrInAppBrowser()) {
        window.location.assign(res.waUrl);
      } else {
        // Omit "noopener" in features because it forces window.open to return
        // null even when the tab opens; sever opener manually instead.
        const win = window.open(res.waUrl, "_blank");
        if (win) {
          win.opener = null;
        } else {
          setPopupBlocked(true);
        }
      }
    } catch {
      setNotice({
        kind: "error",
        message:
          "No pudimos conectar para verificar tu carrito. Revisá tu conexión y volvé a intentar.",
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const showingConfirmation = items.length === 0 && lastOrder !== null && !notice;

  return (
    <>
      <div
        aria-hidden
        onClick={close}
        className={`fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm transition-opacity duration-300 ${
          isOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      />

      <aside
        role="dialog"
        aria-label="Carrito"
        className={`fixed top-0 right-0 z-[70] h-full w-full sm:max-w-md bg-bg-surface border-l border-border-subtle flex flex-col transition-transform duration-300 ${
          isOpen ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <header className="flex items-center justify-between px-6 py-5 border-b border-border-subtle">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[10px] uppercase tracked-wide text-text-secondary">
              {showingConfirmation ? "Pedido registrado" : "Tu carrito"}
            </span>
            <h2 className="font-display text-2xl tracked-mid text-text-primary">
              {showingConfirmation
                ? `#${lastOrder.ref}`
                : count === 0
                  ? "Vacío"
                  : `${count} ${count === 1 ? "figura" : "figuras"}`}
            </h2>
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Cerrar carrito"
            className="p-2 text-text-secondary hover:text-text-primary transition-colors"
          >
            <CloseIcon />
          </button>
        </header>

        {notice && (
          <div
            role="alert"
            className="mx-6 mt-4 p-4 rounded-sm border border-accent/60 bg-accent/10 text-text-primary flex flex-col gap-2"
          >
            {notice.kind === "cart_changed" ? (
              <>
                <p className="font-mono text-[11px] uppercase tracked-wide text-accent">
                  Actualizamos tu carrito
                </p>
                <ul className="list-disc pl-4 space-y-1 font-body text-xs text-text-primary leading-relaxed">
                  {notice.issues.map((issue, idx) => (
                    <li key={`${issue.id}-${issue.kind}-${idx}`}>
                      {formatIssue(issue)}
                    </li>
                  ))}
                </ul>
                {items.length > 0 && (
                  <p className="font-body text-xs text-text-secondary">
                    Revisá tu carrito actualizado y tocá Finalizar compra para
                    continuar.
                  </p>
                )}
              </>
            ) : (
              <p className="font-body text-xs text-text-primary leading-relaxed">
                {notice.message}
              </p>
            )}
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          {showingConfirmation ? (
            <div className="h-full flex flex-col justify-center gap-5 px-6 py-8">
              <div className="flex flex-col gap-2">
                <span className="inline-flex w-fit font-mono text-[11px] uppercase tracked-wide px-2.5 py-1 rounded-sm border border-border-medium bg-bg-deep text-text-primary">
                  Pedido #{lastOrder.ref}
                </span>
                <p className="font-body text-sm text-text-primary leading-relaxed">
                  Tu pedido ya quedó guardado.{" "}
                  {popupBlocked
                    ? "Tu navegador bloqueó la ventana emergente. Tocá el botón de abajo para abrir WhatsApp con el detalle:"
                    : "Si WhatsApp no se abrió automáticamente, tocalo acá para enviarnos el detalle y coordinar pago y envío:"}
                </p>
              </div>

              <ul className="divide-y divide-border-subtle border border-border-subtle rounded-sm bg-bg-deep/50">
                {lastOrder.items.map((it) => (
                  <li
                    key={it.id}
                    className="flex items-baseline justify-between gap-3 px-4 py-3 text-sm"
                  >
                    <span className="font-body text-text-primary truncate">
                      {it.name}
                      {it.qty > 1 ? ` ×${it.qty}` : ""}
                    </span>
                    <span className="font-mono text-xs text-text-secondary shrink-0">
                      {formatPrice(it.price * it.qty, it.currency)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-col gap-3">
                <a
                  href={lastOrder.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cta-primary w-full inline-flex items-center justify-center gap-2 px-5 h-12 rounded-sm font-mono uppercase tracked-wide text-sm text-text-primary"
                >
                  <WhatsAppIcon size={16} color="#25D366" />
                  Abrir WhatsApp
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setLastOrder(null);
                    close();
                  }}
                  className="w-full h-11 font-body text-sm text-text-secondary border border-border-subtle rounded-sm hover:text-text-primary transition-colors"
                >
                  Seguir viendo el catálogo
                </button>
              </div>
            </div>
          ) : items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 px-6 text-center">
              <p className="font-body text-text-secondary">
                Todavía no agregaste ninguna figura.
              </p>
              <p className="font-body text-sm text-text-secondary">
                Tocá el ícono de bolsa en la figura que te interese para sumarla.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-border-subtle">
              {items.map((it) => (
                <li
                  key={it.id}
                  className="flex gap-4 px-6 py-4 items-start"
                >
                  <div className="relative w-16 h-16 shrink-0 bg-bg-deep border border-border-subtle rounded-sm overflow-hidden">
                    {it.imageUrl && (
                      <Image
                        src={it.imageUrl}
                        alt={it.name}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-mono text-[10px] uppercase tracked-wide text-text-secondary truncate">
                      {it.lineName}
                    </p>
                    <p className="font-body text-sm font-semibold text-text-primary truncate">
                      {it.name}
                    </p>
                    <p className="font-display text-lg tracked-mid text-text-primary mt-1">
                      {formatPrice(it.price * it.qty, it.currency)}
                      {it.qty > 1 && (
                        <span className="font-body text-xs text-text-secondary ml-2">
                          ×{it.qty} ({formatPrice(it.price, it.currency)} c/u)
                        </span>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemove(it.id)}
                    disabled={submitting}
                    aria-label={`Quitar ${it.name}`}
                    className="p-2 text-text-secondary hover:text-accent transition-colors disabled:opacity-40"
                  >
                    <TrashIcon />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {items.length > 0 && (
          <footer className="border-t border-border-subtle px-6 py-5 flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <span className="font-mono text-[10px] uppercase tracked-wide text-text-secondary">
                Total
              </span>
              <div className="flex flex-wrap gap-x-3 gap-y-1">
                {Object.entries(totalsByCurrency).map(([cur, amt]) => (
                  <span
                    key={cur}
                    className="font-display text-2xl tracked-mid text-text-primary"
                  >
                    {formatPrice(amt, cur as SupportedCurrency)}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onCheckout}
                disabled={submitting}
                className="cta-primary flex-1 inline-flex items-center justify-center gap-2 px-5 h-12 rounded-sm font-mono uppercase tracked-wide text-sm text-text-primary disabled:opacity-60"
              >
                {submitting ? "Verificando..." : "Finalizar compra"}
              </button>
              <button
                type="button"
                onClick={handleClear}
                disabled={submitting}
                className="px-4 h-12 font-body text-sm text-text-secondary border border-border-subtle rounded-sm hover:text-text-primary transition-colors disabled:opacity-40"
              >
                Vaciar
              </button>
            </div>
            <p className="font-body text-xs text-text-secondary">
              Te abrimos WhatsApp con el detalle. Coordinamos pago y envío por
              ahí.
            </p>
          </footer>
        )}
      </aside>
    </>
  );
}
