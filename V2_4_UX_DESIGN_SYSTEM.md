# Tecnovia CRM v2.4 · Sistema UX/UI

Esta versión aplica al CRM los patrones de navegación, pantalla, formularios, feedback y jerarquía visual indicados en las referencias facilitadas.

## 1. Navegación

- Menú lateral para los módulos principales, manteniendo la expansión al acercar/pasar el ratón.
- Pestañas dentro de fichas relacionadas (contactos, empresas y espacio personal).
- Migas de pan en pantallas profundas de detalle/edición.
- Se evita añadir navegación superior redundante cuando la lateral ya resuelve el acceso a módulos.

## 2. Patrones de pantalla

- Listas: búsqueda, filtros, recuento y acción de apertura clara.
- Fichas: resumen del registro + información relacionada.
- Formularios: estructura vertical, agrupada por tema y con una acción principal.
- Cuadros de mando: indicadores compactos y jerarquía visual, evitando decorar sin aportar información.

## 3. Formularios

- Etiquetas siempre visibles.
- Los placeholders solo dan ejemplos; nunca sustituyen a la etiqueta.
- Campos obligatorios marcados con `*`.
- Ayuda breve bajo campos cuando aporta contexto.
- Campos alineados y agrupados por tema.
- Selectores largos de empresa/contacto/empleado sustituidos por búsqueda cuando corresponde.
- Estados de envío bloquean el botón y muestran texto como `Guardando…`, `Enviando…` o `Firmando…`.

## 4. Feedback y errores

- Mensajes de error con lenguaje comprensible, evitando mostrar únicamente errores técnicos.
- Error boundary del CRM con opción de reintentar y volver al resumen.
- Toasts y confirmaciones después de operaciones relevantes.
- Acciones peligrosas usan confirmación descriptiva y color clay.
- Acciones asíncronas deshabilitan el botón mientras se procesan para evitar duplicados.

## 5. Estados vacíos

En vez de mostrar una tabla vacía o `No data`, las pantallas explican:

1. qué falta;
2. qué aparecerá en esa zona;
3. qué acción puede hacer el usuario para empezar, cuando aplica.

## 6. Estados

Los estados no dependen únicamente del color: usan texto + icono/símbolo + color. Esto se aplica en solicitudes, oportunidades, admisiones, RRHH y fichajes.

## 7. Paleta aplicada

### Superficies
- Canvas: `#EFEFE4`
- Panel: `#FFFFFF`
- Card: `#F4F4F8`
- Hover: `#E9E8F0`

### Texto
- Primary: `#111116`
- Secondary: `#55545F`
- Muted: `#8A8996`

### Líneas
- Soft: `#E3E2EC`
- Strong: `#D2D1DD`
- Hatch: `#CFCEDB`

### Accent · Lime
- Lime 500: `#C9F24C`
- Lime 300: `#DDF73E`
- Lime Tint: `#F0FBCD`
- Lime 700: `#5F7A0E`

### Alert · Clay
- Clay 500: `#E1543A`
- Clay Tint: `#FBE3DE`
- Clay 700: `#A33420`

### Attention · Amber
- Amber 500: `#EDA122`
- Amber Tint: `#FCEFD8`
- Amber 700: `#8A5A05`

El CRM continúa siendo mayoritariamente neutro. Lime, clay y amber se reservan para acentos, estados, avisos y acciones concretas.

## 8. Componentes reutilizables añadidos/mejorados

- `Breadcrumbs`
- `SectionTabs`
- `SearchSelect`
- `SubmitButton`
- `StatusBadge`
- `EmptyState`
- `ConfirmDialog`
- clases globales `crm-field`, `crm-label`, `crm-help`, `crm-error`, `crm-form-section`, etc.

## 9. Compatibilidad

No se añade ninguna migración de base de datos en v2.4. Se conservan las migraciones y correcciones funcionales anteriores, incluida la reparación de Horarios/Check de inicio.

Validación realizada: `tsc --noEmit` sin errores.

El `next build` no se pudo completar en el entorno de generación porque Next.js intentó descargar `@next/swc-linux-x64-gnu` y el entorno no dispone de acceso a npm. Esto no es un error de TypeScript ni del código del proyecto.
