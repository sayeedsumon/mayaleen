import { writeAudit } from "@/server/audit";
import { getCurrentUser } from "@/server/auth/current-user";
import { canAny } from "@/server/auth/permissions";
import { prisma } from "@/server/db";

/** Staff-only view of a document a guest uploaded (NID photos). Every view is logged. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user || !canAny(user, ["BOARDING", "CALENDAR"])) return new Response("Unauthorized", { status: 401 });
  const { id } = await params;
  const d = await prisma.guestDocument.findUnique({ where: { id } });
  if (!d) return new Response("Not found", { status: 404 });
  await writeAudit(prisma, { entity: "Booking", entityId: d.bookingId, action: "NID_VIEW", actor: user.id, after: { document: id } });
  return new Response(Buffer.from(d.data), {
    headers: {
      "content-type": d.mime,
      "content-length": String(d.size),
      "content-disposition": `inline; filename="nid-${id}.${d.mime === "application/pdf" ? "pdf" : d.mime.split("/")[1]}"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
