import type { MailAddress } from "../domain/types";

export function domainOf(address: string): string {
  const at = address.lastIndexOf("@");
  return at >= 0 ? address.slice(at + 1).toLowerCase() : "";
}

export function matchesList(address: string, list: readonly string[]): boolean {
  const addr = address.toLowerCase();
  const domain = domainOf(addr);
  return list.some((entry) => {
    if (entry.startsWith("@")) {
      const d = entry.slice(1);
      return domain === d || domain.endsWith(`.${d}`);
    }
    return addr === entry;
  });
}

export function formatAddress(a: MailAddress | null): string {
  if (!a) return "(未知发件人)";
  return a.name ? `${a.name} <${a.address}>` : a.address;
}
