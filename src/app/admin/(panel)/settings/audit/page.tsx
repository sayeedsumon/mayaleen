import type { Prisma } from "@prisma/client";
import Link from "next/link";
import { Card, Empty } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { prisma } from "@/server/db";

const PAGE = 50;

const AREA: Record<string, string> = {
  Booking: "Bookings", Guest: "Guests", Payment: "Payments", Invoice: "Invoices", User: "Staff", AdminRole: "Admin types",
  Cabin: "Cabins", CabinType: "Cabin types", RateRule: "Rates", DateRateOverride: "Rates", Holiday: "Holidays", BoatSetting: "Booking rules",
  BankAccount: "Bank accounts", SiteContent: "Website content", SitePhoto: "Website photos", DateBlock: "Blocked dates", Manifest: "Manifest",
};

const words = (s: string) => s.toLowerCase().replace(/_/g, " ");

/** A readable before → after view of one change. */
function Diff({ before, after }: { before: Prisma.JsonValue; after: Prisma.JsonValue }) {
  const b = (before && typeof before === "object" && !Array.isArray(before) ? before : {}) as Record<string, unknown>;
  const a = (after && typeof after === "object" && !Array.isArray(after) ? after : {}) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])];
  const show = (v: unknown) => (v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v, null, 1));
  if (!keys.length) return <span className="text-ink-muted">No details recorded.</span>;
  return (
    <table className="w-full border-collapse text-[11px]">
      <thead><tr className="text-ink-muted"><th className="py-1 pr-2 text-left font-semibold">Field</th>{before !== null && <th className="py-1 pr-2 text-left font-semibold">Before</th>}<th className="py-1 text-left font-semibold">{before !== null ? "After" : "Value"}</th></tr></thead>
      <tbody>
        {keys.map((k) => (
          <tr key={k} className="align-top">
            <td className="border-t border-hair py-1 pr-2 font-semibold">{k}</td>
            {before !== null && <td className="max-w-[260px] whitespace-pre-wrap break-words border-t border-hair py-1 pr-2 text-rose-ink">{show(b[k])}</td>}
            <td className="max-w-[260px] whitespace-pre-wrap break-words border-t border-hair py-1 text-leaf-ink">{show(a[k])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Super Admin change log: who changed what, when, with before and after. */
export default async function ChangeLogPage({ searchParams }: { searchParams: Promise<{ q?: string; who?: string; area?: string; from?: string; to?: string; page?: string }> }) {
  await requireUser("AUDIT");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const q = sp.q?.trim();
  const booking = q ? await prisma.booking.findUnique({ where: { reference: q.toUpperCase() } }) : null;
  const and: Prisma.AuditLogWhereInput[] = [];
  if (q) and.push({ OR: [{ entityId: booking?.id ?? q }, { action: { contains: q.toUpperCase().replace(/\s+/g, "_") } }, { reason: { contains: q, mode: "insensitive" } }] });
  if (sp.who) and.push({ actorName: sp.who });
  if (sp.area) and.push({ entity: sp.area });
  if (/^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "")) and.push({ at: { gte: new Date(`${sp.from}T00:00:00+06:00`) } });
  if (/^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "")) and.push({ at: { lt: new Date(new Date(`${sp.to}T00:00:00+06:00`).getTime() + 86_400_000) } });
  const where: Prisma.AuditLogWhereInput = and.length ? { AND: and } : {};
  const [rows, total, people, areas, bookings] = await Promise.all([
    prisma.auditLog.findMany({ where, orderBy: { at: "desc" }, skip: (page - 1) * PAGE, take: PAGE }),
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ distinct: ["actorName"], select: { actorName: true }, where: { actorName: { not: null } }, orderBy: { actorName: "asc" } }),
    prisma.auditLog.findMany({ distinct: ["entity"], select: { entity: true }, orderBy: { entity: "asc" } }),
    prisma.booking.findMany({ select: { id: true, reference: true } }),
  ]);
  const refs = new Map(bookings.map((b) => [b.id, b.reference]));
  const deleted = new Map((await prisma.deletedRecord.findMany({ where: { entityId: { in: rows.map((r) => r.entityId) } }, select: { entityId: true, label: true } })).map((d) => [d.entityId, d.label]));
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const params = (p: number) => `?${new URLSearchParams(Object.entries({ ...sp, page: String(p) }).filter(([, v]) => v) as [string, string][])}`;
  return (
    <Card title={`Change log · ${total}`} pad={false}>
      <form className="grid grid-cols-2 gap-2 px-5 pb-3 md:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_auto]">
        <input name="q" defaultValue={q} placeholder="Booking reference, action or reason" className="input col-span-2 md:col-span-1" aria-label="Search the change log" />
        <select name="who" defaultValue={sp.who ?? ""} className="input" aria-label="Person">
          <option value="">Everyone</option>{people.map((p) => <option key={p.actorName} value={p.actorName!}>{p.actorName}</option>)}
        </select>
        <select name="area" defaultValue={sp.area ?? ""} className="input" aria-label="Area">
          <option value="">All areas</option>{areas.map((a) => <option key={a.entity} value={a.entity}>{AREA[a.entity] ?? a.entity}</option>)}
        </select>
        <input type="date" name="from" defaultValue={sp.from} className="input" aria-label="From date" />
        <input type="date" name="to" defaultValue={sp.to} className="input" aria-label="To date" />
        <button className="btn-ghost">Filter</button>
      </form>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left text-xs">
          <thead className="text-ink-muted"><tr>
            <th className="border-b border-line px-5 py-2 font-semibold">When</th><th className="border-b border-line px-2 py-2 font-semibold">Who</th>
            <th className="border-b border-line px-2 py-2 font-semibold">Did</th><th className="border-b border-line px-2 py-2 font-semibold">To</th>
            <th className="border-b border-line px-5 py-2 font-semibold">Details</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => {
              const ref = r.entity === "Booking" ? refs.get(r.entityId) : undefined;
              const target = r.entity === "Booking"
                ? (ref ? <a href={`/admin/bookings/${r.entityId}`}>Booking {ref}</a> : <span>{deleted.get(r.entityId) ?? "Booking"} <span className="text-rose-ink">(deleted)</span></span>)
                : deleted.has(r.entityId) ? <span>{deleted.get(r.entityId)} <span className="text-rose-ink">(deleted)</span></span>
                : `${AREA[r.entity] ?? r.entity}${r.entityId.length <= 12 ? ` · ${r.entityId}` : ""}`;
              const hasDetails = r.before !== null || r.after !== null;
              return (
                <tr key={r.id} className="align-top">
                  <td className="whitespace-nowrap border-b border-hair px-5 py-2">{fmtDateTime(r.at, true)}</td>
                  <td className="border-b border-hair px-2 py-2 font-semibold">{r.actorName ?? r.actor}</td>
                  <td className={`border-b border-hair px-2 py-2 font-semibold ${r.action === "DELETED" ? "text-rose-ink" : ""}`}>{words(r.action)}</td>
                  <td className="border-b border-hair px-2 py-2">{target}</td>
                  <td className="border-b border-hair px-5 py-2 text-ink-2">
                    {r.reason && <div className="mb-1">“{r.reason}”</div>}
                    {r.action === "DELETED" && <Link href="/admin/settings/deleted">See the deleted copy →</Link>}
                    {hasDetails && r.action !== "DELETED" && (
                      <details><summary className="cursor-pointer font-semibold text-lake">Show changes</summary><div className="mt-1.5"><Diff before={r.before} after={r.after} /></div></details>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <Empty>No entries match.</Empty>}
      <div className="flex justify-between px-5 py-3 text-sm">
        {page > 1 ? <Link href={params(page - 1)}>← Newer</Link> : <span />}
        <span className="text-ink-muted">Page {page} of {pages}</span>
        {page < pages ? <Link href={params(page + 1)}>Older →</Link> : <span />}
      </div>
    </Card>
  );
}
