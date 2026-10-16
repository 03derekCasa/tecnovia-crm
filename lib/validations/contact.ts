import { z } from "zod";

export const contactSchema = z.object({
  firstName: z.string().trim().min(1, "Obligatorio").max(100),
  lastName: z.string().trim().max(100).optional().default(""),
  email: z.string().trim().email("Email no válido").max(200),
  phone: z.string().trim().max(40).optional().default(""),
  companyId: z.string().uuid().nullable().optional(),
  jobTitle: z.string().trim().max(150).optional().default(""),
  address: z.string().trim().max(250).optional().default(""),
  city: z.string().trim().max(120).optional().default(""),
  postalCode: z.string().trim().max(20).optional().default(""),
  country: z.string().trim().max(100).optional().default(""),
  notes: z.string().trim().max(3000).optional().default(""),
});

export type ContactInput = z.infer<typeof contactSchema>;
