import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { createAdminClient, createAgentStore, hasBriefingFor, runDailySalesWith, readAiConfig } = vi.hoisted(() => ({
  createAdminClient: vi.fn(),
  createAgentStore: vi.fn(),
  hasBriefingFor: vi.fn(),
  runDailySalesWith: vi.fn(),
  readAiConfig: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient }));
vi.mock("@/lib/services/ai/agent-store", () => ({ createAgentStore }));
vi.mock("@/lib/services/ai/run-daily-sales", () => ({ runDailySalesWith }));
vi.mock("@/lib/ai/config", () => ({ readAiConfig }));

import { isAuthorizedCron } from "@/lib/ai/cron-auth";
import { SYSTEM_PERMISSIONS } from "@/lib/sales/permissions";
import { GET, POST } from "@/app/api/cron/daily-sales-agent/route";

describe("isAuthorizedCron", () => {
  it("reports a missing secret", () => {
    expect(isAuthorizedCron("Bearer x", undefined)).toBe("missing_secret");
    expect(isAuthorizedCron("Bearer x", "")).toBe("missing_secret");
  });
  it("rejects a null header, another scheme, a wrong secret and a length mismatch", () => {
    expect(isAuthorizedCron(null, "s3cret")).toBe("unauthorized");
    expect(isAuthorizedCron("Basic s3cret", "s3cret")).toBe("unauthorized");
    expect(isAuthorizedCron("Bearer wrong!", "s3cret")).toBe("unauthorized");
    expect(isAuthorizedCron("Bearer s3cret-longer", "s3cret")).toBe("unauthorized");
  });
  it("accepts the right secret", () => {
    expect(isAuthorizedCron("Bearer s3cret", "s3cret")).toBe("ok");
  });
});

const config = { provider: "x" };
const call = (header: string | null = "Bearer s3cret") =>
  GET(new Request("http://localhost/api/cron/daily-sales-agent", { headers: header ? { authorization: header } : {} }));

describe("cron route", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("CRON_SECRET", "s3cret");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-key");
    readAiConfig.mockReturnValue({ ok: true, config });
    createAdminClient.mockReturnValue("ADMIN");
    createAgentStore.mockReturnValue({ hasBriefingFor });
    hasBriefingFor.mockResolvedValue(false);
    runDailySalesWith.mockResolvedValue({ ok: true, briefingDate: "2026-10-29", generatedAt: "t" });
  });

  it("exports the same handler for GET and POST", () => {
    expect(POST).toBe(GET);
  });

  it("rejects before any work", async () => {
    expect((await call(null)).status).toBe(401);
    expect((await call("Bearer nope")).status).toBe(401);
    vi.stubEnv("CRON_SECRET", "");
    const res = await call();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "CRON_SECRET no configurado" });
    expect(readAiConfig).not.toHaveBeenCalled();
    expect(createAdminClient).not.toHaveBeenCalled();
    expect(createAgentStore).not.toHaveBeenCalled();
    expect(runDailySalesWith).not.toHaveBeenCalled();
  });

  it("503 when AI disabled", async () => {
    readAiConfig.mockReturnValue({ ok: false, message: "IA desactivada" });
    const res = await call();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "IA desactivada" });
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("503 when the service role key is not configured", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    const res = await call();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "Falta configurar SUPABASE_SERVICE_ROLE_KEY." });
    expect(createAdminClient).not.toHaveBeenCalled();
  });

  it("skips when today's briefing exists", async () => {
    hasBriefingFor.mockResolvedValue(true);
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ skipped: true, briefingDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    expect(runDailySalesWith).not.toHaveBeenCalled();
  });

  it("500 when the existing-briefing check fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    hasBriefingFor.mockRejectedValue(new Error("boom"));
    const res = await call();
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "No se pudo comprobar el briefing de hoy." });
    expect(runDailySalesWith).not.toHaveBeenCalled();
  });

  it("runs with the admin client, system permissions and trigger cron", async () => {
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ briefingDate: "2026-10-29", generatedAt: "t" });
    expect(createAgentStore).toHaveBeenCalledWith("ADMIN");
    expect(runDailySalesWith).toHaveBeenCalledWith({
      supabase: "ADMIN",
      permissions: SYSTEM_PERMISSIONS,
      trigger: "cron",
      config,
      store: { hasBriefingFor },
    });
  });

  it("maps ALREADY_RUNNING to 409", async () => {
    runDailySalesWith.mockResolvedValue({ ok: false, code: "ALREADY_RUNNING", message: "Ya se está generando un briefing" });
    const res = await call();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "Ya se está generando un briefing" });
  });
});
