import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/server/auth/password";
import { base32Decode, base32Encode, newTotpSecret, totp, verifyTotp } from "@/server/auth/totp";
import { createSessionToken, readSessionToken } from "@/server/auth/session";
import { ALL_CAPS, BUILT_IN_ROLES, can, canAny } from "@/server/auth/permissions";

describe("password", () => {
  it("verifies correct and rejects wrong", () => {
    const h = hashPassword("s3cret!");
    expect(verifyPassword("s3cret!", h)).toBe(true);
    expect(verifyPassword("wrong", h)).toBe(false);
    expect(h).not.toContain("s3cret");
  });
  it("salts hashes", () => expect(hashPassword("a")).not.toBe(hashPassword("a")));
});

describe("totp", () => {
  it("matches RFC 6238 test vectors (last 6 digits)", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(totp(secret, 59_000)).toBe("287082");
    expect(totp(secret, 1111111109_000)).toBe("081804");
  });
  it("base32 round-trips", () => {
    const s = newTotpSecret();
    expect(base32Encode(base32Decode(s))).toBe(s);
  });
  it("allows one step of drift but not more", () => {
    const s = newTotpSecret(), t = 1_700_000_000_000;
    expect(verifyTotp(s, totp(s, t), t + 30_000)).toBe(true);
    expect(verifyTotp(s, totp(s, t), t + 90_000)).toBe(false);
  });
});

describe("session token", () => {
  it("round-trips, expires, and rejects tampering", () => {
    const t = createSessionToken("u1", 1000);
    expect(readSessionToken(t, 2000)).toMatchObject({ uid: "u1" });
    expect(readSessionToken(t, 1000 + 13 * 3600_000)).toBeNull();
    const [body, sig] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ uid: "u2", exp: 9e15 })).toString("base64url");
    expect(readSessionToken(`${forged}.${sig}`, 2000)).toBeNull();
    expect(readSessionToken(`${body}.x`, 2000)).toBeNull();
    expect(readSessionToken(undefined)).toBeNull();
  });
});

describe("admin types", () => {
  const type = (key: string) => {
    const r = BUILT_IN_ROLES.find((x) => x.key === key)!;
    return { adminRole: { key: r.key, capabilities: r.capabilities as string[] } };
  };
  it("Super Admin can do everything, even permissions added later", () => {
    expect(can({ adminRole: { key: "SUPER_ADMIN", capabilities: [] } }, "DELETE")).toBe(true);
    expect(ALL_CAPS.every((c) => can(type("SUPER_ADMIN"), c))).toBe(true);
  });
  it("Regular Admin approves and sends invoices, but has no settings, staff, log or delete", () => {
    const a = type("ADMIN");
    expect(can(a, "BOOKINGS_APPROVE")).toBe(true);
    expect(can(a, "PAYMENTS")).toBe(true);
    expect(can(a, "FOOD_ORDER")).toBe(true);
    for (const c of ["SETTINGS", "STAFF", "AUDIT", "DELETE", "REPORTS"] as const) expect(can(a, c)).toBe(false);
  });
  it("Booking Manager only checks in/out and runs the kitchen; no calendar", () => {
    const m = type("BOOKING_MANAGER");
    expect(can(m, "BOARDING")).toBe(true);
    expect(can(m, "KITCHEN")).toBe(true);
    for (const c of ["CALENDAR", "BOOKINGS_CREATE", "BOOKINGS_APPROVE", "PAYMENTS", "VIEW_MONEY", "FOOD_ORDER"] as const) expect(can(m, c)).toBe(false);
    expect(canAny(m, ["CALENDAR", "BOARDING"])).toBe(true);
  });
  it("a custom type gets exactly what was ticked", () => {
    const acc = { adminRole: { key: null, capabilities: ["PAYMENTS", "REPORTS"] } };
    expect(can(acc, "REPORTS")).toBe(true);
    expect(can(acc, "BOOKINGS_APPROVE")).toBe(false);
  });
});
