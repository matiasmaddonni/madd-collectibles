import type { SupportedCurrency } from "@/lib/format";

export type VerifiedCartItem = {
  id: string;
  slug: string | null;
  name: string;
  lineName: string;
  price: number;
  currency: SupportedCurrency;
  qty: number;
};

export type CartItemIssue =
  | {
      id: string;
      name: string;
      kind: "removed" | "unavailable" | "no_price";
      status?: "draft" | "reserved" | "sold";
    }
  | {
      id: string;
      name: string;
      kind: "insufficient_stock";
      requestedQty: number;
      availableQty: number;
    }
  | {
      id: string;
      name: string;
      kind: "price_changed";
      oldPrice: number;
      oldCurrency: SupportedCurrency;
      newPrice: number;
      newCurrency: SupportedCurrency;
    };

export type CheckoutIntentResult =
  | {
      ok: true;
      id: string;
      ref: string;
      items: VerifiedCartItem[];
      totals: Record<string, number>;
      waUrl: string;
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
      code:
        | "rate_limited"
        | "forbidden_origin"
        | "invalid_payload"
        | "server_error";
    };
