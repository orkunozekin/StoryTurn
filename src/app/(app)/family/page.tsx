import { ThemeToggle } from "@/components/theme-toggle";
import { BackLink } from "@/components/back-link";
import { FormSelect } from "@/components/form-select";
export const dynamic = "force-dynamic";
import { redirect } from "next/navigation";
import {
  addKidAction,
  updateMemberAction,
  updateKidAction,
  deleteKidAction,
  logoutAction,
} from "@/app/actions";
import { Trash2 } from "lucide-react";
import { ConfirmationForm } from "@/components/confirmation-form";
import { CopyInviteLinkButton } from "@/components/copy-invite-link-button";
import { CreateInviteForm } from "@/components/create-invite-form";
import { RelationSelect } from "@/components/relation-select";
import { ToastForm } from "@/components/toast-form";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getCurrentMember, getCurrentUser, getFamilyAdmin } from "@/lib/data";
import { familyDisplayName, familyDisplayNames } from "@/lib/first-name";
import { ageFromBirthday, formatBirthdayLabel } from "@/lib/domain/kids";
import { invitePath } from "@/lib/domain/invites";
import { appUrl, isBillingConfigured } from "@/lib/config";
import { currentPlatformAdmin } from "@/lib/billing/admin";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default async function FamilyPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string }>;
}) {
  const { invite } = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const member = await getCurrentMember();
  if (!member) redirect("/onboarding");
  const admin = await getFamilyAdmin();
  if (!admin) redirect("/onboarding");
  const readerNames = familyDisplayNames(admin.readers);
  const isOwner = member.role === "owner";
  const billingEnabled = isBillingConfigured();
  const platformAdmin = billingEnabled ? await currentPlatformAdmin() : null;

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <main className="mx-auto w-full max-w-5xl px-4 py-8">
        <BackLink hiddenWithTabs />
        <section className="animate-rise">
          <h1 className="font-display text-3xl text-primary">{admin.family.name}</h1>
          <p className="mt-1 text-muted-foreground">
            Manage kids, readers, and invite codes for grandparents or other caregivers.
          </p>
        </section>

        {invite === "already-member" && (
          <p
            role="status"
            className="mt-4 rounded-lg border border-border bg-secondary/50 p-3 text-sm"
          >
            You already belong to a family. This account cannot join another family with
            an invite. To use the invite with a different account, sign out and reopen the
            link.
          </p>
        )}

        <div className="mt-6 grid items-start gap-4 xl:grid-cols-2">
          <section className="story-panel rounded-2xl p-5 animate-rise-delay">
            <h2 className="font-display text-xl">Readers</h2>
            <ul className="mt-4 space-y-3">
              {admin.readers.map((reader) => (
                <li
                  key={reader.id}
                  className="flex min-w-0 flex-col gap-4 rounded-xl bg-secondary/50 p-4"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      {readerNames[reader.id] ?? reader.displayName}
                    </p>
                    <p className="break-all text-sm text-muted-foreground">
                      {reader.email}
                    </p>
                  </div>
                  {isOwner ? (
                    <ToastForm
                      action={updateMemberAction}
                      successMessage="Reader saved"
                      resetOnSuccess={false}
                      className="grid w-full min-w-0 items-end gap-3 sm:grid-cols-2"
                    >
                      <input type="hidden" name="id" value={reader.id} />
                      <label className="grid min-w-0 gap-1 text-sm">
                        <span className="font-medium">Name</span>
                        <Input
                          name="name"
                          aria-label={`Name for ${readerNames[reader.id] ?? reader.displayName}`}
                          defaultValue={reader.displayName}
                          required
                          className="text-base sm:text-sm"
                        />
                      </label>
                      {reader.id === member.id ? (
                        <div className="grid gap-1 text-sm">
                          <span className="font-medium">Access</span>
                          <p className="flex h-8 items-center text-muted-foreground">
                            Parent (you)
                          </p>
                          <input type="hidden" name="role" value={reader.role} />
                        </div>
                      ) : (
                        <label className="grid min-w-0 gap-1 text-sm">
                          <span className="font-medium">Access</span>
                          <FormSelect
                            name="role"
                            aria-label={`Access for ${readerNames[reader.id] ?? reader.displayName}`}
                            defaultValue={reader.role}
                            options={[
                              { value: "owner", label: "Parent (can manage family)" },
                              { value: "reader", label: "Reader" },
                            ]}
                          />
                        </label>
                      )}
                      <RelationSelect
                        id={`relation-${reader.id}`}
                        defaultValue={reader.relationToChildren}
                      />
                      <Button
                        type="submit"
                        variant="outline"
                        className="w-full sm:w-auto sm:justify-self-end"
                      >
                        Save reader
                      </Button>
                    </ToastForm>
                  ) : (
                    <Badge variant="outline">
                      {reader.role === "owner" ? "Parent" : "Reader"}
                    </Badge>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="story-panel rounded-2xl p-5">
            <h2 className="font-display text-xl">Kids</h2>
            <ul className="mt-4 space-y-3">
              {admin.kids.map((kid) => (
                <li key={kid.id} className="rounded-xl bg-secondary/50 p-4">
                  {isOwner ? (
                    <div className="flex items-end gap-2">
                      <ToastForm
                        action={updateKidAction}
                        successMessage="Child saved"
                        className="grid min-w-0 flex-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto]"
                      >
                        <input type="hidden" name="id" value={kid.id} />
                        <label className="grid min-w-0 gap-1 text-sm">
                          <span className="font-medium">Name</span>
                          <Input
                            name="name"
                            aria-label={`Name for ${kid.name}`}
                            defaultValue={kid.name}
                            required
                          />
                        </label>
                        <label className="grid min-w-0 gap-1 text-sm">
                          <span className="font-medium">Birthday</span>
                          <Input
                            name="birthday"
                            aria-label={`Birthday for ${kid.name}`}
                            type="date"
                            defaultValue={kid.birthday}
                            required
                          />
                        </label>
                        <Button type="submit" variant="outline">
                          Save
                        </Button>
                      </ToastForm>
                      <ConfirmationForm
                        action={deleteKidAction}
                        title={`Remove ${kid.name}?`}
                        description="They will be removed from the family. Past reading history stays."
                        confirmLabel="Remove child"
                      >
                        <input type="hidden" name="id" value={kid.id} />
                        <Button
                          type="submit"
                          variant="ghost"
                          size="icon"
                          aria-label={`Remove child ${kid.name}`}
                          title="Remove child"
                          className="text-status-cancelled hover:bg-destructive/10 hover:text-status-cancelled"
                        >
                          <Trash2 aria-hidden="true" />
                        </Button>
                      </ConfirmationForm>
                    </div>
                  ) : (
                    <span>
                      {kid.name} · {formatBirthdayLabel(kid.birthday)} ·{" "}
                      {ageFromBirthday(kid.birthday)} yrs
                    </span>
                  )}
                </li>
              ))}
            </ul>
            {isOwner ? (
              <ToastForm
                action={addKidAction}
                successMessage="Kid added"
                className="mt-4 grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_10rem_auto]"
              >
                <div className="space-y-1">
                  <Label htmlFor="name">Name</Label>
                  <Input id="name" name="name" required />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="birthday">Birthday</Label>
                  <Input id="birthday" name="birthday" type="date" required />
                </div>
                <Button type="submit">Add kid</Button>
              </ToastForm>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">
                Family owners can add kids.
              </p>
            )}
          </section>
        </div>

        <section className="story-panel reveal mt-6 rounded-2xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-xl">Invite codes</h2>
              <p className="text-sm text-muted-foreground">
                Share an invite link so another parent or caregiver can join. New readers
                can skip re-entering the code after sign up.
              </p>
            </div>
            {isOwner && <CreateInviteForm />}
          </div>
          <ul className="mt-4 space-y-2">
            {admin.invites.map((inviteRow) => {
              const path = invitePath(inviteRow.code);
              const href = `${appUrl()}${path}`;
              return (
                <li
                  key={inviteRow.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2"
                >
                  <div className="min-w-0 space-y-1">
                    <code className="font-mono text-sm tracking-wider">
                      {inviteRow.code}
                    </code>
                    <p className="truncate text-xs text-muted-foreground">{href}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-muted-foreground">
                      {inviteRow.role === "owner" ? "Parent" : "Reader"} ·{" "}
                      {inviteRow.uses}
                      {inviteRow.maxUses !== null ? ` / ${inviteRow.maxUses}` : ""} uses
                    </span>
                    <CopyInviteLinkButton code={inviteRow.code} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {billingEnabled && (isOwner || platformAdmin) && (
          <section className="story-panel reveal mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5">
            <div>
              <h2 className="font-display text-xl">Billing</h2>
              <p className="text-sm text-muted-foreground">
                {isOwner
                  ? "See your plan, update your payment method, and download invoices."
                  : "Set monthly plan amounts for families."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {isOwner && (
                <Link
                  href="/family/billing"
                  className={buttonVariants({ variant: "outline" })}
                >
                  Billing &amp; invoices
                </Link>
              )}
              {platformAdmin && (
                <Link
                  href="/admin/billing"
                  className={buttonVariants({ variant: "outline" })}
                >
                  Admin: family plans
                </Link>
              )}
            </div>
          </section>
        )}

        <section className="story-panel reveal mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-5 lg:hidden">
          <p className="text-sm text-muted-foreground">
            Signed in as{" "}
            <span className="font-bold text-foreground">
              {familyDisplayName(member, admin.readers)}
            </span>
          </p>
          <div className="flex items-center gap-3">
            <ThemeToggle />
            <ConfirmationForm
              title="Sign out?"
              description="You will need to sign in again to access your family."
              confirmLabel="Sign out"
              action={logoutAction}
            >
              <Button type="submit" variant="outline" size="sm">
                Sign out
              </Button>
            </ConfirmationForm>
          </div>
        </section>
      </main>
    </div>
  );
}
