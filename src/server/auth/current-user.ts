import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "../db";
import { canAny, type Capability } from "./permissions";
import { readSessionToken } from "./session";

export const SESSION_COOKIE = "mayaleen_session";

export type StaffUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

export async function getCurrentUser() {
  const jar = await cookies();
  const s = readSessionToken(jar.get(SESSION_COOKIE)?.value);
  if (!s) return null;
  const user = await prisma.user.findUnique({ where: { id: s.uid }, include: { adminRole: true } });
  return user && user.active ? user : null;
}

/**
 * Use at the top of pages and server actions. Redirects to login when signed out, and to the
 * dashboard with a "not allowed" note when the admin type lacks every one of `cap`.
 */
export async function requireUser(cap?: Capability | Capability[]) {
  const user = await getCurrentUser();
  if (!user) redirect("/admin/login");
  if (cap && !canAny(user, Array.isArray(cap) ? cap : [cap])) redirect("/admin?denied=1");
  return user;
}
