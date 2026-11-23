import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { getWebFormTarget, submitWebForm, checkRateLimit } = vi.hoisted(() => ({
  getWebFormTarget: vi.fn(),
  submitWebForm: vi.fn(),
  checkRateLimit: vi.fn(),
}));
vi.mock("@/lib/services/web/forms", () => ({ getWebFormTarget, submitWebForm }));
vi.mock("@/lib/utils/rateLimit", () => ({ checkRateLimit }));

import { POST } from "@/app/api/public/web-forms/[slug]/route";

const valid = {
  firstName: "Ana",
  lastName: "Pérez",
  email: "ana@example.com",
  phone: "",
  companyName: "",
  message: "Hola",
  consent: true,
  website: "",
};
const target = {
  pageId: "p",
  revisionId: "r",
  publicName: "N",
  template: "campaign",
  palette: "natural_earth",
  campaign: null,
};

function call(body: unknown, headers: Record<string, string> = { origin: "http://localhost:3000" }, raw = false) {
  const request = new NextRequest("http://localhost:3000/api/public/web-forms/otono", {
    method: "POST",
    headers: { host: "localhost:3000", "content-type": "application/json", "x-forwarded-for": "1.2.3.4", ...headers },
    body: raw ? (body as string) : JSON.stringify(body),
  });
  return POST(request, { params: Promise.resolve({ slug: "otono" }) });
}

beforeEach(() => {
  getWebFormTarget.mockReset().mockResolvedValue(target);
  submitWebForm.mockReset().mockResolvedValue({ requestId: "req-1" });
  checkRateLimit.mockReset().mockReturnValue({ allowed: true });
});

describe("POST /api/public/web-forms/[slug]", () => {
  it("rejects a request without Origin", async () => {
    const res = await call(valid, {});
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Origen no permitido" });
  });

  it("rejects a foreign Origin", async () => {
    expect((await call(valid, { origin: "https://evil.example" })).status).toBe(403);
  });

  it("rejects an invalid JSON body", async () => {
    expect((await call("{nope", undefined, true)).status).toBe(400);
  });

  it("rejects missing consent with field details", async () => {
    const res = await call({ ...valid, consent: false });
    expect(res.status).toBe(400);
    expect((await res.json()).details.consent).toBeDefined();
  });

  it("answers a filled honeypot with success and does nothing", async () => {
    const res = await call({ ...valid, website: "spam" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(getWebFormTarget).not.toHaveBeenCalled();
    expect(submitWebForm).not.toHaveBeenCalled();
  });

  it("returns 404 for an unknown form", async () => {
    getWebFormTarget.mockResolvedValue(null);
    const res = await call(valid);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Formulario no disponible" });
  });

  it("returns 429 with Retry-After when rate limited", async () => {
    checkRateLimit.mockReturnValue({ allowed: false, retryAfterMs: 30000 });
    const res = await call(valid);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("30");
    expect(checkRateLimit).toHaveBeenCalledWith("web-form:1.2.3.4");
  });

  it("submits and returns the request id", async () => {
    const res = await call(valid);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, requestId: "req-1" });
    expect(submitWebForm).toHaveBeenCalledWith(
      target,
      expect.objectContaining({ email: "ana@example.com", consent: true }),
    );
  });

  it("returns the generic 500 when the submit fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    submitWebForm.mockRejectedValue(new Error("db"));
    const res = await call(valid);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "No se pudo enviar la solicitud. Inténtalo más tarde." });
    spy.mockRestore();
  });

  it("logs only non-personal error fields", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    submitWebForm.mockRejectedValue({ code: "23505", message: "dup", details: "Key (email)=(ana@example.com)" });
    await call(valid);
    expect(spy).toHaveBeenCalledWith("Error procesando formulario de landing:", { code: "23505", message: "dup" });
    spy.mockRestore();
  });

  it("rejects a declared body over 16 KB with 413", async () => {
    const res = await call(valid, { origin: "http://localhost:3000", "content-length": "16385" });
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "Datos no válidos" });
    expect(submitWebForm).not.toHaveBeenCalled();
  });

  it("rejects an oversized body whatever content-length says", async () => {
    const big = JSON.stringify({ ...valid, message: "x".repeat(17000) });
    const res = await call(big, { origin: "http://localhost:3000", "content-length": "10" }, true);
    expect(res.status).toBe(413);
    expect(submitWebForm).not.toHaveBeenCalled();
  });

  it("checks the rate limit before the body size", async () => {
    checkRateLimit.mockReturnValue({ allowed: false, retryAfterMs: 1000 });
    const res = await call(valid, { origin: "http://localhost:3000", "content-length": "99999" });
    expect(res.status).toBe(429);
  });
});
