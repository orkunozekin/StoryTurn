/** A family's billing row, mirrored from `public.family_billing`. */
export type FamilyBilling = {
  familyId: string;
  monthlyAmountCents: number | null;
  currency: string;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  subscriptionStatus: string | null;
  subscribedAmountCents: number | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
};

export type BillingInvoice = {
  id: string;
  number: string | null;
  createdAt: string;
  status: string;
  totalCents: number;
  taxCents: number;
  currency: string;
  pdfUrl: string | null;
  hostedUrl: string | null;
};

export type AdminBillingRow = {
  familyId: string;
  familyName: string;
  ownerEmails: string[];
  billing: FamilyBilling | null;
};

/**
 * Subscription statuses that still hold the family's plan. A family in one of
 * these must not be sent through Checkout again, or it would pay twice.
 * `incomplete_expired` and `canceled` are terminal; the family can subscribe anew.
 */
const HOLDING_STATUSES = new Set([
  "active",
  "trialing",
  "past_due",
  "unpaid",
  "incomplete",
  "paused",
]);

export function subscriptionHoldsPlan(status: string | null | undefined): boolean {
  return status != null && HOLDING_STATUSES.has(status);
}

export function subscriptionStatusLabel(status: string | null): string {
  switch (status) {
    case "active":
      return "Active";
    case "trialing":
      return "Trial";
    case "past_due":
      return "Payment overdue";
    case "unpaid":
      return "Unpaid";
    case "incomplete":
      return "Awaiting payment";
    case "paused":
      return "Paused";
    case "canceled":
      return "Canceled";
    case "incomplete_expired":
      return "Expired";
    default:
      return "Not subscribed";
  }
}
