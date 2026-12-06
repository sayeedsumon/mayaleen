import { Banner, Card, Chip } from "@/components/ui";
import { requireUser } from "@/server/auth/current-user";
import { ALL_CAPS, CAPABILITIES, can } from "@/server/auth/permissions";
import { prisma } from "@/server/db";
import { adminRoleAction } from "../../../_actions/admin";
import { DeleteButton } from "../../../_lib/delete-button";

const GROUPS = [...new Set(CAPABILITIES.map((c) => c.group))];

function CapBoxes({ selected, locked }: { selected: string[]; locked?: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-3 md:grid-cols-2">
      {GROUPS.map((g) => (
        <fieldset key={g} className="flex flex-col gap-1.5">
          <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">{g}</legend>
          {CAPABILITIES.filter((c) => c.group === g).map((c) => (
            <label key={c.id} className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="caps" value={c.id} defaultChecked={locked || selected.includes(c.id)} disabled={locked} className="mt-0.5 h-[18px] w-[18px] flex-none accent-lake" />
              <span>{c.label}</span>
            </label>
          ))}
        </fieldset>
      ))}
    </div>
  );
}

export default async function AdminTypesPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const me = await requireUser("STAFF");
  const sp = await searchParams;
  const roles = await prisma.adminRole.findMany({ include: { _count: { select: { users: true } } }, orderBy: { createdAt: "asc" } });
  const back = "/admin/settings/admin-types";
  return (
    <div className="flex flex-col gap-5">
      <Banner tone="ok">{sp.ok}</Banner>
      <Banner>{sp.error}</Banner>
      <p className="text-sm text-ink-2">An admin type is a set of permissions. Give each staff member a type in Staff. Pages and buttons a type cannot use are hidden, and blocked if someone opens them directly.</p>
      {roles.map((r) => {
        const locked = r.key === "SUPER_ADMIN";
        return (
          <Card key={r.id} title={r.name}>
            <div className="-mt-1 mb-3 flex flex-wrap items-center gap-2 text-xs">
              {locked && <Chip tone="lake">All permissions · cannot be changed</Chip>}
              <Chip>{r._count.users} staff</Chip>
              {!locked && <span className="text-ink-muted">{r.capabilities.length} of {ALL_CAPS.length} permissions</span>}
            </div>
            <form action={adminRoleAction} className="flex flex-col gap-4">
              <input type="hidden" name="id" value={r.id} />
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="label">Name<input name="name" defaultValue={r.name} required disabled={locked} className="input" /></label>
                <label className="label">What it is for<input name="description" defaultValue={r.description} disabled={locked} className="input" /></label>
              </div>
              <CapBoxes selected={r.capabilities} locked={locked} />
              {!locked && (
                <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
                  <button className="btn">Save {r.name}</button>
                  {can(me, "DELETE") && r._count.users === 0 && <DeleteButton entity="AdminRole" id={r.id} what={`the admin type ${r.name}`} back={back} />}
                  {r._count.users > 0 && <span className="text-xs text-ink-muted">To delete it, first give its staff another type.</span>}
                </div>
              )}
            </form>
          </Card>
        );
      })}
      <Card title="Add an admin type">
        <form action={adminRoleAction} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="label">Name<input name="name" required placeholder="e.g. Accountant" className="input" /></label>
            <label className="label">What it is for<input name="description" placeholder="e.g. Payments and reports only" className="input" /></label>
          </div>
          <CapBoxes selected={[]} />
          <button className="btn self-start">Add admin type</button>
        </form>
      </Card>
    </div>
  );
}
