import { z } from "zod";

export const companySchema = z.object({
  name: z.string().trim().min(1, "Obligatorio").max(200),
  tradeName: z.string().trim().max(200).optional().default(""),
  taxId: z.string().trim().max(50).optional().default(""),
  email: z.string().trim().pipe(z.email("Email no válido").max(200)).optional().or(z.literal("")),
  phone: z.string().trim().max(40).optional().default(""),
  website: z.string().trim().max(250).optional().default(""),
  address: z.string().trim().max(250).optional().default(""),
  city: z.string().trim().max(120).optional().default(""),
  postalCode: z.string().trim().max(20).optional().default(""),
  country: z.string().trim().max(100).optional().default(""),
  notes: z.string().trim().max(3000).optional().default(""),
});

export type CompanyInput = z.infer<typeof companySchema>;
