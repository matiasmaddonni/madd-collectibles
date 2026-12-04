import { WhatsAppIcon } from "@/components/icons/WhatsAppIcon";

function SearchIcon({ size = 18 }: { size?: number }) {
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
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </svg>
  );
}

function BagPlusIcon({ size = 18 }: { size?: number }) {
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
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
      <path d="M3 6h18" />
      <path d="M16 10a4 4 0 0 1-8 0" />
      <path d="M12 14v6" />
      <path d="M9 17h6" />
    </svg>
  );
}


const STEPS = [
  {
    n: "01",
    title: "Explorá y Elegí",
    body: "Encontrá lo que buscás, revisá condición y precio.",
    Icon: SearchIcon,
  },
  {
    n: "02",
    title: "Armá tu Lista",
    body: "Guardá tus elegidos. Los combos suelen convenir.",
    Icon: BagPlusIcon,
  },
  {
    n: "03",
    title: "Contactame por WhatsApp",
    body: "Mandame tu lista y coordinamos desde ahí.",
    Icon: WhatsAppIcon,
  },
];

export function HowToBuy() {
  return (
    <section id="how" className="bg-bg-surface border-b border-border-subtle">
      <div className="max-w-7xl mx-auto px-6 py-20 md:py-28">
        <header className="flex flex-col gap-2 mb-10">
          <span className="font-mono text-xs uppercase tracked-wide text-text-secondary">
            Proceso
          </span>
          <h2 className="font-display text-4xl md:text-5xl tracked-mid text-text-primary">
            Cómo comprar
          </h2>
        </header>

        <div className="grid md:grid-cols-3 gap-4">
          {STEPS.map((s, i) => {
            const Icon = s.Icon;
            return (
              <div
                key={s.n}
                className="group relative p-7 rounded-md bg-bg-deep border border-border-subtle"
              >
                <div className="flex items-center gap-3 mb-8">
                  <span className="font-display text-[44px] leading-none tracked-mid text-accent opacity-85">
                    {s.n}
                    <span className="text-accent">.</span>
                  </span>
                  <div className="w-11 h-11 grid place-items-center rounded-md bg-bg-elevated border border-border-medium text-text-primary">
                    <Icon size={26} />
                  </div>
                </div>
                <h3 className="font-display text-2xl tracked-mid mb-3 leading-none text-text-primary">
                  {s.title}
                </h3>
                <p className="font-body text-sm max-w-[34ch] text-text-secondary">
                  {s.body}
                </p>
                {i < STEPS.length - 1 && (
                  <div className="hidden md:block absolute top-1/2 -right-3 w-6 h-px bg-border-medium" />
                )}
              </div>
            );
          })}
        </div>

      </div>
    </section>
  );
}
