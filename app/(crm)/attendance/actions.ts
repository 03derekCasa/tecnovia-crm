"use server";

import { revalidatePath } from "next/cache";
import { clockIn, clockOut } from "@/lib/services/hr-extended";

export async function clockInAction() {
  await clockIn();
  revalidatePath("/attendance");
  revalidatePath("/dashboard");
}

export async function clockOutAction() {
  await clockOut();
  revalidatePath("/attendance");
  revalidatePath("/dashboard");
}
