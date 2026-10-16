"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { restoreOpportunityForRequest } from "@/lib/services/opportunities";

export async function restoreOpportunityAction(requestId: string) {
  await restoreOpportunityForRequest(requestId, 500);
  revalidatePath("/requests");
  revalidatePath(`/requests/${requestId}`);
  revalidatePath("/opportunities");
  revalidatePath("/dashboard");
  redirect(`/requests/${requestId}?opportunityCreated=1`);
}
