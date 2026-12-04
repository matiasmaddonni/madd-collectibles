import { waLink } from "@/lib/contact";
import { INSTAGRAM, TIKTOK } from "@/lib/social";
import { SocialAnchor } from "./SocialAnchor";
import { WhatsAppIcon } from "@/components/icons/WhatsAppIcon";

function MailIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <path d="m22 7-10 5L2 7" />
    </svg>
  );
}

function InstagramIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="2" y="2" width="20" height="20" rx="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37Z" />
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
    </svg>
  );
}

function TikTokIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden
    >
      <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5.8 20.1a6.34 6.34 0 0 0 10.86-4.43V8.83a8.16 8.16 0 0 0 4.77 1.52V6.91a4.85 4.85 0 0 1-1.84-.22Z" />
    </svg>
  );
}

type SocialLink = {
  label: string;
  href: string;
  Icon: (p: { size?: number }) => React.JSX.Element;
};

// Build the list from the social config so we never link a network we
// don't actually have a profile on.
const SOCIAL_LINKS: SocialLink[] = [
  { label: "Instagram", href: INSTAGRAM.url, Icon: InstagramIcon },
  ...(TIKTOK
    ? [{ label: "TikTok", href: TIKTOK.url, Icon: TikTokIcon }]
    : []),
];

const NAV_LINKS: { label: string; href: string }[] = [
  { label: "Inicio", href: "/" },
  { label: "Catálogo", href: "/catalogo" },
  { label: "Cómo Comprar", href: "/#how" },
  { label: "Sobre mí", href: "/#sobre-mi" },
];

export function Footer() {
  return (
    <footer className="border-t border-border-subtle">
      <div className="max-w-7xl mx-auto px-6 py-14">
        <div className="grid md:grid-cols-3 gap-10 items-start">
          <div>
            <span className="font-display text-2xl tracked-mid text-text-primary">
              MADD<span className="text-accent">.</span>
            </span>
            <p className="font-body text-sm mt-3 max-w-[28ch] text-text-secondary">
              De coleccionista a coleccionista.
            </p>
          </div>

          <nav className="flex flex-wrap gap-x-7 gap-y-3 md:justify-center">
            {NAV_LINKS.map((l) => (
              <a
                key={l.label}
                href={l.href}
                className="font-body text-[13px] text-text-secondary hover:text-accent transition-colors"
              >
                {l.label}
              </a>
            ))}
          </nav>

          <div className="flex md:justify-end items-center gap-3 flex-wrap">
            <a
              href={waLink()}
              className="cta-primary inline-flex items-center gap-2 px-4 h-10 rounded-md font-body text-[13px] font-medium text-text-primary"
            >
              <WhatsAppIcon size={14} color="#25D366" />
              Escribime por WhatsApp
            </a>
            <a
              href="mailto:hello@madd.shop"
              className="inline-flex items-center gap-2 px-4 h-10 rounded-md font-body text-[13px] text-text-secondary border border-border-subtle hover:text-text-primary transition-colors"
            >
              <MailIcon size={14} />
              hello@madd.shop
            </a>
          </div>
        </div>

        <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
          {SOCIAL_LINKS.map(({ label, href, Icon }) => (
            <SocialAnchor
              key={label}
              network={label.toLowerCase()}
              href={href}
              ariaLabel={label}
              className="grid place-items-center w-10 h-10 rounded-md border border-border-subtle text-text-secondary hover:text-accent hover:border-accent transition-colors"
            >
              <Icon size={18} />
            </SocialAnchor>
          ))}
        </div>

        <p className="mt-3 text-center font-mono text-[11px] text-text-secondary">
          {INSTAGRAM.followers} en Instagram
          {TIKTOK && ` · ${TIKTOK.followers} en TikTok`}
        </p>

        <div className="mt-10 pt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle">
          <p className="font-body text-xs text-text-secondary">
            © {new Date().getFullYear()} MADD<span className="text-accent">.</span>{" "}
            Todas las figuras son productos 100% originales.
          </p>
          <p className="font-body text-xs text-text-secondary">
            Hecho por un coleccionista. Vendido por un coleccionista.
          </p>
        </div>
      </div>
    </footer>
  );
}
