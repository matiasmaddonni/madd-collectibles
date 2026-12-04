"use client";

import Link from "next/link";
import { useCart, type CartItem } from "@/components/cart/CartProvider";
import { WhatsAppIcon } from "@/components/icons/WhatsAppIcon";
import { trackEvent, trackMetaEvent } from "@/lib/analytics";
import { waLink } from "@/lib/contact";
import { SITE_URL } from "@/lib/env";
import { formatPrice } from "@/lib/format";

export type ProductCtaProps = {
  item: Omit<CartItem, "qty">;
  slug: string;
  disabled?: boolean;
  // Sold pages swap the buy actions for "Escribinos" + "Ver similares".
  sold?: boolean;
  similarHref?: string;
};

// Primary PDP WhatsApp consultation (single tap to a prefilled message).
// Kept intentionally lightweight (analytics lead only, no checkout_intents row)
// so casual inquiries do not flood /admin/orders or Resend notifications.
export function openProductWhatsApp(
  item: Omit<CartItem, "qty">,
  slug: string,
) {
  trackEvent("whatsapp_click_product", {
    slug,
    productName: item.name,
    price: item.price,
    currency: item.currency,
    line: item.lineName,
  });
  trackMetaEvent("Lead", {
    content_ids: [slug],
    content_type: "product",
    value: item.price,
    currency: item.currency,
  });
  const url = `${SITE_URL}/products/${slug}`;
  const msg = `Hola Matias, me interesa "${item.name}" (${formatPrice(
    item.price,
    item.currency,
  )}). ¿Sigue disponible?\n${url}`;
  window.open(waLink(msg), "_blank", "noopener,noreferrer");
}

// Sold-page WhatsApp: asks for something similar instead of "¿Sigue
// disponible?". Emits whatsapp_click_product for admin analytics, and
// intentionally skips Meta Pixel Lead so ads do not optimize for sold pages.
export function openSoldWhatsApp(item: Omit<CartItem, "qty">, slug: string) {
  trackEvent("whatsapp_click_product", {
    slug,
    productName: item.name,
    price: item.price,
    currency: item.currency,
    line: item.lineName,
  });
  const url = `${SITE_URL}/products/${slug}`;
  const msg = `Hola Matias, vi que "${item.name}" ya se vendió. ¿Tenés algo parecido?\n${url}`;
  window.open(waLink(msg), "_blank", "noopener,noreferrer");
}

export function ProductDetailCTA({
  item,
  slug,
  disabled,
  sold,
  similarHref,
}: ProductCtaProps) {
  const { add, has, open } = useCart();
  const inCart = has(item.id);

  const onWhatsApp = () => {
    if (disabled) return;
    openProductWhatsApp(item, slug);
  };

  const onCart = () => {
    if (disabled) return;
    if (inCart) {
      open();
      return;
    }
    add({ ...item, slug });
  };

  if (sold) {
    return (
      <div className="flex flex-col gap-4 p-6 bg-bg-surface border border-border-subtle rounded-sm">
        <h2 className="font-display text-5xl tracked-mid text-text-primary leading-[0.9]">
          Ya tiene dueño<span className="text-accent">.</span>
        </h2>
        <p className="font-body text-text-secondary leading-relaxed">
          ¿Buscás la tuya? Escribinos y te mostramos por chat lo que tenemos
          parecido, con fotos reales.
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => openSoldWhatsApp(item, slug)}
            className="cta-primary inline-flex items-center justify-center gap-2 px-6 h-12 rounded-sm font-mono uppercase tracked-wide text-sm text-text-primary"
          >
            <WhatsAppIcon size={16} color="#25D366" />
            Escribinos
          </button>
          {similarHref && (
            <Link
              href={similarHref}
              className="inline-flex items-center justify-center px-6 h-12 rounded-sm font-mono uppercase tracked-wide text-xs border border-border-medium text-text-primary hover:border-accent hover:text-accent transition-colors"
            >
              Ver similares
            </Link>
          )}
        </div>
      </div>
    );
  }

  if (disabled) {
    return (
      <div className="flex flex-col gap-3">
        <button
          type="button"
          disabled
          className="w-full h-12 rounded-sm bg-bg-elevated border border-border-subtle font-mono uppercase tracked-wide text-sm text-text-secondary cursor-not-allowed"
        >
          No disponible
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={onWhatsApp}
        className="cta-primary w-full inline-flex items-center justify-center gap-2 px-6 h-12 rounded-sm font-mono uppercase tracked-wide text-sm text-text-primary"
      >
        <WhatsAppIcon size={16} color="#25D366" />
        Consultar por WhatsApp
      </button>
      <button
        type="button"
        onClick={onCart}
        className="w-full inline-flex items-center justify-center gap-2 px-6 h-11 rounded-sm font-mono uppercase tracked-wide text-xs border border-border-subtle text-text-primary hover:border-accent hover:text-accent transition-colors"
      >
        {inCart ? "Ver carrito" : "Agregar al carrito"}
      </button>
    </div>
  );
}
