"use server";

import { revalidatePath } from "next/cache";
import { signPayroll } from "@/lib/services/hr-extended";

export async function signPayrollAction(payrollId: string) {
  await signPayroll(payrollId);
  revalidatePath("/my-payroll");
  revalidatePath("/payroll");
}
