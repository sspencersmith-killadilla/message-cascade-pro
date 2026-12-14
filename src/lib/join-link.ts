/** Shareable password-free sign-in link. Always points at the live site so it works when copied from a preview. */
export function joinLink(orgName?: string | null): string {
  const name = orgName?.trim().slice(0, 80);
  return `https://cadence.civicplexus.org/join${name ? `?org=${encodeURIComponent(name)}` : ""}`;
}
