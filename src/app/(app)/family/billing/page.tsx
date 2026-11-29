import { Download, ExternalLink } from "lucide-react";
import { redirect } from "next/navigation";
import { openBillingPortalAction, startSubscriptionAction } from "@/app/billing-actions";
import { BackLink } from "@/components/back-link";
import { ToastForm } from "@/components/toast-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/billing/money";
import { getFamilyBilling, listFamilyInvoices } from "@/lib/billing/repository";
import {
  subscriptionHoldsPlan,
  subscriptionStatusLabel,
  type BillingInvoice,
  type FamilyBilling,
} from "@/lib/billing/types";
import { isBillingConfigured } from "@/lib/config";
import { getCurrentMember, getCurrentUser } from "@/lib/data";

export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
});

function formatDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

const INVOICE_STATUS: Record<string, string> = {
  paid: "Paid",
  open: "Due",
  uncollectible: "Uncollectible",
};

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  const { checkout } = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const member = await getCurrentMember();
  if (!member) redirect("/onboarding");
  if (member.role !== "owner") redirect("/family");

  if (!isBillingConfigured()) {
    return (
      <BillingShell>
        <p className="mt-6 text-muted-foreground">Billing is not available yet.</p>
      </BillingShell>
    );
  }

  const billing = await getFamilyBilling(member.familyId);
  let invoices: BillingInvoice[] = [];
  let invoicesFailed = false;
  try {
    invoices = await listFamilyInvoices(member.familyId);
  } catch (error) {
    console.error("Could not load invoices", error);
    invoicesFailed = true;
  }

  return (
    <BillingShell>
      {checkout === "success" && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-border bg-secondary/50 p-3 text-sm"
        >
          Thanks! Your subscription is being confirmed. It can take a few seconds to show
          here.
        </p>
      )}
      {checkout === "cancelled" && (
        <p
          role="status"
          className="mt-4 rounded-lg border border-border bg-secondary/50 p-3 text-sm"
        >
          Checkout was cancelled. You have not been charged.
        </p>
      )}

      <PlanPanel billing={billing} />

      <section className="story-panel reveal mt-6 rounded-2xl p-5">
        <h2 className="font-display text-xl">Invoices</h2>
        {invoicesFailed ? (
          <p className="mt-3 text-sm text-muted-foreground">
            Invoices could not be loaded right now. Try again in a moment.
          </p>
        ) : invoices.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No invoices yet.</p>
        ) : (
          <ul className="mt-4 space-y-2">
            {invoices.map((invoice) => (
              <InvoiceRow key={invoice.id} invoice={invoice} />
            ))}
          </ul>
        )}
      </section>
    </BillingShell>
  );
}

function BillingShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <main className="mx-auto w-full max-w-3xl px-4 py-8">
        <BackLink href="/family" label="Back to family" />
        <section className="animate-rise">
          <h1 className="font-display text-3xl text-primary">Billing</h1>
          <p className="mt-1 text-muted-foreground">
            Your monthly plan, payment method, and invoices.
          </p>
        </section>
        {children}
      </main>
    </div>
  );
}

function PlanPanel({ billing }: { billing: FamilyBilling | null }) {
  const subscribed = subscriptionHoldsPlan(billing?.subscriptionStatus);
  const currency = billing?.currency ?? "usd";

  if (!billing?.monthlyAmountCents && !subscribed) {
    return (
      <section className="story-panel reveal mt-6 rounded-2xl p-5">
        <h2 className="font-display text-xl">Your plan</h2>
        <p className="mt-3 text-sm text-muted-foreground">
          Your plan has not been set up yet. We will let you know when it is ready.
        </p>
      </section>
    );
  }

  if (!subscribed) {
    return (
      <section className="story-panel reveal mt-6 rounded-2xl p-5">
        <h2 className="font-display text-xl">Your plan</h2>
        <p className="mt-3 text-2xl font-bold">
          {formatMoney(billing!.monthlyAmountCents!, currency)}
          <span className="text-base font-normal text-muted-foreground">
            {" "}
            / month + tax
          </span>
        </p>
        {billing?.subscriptionStatus && (
          <p className="mt-1 text-sm text-muted-foreground">
            Your previous subscription is{" "}
            {subscriptionStatusLabel(billing.subscriptionStatus).toLowerCase()}.
          </p>
        )}
        <ToastForm
          action={startSubscriptionAction}
          successMessage="Opening checkout"
          className="mt-4"
        >
          <Button type="submit">Subscribe</Button>
        </ToastForm>
        <p className="mt-2 text-xs text-muted-foreground">
          You will enter your card and billing address on Stripe&apos;s secure checkout.
          Tax is calculated from your billing address.
        </p>
      </section>
    );
  }

  const charged = billing?.subscribedAmountCents ?? billing?.monthlyAmountCents ?? null;
  const upcomingChange =
    billing?.monthlyAmountCents != null &&
    billing.subscribedAmountCents != null &&
    billing.monthlyAmountCents !== billing.subscribedAmountCents;

  return (
    <section className="story-panel reveal mt-6 rounded-2xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl">Your plan</h2>
        <Badge
          variant={billing?.subscriptionStatus === "active" ? "default" : "destructive"}
        >
          {subscriptionStatusLabel(billing?.subscriptionStatus ?? null)}
        </Badge>
      </div>
      {charged != null && (
        <p className="mt-3 text-2xl font-bold">
          {formatMoney(charged, currency)}
          <span className="text-base font-normal text-muted-foreground">
            {" "}
            / month + tax
          </span>
        </p>
      )}
      {upcomingChange && (
        <p className="mt-1 text-sm text-muted-foreground">
          Changing to {formatMoney(billing!.monthlyAmountCents!, currency)} / month from
          your next invoice.
        </p>
      )}
      {billing?.currentPeriodEnd && (
        <p className="mt-1 text-sm text-muted-foreground">
          {billing.cancelAtPeriodEnd ? "Ends on " : "Renews on "}
          {formatDate(billing.currentPeriodEnd)}
        </p>
      )}
      {(billing?.subscriptionStatus === "past_due" ||
        billing?.subscriptionStatus === "unpaid") && (
        <p className="mt-3 rounded-lg border border-destructive/40 p-3 text-sm">
          Your last payment did not go through. Update your payment method so we can try
          again.
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <ToastForm action={openBillingPortalAction} successMessage="Opening Stripe">
          <input type="hidden" name="flow" value="payment_method_update" />
          <Button type="submit">Update payment method</Button>
        </ToastForm>
        <ToastForm action={openBillingPortalAction} successMessage="Opening Stripe">
          <Button type="submit" variant="outline">
            Manage billing
          </Button>
        </ToastForm>
      </div>
    </section>
  );
}

function InvoiceRow({ invoice }: { invoice: BillingInvoice }) {
  const label = invoice.number ?? "Invoice";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
      <div className="min-w-0">
        <p className="font-medium">
          {formatDate(invoice.createdAt)} ·{" "}
          {formatMoney(invoice.totalCents, invoice.currency)}
        </p>
        <p className="text-xs text-muted-foreground">
          {label} · {INVOICE_STATUS[invoice.status] ?? invoice.status}
          {invoice.taxCents > 0 &&
            ` · includes ${formatMoney(invoice.taxCents, invoice.currency)} tax`}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {invoice.status === "open" && invoice.hostedUrl && (
          <a
            href={invoice.hostedUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-sm font-medium text-primary hover:bg-secondary"
          >
            <ExternalLink className="size-4" aria-hidden="true" />
            Pay
          </a>
        )}
        {invoice.pdfUrl && (
          <a
            href={invoice.pdfUrl}
            aria-label={`Download ${label} as PDF`}
            className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-sm font-medium text-primary hover:bg-secondary"
          >
            <Download className="size-4" aria-hidden="true" />
            PDF
          </a>
        )}
      </div>
    </li>
  );
}
