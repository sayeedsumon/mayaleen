import Link from "next/link";
import { Banner, Card, Chip } from "@/components/ui";
import { fmtDateTime, initials } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { can } from "@/server/auth/permissions";
import { prisma } from "@/server/db";
import { staffAction } from "../../../_actions/settings";
import { DeleteButton } from "../../../_lib/delete-button";

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireUser("STAFF");
  const sp = await searchParams;
  const [users, roles] = await Promise.all([
    prisma.user.findMany({ include: { adminRole: true }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
    prisma.adminRole.findMany({ orderBy: { createdAt: "asc" } }),
  ]);
  const canDelete = can(me, "DELETE");
  const back = "/admin/settings/staff";
  return (
    <div className="flex flex-col gap-5">
      <Banner tone="ok">{sp.ok}</Banner>
      <Banner>{sp.error}</Banner>
      <Card title="Staff">
        <p className="-mt-1 mb-3 text-sm text-ink-2">
          What each person can do comes from their admin type. <Link href="/admin/settings/admin-types">See or change admin types →</Link>
        </p>
        {users.map((u) => (
          <div key={u.id} className="flex flex-col gap-2 border-t border-hair py-3">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-lake-soft text-[13px] font-semibold text-lake-dark">{initials(u.name)}</span>
              <div className="min-w-[180px] flex-1">
                <div className="text-sm font-semibold">{u.name}{u.id === me.id ? " (you)" : ""}</div>
                <div className="text-xs text-ink-muted">{u.mobile} · {u.adminRole.name} · added {fmtDateTime(u.createdAt, true)}</div>
              </div>
              {u.twoFaOn ? <Chip tone="leaf">2-step on</Chip> : <Chip tone="amber">2-step off</Chip>}
              {!u.active && <Chip tone="rose">Disabled</Chip>}
            </div>
            <div className="flex flex-wrap items-start gap-2">
              <form action={staffAction} className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="id" value={u.id} />
                <input name="name" defaultValue={u.name} aria-label={`Name of ${u.name}`} className="input w-44" />
                <select name="roleId" defaultValue={u.roleId} aria-label={`Admin type of ${u.name}`} className="input w-44">
                  {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={u.active} className="h-[18px] w-[18px] accent-lake" />Can sign in</label>
                <button className="btn-ghost btn-sm">Save</button>
              </form>
              <form action={staffAction} className="flex items-center gap-2">
                <input type="hidden" name="id" value={u.id} />
                <input type="password" name="password" minLength={10} required placeholder="New password (10+ characters)" aria-label={`New password for ${u.name}`} className="input w-60" autoComplete="new-password" />
                <button className="btn-ghost btn-sm">Reset password</button>
              </form>
              {canDelete && u.id !== me.id && <DeleteButton entity="User" id={u.id} what={u.name} back={back} small />}
            </div>
          </div>
        ))}
      </Card>
      <Card title="Add staff member">
        <form action={staffAction} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)_180px_minmax(0,2fr)_auto]">
          <label className="label text-xs">Name<input name="name" required className="input" /></label>
          <label className="label text-xs">Mobile (sign-in)<input name="mobile" required inputMode="tel" placeholder="01XXXXXXXXX" className="input" /></label>
          <label className="label text-xs">Admin type
            <select name="roleId" defaultValue={roles.find((r) => r.key === "BOOKING_MANAGER")?.id ?? roles[0]?.id} className="input">
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
          <label className="label text-xs">First password<input name="password" type="password" minLength={10} required autoComplete="new-password" className="input" /></label>
          <button className="btn">Add</button>
        </form>
        <p className="mt-2 text-xs text-ink-muted">Ask them to change the password and turn on two-step sign-in from My account after their first sign-in.</p>
      </Card>
    </div>
  );
}
