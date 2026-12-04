export function formatOrderRef(id: string): string {
  const clean = id.replace(/-/g, "").slice(0, 6).toUpperCase();
  return `MADD-${clean}`;
}
