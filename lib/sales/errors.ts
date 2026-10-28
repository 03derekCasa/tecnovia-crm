/** Maps a Supabase/PostgREST error to a user-facing Spanish message. */
export function dbErrorMessage(error: { code?: string; message: string }): string {
  // RPC functions raise Spanish, user-ready messages with this code.
  if (error.code === "P0001") return error.message;
  if (error.code === "23505") return "Ya existe un registro con ese valor (referencia, SKU o código de barras).";
  if (error.code === "42501") return "No tienes permiso para realizar esta acción.";
  return "Error de base de datos: " + error.message;
}
