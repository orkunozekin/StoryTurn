import type Stripe from "stripe";
import { subscriptionHoldsPlan } from "@/lib/billing/types";

/** Columns of `family_billing` that mirror a Stripe subscription. */
export type SubscriptionColumns = {
  stripe_subscription_id: string;
  subscription_status: string;
  subscribed_amount_cents: number | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
};

export function subscriptionColumns(
  subscription: Stripe.Subscription,
): SubscriptionColumns {
  const item = subscription.items.data[0];
  const periodEnd = item?.current_period_end;
  return {
    stripe_subscription_id: subscription.id,
    subscription_status: subscription.status,
    subscribed_amount_cents: item?.price.unit_amount ?? null,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    cancel_at_period_end: Boolean(
      subscription.cancel_at_period_end || subscription.cancel_at,
    ),
  };
}

/**
 * Whether an event about `incoming` may overwrite the stored subscription.
 * Stripe does not guarantee event order, so a late event about an old, ended
 * subscription must not replace a newer live one the family has since started.
 */
export function shouldApplySubscription(
  stored: { stripe_subscription_id: string | null; subscription_status: string | null },
  incoming: Stripe.Subscription,
): boolean {
  if (!stored.stripe_subscription_id) return true;
  if (stored.stripe_subscription_id === incoming.id) return true;
  return !subscriptionHoldsPlan(stored.subscription_status);
}

export function customerIdOf(
  customer: string | Stripe.Customer | Stripe.DeletedCustomer | null,
): string | null {
  if (!customer) return null;
  return typeof customer === "string" ? customer : customer.id;
}

export function subscriptionIdOfInvoice(invoice: Stripe.Invoice): string | null {
  const subscription = invoice.parent?.subscription_details?.subscription;
  if (!subscription) return null;
  return typeof subscription === "string" ? subscription : subscription.id;
}
