"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useCart } from "@/components/cart/CartProvider";
import { WhatsAppIcon } from "@/components/icons/WhatsAppIcon";
import {
  openProductWhatsApp,
  openSoldWhatsApp,
  type ProductCtaProps,
} from "./ProductDetailCTA";

// Mobile-only sticky bottom bar. Mirrors ProductDetailCTA actions so the
// primary WhatsApp + secondary cart paths stay reachable while the user
// scrolls past the in-flow CTA. Visibility is driven by an IntersectionObserver
// watching a sentinel that ProductDetailCTA's parent renders inline.
export function StickyMobileCta({
  item,
  slug,
  disabled,
  sold,
  similarHref,
}: ProductCtaProps) {
  const { add, has, open } = useCart();
  const inCart = has(item.id);
  const [visible, setVisible] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    // Show the bar once the in-flow CTA has scrolled out of view (no
    // intersection with the viewport). Hide when it's back in view.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        setVisible(!entry.isIntersecting);
      },
      { rootMargin: "0px", threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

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

  return (
    <>
      {/*
        Sentinel: an inline 1px-tall element placed where the desktop CTA lives.
        When this sentinel leaves the viewport, the sticky bar fades in.
        The page mounts <StickyMobileCta /> directly after <ProductDetailCTA />
        so the sentinel naturally tracks that CTA's vertical position.
      */}
      <div ref={sentinelRef} aria-hidden className="md:hidden h-px w-full" />

      <div
        aria-hidden={!visible}
        className={`md:hidden fixed inset-x-0 bottom-0 z-[80] border-t border-border-subtle bg-bg-deep/95 backdrop-blur-sm transition-opacity duration-200 ${
          visible ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {sold ? (
          <div className="flex items-stretch gap-2 px-4 py-3">
            <button
              type="button"
              onClick={() => openSoldWhatsApp(item, slug)}
              className="cta-primary flex-1 inline-flex items-center justify-center gap-2 h-11 rounded-sm font-mono uppercase tracked-wide text-xs text-text-primary"
            >
              <WhatsAppIcon size={14} color="#25D366" />
              Escribinos
            </button>
            {similarHref && (
              <Link
                href={similarHref}
                className="flex-1 inline-flex items-center justify-center h-11 rounded-sm border border-border-medium font-mono uppercase tracked-wide text-[11px] text-text-primary hover:border-accent hover:text-accent transition-colors"
              >
                Ver similares
              </Link>
            )}
          </div>
        ) : (
          <div className="flex items-stretch gap-2 px-4 py-3">
            <button
              type="button"
              onClick={onWhatsApp}
              disabled={disabled}
              className="cta-primary flex-1 inline-flex items-center justify-center gap-2 h-11 rounded-sm font-mono uppercase tracked-wide text-xs text-text-primary disabled:opacity-50"
            >
              <WhatsAppIcon size={14} color="#25D366" />
              Consultar
            </button>
            <button
              type="button"
              onClick={onCart}
              disabled={disabled}
              className="px-4 h-11 inline-flex items-center justify-center rounded-sm border border-border-subtle font-mono uppercase tracked-wide text-[11px] text-text-primary disabled:opacity-50 hover:border-accent hover:text-accent transition-colors"
            >
              {inCart ? "Ver carrito" : "Agregar"}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
