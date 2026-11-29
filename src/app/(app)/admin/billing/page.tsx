import { notFound, redirect } from "next/navigation";
import { clearFamilyAmountAction, setFamilyAmountAction } from "@/app/billing-actions";
import { BackLink } from "@/components/back-link";
import { ConfirmationForm } from "@/components/confirmation-form";
import { ToastForm } from "@/components/toast-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { currentPlatformAdmin } from "@/lib/billing/admin";
import { centsToInputValue, formatMoney } from "@/lib/billing/money";
import { listAdminBillingRows } from "@/lib/billing/repository";
import { subscriptionHoldsPlan, subscriptionStatusLabel } from "@/lib/billing/types";
import { isBillingConfigured } from "@/lib/config";
import { getCurrentUser } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function AdminBillingPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  // Non-admins get a plain 404 so the page's existence is not advertised.
  if (!(await currentPlatformAdmin())) notFound();

  if (!isBillingConfigured()) {
    return (
      <AdminShell>
        <p className="mt-6 text-muted-foreground">
          Billing is not configured. Set the Stripe and Supabase service keys listed in
          the README.
        </p>
      </AdminShell>
    );
  }

  const { q = "" } = await searchParams;
  const query = q.trim().toLowerCase();
  const rows = (await listAdminBillingRows()).filter(
    (row) =>
      !query ||
      row.familyName.toLowerCase().includes(query) ||
      row.ownerEmails.some((email) => email.toLowerCase().includes(query)),
  );

  return (
    <AdminShell>
      <form className="mt-6 flex gap-2" role="search">
        <Input
          name="q"
          defaultValue={q}
          placeholder="Search family or parent email"
          aria-label="Search families"
          className="text-base sm:text-sm"
        />
        <Button type="submit" variant="outline">
          Search
        </Button>
      </form>

      {rows.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No families found.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {rows.map((row) => {
            const billing = row.billing;
            const currency = billing?.currency ?? "usd";
            const subscribed = subscriptionHoldsPlan(billing?.subscriptionStatus);
            return (
              <li key={row.familyId} className="story-panel rounded-2xl p-5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-display text-lg">{row.familyName}</p>
                    <p className="break-all text-sm text-muted-foreground">
                      {row.ownerEmails.join(", ") || "No parent"}
                    </p>
                  </div>
                  <Badge variant={subscribed ? "default" : "secondary"}>
                    {subscriptionStatusLabel(billing?.subscriptionStatus ?? null)}
                  </Badge>
                </div>
                {subscribed && billing?.subscribedAmountCents != null && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    Charging {formatMoney(billing.subscribedAmountCents, currency)} /
                    month before tax
                  </p>
                )}
                <ToastForm
                  action={setFamilyAmountAction}
                  successMessage={
                    subscribed
                      ? "Saved. The new amount applies from the next invoice."
                      : "Saved. The family can now subscribe."
                  }
                  resetOnSuccess={false}
                  className="mt-4 flex flex-wrap items-end gap-3"
                >
                  <input type="hidden" name="familyId" value={row.familyId} />
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">Monthly amount before tax (USD)</span>
                    <Input
                      name="amount"
                      inputMode="decimal"
                      pattern="\$?[0-9,]+(\.[0-9]{1,2})?"
                      placeholder="80.00"
                      defaultValue={centsToInputValue(
                        billing?.monthlyAmountCents ?? null,
                      )}
                      aria-label={`Monthly amount for ${row.familyName}`}
                      required
                      className="w-40 text-base sm:text-sm"
                    />
                  </label>
                  <Button type="submit">Save amount</Button>
                </ToastForm>
                {billing?.monthlyAmountCents != null && !subscribed && (
                  <ConfirmationForm
                    title="Remove this family's plan?"
                    description="They will no longer be able to subscribe until you set an amount again."
                    confirmLabel="Remove plan"
                    action={clearFamilyAmountAction}
                    className="mt-2"
                  >
                    <input type="hidden" name="familyId" value={row.familyId} />
                    <Button type="submit" variant="ghost" size="sm">
                      Remove plan
                    </Button>
                  </ConfirmationForm>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </AdminShell>
  );
}

function AdminShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <main className="mx-auto w-full max-w-3xl px-4 py-8">
        <BackLink href="/family" label="Back to family" />
        <section className="animate-rise">
          <h1 className="font-display text-3xl text-primary">Family plans</h1>
          <p className="mt-1 text-muted-foreground">
            Set each family&apos;s monthly subscription amount. Tax is added at checkout.
            Changing the amount for a subscribed family takes effect from their next
            invoice.
          </p>
        </section>
        {children}
      </main>
    </div>
  );
}
