import { isDemoMode, platformAdminEmails } from "@/lib/config";
import { createClient } from "@/lib/supabase/server";

export function isPlatformAdminEmail(
  email: string | null | undefined,
  allowed: string[] = platformAdminEmails(),
): boolean {
  if (!email) return false;
  return allowed.includes(email.trim().toLowerCase());
}

/**
 * The signed-in platform admin, or null. Admins are listed by email in
 * `PLATFORM_ADMIN_EMAILS`; the address must be confirmed, so nobody can claim an
 * admin email by signing up with it before its owner does.
 */
export async function currentPlatformAdmin(): Promise<{ email: string } | null> {
  if (isDemoMode()) return null;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email || !user.email_confirmed_at) return null;
  return isPlatformAdminEmail(user.email) ? { email: user.email } : null;
}

export async function requirePlatformAdmin(): Promise<{ email: string }> {
  const admin = await currentPlatformAdmin();
  if (!admin) throw new Error("Only StoryTurn admins can do that");
  return admin;
}
