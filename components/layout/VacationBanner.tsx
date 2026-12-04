"use client";

import { useSyncExternalStore } from "react";

// Argentina time (UTC-3). The banner turns itself on and off, no deploy needed.
const STARTS_AT = Date.parse("2026-12-11T00:00:00-03:00");
const ENDS_AT = Date.parse("2026-12-29T00:00:00-03:00");

const subscribe = () => () => {};
const isActive = () => {
  const now = Date.now();
  return now >= STARTS_AT && now < ENDS_AT;
};

export function VacationBanner() {
  // Server snapshot is false so cached HTML never disagrees with the visitor's clock.
  const active = useSyncExternalStore(subscribe, isActive, () => false);
  if (!active) return null;

  return (
    <div
      role="status"
      className="bg-accent text-text-primary px-6 py-2 text-center font-body text-sm"
    >
      <strong>Vacaciones del 11 al 28 de diciembre.</strong> Podés reservar por
      WhatsApp, los envíos salen desde el 29/12.
    </div>
  );
}
