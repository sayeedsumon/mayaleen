import Link from "next/link";
import { Card, Empty } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { prisma } from "@/server/db";
import { DELETABLE, isDeletable } from "@/server/delete-service";

const PAGE = 30;

const HIDE = /^(id|.*Id|verifiedBy|createdBy)$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const label = (k: string) => k.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

/** Renders a saved copy as nested, readable rows; internal ids are left out, dates are readable. */
function Value({ v, depth = 0 }: { v: unknown; depth?: number }) {
  if (v === null || v === undefined || v === "") return <span className="text-ink-muted">—</span>;
  if (typeof v === "string" && ISO_TIME.test(v)) return <span>{v.endsWith("T00:00:00.000Z") ? v.slice(0, 10) : fmtDateTime(new Date(v), true)}</span>;
  if (Array.isArray(v)) {
    if (!v.length) return <span className="text-ink-muted">none</span>;
    return (
      <ol className="flex flex-col gap-1.5">
        {v.map((x, i) => <li key={i} className="rounded-lg bg-sand p-2"><Value v={x} depth={depth + 1} /></li>)}
      </ol>
    );
  }
  if (typeof v === "object") {
    return (
      <dl className="grid grid-cols-[minmax(110px,auto)_minmax(0,1fr)] gap-x-3 gap-y-1">
        {Object.entries(v as Record<string, unknown>).filter(([k]) => !HIDE.test(k)).map(([k, x]) => (
          <div key={k} className="contents">
            <dt className="text-ink-muted">{label(k)}</dt>
            <dd className="min-w-0 break-words"><Value v={x} depth={depth + 1} /></dd>
          </div>
        ))}
      </dl>
    );
  }
  return <span>{String(v)}</span>;
}

/** Super Admin: everything that was deleted, who deleted it, and a full copy of it. */
export default async function DeletedPage({ searchParams }: { searchParams: Promise<{ id?: string; type?: string; page?: string }> }) {
  await requireUser("AUDIT");
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const where = sp.type && isDeletable(sp.type) ? { entity: sp.type } : {};
  const [rows, total, open] = await Promise.all([
    prisma.deletedRecord.findMany({ where, orderBy: { at: "desc" }, skip: (page - 1) * PAGE, take: PAGE, select: { id: true, entity: true, label: true, reason: true, deletedByName: true, at: true } }),
    prisma.deletedRecord.count({ where }),
    sp.id ? prisma.deletedRecord.findUnique({ where: { id: sp.id } }) : null,
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const q = (extra: Record<string, string>) => `?${new URLSearchParams(Object.entries({ type: sp.type ?? "", ...extra }).filter(([, v]) => v))}`;

  return (
    <div className="flex flex-col gap-5">
      {open && (
        <Card title={`Deleted copy · ${open.label}`}>
          <div className="-mt-1 mb-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-ink-2">
            <span>Deleted by <b className="text-ink">{open.deletedByName}</b></span>
            <span>{fmtDateTime(open.at, true)}</span>
            {open.reason && <span>Reason: “{open.reason}”</span>}
            <Link href={q({ page: String(page) })} className="ml-auto">Close</Link>
          </div>
          <div className="text-xs"><Value v={open.snapshot} /></div>
        </Card>
      )}
      <Card title={`Deleted items · ${total}`} pad={false}>
        <nav aria-label="Filter by type" className="flex flex-wrap gap-1.5 px-5 pb-3">
          <Link href="?" className={`rounded-full border px-3 py-1 text-[13px] no-underline ${!sp.type ? "border-ink bg-ink text-white hover:text-white" : "border-field text-ink hover:text-ink"}`}>All</Link>
          {Object.entries(DELETABLE).map(([k, d]) => (
            <Link key={k} href={`?type=${k}`} className={`rounded-full border px-3 py-1 text-[13px] no-underline ${sp.type === k ? "border-ink bg-ink text-white hover:text-white" : "border-field text-ink hover:text-ink"}`}>{d.label}</Link>
          ))}
        </nav>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead className="text-xs text-ink-muted"><tr>
              <th className="border-b border-line px-5 py-2 font-semibold">When</th><th className="border-b border-line px-2 py-2 font-semibold">What</th>
              <th className="border-b border-line px-2 py-2 font-semibold">Deleted by</th><th className="border-b border-line px-5 py-2 font-semibold">Reason</th>
            </tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className={sp.id === r.id ? "bg-lake-faint" : ""}>
                  <td className="whitespace-nowrap border-b border-hair px-5 py-2.5 text-xs">{fmtDateTime(r.at, true)}</td>
                  <td className="border-b border-hair px-2 py-2.5"><Link href={q({ id: r.id, page: String(page) })}>{r.label}</Link></td>
                  <td className="border-b border-hair px-2 py-2.5">{r.deletedByName}</td>
                  <td className="border-b border-hair px-5 py-2.5 text-ink-2">{r.reason ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <Empty>Nothing has been deleted.</Empty>}
        {pages > 1 && (
          <div className="flex justify-between px-5 py-3 text-sm">
            {page > 1 ? <Link href={q({ page: String(page - 1) })}>← Newer</Link> : <span />}
            <span className="text-ink-muted">Page {page} of {pages}</span>
            {page < pages ? <Link href={q({ page: String(page + 1) })}>Older →</Link> : <span />}
          </div>
        )}
      </Card>
    </div>
  );
}
