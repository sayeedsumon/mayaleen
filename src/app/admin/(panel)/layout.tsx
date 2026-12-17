import type { ReactNode } from "react";
import { Icon } from "@/components/ui";
import { initials } from "@/lib/format";
import { requireUser } from "@/server/auth/current-user";
import { can, type Capability } from "@/server/auth/permissions";
import { navCounts, sweepHolds } from "@/server/queries";
import { prisma } from "@/server/db";
import { unreadCount } from "@/server/staff-notify";
import { Bell } from "../_lib/bell";
import { logoutAction } from "../actions";
import { NavLinks } from "./nav-links";

export const dynamic = "force-dynamic";

export default async function PanelLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  await sweepHolds();
  const counts = await navCounts();
  const show = (cap: Capability) => can(user, cap);
  const [unread, openOrders] = await Promise.all([
    unreadCount(user.id),
    show("KITCHEN") ? prisma.foodOrder.count({ where: { status: { in: ["NEW", "PREPARING"] } } }) : Promise.resolve(0),
  ]);
  const items = [
    { href: "/admin", label: "Today", icon: "sun", badge: show("BOOKINGS_APPROVE") ? counts.approvals + counts.proofs : 0, exact: true },
    ...(show("CALENDAR") ? [{ href: "/admin/calendar", label: "Calendar", icon: "calendar" }, { href: "/admin/bookings", label: "Bookings", icon: "list" }] : []),
    ...(show("BOARDING") ? [{ href: "/admin/boarding", label: "Boarding", icon: "boarding" }] : []),
    ...(show("KITCHEN") ? [{ href: "/admin/kitchen", label: "Kitchen", icon: "list", badge: openOrders, tone: "sky" as const }] : []),
    ...(show("VIEW_MONEY") ? [{ href: "/admin/invoices", label: "Invoices", icon: "invoice" }] : []),
    ...(show("PAYMENTS") ? [{ href: "/admin/payments", label: "Payments", icon: "money", badge: counts.proofs, tone: "sky" as const }] : []),
    ...(show("EXPENSES") ? [{ href: "/admin/expenses", label: "Expenses", icon: "wallet" }] : []),
    ...(show("CALENDAR") ? [{ href: "/admin/guests", label: "Guests", icon: "guests" }] : []),
    ...(show("REPORTS") ? [{ href: "/admin/reports", label: "Reports", icon: "chart" }] : []),
    { href: "/admin/settings", label: "Settings", icon: "gear" },
  ];
  return (
    <div className="flex min-h-screen flex-wrap bg-ground">
      <aside className="no-print flex w-full flex-col gap-6 border-b border-line bg-panel px-4 py-5 md:sticky md:top-0 md:h-screen md:w-[248px] md:border-b-0 md:border-r md:py-6">
        <div className="flex items-center gap-2.5 px-2">
          <div className="flex h-[34px] w-[34px] items-center justify-center rounded-[9px] bg-lake text-white"><Icon name="boat" size={20} /></div>
          <div className="min-w-0 flex-1">
            <div className="font-display text-[19px] font-semibold leading-tight">Mayaleen</div>
            <div className="text-xs text-ink-muted">Kaptai Lake</div>
          </div>
          <Bell initialUnread={unread} />
        </div>
        {can(user, "BOOKINGS_CREATE") && can(user, "CALENDAR") && (
          <a href="/admin/calendar" className="btn h-[42px]"><Icon name="plus" size={16} />New booking</a>
        )}
        <NavLinks items={items} />
        <form action={logoutAction} className="mt-auto flex items-center gap-2.5 border-t border-line px-2 pt-3">
          <div className="flex h-[34px] w-[34px] flex-none items-center justify-center rounded-full bg-lake-soft text-[13px] font-semibold text-lake-dark">{initials(user.name)}</div>
          <div className="min-w-0 flex-1 text-[13px] leading-[18px]">
            <div className="truncate font-semibold">{user.name}</div>
            <div className="truncate text-ink-muted">{user.adminRole.name}</div>
          </div>
          <button className="text-[13px] font-medium text-ink-2 underline hover:text-ink">Sign out</button>
        </form>
      </aside>
      <main className="min-w-0 flex-1 px-4 pb-10 pt-6 md:px-8 md:pt-7">{children}</main>
    </div>
  );
}
