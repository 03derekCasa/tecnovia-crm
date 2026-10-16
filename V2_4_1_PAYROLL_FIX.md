# v2.4.1 - Corrección de Nóminas

Se corrige la consulta de `payrolls` hacia `profiles`.

Después de añadir la firma de recepción, `payrolls` tiene dos claves foráneas hacia `profiles`:
- `employee_id`
- `signed_by`

PostgREST ya no puede resolver `profiles(...)` automáticamente porque la relación es ambigua.

La consulta ahora especifica explícitamente:
`payrolls_employee_id_fkey`

No requiere una nueva migración SQL.
