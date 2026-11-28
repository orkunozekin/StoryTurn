import "@/components/book-modal.css";
import { SiteNav } from "@/components/site-nav";
import { ThemeSync } from "@/components/theme-sync";
import { getCurrentMember, getThemePreference, listFamilyMembers } from "@/lib/data";
import { familyDisplayName } from "@/lib/first-name";

/**
 * Shared shell for the signed-in tabs. The nav lives here, not in each page, so it
 * stays mounted while a tab's `loading.tsx` skeleton streams in. Pages still own
 * their auth redirects; without a member there is nothing to show in the nav.
 *
 * `modal` holds the open-book modal: following a book link from any tab (the shelf,
 * tonight's lined-up books) opens it over the current page; a direct visit renders
 * the full book page. Other routes leave the slot empty.
 */
export default async function AppLayout({ children, modal }: LayoutProps<"/">) {
  const [member, savedTheme, family] = await Promise.all([
    getCurrentMember(),
    getThemePreference(),
    listFamilyMembers(),
  ]);

  return (
    <div className="flex min-h-full flex-1 flex-col">
      {member && <ThemeSync saved={savedTheme} />}
      {member && <SiteNav displayName={familyDisplayName(member, family)} />}
      {children}
      {modal}
    </div>
  );
}
