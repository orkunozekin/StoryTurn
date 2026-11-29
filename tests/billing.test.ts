import type Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { centsToInputValue, formatMoney, parseAmountToCents } from "@/lib/billing/money";
import {
  shouldApplySubscription,
  subscriptionColumns,
  subscriptionIdOfInvoice,
} from "@/lib/billing/sync";
import { subscriptionHoldsPlan } from "@/lib/billing/types";
import { isPlatformAdminEmail } from "@/lib/billing/admin";

type Table = Record<string, unknown>[];
const db: Record<string, Table> = {};

/** Just enough of the Supabase query builder for the billing repository. */
function query(table: string) {
  const filters: ((row: Record<string, unknown>) => boolean)[] = [];
  let patch: Record<string, unknown> | null = null;
  const rows = () => (db[table] ?? []).filter((row) => filters.every((f) => f(row)));
  const builder = {
    select: () => builder,
    order: () => builder,
    eq(column: string, value: unknown) {
      filters.push((row) => row[column] === value);
      return builder;
    },
    is(column: string, value: unknown) {
      filters.push((row) => (row[column] ?? null) === value);
      return builder;
    },
    update(values: Record<string, unknown>) {
      patch = values;
      return builder;
    },
    upsert(values: Record<string, unknown>) {
      const list = (db[table] ??= []);
      const existing = list.find((row) => row.family_id === values.family_id);
      if (existing) Object.assign(existing, values);
      else list.push({ currency: "usd", cancel_at_period_end: false, ...values });
      return Promise.resolve({ error: null });
    },
    maybeSingle: () => Promise.resolve({ data: rows()[0] ?? null, error: null }),
    then(resolve: (value: { data: unknown; error: null }) => void) {
      if (patch) for (const row of rows()) Object.assign(row, patch);
      resolve({ data: patch ? null : rows(), error: null });
    },
  };
  return builder;
}

vi.mock("@/lib/supabase/service", () => ({
  createServiceClient: () => ({ from: query }),
}));

const stripe = {
  customers: { create: vi.fn() },
  subscriptions: { list: vi.fn(), retrieve: vi.fn(), update: vi.fn() },
  checkout: { sessions: { create: vi.fn() } },
  billingPortal: { sessions: { create: vi.fn() } },
  invoices: { list: vi.fn() },
};

vi.mock("@/lib/billing/stripe", () => ({
  stripeClient: () => stripe,
  stripeProductId: () => "prod_family",
}));

function subscription(overrides: Partial<Stripe.Subscription> = {}): Stripe.Subscription {
  return {
    id: "sub_1",
    customer: "cus_1",
    status: "active",
    cancel_at_period_end: false,
    cancel_at: null,
    items: {
      data: [
        {
          id: "si_1",
          current_period_end: 1_800_000_000,
          price: { unit_amount: 8000 },
        },
      ],
    },
    ...overrides,
  } as unknown as Stripe.Subscription;
}

const FAMILY = "family-1";

beforeEach(() => {
  vi.clearAllMocks();
  db.families = [{ id: FAMILY, name: "Rivera" }];
  db.family_members = [{ family_id: FAMILY, email: "alex@example.com", role: "owner" }];
  db.family_billing = [];
});

describe("parseAmountToCents", () => {
  it.each([
    ["80", 8000],
    ["80.00", 8000],
    ["80.5", 8050],
    ["$1,080.99", 108099],
    [" 0.50 ", 50],
  ])("parses %s", (input, cents) => {
    expect(parseAmountToCents(input)).toBe(cents);
  });

  it.each(["", "abc", "-5", "0", "0.00", "80.001", "1e3", "100000.01"])(
    "rejects %j",
    (input) => {
      expect(() => parseAmountToCents(input)).toThrow();
    },
  );

  it("formats cents for display and inputs", () => {
    expect(formatMoney(8000)).toBe("$80.00");
    expect(centsToInputValue(8050)).toBe("80.50");
    expect(centsToInputValue(null)).toBe("");
  });
});

describe("platform admins", () => {
  it("matches listed emails case-insensitively", () => {
    expect(isPlatformAdminEmail("Admin@Example.com", ["admin@example.com"])).toBe(true);
    expect(isPlatformAdminEmail("other@example.com", ["admin@example.com"])).toBe(false);
    expect(isPlatformAdminEmail(null, ["admin@example.com"])).toBe(false);
    expect(isPlatformAdminEmail("admin@example.com", [])).toBe(false);
  });
});

describe("subscription sync rules", () => {
  it("copies status, amount and the item's period end", () => {
    expect(subscriptionColumns(subscription())).toEqual({
      stripe_subscription_id: "sub_1",
      subscription_status: "active",
      subscribed_amount_cents: 8000,
      current_period_end: new Date(1_800_000_000 * 1000).toISOString(),
      cancel_at_period_end: false,
    });
    expect(
      subscriptionColumns(subscription({ cancel_at: 1_800_000_000 }))
        .cancel_at_period_end,
    ).toBe(true);
  });

  it("never lets a late event about an old subscription replace a live one", () => {
    const live = { stripe_subscription_id: "sub_new", subscription_status: "active" };
    expect(shouldApplySubscription(live, subscription({ id: "sub_old" }))).toBe(false);
    expect(shouldApplySubscription(live, subscription({ id: "sub_new" }))).toBe(true);
    const ended = { stripe_subscription_id: "sub_old", subscription_status: "canceled" };
    expect(shouldApplySubscription(ended, subscription({ id: "sub_new" }))).toBe(true);
    const none = { stripe_subscription_id: null, subscription_status: null };
    expect(shouldApplySubscription(none, subscription())).toBe(true);
  });

  it("finds an invoice's subscription through its parent", () => {
    const invoice = {
      parent: { subscription_details: { subscription: "sub_1" } },
    } as unknown as Stripe.Invoice;
    expect(subscriptionIdOfInvoice(invoice)).toBe("sub_1");
    expect(subscriptionIdOfInvoice({ parent: null } as unknown as Stripe.Invoice)).toBe(
      null,
    );
  });

  it("treats only ended subscriptions as free to subscribe again", () => {
    for (const status of ["active", "trialing", "past_due", "unpaid", "incomplete"]) {
      expect(subscriptionHoldsPlan(status)).toBe(true);
    }
    for (const status of ["canceled", "incomplete_expired", null]) {
      expect(subscriptionHoldsPlan(status)).toBe(false);
    }
  });
});

describe("billing repository", () => {
  it("sets an amount for a family without a subscription", async () => {
    const { setFamilyMonthlyAmount, getFamilyBilling } =
      await import("@/lib/billing/repository");
    await setFamilyMonthlyAmount(FAMILY, 8000);
    expect((await getFamilyBilling(FAMILY))?.monthlyAmountCents).toBe(8000);
    expect(stripe.subscriptions.update).not.toHaveBeenCalled();
  });

  it("refuses unknown families", async () => {
    const { setFamilyMonthlyAmount } = await import("@/lib/billing/repository");
    await expect(setFamilyMonthlyAmount("nope", 8000)).rejects.toThrow(
      "Family not found",
    );
  });

  it("moves a live subscription to the new amount from the next invoice", async () => {
    db.family_billing.push({
      family_id: FAMILY,
      monthly_amount_cents: 8000,
      currency: "usd",
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_1",
      subscription_status: "active",
    });
    stripe.subscriptions.retrieve.mockResolvedValue(subscription());
    stripe.subscriptions.update.mockResolvedValue(
      subscription({
        items: {
          data: [{ id: "si_1", current_period_end: 1, price: { unit_amount: 9500 } }],
        } as unknown as Stripe.Subscription["items"],
      }),
    );
    const { setFamilyMonthlyAmount, getFamilyBilling } =
      await import("@/lib/billing/repository");
    await setFamilyMonthlyAmount(FAMILY, 9500);
    expect(stripe.subscriptions.update).toHaveBeenCalledWith("sub_1", {
      items: [
        {
          id: "si_1",
          price_data: {
            currency: "usd",
            product: "prod_family",
            unit_amount: 9500,
            recurring: { interval: "month" },
            tax_behavior: "exclusive",
          },
        },
      ],
      proration_behavior: "none",
    });
    const billing = await getFamilyBilling(FAMILY);
    expect(billing?.monthlyAmountCents).toBe(9500);
    expect(billing?.subscribedAmountCents).toBe(9500);
  });

  it("starts Checkout with the family's amount, tax on top", async () => {
    db.family_billing.push({
      family_id: FAMILY,
      monthly_amount_cents: 8000,
      currency: "usd",
    });
    stripe.customers.create.mockResolvedValue({ id: "cus_new" });
    stripe.subscriptions.list.mockResolvedValue({ data: [] });
    stripe.checkout.sessions.create.mockResolvedValue({ url: "https://checkout.test/s" });
    const { createSubscriptionCheckout, getFamilyBilling } =
      await import("@/lib/billing/repository");
    const url = await createSubscriptionCheckout({
      familyId: FAMILY,
      familyName: "Rivera",
      payerEmail: "alex@example.com",
      origin: "https://www.storyturn.app",
    });
    expect(url).toBe("https://checkout.test/s");
    expect(stripe.customers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "alex@example.com",
        metadata: { family_id: FAMILY },
      }),
      { idempotencyKey: `storyturn-family-customer-${FAMILY}` },
    );
    expect((await getFamilyBilling(FAMILY))?.stripeCustomerId).toBe("cus_new");
    const params = stripe.checkout.sessions.create.mock.calls[0][0];
    expect(params).toMatchObject({
      mode: "subscription",
      customer: "cus_new",
      client_reference_id: FAMILY,
      automatic_tax: { enabled: true },
      line_items: [
        {
          quantity: 1,
          price_data: {
            unit_amount: 8000,
            recurring: { interval: "month" },
            tax_behavior: "exclusive",
          },
        },
      ],
      success_url: "https://www.storyturn.app/family/billing?checkout=success",
    });
    expect(params).not.toHaveProperty("payment_method_types");
  });

  it("refuses Checkout before the admin sets an amount", async () => {
    const { createSubscriptionCheckout } = await import("@/lib/billing/repository");
    await expect(
      createSubscriptionCheckout({
        familyId: FAMILY,
        familyName: "Rivera",
        payerEmail: "alex@example.com",
        origin: "https://x",
      }),
    ).rejects.toThrow("not been set up");
  });

  it("refuses a second Checkout when Stripe already has a live subscription", async () => {
    db.family_billing.push({
      family_id: FAMILY,
      monthly_amount_cents: 8000,
      currency: "usd",
      stripe_customer_id: "cus_1",
    });
    stripe.subscriptions.list.mockResolvedValue({ data: [subscription()] });
    const { createSubscriptionCheckout, getFamilyBilling } =
      await import("@/lib/billing/repository");
    await expect(
      createSubscriptionCheckout({
        familyId: FAMILY,
        familyName: "Rivera",
        payerEmail: "alex@example.com",
        origin: "https://x",
      }),
    ).rejects.toThrow("already subscribed");
    expect(stripe.checkout.sessions.create).not.toHaveBeenCalled();
    expect((await getFamilyBilling(FAMILY))?.subscriptionStatus).toBe("active");
  });

  it("opens the portal on the payment-method flow for the family's customer", async () => {
    db.family_billing.push({ family_id: FAMILY, stripe_customer_id: "cus_1" });
    stripe.billingPortal.sessions.create.mockResolvedValue({
      url: "https://portal.test",
    });
    const { createBillingPortalSession } = await import("@/lib/billing/repository");
    await createBillingPortalSession({
      familyId: FAMILY,
      origin: "https://x",
      flow: "payment_method_update",
    });
    expect(stripe.billingPortal.sessions.create).toHaveBeenCalledWith({
      customer: "cus_1",
      return_url: "https://x/family/billing",
      flow_data: { type: "payment_method_update" },
    });
  });

  it("lists finalized invoices with PDF links and tax", async () => {
    db.family_billing.push({ family_id: FAMILY, stripe_customer_id: "cus_1" });
    stripe.invoices.list.mockResolvedValue({
      data: [
        {
          id: "in_1",
          number: "ST-0001",
          created: 1_800_000_000,
          status: "paid",
          total: 8660,
          total_taxes: [{ amount: 660 }],
          currency: "usd",
          invoice_pdf: "https://pay.stripe.com/invoice/in_1/pdf",
          hosted_invoice_url: "https://invoice.stripe.com/in_1",
        },
        { id: "in_draft", status: "draft", created: 1, total: 0, currency: "usd" },
      ],
    });
    const { listFamilyInvoices } = await import("@/lib/billing/repository");
    const invoices = await listFamilyInvoices(FAMILY);
    expect(stripe.invoices.list).toHaveBeenCalledWith({ customer: "cus_1", limit: 24 });
    expect(invoices).toEqual([
      expect.objectContaining({
        id: "in_1",
        totalCents: 8660,
        taxCents: 660,
        pdfUrl: "https://pay.stripe.com/invoice/in_1/pdf",
      }),
    ]);
  });

  it("returns no invoices for a family that never subscribed", async () => {
    const { listFamilyInvoices } = await import("@/lib/billing/repository");
    expect(await listFamilyInvoices(FAMILY)).toEqual([]);
    expect(stripe.invoices.list).not.toHaveBeenCalled();
  });

  it("syncs a subscription onto the family found by its customer", async () => {
    db.family_billing.push({ family_id: FAMILY, stripe_customer_id: "cus_1" });
    const { syncSubscription, getFamilyBilling } =
      await import("@/lib/billing/repository");
    expect(await syncSubscription(subscription({ status: "past_due" }))).toBe(true);
    expect((await getFamilyBilling(FAMILY))?.subscriptionStatus).toBe("past_due");
    expect(await syncSubscription(subscription({ customer: "cus_unknown" }))).toBe(false);
  });
});

describe("webhook events", () => {
  it("re-reads the subscription for checkout, lifecycle and invoice events", async () => {
    db.family_billing.push({ family_id: FAMILY, stripe_customer_id: "cus_1" });
    stripe.subscriptions.retrieve.mockResolvedValue(subscription());
    const { handleStripeEvent } = await import("@/lib/billing/webhook");
    const events = [
      {
        type: "checkout.session.completed",
        data: { object: { mode: "subscription", subscription: "sub_1" } },
      },
      { type: "customer.subscription.updated", data: { object: { id: "sub_1" } } },
      {
        type: "invoice.payment_failed",
        data: { object: { parent: { subscription_details: { subscription: "sub_1" } } } },
      },
    ];
    for (const event of events) {
      await handleStripeEvent(event as unknown as Stripe.Event);
    }
    expect(stripe.subscriptions.retrieve).toHaveBeenCalledTimes(3);
    expect(stripe.subscriptions.retrieve).toHaveBeenCalledWith("sub_1");
    expect(db.family_billing[0].subscription_status).toBe("active");
  });

  it("applies a deleted subscription from the event payload", async () => {
    db.family_billing.push({
      family_id: FAMILY,
      stripe_customer_id: "cus_1",
      stripe_subscription_id: "sub_1",
      subscription_status: "active",
    });
    const { handleStripeEvent } = await import("@/lib/billing/webhook");
    await handleStripeEvent({
      type: "customer.subscription.deleted",
      data: { object: subscription({ status: "canceled" }) },
    } as unknown as Stripe.Event);
    expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled();
    expect(db.family_billing[0].subscription_status).toBe("canceled");
  });

  it("ignores one-time Checkout sessions and unrelated events", async () => {
    const { handleStripeEvent } = await import("@/lib/billing/webhook");
    await handleStripeEvent({
      type: "checkout.session.completed",
      data: { object: { mode: "payment", subscription: null } },
    } as unknown as Stripe.Event);
    await handleStripeEvent({
      type: "customer.created",
      data: { object: {} },
    } as unknown as Stripe.Event);
    expect(stripe.subscriptions.retrieve).not.toHaveBeenCalled();
  });
});
