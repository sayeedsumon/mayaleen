import type { ReactNode } from "react";
import { requireUser } from "@/server/auth/current-user";
import { can, type Capability } from "@/server/auth/permissions";
import { SettingsNav } from "./settings-nav";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const has = (c: Capability) => can(user, c);
  const items = [
    ...(has("SETTINGS") ? [
      ["/admin/settings/rates", "Rates & holidays"], ["/admin/settings/cabins", "Cabins"], ["/admin/settings/rules", "Booking rules"],
      ["/admin/settings/bank", "Bank accounts"], ["/admin/settings/food-menu", "Food menu"], ["/admin/settings/website", "Website content"], ["/admin/settings/photos", "Website photos"],
    ] : []),
    ...(has("STAFF") ? [["/admin/settings/staff", "Staff"], ["/admin/settings/admin-types", "Admin types"]] : []),
    ...(has("BOOKINGS_APPROVE") ? [["/admin/settings/messages", "SMS & email"]] : []),
    ["/admin/settings/account", "My account & password"],
    ...(has("AUDIT") ? [["/admin/settings/audit", "Change log"], ["/admin/settings/deleted", "Deleted items"]] : []),
  ] as [string, string][];
  const admin = has("SETTINGS") || has("STAFF") || has("AUDIT");
  return (
    <div className="flex flex-col gap-5">
      <header>
        <div className="eyebrow">{admin ? user.adminRole.name : "Your account"}</div>
        <h1 className="h1 mt-0.5">Settings</h1>
      </header>
      <div className="flex flex-wrap items-start gap-6">
        <SettingsNav items={items} />
        <div className="min-w-0 flex-[999_1_560px]">{children}</div>
      </div>
    </div>
  );
}
