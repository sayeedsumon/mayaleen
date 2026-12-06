import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";

export default async function SettingsIndex() {
  const user = await requireUser();
  redirect(can(user, "SETTINGS") ? "/admin/settings/rates" : can(user, "STAFF") ? "/admin/settings/staff" : "/admin/settings/account");
}
