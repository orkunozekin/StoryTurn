/** Largest monthly amount the admin form accepts, in cents ($10,000.00). */
export const MAX_MONTHLY_AMOUNT_CENTS = 1_000_000;

/**
 * Parses an admin-entered amount like "80", "80.5", "$1,080.00" into cents.
 * Rejects anything that is not a positive amount with at most two decimals, so a
 * typo never becomes a charge.
 */
export function parseAmountToCents(input: string): number {
  const cleaned = input.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error("Enter an amount like 80 or 80.00");
  }
  const [whole, fraction = ""] = cleaned.split(".");
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (cents <= 0) throw new Error("The monthly amount must be more than zero");
  if (cents > MAX_MONTHLY_AMOUNT_CENTS) {
    throw new Error("The monthly amount is too large");
  }
  return cents;
}

export function formatMoney(cents: number, currency = "usd"): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency.toUpperCase(),
  }).format(cents / 100);
}

/** Value for an `<input>` showing cents as dollars, e.g. 8000 -> "80.00". */
export function centsToInputValue(cents: number | null): string {
  return cents == null ? "" : (cents / 100).toFixed(2);
}
