import { NextResponse } from "next/server";
import { isBillingConfigured } from "@/lib/config";
import { handleStripeEvent } from "@/lib/billing/webhook";
import { stripeClient } from "@/lib/billing/stripe";

/**
 * Stripe sends subscription and invoice events here. Point a webhook endpoint
 * at `/api/stripe/webhook` in the Stripe Dashboard and subscribe it to the events
 * listed in `HANDLED_EVENTS` (src/lib/billing/webhook.ts).
 */
export async function POST(request: Request) {
  if (!isBillingConfigured()) {
    return NextResponse.json({ error: "Billing is not configured" }, { status: 503 });
  }
  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  }
  // Signature checks need the exact bytes Stripe sent, so read the raw body.
  const body = await request.text();

  let event;
  try {
    event = await stripeClient().webhooks.constructEventAsync(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!,
    );
  } catch {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    await handleStripeEvent(event);
  } catch (error) {
    console.error(`Stripe webhook ${event.type} (${event.id}) failed`, error);
    // A 500 makes Stripe retry the event later.
    return NextResponse.json({ error: "Webhook handler failed" }, { status: 500 });
  }
  return NextResponse.json({ received: true });
}
