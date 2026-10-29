import { z } from "zod";

// Validación server-side del formulario público (fuente de verdad).
export const publicRequestSchema = z.object({
  firstName: z.string().trim().min(1, "El nombre es obligatorio").max(100),
  lastName: z.string().trim().max(100).optional().default(""),
  email: z
    .string({ error: "El email es obligatorio" })
    .trim()
    .min(1, "El email es obligatorio")
    .pipe(z.email("Email no válido").max(200)),
  phone: z.string().trim().max(40).optional().default(""),
  companyName: z.string().trim().max(200).optional().default(""),
  subject: z.string().trim().min(1, "El asunto es obligatorio").max(200),
  message: z.string().trim().min(1, "El mensaje es obligatorio").max(5000),
  // Honeypot: campo oculto que un humano nunca rellena; si viene con valor, es un bot.
  website: z.string().max(500).optional().default(""),
});

export type PublicRequestInput = z.infer<typeof publicRequestSchema>;
