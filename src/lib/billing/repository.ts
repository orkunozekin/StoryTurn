import type Stripe from "stripe";
import { stripeClient, stripeProductId } from "@/lib/billing/stripe";
import {
  customerIdOf,
  shouldApplySubscription,
  subscriptionColumns,
} from "@/lib/billing/sync";
import {
  subscriptionHoldsPlan,
  type AdminBillingRow,
  type BillingInvoice,
  type FamilyBilling,
} from "@/lib/billing/types";
import { createServiceClient } from "@/lib/supabase/service";

type Row = Record<string, unknown>;

/**
 * Tags these Checkout Sessions in the Stripe Dashboard so this flow can be told
 * apart from any other.
 */
const CHECKOUT_INTEGRATION_ID = "storyturn_family_plan_kqzrwmtd";

function assertNoError(error: { message: string } | null, fallback: string): void {
  if (error) throw new Error(error.message || fallback);
}

export function mapFamilyBilling(row: Row): FamilyBilling {
  return {
    familyId: String(row.family_id),
    monthlyAmountCents:
      row.monthly_amount_cents == null ? null : Number(row.monthly_amount_cents),
    currency: String(row.currency ?? "usd"),
    stripeCustomerId: (row.stripe_customer_id as string | null) ?? null,
    stripeSubscriptionId: (row.stripe_subscription_id as string | null) ?? null,
    subscriptionStatus: (row.subscription_status as string | null) ?? null,
    subscribedAmountCents:
      row.subscribed_amount_cents == null ? null : Number(row.subscribed_amount_cents),
    currentPeriodEnd: (row.current_period_end as string | null) ?? null,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
  };
}

export async function getFamilyBilling(familyId: string): Promise<FamilyBilling | null> {
  const { data, error } = await createServiceClient()
    .from("family_billing")
    .select("*")
    .eq("family_id", familyId)
    .maybeSingle();
  assertNoError(error, "Could not load billing");
  return data ? mapFamilyBilling(data as Row) : null;
}

/** Every family with its parents' emails and plan, for the admin page. */
export async function listAdminBillingRows(): Promise<AdminBillingRow[]> {
  const supabase = createServiceClient();
  const [families, owners, billing] = await Promise.all([
    supabase.from("families").select("id, name").order("name"),
    supabase.from("family_members").select("family_id, email").eq("role", "owner"),
    supabase.from("family_billing").select("*"),
  ]);
  assertNoError(families.error, "Could not load families");
  assertNoError(owners.error, "Could not load family parents");
  assertNoError(billing.error, "Could not load billing");

  const emailsByFamily = new Map<string, string[]>();
  for (const row of (owners.data ?? []) as Row[]) {
    const id = String(row.family_id);
    emailsByFamily.set(id, [...(emailsByFamily.get(id) ?? []), String(row.email)]);
  }
  const billingByFamily = new Map(
    ((billing.data ?? []) as Row[]).map((row) => [
      String(row.family_id),
      mapFamilyBilling(row),
    ]),
  );
  return ((families.data ?? []) as Row[]).map((row) => {
    const familyId = String(row.id);
    return {
      familyId,
      familyName: String(row.name),
      ownerEmails: emailsByFamily.get(familyId) ?? [],
      billing: billingByFamily.get(familyId) ?? null,
    };
  });
}

function monthlyPriceData(cents: number, currency: string) {
  return {
    currency,
    product: stripeProductId(),
    unit_amount: cents,
    recurring: { interval: "month" as const },
    // The admin's amount is before tax; Stripe Tax adds tax on top.
    tax_behavior: "exclusive" as const,
  };
}

/**
 * Sets the family's monthly amount. A family already subscribed moves to the new
 * amount from its next invoice, without a mid-month proration charge or credit.
 */
export async function setFamilyMonthlyAmount(
  familyId: string,
  cents: number,
): Promise<void> {
  const supabase = createServiceClient();
  const { data: family, error: familyError } = await supabase
    .from("families")
    .select("id")
    .eq("id", familyId)
    .maybeSingle();
  assertNoError(familyError, "Could not load family");
  if (!family) throw new Error("Family not found");

  const { error } = await supabase
    .from("family_billing")
    .upsert(
      {
        family_id: familyId,
        monthly_amount_cents: cents,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "family_id" },
    );
  assertNoError(error, "Could not save the monthly amount");

  const billing = await getFamilyBilling(familyId);
  if (
    !billing?.stripeSubscriptionId ||
    !subscriptionHoldsPlan(billing.subscriptionStatus)
  ) {
    return;
  }
  const stripe = stripeClient();
  const subscription = await stripe.subscriptions.retrieve(billing.stripeSubscriptionId);
  const item = subscription.items.data[0];
  if (!item) throw new Error("The subscription has no plan to update");
  if (item.price.unit_amount === cents) return;
  const updated = await stripe.subscriptions.update(subscription.id, {
    items: [{ id: item.id, price_data: monthlyPriceData(cents, billing.currency) }],
    proration_behavior: "none",
  });
  await syncSubscription(updated);
}

/** Stops a family's plan from being offered. A live subscription keeps running. */
export async function clearFamilyMonthlyAmount(familyId: string): Promise<void> {
  const { error } = await createServiceClient()
    .from("family_billing")
    .update({ monthly_amount_cents: null, updated_at: new Date().toISOString() })
    .eq("family_id", familyId);
  assertNoError(error, "Could not remove the monthly amount");
}

/**
 * The family's Stripe Customer, created on first use. The idempotency key and
 * the `is null` guard keep two quick clicks from creating two customers.
 */
async function ensureStripeCustomer(
  billing: FamilyBilling,
  payer: { email: string; familyName: string },
): Promise<string> {
  if (billing.stripeCustomerId) return billing.stripeCustomerId;
  const customer = await stripeClient().customers.create(
    {
      email: payer.email,
      name: payer.familyName,
      metadata: { family_id: billing.familyId },
    },
    { idempotencyKey: `storyturn-family-customer-${billing.familyId}` },
  );
  const supabase = createServiceClient();
  const { error } = await supabase
    .from("family_billing")
    .update({ stripe_customer_id: customer.id, updated_at: new Date().toISOString() })
    .eq("family_id", billing.familyId)
    .is("stripe_customer_id", null);
  assertNoError(error, "Could not save the billing customer");
  const saved = await getFamilyBilling(billing.familyId);
  if (!saved?.stripeCustomerId) throw new Error("Could not save the billing customer");
  return saved.stripeCustomerId;
}

/**
 * Starts Stripe Checkout for the family's plan and returns its URL. Refuses when
 * the family has no amount yet or already has a subscription holding the plan,
 * checking Stripe itself in case a webhook has not landed yet.
 */
export async function createSubscriptionCheckout(input: {
  familyId: string;
  familyName: string;
  payerEmail: string;
  origin: string;
}): Promise<string> {
  const billing = await getFamilyBilling(input.familyId);
  if (!billing?.monthlyAmountCents) {
    throw new Error("Your plan has not been set up yet");
  }
  if (subscriptionHoldsPlan(billing.subscriptionStatus)) {
    throw new Error("Your family is already subscribed");
  }
  const customerId = await ensureStripeCustomer(billing, {
    email: input.payerEmail,
    familyName: input.familyName,
  });

  const stripe = stripeClient();
  const existing = await stripe.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 10,
  });
  const live = existing.data.find((subscription) =>
    subscriptionHoldsPlan(subscription.status),
  );
  if (live) {
    await syncSubscription(live);
    throw new Error("Your family is already subscribed");
  }

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    client_reference_id: input.familyId,
    line_items: [
      {
        quantity: 1,
        price_data: monthlyPriceData(billing.monthlyAmountCents, billing.currency),
      },
    ],
    automatic_tax: { enabled: true },
    billing_address_collection: "required",
    customer_update: { address: "auto", name: "auto" },
    tax_id_collection: { enabled: true },
    integration_identifier: CHECKOUT_INTEGRATION_ID,
    success_url: `${input.origin}/family/billing?checkout=success`,
    cancel_url: `${input.origin}/family/billing?checkout=cancelled`,
  });
  if (!session.url) throw new Error("Stripe did not return a checkout link");
  return session.url;
}

/**
 * A Customer Portal link. `payment_method_update` opens straight onto changing
 * the card; otherwise the portal's home (invoices, plan, cancel if enabled).
 */
export async function createBillingPortalSession(input: {
  familyId: string;
  origin: string;
  flow?: "payment_method_update";
}): Promise<string> {
  const billing = await getFamilyBilling(input.familyId);
  if (!billing?.stripeCustomerId) throw new Error("Subscribe first to manage billing");
  const returnUrl = `${input.origin}/family/billing`;
  const session = await stripeClient().billingPortal.sessions.create({
    customer: billing.stripeCustomerId,
    return_url: returnUrl,
    ...(input.flow ? { flow_data: { type: input.flow } } : {}),
  });
  return session.url;
}

export function mapInvoice(invoice: Stripe.Invoice): BillingInvoice {
  const taxCents = (invoice.total_taxes ?? []).reduce((sum, tax) => sum + tax.amount, 0);
  return {
    id: invoice.id ?? "",
    number: invoice.number ?? null,
    createdAt: new Date(invoice.created * 1000).toISOString(),
    status: invoice.status ?? "draft",
    totalCents: invoice.total,
    taxCents,
    currency: invoice.currency,
    pdfUrl: invoice.invoice_pdf ?? null,
    hostedUrl: invoice.hosted_invoice_url ?? null,
  };
}

/** Finalized invoices for the family's customer, newest first. Drafts are hidden. */
export async function listFamilyInvoices(familyId: string): Promise<BillingInvoice[]> {
  const billing = await getFamilyBilling(familyId);
  if (!billing?.stripeCustomerId) return [];
  const invoices = await stripeClient().invoices.list({
    customer: billing.stripeCustomerId,
    limit: 24,
  });
  return invoices.data
    .filter((invoice) => invoice.status !== "draft" && invoice.status !== "void")
    .map(mapInvoice);
}

/**
 * Copies a Stripe subscription onto its family's billing row. The family is
 * found from the subscription's Customer, which this app created and stored.
 */
export async function syncSubscription(
  subscription: Stripe.Subscription,
): Promise<boolean> {
  const customerId = customerIdOf(subscription.customer);
  if (!customerId) return false;
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("family_billing")
    .select("family_id, stripe_subscription_id, subscription_status")
    .eq("stripe_customer_id", customerId)
    .maybeSingle();
  assertNoError(error, "Could not load billing");
  if (!data) return false;
  const stored = data as {
    family_id: string;
    stripe_subscription_id: string | null;
    subscription_status: string | null;
  };
  if (!shouldApplySubscription(stored, subscription)) return false;

  const { error: updateError } = await supabase
    .from("family_billing")
    .update({
      ...subscriptionColumns(subscription),
      updated_at: new Date().toISOString(),
    })
    .eq("family_id", stored.family_id);
  assertNoError(updateError, "Could not save the subscription");
  return true;
}

/** Re-reads a subscription from Stripe, so event order never matters, and syncs it. */
export async function syncSubscriptionById(subscriptionId: string): Promise<boolean> {
  const subscription = await stripeClient().subscriptions.retrieve(subscriptionId);
  return syncSubscription(subscription);
}
