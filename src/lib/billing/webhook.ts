import type Stripe from "stripe";
import { syncSubscription, syncSubscriptionById } from "@/lib/billing/repository";
import { subscriptionIdOfInvoice } from "@/lib/billing/sync";

/** Events to subscribe the Stripe webhook endpoint to. */
export const HANDLED_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.paid",
  "invoice.payment_failed",
] as const;

/**
 * Keeps each family's subscription status in step with Stripe. Every handler
 * re-reads the subscription from Stripe instead of trusting the event payload,
 * so retries and out-of-order delivery leave the same final state.
 */
export async function handleStripeEvent(event: Stripe.Event): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      if (session.mode !== "subscription" || !session.subscription) return;
      const id =
        typeof session.subscription === "string"
          ? session.subscription
          : session.subscription.id;
      await syncSubscriptionById(id);
      return;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.paused":
    case "customer.subscription.resumed":
      await syncSubscriptionById(event.data.object.id);
      return;
    case "customer.subscription.deleted":
      // A deleted subscription can no longer change; its payload is final.
      await syncSubscription(event.data.object);
      return;
    case "invoice.paid":
    case "invoice.payment_failed": {
      const id = subscriptionIdOfInvoice(event.data.object);
      if (id) await syncSubscriptionById(id);
      return;
    }
    default:
      return;
  }
}
