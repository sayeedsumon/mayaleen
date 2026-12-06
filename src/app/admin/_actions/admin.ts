"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { RuleError } from "@/domain";
import { requireUser } from "@/server/auth/current-user";
import { DELETABLE, deleteRecord, isDeletable } from "@/server/delete-service";
import * as s from "@/server/settings-service";
import { fail, str, withParam } from "../_lib/form";

/** Only same-site admin paths may be used as the page to return to. */
const safeBack = (v: string, fallback: string) => (/^\/admin(\/|$|\?)/.test(v) ? v : fallback);

export async function deleteAction(form: FormData) {
  const u = await requireUser("DELETE");
  const entity = str(form, "entity");
  const id = str(form, "id");
  const fallback = isDeletable(entity) ? DELETABLE[entity].after : "/admin";
  const back = safeBack(str(form, "back"), fallback);
  const after = safeBack(str(form, "after"), fallback);
  let label = "";
  try {
    if (!isDeletable(entity)) throw new RuleError("BAD_ENTITY", "This cannot be deleted here");
    if (str(form, "confirm") !== "yes") throw new RuleError("CONFIRM", "Tick the box to confirm the delete");
    label = (await deleteRecord(entity, id, u.id, str(form, "reason"))).label;
  } catch (e) { fail(back, e); }
  revalidatePath("/admin", "layout");
  redirect(withParam(after, "ok", `Deleted: ${label}. A full copy is in Settings › Deleted items.`));
}

export async function adminRoleAction(form: FormData) {
  const u = await requireUser("STAFF");
  const back = "/admin/settings/admin-types";
  try {
    await s.saveAdminRole({
      id: str(form, "id") || undefined,
      name: str(form, "name"),
      description: str(form, "description"),
      capabilities: form.getAll("caps").map(String),
    }, u.id);
  } catch (e) { fail(back, e); }
  revalidatePath("/admin", "layout");
  redirect(withParam(back, "ok", "Admin type saved"));
}
