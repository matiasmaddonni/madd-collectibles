"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { SupportedCurrency } from "@/lib/format";
import { trackEvent } from "@/lib/analytics";
import type { VerifiedCartItem } from "@/lib/checkout-types";

export type CartItem = {
  id: string;
  slug: string;
  name: string;
  lineName: string;
  price: number;
  currency: SupportedCurrency;
  imageUrl: string | null;
  qty: number;
  stockQty?: number;
};

export type SubmittedOrder = {
  id: string;
  ref: string;
  waUrl: string;
  items: VerifiedCartItem[];
  totals: Record<string, number>;
};

type CartContextValue = {
  items: CartItem[];
  count: number;
  isOpen: boolean;
  lastOrder: SubmittedOrder | null;
  open: () => void;
  close: () => void;
  toggle: () => void;
  add: (item: Omit<CartItem, "qty">) => void;
  remove: (id: string) => void;
  clear: () => void;
  reconcile: (verified: VerifiedCartItem[]) => void;
  setLastOrder: (order: SubmittedOrder | null) => void;
  has: (id: string) => boolean;
};

const CartContext = createContext<CartContextValue | null>(null);
// v2 bump: CartItem requires `slug`. Old v1 entries (no slug) get dropped.
const STORAGE_KEY = "madd:cart:v2";
const LAST_ORDER_KEY = "madd:last-order:v1";
const MAX_STORED_ITEMS = 50;
const MAX_QTY = 999;

export function sanitizeStoredCart(raw: unknown): CartItem[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, CartItem>();

  for (const entry of raw) {
    if (byId.size >= MAX_STORED_ITEMS) break;
    if (!entry || typeof entry !== "object") continue;
    const r = entry as Record<string, unknown>;
    const id = typeof r.id === "string" ? r.id.trim() : "";
    const slug = typeof r.slug === "string" ? r.slug.trim() : "";
    const name = typeof r.name === "string" ? r.name.trim() : "";
    const lineName = typeof r.lineName === "string" ? r.lineName.trim() : "";
    const price =
      typeof r.price === "number" && Number.isFinite(r.price) && r.price >= 0
        ? r.price
        : null;
    const currency =
      r.currency === "USD" || r.currency === "ARS" ? r.currency : null;
    const imageUrl = typeof r.imageUrl === "string" ? r.imageUrl : null;
    const rawQty =
      typeof r.qty === "number" && Number.isFinite(r.qty)
        ? Math.floor(r.qty)
        : 1;
    const stockQty =
      typeof r.stockQty === "number" &&
      Number.isFinite(r.stockQty) &&
      r.stockQty >= 0
        ? Math.floor(r.stockQty)
        : undefined;

    if (!id || !name || price == null || !currency || rawQty <= 0) continue;

    const maxAllowed =
      stockQty != null && stockQty > 0 ? Math.min(stockQty, MAX_QTY) : MAX_QTY;
    const qty = Math.min(rawQty, maxAllowed);

    const existing = byId.get(id);
    if (existing) {
      existing.qty = Math.min(existing.qty + qty, maxAllowed);
    } else {
      byId.set(id, {
        id,
        slug,
        name,
        lineName,
        price,
        currency,
        imageUrl,
        qty,
        ...(stockQty != null ? { stockQty } : {}),
      });
    }
  }

  return Array.from(byId.values());
}

function sanitizeLastOrder(raw: unknown): SubmittedOrder | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (
    typeof r.id !== "string" ||
    typeof r.ref !== "string" ||
    typeof r.waUrl !== "string" ||
    !Array.isArray(r.items) ||
    !r.totals ||
    typeof r.totals !== "object"
  ) {
    return null;
  }
  return {
    id: r.id,
    ref: r.ref,
    waUrl: r.waUrl,
    items: r.items as VerifiedCartItem[],
    totals: r.totals as Record<string, number>,
  };
}

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CartItem[]>([]);
  const itemsRef = useRef<CartItem[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [lastOrder, setLastOrderState] = useState<SubmittedOrder | null>(null);
  const [hydrated, setHydrated] = useState(false);

  // Initial state is empty so SSR + hydration match. After mount, we read
  // the persisted cart from localStorage and validate every entry.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const clean = sanitizeStoredCart(JSON.parse(raw));
        itemsRef.current = clean;
        setItems(clean);
      }
    } catch {}
    try {
      const rawOrder = sessionStorage.getItem(LAST_ORDER_KEY);
      if (rawOrder) setLastOrderState(sanitizeLastOrder(JSON.parse(rawOrder)));
    } catch {}
    setHydrated(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    itemsRef.current = items;
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
    } catch {}
  }, [items, hydrated]);

  const setLastOrder = useCallback((order: SubmittedOrder | null) => {
    setLastOrderState(order);
    try {
      if (order) {
        sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));
      } else {
        sessionStorage.removeItem(LAST_ORDER_KEY);
      }
    } catch {}
  }, []);

  const add = useCallback(
    (item: Omit<CartItem, "qty">) => {
      setLastOrder(null);
      setIsOpen(true);
      // Collectibles default to 1 unit per product in the storefront cart.
      // Check itemsRef synchronously so add_to_cart analytics fires reliably
      // under React 19 automatic batching without side effects in updaters.
      if (itemsRef.current.some((p) => p.id === item.id)) {
        return;
      }
      const next = [...itemsRef.current, { ...item, qty: 1 }];
      itemsRef.current = next;
      setItems(next);
      trackEvent("add_to_cart", {
        slug: item.slug,
        productName: item.name,
        price: item.price,
        currency: item.currency,
        line: item.lineName,
      });
    },
    [setLastOrder],
  );

  const remove = useCallback((id: string) => {
    const target = itemsRef.current.find((p) => p.id === id);
    if (!target) return;
    const next = itemsRef.current.filter((p) => p.id !== id);
    itemsRef.current = next;
    setItems(next);
    trackEvent("remove_from_cart", { slug: target.slug });
  }, []);

  const clear = useCallback(() => {
    itemsRef.current = [];
    setItems([]);
  }, []);

  const reconcile = useCallback((verified: VerifiedCartItem[]) => {
    const prevById = new Map(itemsRef.current.map((p) => [p.id, p]));
    const next = verified.map((v) => {
      const existing = prevById.get(v.id);
      return {
        id: v.id,
        slug: v.slug ?? existing?.slug ?? "",
        name: v.name,
        lineName: v.lineName,
        price: v.price,
        currency: v.currency,
        imageUrl: existing?.imageUrl ?? null,
        qty: v.qty,
        ...(existing?.stockQty != null ? { stockQty: existing.stockQty } : {}),
      };
    });
    itemsRef.current = next;
    setItems(next);
  }, []);

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);
  const toggle = useCallback(() => setIsOpen((v) => !v), []);
  const has = useCallback(
    (id: string) => items.some((i) => i.id === id),
    [items],
  );

  const count = useMemo(
    () => items.reduce((acc, i) => acc + i.qty, 0),
    [items],
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      count,
      isOpen,
      lastOrder,
      open,
      close,
      toggle,
      add,
      remove,
      clear,
      reconcile,
      setLastOrder,
      has,
    }),
    [
      items,
      count,
      isOpen,
      lastOrder,
      open,
      close,
      toggle,
      add,
      remove,
      clear,
      reconcile,
      setLastOrder,
      has,
    ],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
}
