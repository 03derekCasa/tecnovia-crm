import { z } from "zod";
import { publicRequestSchema } from "@/lib/validations/publicRequest";

const CONSENT_MESSAGE = "Debes aceptar el tratamiento de datos para enviar el formulario.";

// Landing form body: the public request fields minus the subject (built server-side), with a required last name and
// explicit data-processing consent. Shared by the client form and the submit route.
export const webFormSchema = publicRequestSchema.omit({ subject: true }).extend({
  lastName: z.string().trim().min(1, "Los apellidos son obligatorios").max(100),
  consent: z
    .boolean({ error: CONSENT_MESSAGE })
    .refine((value) => value, CONSENT_MESSAGE),
});

export type WebFormInput = z.infer<typeof webFormSchema>;
