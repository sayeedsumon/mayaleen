import type { Prisma, PrismaClient } from "@prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

export interface AuditEntry {
  entity: string;
  entityId: string;
  action: string;
  /** Staff user id, or "system" / "guest" / "ONLINE" / "STAFF". */
  actor: string;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
}

const SECRET_KEYS = new Set(["pwHash", "totpSecret", "nid", "nidHash", "data", "accessToken"]);

/** Removes secrets and file bytes, and turns Dates into plain strings, before a value is logged. */
export function clean(v: unknown, depth = 0): unknown {
  if (v === null || v === undefined || depth > 6) return v ?? undefined;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "bigint") return v.toString();
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return `[file ${v.length} bytes]`;
  if (Array.isArray(v)) return v.slice(0, 200).map((x) => clean(x, depth + 1));
  if (typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
      out[k] = SECRET_KEYS.has(k) ? (x ? "[hidden]" : x) : clean(x, depth + 1);
    }
    return out;
  }
  return v;
}

const NAMES: Record<string, string> = {
  system: "System", guest: "Guest (website)", ONLINE: "Guest (website)", WEBSITE: "Guest (website)", STAFF: "Staff",
};

/** The display name of whoever made a change, looked up once and stored with the log entry. */
export async function actorName(db: Db, actor: string): Promise<string> {
  if (NAMES[actor]) return NAMES[actor];
  const u = await db.user.findUnique({ where: { id: actor }, select: { name: true } }).catch(() => null);
  return u?.name ?? actor;
}

/** Every change goes through here, so the change log always says who did it. */
export async function writeAudit(db: Db, e: AuditEntry) {
  return db.auditLog.create({
    data: {
      entity: e.entity, entityId: e.entityId, action: e.action, actor: e.actor,
      actorName: await actorName(db, e.actor),
      reason: e.reason ?? undefined,
      before: clean(e.before) as Prisma.InputJsonValue | undefined,
      after: clean(e.after) as Prisma.InputJsonValue | undefined,
    },
  });
}
