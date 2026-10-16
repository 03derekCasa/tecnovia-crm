import { z } from "zod";

export const requestStatusEnum = z.enum(["NEW", "IN_PROGRESS", "CONTACTED", "COMPLETED", "CANCELLED"]);

export const updateRequestSchema = z.object({
  status: requestStatusEnum.optional(),
  notes: z.string().trim().max(3000).optional(),
});
