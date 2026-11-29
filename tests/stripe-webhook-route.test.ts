import Stripe from "stripe";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const handleStripeEvent = vi.fn();
vi.mock("@/lib/billing/webhook", () => ({ handleStripeEvent }));

const SECRET = "whsec_test_secret";
const stripe = new Stripe("sk_test_placeholder");

beforeEach(() => {
  vi.stubEnv("FORCE_DEMO_MODE", "0");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_placeholder");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("STRIPE_PRODUCT_ID", "prod_family");
  handleStripeEvent.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

async function post(body: string, signature?: string) {
  const { POST } = await import("@/app/api/stripe/webhook/route");
  return POST(
    new Request("https://x/api/stripe/webhook", {
      method: "POST",
      body,
      headers: signature ? { "stripe-signature": signature } : {},
    }),
  );
}

const payload = JSON.stringify({
  id: "evt_1",
  object: "event",
  type: "customer.subscription.updated",
  data: { object: { id: "sub_1" } },
});

it("handles an event signed with the endpoint secret", async () => {
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  const response = await post(payload, signature);
  expect(response.status).toBe(200);
  expect(handleStripeEvent).toHaveBeenCalledWith(
    expect.objectContaining({ id: "evt_1", type: "customer.subscription.updated" }),
  );
});

it("rejects missing and forged signatures without handling the event", async () => {
  expect((await post(payload)).status).toBe(400);
  const forged = stripe.webhooks.generateTestHeaderString({
    payload,
    secret: "whsec_someone_else",
  });
  expect((await post(payload, forged)).status).toBe(400);
  expect(handleStripeEvent).not.toHaveBeenCalled();
});

it("returns 500 so Stripe retries when handling fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  handleStripeEvent.mockRejectedValue(new Error("db down"));
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });
  expect((await post(payload, signature)).status).toBe(500);
});

it("is unavailable when billing is not configured", async () => {
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
  expect((await post(payload, "t=1,v1=x")).status).toBe(503);
});
