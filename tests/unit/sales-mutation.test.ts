import { describe, expect, it, vi } from "vitest";
import { executeMutation } from "@/components/sales/use-sales-mutation";
import type { ActionResult } from "@/lib/sales/types";

function effects() {
  return { notify: { success: vi.fn(), error: vi.fn() }, stop: vi.fn(), refresh: vi.fn() };
}

describe("executeMutation", () => {
  it("refreshes after a success without onSuccess", async () => {
    const fx = effects();
    expect(await executeMutation(async () => ({ ok: true, message: "Pedido cancelado" }), {}, fx)).toBe(true);
    expect(fx.notify.success).toHaveBeenCalledWith("✓ Pedido cancelado");
    expect(fx.refresh).toHaveBeenCalledOnce();
    expect(fx.stop).not.toHaveBeenCalled();
  });

  it("hands the result to onSuccess instead of refreshing, and stays pending", async () => {
    const fx = effects();
    const onSuccess = vi.fn();
    const result: ActionResult<{ orderId: string }> = { ok: true, message: "Pedido SO-1 creado", data: { orderId: "o1" } };
    expect(await executeMutation(async () => result, { onSuccess }, fx)).toBe(true);
    expect(onSuccess).toHaveBeenCalledWith(result);
    expect(fx.refresh).not.toHaveBeenCalled();
    expect(fx.stop).not.toHaveBeenCalled();
  });

  it("returns false on a failed result, reporting field errors and clearing pending", async () => {
    const fx = effects();
    const onFieldErrors = vi.fn();
    const onSuccess = vi.fn();
    const ok = await executeMutation(
      async () => ({ ok: false, message: "Revisa los campos marcados.", fieldErrors: { amount: "Obligatorio" } }),
      { onFieldErrors, onSuccess },
      fx,
    );
    expect(ok).toBe(false);
    expect(onFieldErrors).toHaveBeenCalledWith({ amount: "Obligatorio" });
    expect(fx.notify.error).toHaveBeenCalledWith("Revisa los campos marcados.");
    expect(fx.stop).toHaveBeenCalledOnce();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(fx.refresh).not.toHaveBeenCalled();
  });

  it("returns false when the action throws", async () => {
    const fx = effects();
    const ok = await executeMutation(async () => {
      throw new Error("Network down");
    }, {}, fx);
    expect(ok).toBe(false);
    expect(fx.notify.error).toHaveBeenCalledWith("Network down");
    expect(fx.stop).toHaveBeenCalledOnce();
  });
});
