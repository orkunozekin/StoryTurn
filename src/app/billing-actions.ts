"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/billing/admin";
import { parseAmountToCents } from "@/lib/billing/money";
import {
  clearFamilyMonthlyAmount,
  createBillingPortalSession,
  createSubscriptionCheckout,
  setFamilyMonthlyAmount,
} from "@/lib/billing/repository";
import { isBillingConfigured } from "@/lib/config";
import { getCurrentMember, getCurrentUser, getFamilyAdmin } from "@/lib/data";
import { requestOrigin } from "@/lib/request-origin";

function requireBilling(): void {
  if (!isBillingConfigured()) throw new Error("Billing is not set up yet");
}

/** The signed-in parent paying for their family. Readers cannot manage billing. */
async function requireFamilyPayer() {
  requireBilling();
  const [user, member] = await Promise.all([getCurrentUser(), getCurrentMember()]);
  if (!user) throw new Error("Not signed in");
  if (!member) throw new Error("Join a family first");
  if (member.role !== "owner") throw new Error("Only parents can manage billing");
  const admin = await getFamilyAdmin();
  if (!admin) throw new Error("Join a family first");
  return { member, email: user.email, familyName: admin.family.name };
}

export async function startSubscriptionAction() {
  const payer = await requireFamilyPayer();
  const url = await createSubscriptionCheckout({
    familyId: payer.member.familyId,
    familyName: payer.familyName,
    payerEmail: payer.email,
    origin: await requestOrigin(),
  });
  redirect(url);
}

export async function openBillingPortalAction(formData: FormData) {
  const payer = await requireFamilyPayer();
  const flow =
    formData.get("flow") === "payment_method_update"
      ? "payment_method_update"
      : undefined;
  const url = await createBillingPortalSession({
    familyId: payer.member.familyId,
    origin: await requestOrigin(),
    flow,
  });
  redirect(url);
}

export async function setFamilyAmountAction(formData: FormData) {
  requireBilling();
  await requirePlatformAdmin();
  const familyId = String(formData.get("familyId") ?? "");
  if (!familyId) throw new Error("Choose a family");
  const cents = parseAmountToCents(String(formData.get("amount") ?? ""));
  await setFamilyMonthlyAmount(familyId, cents);
  revalidatePath("/admin/billing");
  return { cents };
}

export async function clearFamilyAmountAction(formData: FormData) {
  requireBilling();
  await requirePlatformAdmin();
  const familyId = String(formData.get("familyId") ?? "");
  if (!familyId) throw new Error("Choose a family");
  await clearFamilyMonthlyAmount(familyId);
  revalidatePath("/admin/billing");
}
