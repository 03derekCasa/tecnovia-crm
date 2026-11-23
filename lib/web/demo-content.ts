import type { DemoMediaKey, ImageField, Section, WebDocument } from "./document";
import type { TemplateKey } from "./templates";

// Neutral placeholder content every new landing starts from. Images live in public/web-demo/<key>.svg.

type WithoutBase<S> = S extends Section ? Omit<S, "id" | "hidden"> : never;
type NewSection = WithoutBase<Section>;

function demoImage(key: DemoMediaKey, alt: string, mobileKey?: DemoMediaKey): ImageField {
  return {
    media: { source: "demo", key },
    alt,
    ...(mobileKey ? { mobileMedia: { source: "demo", key: mobileKey } } : {}),
  };
}

function build(sections: NewSection[]): Section[] {
  // Clone so shared constants never leak between documents.
  return structuredClone(sections).map((section) => ({ ...section, id: crypto.randomUUID(), hidden: false }) as Section);
}

const FAQ_ITEMS = [
  {
    question: "¿Cómo puedo contactar con vosotros?",
    answer: "Rellena el formulario de esta página y te responderemos en un plazo máximo de dos días laborables.",
  },
  {
    question: "¿Trabajáis con empresas de cualquier tamaño?",
    answer: "Sí. Adaptamos cada propuesta al tamaño, al presupuesto y a los plazos de cada cliente.",
  },
  {
    question: "¿Cuánto tarda en empezar un proyecto?",
    answer: "Normalmente arrancamos en una o dos semanas desde la aprobación del presupuesto.",
  },
];

const TESTIMONIALS = [
  {
    quote: "Un equipo cercano y resolutivo. Cumplieron los plazos y el resultado superó lo que esperábamos.",
    author: "Laura Martín",
    role: "Directora de operaciones",
  },
  {
    quote: "La comunicación fue clara en todo momento y el proceso, muy sencillo para nuestro equipo.",
    author: "Javier Ortega",
    role: "Gerente",
  },
  {
    quote: "Volveremos a contar con ellos en nuestros próximos proyectos.",
    author: "Elena Ruiz",
    role: "Responsable de marketing",
  },
];

function header(publicName: string, links: { label: string; href: string }[], cta: string, ctaHref: string): NewSection {
  return { type: "header", brand: publicName, links, cta: { label: cta, href: ctaHref } };
}

function footer(publicName: string): NewSection {
  return {
    type: "footer",
    text: `${publicName}. Soluciones pensadas para tu día a día.`,
    links: [
      { label: "Preguntas frecuentes", href: "#faq" },
      { label: "Inicio", href: "#hero" },
    ],
    legal: `© ${publicName}. Todos los derechos reservados.`,
  };
}

function services(publicName: string): NewSection[] {
  return [
    header(
      publicName,
      [
        { label: "Servicios", href: "#cards" },
        { label: "Proceso", href: "#steps" },
        { label: "Preguntas", href: "#faq" },
      ],
      "Contactar",
      "#form",
    ),
    {
      type: "hero",
      eyebrow: "Servicios profesionales",
      title: `${publicName}: soluciones a medida para tu negocio`,
      text: "Te acompañamos desde la primera idea hasta el resultado final, con un equipo dedicado y plazos claros.",
      primaryCta: { label: "Pide información", href: "#form" },
      secondaryCta: { label: "Ver servicios", href: "#cards" },
      image: demoImage("services-hero", "Ilustración abstracta de formas geométricas"),
    },
    {
      type: "cards",
      title: "Nuestros servicios",
      intro: "Tres áreas de trabajo para cubrir lo que tu empresa necesita.",
      items: [
        {
          title: "Consultoría",
          text: "Analizamos tu situación y proponemos un plan de acción concreto.",
          image: demoImage("services-card-1", "Ilustración abstracta de círculos"),
        },
        {
          title: "Implantación",
          text: "Ponemos en marcha la solución elegida sin interrumpir tu actividad.",
          image: demoImage("services-card-2", "Ilustración abstracta de rectángulos"),
        },
        {
          title: "Soporte",
          text: "Seguimos a tu lado después del lanzamiento para resolver cualquier duda.",
          image: demoImage("services-card-3", "Ilustración abstracta de triángulos"),
        },
      ],
    },
    {
      type: "steps",
      title: "Cómo trabajamos",
      items: [
        { title: "Escuchamos", text: "Conocemos tus objetivos y el punto de partida." },
        { title: "Proponemos", text: "Te presentamos un plan con alcance, plazos y presupuesto." },
        { title: "Ejecutamos", text: "Llevamos el plan a cabo y te informamos en cada fase." },
      ],
    },
    {
      type: "stats",
      title: "Resultados que nos avalan",
      items: [
        { value: "+15", label: "años de experiencia" },
        { value: "+300", label: "proyectos entregados" },
        { value: "98 %", label: "clientes satisfechos" },
      ],
    },
    { type: "testimonials", title: "Lo que dicen nuestros clientes", items: TESTIMONIALS },
    { type: "faq", title: "Preguntas frecuentes", items: FAQ_ITEMS },
    {
      type: "form",
      title: "Cuéntanos tu proyecto",
      text: "Déjanos tus datos y te contactaremos lo antes posible.",
      submitLabel: "Enviar solicitud",
    },
    footer(publicName),
  ];
}

function product(publicName: string): NewSection[] {
  return [
    header(
      publicName,
      [
        { label: "Características", href: "#cards" },
        { label: "Planes", href: "#plans" },
        { label: "Preguntas", href: "#faq" },
      ],
      "Empezar",
      "#cta",
    ),
    {
      type: "hero",
      eyebrow: "Nuevo",
      title: `${publicName}. Diseñado para durar.`,
      text: "Un producto sencillo, cuidado al detalle y pensado para acompañarte cada día.",
      primaryCta: { label: "Ver planes", href: "#plans" },
      secondaryCta: { label: "Saber más", href: "#value" },
      image: demoImage("product-hero", "Ilustración abstracta del producto"),
    },
    {
      type: "value",
      title: "Todo lo que necesitas. Nada que sobre.",
      text: "Hemos reducido cada detalle a lo esencial para que el producto sea fácil de usar desde el primer minuto.",
      cta: { label: "Descubre cómo", href: "#steps" },
    },
    {
      type: "cards",
      title: "Características",
      intro: "Pensado para el uso diario, con materiales y acabados de calidad.",
      items: [
        {
          title: "Ligero",
          text: "Fácil de llevar a cualquier parte.",
          image: demoImage("product-tile-1", "Ilustración abstracta de un círculo"),
        },
        {
          title: "Resistente",
          text: "Construido para soportar el uso intensivo.",
          image: demoImage("product-tile-2", "Ilustración abstracta de un cuadrado"),
        },
        {
          title: "Eficiente",
          text: "Consume menos y rinde más.",
          image: demoImage("product-tile-3", "Ilustración abstracta de un rombo"),
        },
      ],
    },
    {
      type: "gallery",
      title: "Desde todos los ángulos",
      items: [
        demoImage("product-tile-4", "Ilustración abstracta en tonos grises"),
        demoImage("product-tile-5", "Ilustración abstracta de franjas"),
        demoImage("product-tile-6", "Ilustración abstracta de arcos"),
      ],
    },
    {
      type: "steps",
      title: "Empieza en tres pasos",
      items: [
        { title: "Elige", text: "Selecciona el plan que mejor se adapta a ti." },
        { title: "Recibe", text: "Te lo enviamos en pocos días." },
        { title: "Disfruta", text: "Úsalo desde el primer momento, sin complicaciones." },
      ],
    },
    {
      type: "plans",
      title: "Elige tu plan",
      items: [
        {
          name: "Básico",
          price: "19 € / mes",
          features: ["Funciones esenciales", "Soporte por email"],
          cta: { label: "Elegir Básico", href: "#cta" },
          featured: false,
        },
        {
          name: "Profesional",
          price: "39 € / mes",
          features: ["Todas las funciones", "Soporte prioritario", "Actualizaciones incluidas"],
          cta: { label: "Elegir Profesional", href: "#cta" },
          featured: true,
        },
        {
          name: "Empresa",
          price: "A medida",
          features: ["Volumen personalizado", "Gestor dedicado"],
          cta: { label: "Contactar", href: "#cta" },
          featured: false,
        },
      ],
    },
    { type: "faq", title: "Preguntas frecuentes", items: FAQ_ITEMS },
    {
      type: "cta",
      title: "¿Listo para empezar?",
      text: "Escríbenos y te ayudamos a elegir la mejor opción.",
      cta: { label: "Escríbenos", href: "mailto:info@example.com" },
    },
    footer(publicName),
  ];
}

function campaign(publicName: string): NewSection[] {
  return [
    header(
      publicName,
      [
        { label: "Programa", href: "#schedule" },
        { label: "Preguntas", href: "#faq" },
      ],
      "Inscríbete",
      "#form",
    ),
    {
      type: "hero",
      eyebrow: "Plazas limitadas",
      title: `${publicName} en movimiento`,
      text: "Una jornada para conocer novedades, compartir experiencias y conectar con otros profesionales.",
      primaryCta: { label: "Reserva tu plaza", href: "#form" },
      secondaryCta: { label: "Ver programa", href: "#schedule" },
      image: demoImage("campaign-hero", "Ilustración abstracta de formas en movimiento", "campaign-hero-mobile"),
    },
    {
      type: "value",
      title: "Un día para avanzar juntos",
      text: "Charlas cortas, talleres prácticos y tiempo para hablar con el equipo. Todo en un mismo lugar.",
      cta: { label: "Quiero participar", href: "#form" },
    },
    {
      type: "cards",
      title: "Lo más destacado",
      intro: "Tres motivos para no perdértelo.",
      items: [
        {
          title: "Charlas",
          text: "Ideas útiles contadas en veinte minutos.",
          image: demoImage("campaign-tile-1", "Ilustración abstracta de franjas diagonales"),
        },
        {
          title: "Talleres",
          text: "Sesiones prácticas en grupos reducidos.",
          image: demoImage("campaign-tile-2", "Ilustración abstracta de círculos concéntricos"),
        },
        {
          title: "Encuentros",
          text: "Espacios para conocer a otros asistentes.",
          image: demoImage("campaign-tile-3", "Ilustración abstracta de bloques"),
        },
      ],
    },
    {
      type: "gallery",
      title: "Ediciones anteriores",
      items: [
        demoImage("campaign-tile-4", "Ilustración abstracta en tonos grises"),
        demoImage("campaign-tile-5", "Ilustración abstracta de líneas"),
        demoImage("campaign-tile-6", "Ilustración abstracta de semicírculos"),
      ],
    },
    {
      type: "schedule",
      title: "Programa",
      items: [
        { time: "09:30", title: "Bienvenida", text: "Recepción de asistentes y café." },
        { time: "10:00", title: "Charlas", text: "Presentación de novedades y casos prácticos." },
        { time: "12:00", title: "Talleres", text: "Sesiones prácticas por grupos." },
        { time: "14:00", title: "Cierre", text: "Conclusiones y despedida." },
      ],
    },
    { type: "testimonials", title: "Quienes ya han participado", items: TESTIMONIALS },
    {
      type: "form",
      title: "Reserva tu plaza",
      text: "Completa el formulario y te enviaremos la confirmación por email.",
      submitLabel: "Inscribirme",
    },
    { type: "faq", title: "Preguntas frecuentes", items: FAQ_ITEMS },
    footer(publicName),
  ];
}

const BUILDERS: Record<TemplateKey, (publicName: string) => NewSection[]> = { services, product, campaign };

export function demoDocument(template: TemplateKey, publicName: string): WebDocument {
  return {
    schemaVersion: 1,
    meta: {
      seoTitle: publicName.slice(0, 70),
      seoDescription: `${publicName}: información, preguntas frecuentes y contacto.`.slice(0, 160),
      ogImage: { media: null, crop: null },
      favicon: { media: null, crop: null },
      privacyUrl: "",
    },
    sections: build(BUILDERS[template](publicName)),
  };
}
