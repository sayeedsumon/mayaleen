/**
 * What each admin type may do. Super Admin always has everything; other types store a list
 * of these capabilities (Settings › Admin types).
 */
export const CAPABILITIES = [
  { id: "CALENDAR", group: "Bookings", label: "See the calendar, bookings list and guests" },
  { id: "BOOKINGS_CREATE", group: "Bookings", label: "Create and edit bookings, add extra guests" },
  { id: "BOOKINGS_PAST", group: "Bookings", label: "Add bookings on past dates" },
  { id: "BOOKINGS_APPROVE", group: "Bookings", label: "Approve or reject requests, send and edit invoices, cancel, give discounts" },
  { id: "PAYMENTS", group: "Money", label: "Verify payments, record payments and refunds" },
  { id: "VIEW_MONEY", group: "Money", label: "See prices, invoices and payments (and everyone's expenses)" },
  { id: "EXPENSES", group: "Money", label: "Add expenses and expense heads (Bazar, Electricity…)" },
  { id: "BOARDING", group: "On board", label: "Check guests in and out, see the manifest and NIDs" },
  { id: "FOOD_ORDER", group: "On board", label: "Order extra food for a booking" },
  { id: "KITCHEN", group: "On board", label: "Receive food orders and mark them served" },
  { id: "REPORTS", group: "Owner", label: "See reports" },
  { id: "SETTINGS", group: "Owner", label: "Change rates, cabins, rules, bank accounts, website" },
  { id: "STAFF", group: "Owner", label: "Manage staff and admin types" },
  { id: "AUDIT", group: "Owner", label: "See the change log and deleted items" },
  { id: "DELETE", group: "Owner", label: "Delete anything (a full copy is kept)" },
] as const;

export type Capability = (typeof CAPABILITIES)[number]["id"];
export const ALL_CAPS = CAPABILITIES.map((c) => c.id) as Capability[];

/** The three built-in admin types (created by the seed / migration, keyed by `key`). */
export const BUILT_IN_ROLES: { id: string; key: string; name: string; description: string; capabilities: Capability[] }[] = [
  { id: "role_super", key: "SUPER_ADMIN", name: "Super Admin", description: "Everything, including settings, staff, the change log and deleting.", capabilities: ALL_CAPS },
  {
    id: "role_admin", key: "ADMIN", name: "Regular Admin", description: "Bookings, approvals, invoices, payments, food orders and boarding.",
    capabilities: ["CALENDAR", "BOOKINGS_CREATE", "BOOKINGS_PAST", "BOOKINGS_APPROVE", "PAYMENTS", "VIEW_MONEY", "BOARDING", "FOOD_ORDER", "KITCHEN", "EXPENSES"],
  },
  { id: "role_manager", key: "BOOKING_MANAGER", name: "Booking Manager", description: "Check-in, check-out, the kitchen and expenses.", capabilities: ["BOARDING", "KITCHEN", "EXPENSES"] },
];

export type RoleLike = { adminRole: { key: string | null; capabilities: string[] } };

export const isSuperAdmin = (u: RoleLike) => u.adminRole.key === "SUPER_ADMIN";

/** True when the user's admin type allows `cap` (Super Admin: always). */
export const can = (u: RoleLike, cap: Capability) => isSuperAdmin(u) || u.adminRole.capabilities.includes(cap);

/** True when the user has at least one of `caps`. */
export const canAny = (u: RoleLike, caps: Capability[]) => caps.some((c) => can(u, c));
