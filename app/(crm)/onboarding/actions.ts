"use server";

import { revalidatePath } from "next/cache";
import { toggleOnboardingTask } from "@/lib/services/hr-extended";

export async function toggleOnboardingTaskAction(id: string, done: boolean) {
  await toggleOnboardingTask(id, done);
  revalidatePath("/onboarding");
}
