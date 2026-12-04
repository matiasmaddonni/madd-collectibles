import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { CardImageCarousel } from "@/components/catalog/CardImageCarousel";
import { SoldStamp, soldMediaClass } from "@/components/catalog/SoldStamp";
import { ProductCard } from "@/components/catalog/ProductCard";
import { ProductDetailCTA } from "./ProductDetailCTA";
import { PdpViewTracker } from "./PdpViewTracker";
import { StickyMobileCta } from "./StickyMobileCta";
import { ShareButton } from "@/components/product/ShareButton";
import Link from "next/link";
import { getProductBySlug, getRelatedProducts } from "@/lib/queries";
import { formatPrice } from "@/lib/format";
import { formatShortDate } from "@/lib/date";
import { optimizedImageUrl } from "@/lib/image-url";
import {
  convertArsToUsd,
  convertUsdToArs,
  getUsdToArsRate,
} from "@/lib/currency";
import { SITE_URL } from "@/lib/env";
import type { ProductStatus } from "@/lib/supabase/types";

const caseClassMap = {
  gold: "case-gradient-gold",
  crimson: "case-gradient-crimson",
  mixed: "case-gradient-mixed",
  cool: "case-gradient-cool",
} as const;

const statusDotClass: Record<ProductStatus, string> = {
  available: "bg-green-500 dot-pulse",
  reserved: "bg-amber-500",
  sold: "bg-zinc-500",
};

const statusTextClass: Record<ProductStatus, string> = {
  available: "text-green-400",
  reserved: "text-amber-400",
  sold: "text-zinc-500",
};

// Cache rendered product detail HTML at Vercel's edge for 10 minutes.
// Mutations through admin actions call revalidatePath() to invalidate.
export const revalidate = 600;

// No paths at build time: each product renders on its first visit and is
// then cached (ISR). Without this the route stays fully dynamic.
export function generateStaticParams() {
  return [];
}

type PageProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) return { title: "Producto no encontrado" };
  const priceStr = formatPrice(product.price, product.currency);
  const description = `${product.name}, ${product.lineName} (${product.conditionLabel}). Precio: ${priceStr}.`;
  // Square dimensions: product photos are 1:1 so social previews crop
  // cleanly. Twitter card images mirror OG. Served through the optimizer
  // so link previews and ad crawlers don't pull the original from Supabase.
  const images = product.imageUrl
    ? [
        {
          url: optimizedImageUrl(product.imageUrl, 1200),
          width: 1200,
          height: 1200,
          alt: product.name,
        },
      ]
    : undefined;
  return {
    title: product.name,
    description,
    alternates: { canonical: `/products/${product.slug}` },
    openGraph: {
      type: "website",
      title: product.name,
      description,
      images,
    },
    twitter: {
      card: "summary_large_image",
      title: product.name,
      description,
      images: images?.map((i) => i.url),
    },
  };
}

const SCHEMA_AVAILABILITY: Record<ProductStatus, string> = {
  available: "https://schema.org/InStock",
  // Reserved = one customer holds it, not a pre-order. LimitedAvailability
  // is the correct schema.org term.
  reserved: "https://schema.org/LimitedAvailability",
  sold: "https://schema.org/OutOfStock",
};

export default async function ProductDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const product = await getProductBySlug(slug);
  if (!product) notFound();

  const isAvailable = product.status === "available" && product.stockQty > 0;
  const isSold = product.status === "sold";
  const [related, usdToArs] = await Promise.all([
    product.productLineSlug
      ? getRelatedProducts(product.productLineSlug, product.id, 4)
      : Promise.resolve([]),
    getUsdToArsRate(),
  ]);

  const altCurrency =
    product.currency === "USD"
      ? {
          amount: convertUsdToArs(product.price, usdToArs),
          currency: "ARS" as const,
        }
      : {
          amount: convertArsToUsd(product.price, usdToArs),
          currency: "USD" as const,
        };

  // Where "Ver similares" sends shoppers from a sold page: the related
  // section below when it has stock, else the line's available catalog.
  const similarHref =
    related.length > 0
      ? "#similares"
      : `/catalogo?linea=${encodeURIComponent(product.productLineSlug)}&disp=available`;

  const productUrl = `${SITE_URL}/products/${product.slug}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description ?? `${product.name}, ${product.lineName}`,
    sku: product.sku ?? product.id,
    brand: { "@type": "Brand", name: product.lineName },
    category: product.lineName,
    image: product.images.length > 0 ? product.images : undefined,
    offers: {
      "@type": "Offer",
      url: productUrl,
      price: product.price,
      priceCurrency: product.currency,
      availability:
        product.status === "available" && product.stockQty <= 0
          ? "https://schema.org/OutOfStock"
          : SCHEMA_AVAILABILITY[product.status],
      itemCondition:
        product.conditionLabel === "Nuevo"
          ? "https://schema.org/NewCondition"
          : "https://schema.org/UsedCondition",
    },
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <PdpViewTracker
        slug={product.slug}
        productName={product.name}
        line={product.lineName}
        series={product.seriesName ?? null}
        price={product.price}
        currency={product.currency}
      />
      <Navbar />
      <main className="flex-1">
        <article className="max-w-7xl mx-auto px-6 py-12 md:py-16">
          <nav aria-label="Breadcrumb" className="mb-8">
            <ol className="flex items-center font-mono text-xs uppercase tracked-wide whitespace-nowrap overflow-hidden">
              <li className="shrink-0">
                <Link
                  href="/catalogo"
                  className="text-text-secondary hover:text-accent transition-colors"
                >
                  Catálogo
                </Link>
              </li>
              <li
                aria-hidden
                className="shrink-0 px-2 text-text-secondary"
              >
                ›
              </li>
              <li className="shrink-0">
                <Link
                  href={`/catalogo?linea=${encodeURIComponent(product.productLineSlug)}`}
                  className="text-text-secondary hover:text-accent transition-colors"
                >
                  {product.lineName}
                </Link>
              </li>
              <li
                aria-hidden
                className="shrink-0 px-2 text-text-secondary"
              >
                ›
              </li>
              <li
                aria-current="page"
                className="min-w-0 truncate text-text-primary"
              >
                {product.name}
              </li>
            </ol>
          </nav>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-8 md:gap-12">
            <div className="md:col-span-3">
              <div
                className={`group relative aspect-[4/5] bg-bg-surface border border-border-subtle rounded-sm overflow-hidden ${caseClassMap[product.caseGradient]} ${isSold ? soldMediaClass : ""}`}
              >
                <span className="top-accent" aria-hidden />
                <div className="absolute inset-0 silhouette-figure" />

                {product.images.length > 0 ? (
                  <CardImageCarousel
                    images={product.images}
                    alt={product.name}
                    sizes="(min-width: 768px) 60vw, 100vw"
                    enableZoom
                    priority
                  />
                ) : (
                  product.imageUrl && (
                    <Image
                      src={product.imageUrl}
                      alt={product.name}
                      fill
                      sizes="(min-width: 768px) 60vw, 100vw"
                      className="object-cover product-img-zoom"
                      priority
                    />
                  )
                )}

                <span className="absolute top-4 left-4 z-10 pointer-events-none font-mono text-[10px] tracked-wide uppercase px-2 py-1 bg-bg-deep/70 backdrop-blur-sm border border-border-subtle text-text-secondary">
                  {product.conditionLabel}
                </span>

                {isSold && <SoldStamp size="lg" />}
              </div>
            </div>

            <div className="md:col-span-2 md:sticky md:top-24 md:self-start flex flex-col gap-6">
              <div className="flex flex-col gap-2">
                <span className="font-mono text-xs uppercase tracked-wide text-accent">
                  {product.lineName}
                </span>
                <h1
                  className={`font-display text-5xl md:text-6xl tracked-mid leading-[0.95] ${isSold ? "text-text-secondary" : "text-text-primary"}`}
                >
                  {product.name}
                </h1>
                {product.seriesName && (
                  <p className="font-body text-sm text-text-secondary">
                    {product.seriesName}
                  </p>
                )}
              </div>

              <div className="flex items-end justify-between gap-4 border-t border-b border-border-subtle py-5">
                <div className="flex flex-col gap-1">
                  <span
                    className={`font-display text-4xl tracked-mid ${isSold ? "text-ink-3 line-through decoration-accent decoration-4" : "text-text-primary"}`}
                  >
                    {formatPrice(product.price, product.currency)}
                  </span>
                  {!isSold && (
                    <span className="font-mono text-[11px] uppercase tracked-wide text-text-secondary">
                      ≈ {formatPrice(altCurrency.amount, altCurrency.currency)}
                      <span className="text-text-secondary/70">
                        {" "}(al {formatShortDate()}, Dólar Blue)
                      </span>
                    </span>
                  )}
                </div>
                {isSold ? (
                  <span className="font-mono text-[11px] uppercase tracked-wide text-accent">
                    {product.statusLabel}
                  </span>
                ) : !isAvailable && product.status === "available" ? (
                  <span className="font-mono text-[11px] uppercase tracked-wide text-text-secondary">
                    Sin stock
                  </span>
                ) : (
                  <span className="flex items-center gap-2 font-mono text-[11px] uppercase tracked-wide">
                    <span
                      aria-hidden
                      className={`inline-block w-2 h-2 rounded-full ${statusDotClass[product.status]}`}
                    />
                    <span className={statusTextClass[product.status]}>
                      {product.statusLabel}
                    </span>
                  </span>
                )}
              </div>

              <div>
                <ShareButton productName={product.name} slug={product.slug} />
              </div>

              {product.description && (
                <p className="font-body text-text-secondary leading-relaxed whitespace-pre-line">
                  {product.description}
                </p>
              )}

              <ProductDetailCTA
                disabled={!isAvailable}
                sold={isSold}
                similarHref={similarHref}
                slug={product.slug}
                item={{
                  id: product.id,
                  slug: product.slug,
                  name: product.name,
                  lineName: product.lineName,
                  price: product.price,
                  currency: product.currency,
                  imageUrl: product.imageUrl,
                  stockQty: product.stockQty,
                }}
              />

              <StickyMobileCta
                disabled={!isAvailable}
                sold={isSold}
                similarHref={similarHref}
                slug={product.slug}
                item={{
                  id: product.id,
                  slug: product.slug,
                  name: product.name,
                  lineName: product.lineName,
                  price: product.price,
                  currency: product.currency,
                  imageUrl: product.imageUrl,
                  stockQty: product.stockQty,
                }}
              />

              <dl className="grid grid-cols-2 gap-x-6 gap-y-4 pt-4 border-t border-border-subtle">
                <MetaRow label="Línea" value={product.lineName} />
                {product.seriesName && (
                  <MetaRow label="Serie" value={product.seriesName} />
                )}
                <MetaRow label="Condición" value={product.conditionLabel} />
                {product.releaseYear != null && (
                  <MetaRow label="Año" value={String(product.releaseYear)} />
                )}
                {product.sku && (
                  <MetaRow label="SKU" value={product.sku} mono />
                )}
              </dl>

              {product.tags.length > 0 && (
                <div className="flex flex-wrap gap-2 pt-2">
                  {product.tags.map((t) => (
                    <span
                      key={t}
                      className="font-mono text-[10px] uppercase tracked-wide px-2 py-1 border border-border-subtle text-text-secondary"
                    >
                      {t}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </article>

        {related.length > 0 && (
          <section
            id="similares"
            className="bg-bg-surface border-t border-border-subtle scroll-mt-36"
          >
            <div className="max-w-7xl mx-auto px-6 py-20 md:py-28">
              <header className="flex flex-col gap-2 mb-10 pl-4 border-l-2 border-accent">
                <span className="font-mono text-xs uppercase tracked-wide text-text-secondary">
                  Más de la línea
                </span>
                <h2 className="font-display text-3xl md:text-4xl tracked-mid text-text-primary">
                  También te puede interesar
                </h2>
              </header>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {related.map((c) => (
                  <ProductCard key={c.id} card={c} />
                ))}
              </div>
            </div>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}

function MetaRow({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="font-mono text-[10px] uppercase tracked-wide text-text-secondary">
        {label}
      </dt>
      <dd
        className={`text-sm text-text-primary ${mono ? "font-mono" : "font-body"}`}
      >
        {value}
      </dd>
    </div>
  );
}
