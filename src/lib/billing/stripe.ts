import Stripe from "stripe";

let client: Stripe | null = null;

/**
 * One Stripe client per server process, created on first use so builds and demo
 * mode never need a key. Prefer a restricted key (`rk_...`) with write access to
 * Customers, Checkout Sessions, Subscriptions, Customer Portal and read access
 * to Invoices.
 */
export function stripeClient(): Stripe {
  if (!client) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("Stripe is not configured");
    client = new Stripe(key, { appInfo: { name: "StoryTurn" } });
  }
  return client;
}

export function stripeProductId(): string {
  const product = process.env.STRIPE_PRODUCT_ID;
  if (!product) throw new Error("STRIPE_PRODUCT_ID is not set");
  return product;
}
