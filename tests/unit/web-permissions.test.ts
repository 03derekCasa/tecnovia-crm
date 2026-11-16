import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CurrentProfile } from "@/lib/auth";

vi.mock("server-only", () => ({}));
const redirect = vi.fn((path: string) => {
  throw new Error(`redirect:${path}`);
});
vi.mock("next/navigation", () => ({ redirect: (path: string) => redirect(path) }));
const requireUser = vi.fn();
vi.mock("@/lib/auth", () => ({ requireUser: () => requireUser() }));

import { getWebPermissions, requireWebPermission } from "@/lib/web/permissions";

const profile = (role: "ADMIN" | "EMPLOYEE", can_manage_web: boolean) => ({ role, can_manage_web }) as CurrentProfile;

beforeEach(() => {
  redirect.mockClear();
  requireUser.mockReset();
});

describe("getWebPermissions", () => {
  it("gives admins everything", () => {
    expect(getWebPermissions(profile("ADMIN", false))).toEqual({ isAdmin: true, canManageWeb: true, canPublish: true });
  });

  it("lets an employee manage but never publish with the flag", () => {
    expect(getWebPermissions(profile("EMPLOYEE", true))).toEqual({ isAdmin: false, canManageWeb: true, canPublish: false });
    expect(getWebPermissions(profile("EMPLOYEE", false))).toEqual({ isAdmin: false, canManageWeb: false, canPublish: false });
  });

  it("treats a missing flag as false", () => {
    expect(getWebPermissions({ role: "EMPLOYEE" } as CurrentProfile).canManageWeb).toBe(false);
  });
});

describe("requireWebPermission", () => {
  it("redirects users without the permission to the dashboard", async () => {
    requireUser.mockResolvedValue({ user: {}, profile: profile("EMPLOYEE", false) });
    await expect(requireWebPermission()).rejects.toThrow("redirect:/dashboard");
  });

  it("redirects a flagged employee away from publish-only areas", async () => {
    requireUser.mockResolvedValue({ user: {}, profile: profile("EMPLOYEE", true) });
    await expect(requireWebPermission("canPublish")).rejects.toThrow("redirect:/dashboard");
  });

  it("returns the context when allowed", async () => {
    requireUser.mockResolvedValue({ user: { id: "u" }, profile: profile("EMPLOYEE", true) });
    const result = await requireWebPermission();
    expect(result.permissions.canManageWeb).toBe(true);
  });
});
