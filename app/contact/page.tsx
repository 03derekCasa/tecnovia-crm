"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import "./tecnovia.css";

const DEFAULT_SUBJECT = "Solicitud de presupuesto - Web de Tecnovia";

// Validación frontend. La validación real y definitiva ocurre en el servidor
// (POST /api/public/requests), que además hace matching de contacto/empresa.
const formSchema = z.object({
  nombre: z.string().trim().min(1, "El nombre es obligatorio"),
  apellidos: z.string().trim().min(1, "Los apellidos son obligatorios"),
  correo: z.string().trim().min(1, "El correo es obligatorio").pipe(z.email("Introduce un email válido")),
  mensaje: z.string().trim().min(1, "Cuéntanos brevemente qué necesitas"),
  website: z.string().max(0).optional(), // honeypot anti-spam, invisible para humanos
});

type FormValues = z.infer<typeof formSchema>;

export default function TecnoviaPublicPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<"idle" | "success" | "error">("idle");
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(formSchema) });

  async function onSubmit(values: FormValues) {
    setServerError(null);
    try {
      const res = await fetch("/api/public/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          firstName: values.nombre,
          lastName: values.apellidos,
          email: values.correo,
          subject: DEFAULT_SUBJECT,
          message: values.mensaje,
          website: values.website,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setServerError(data.error || "No se pudo enviar el mensaje. Inténtalo de nuevo.");
        setSubmitStatus("error");
        return;
      }
      setSubmitStatus("success");
      reset();
    } catch {
      setServerError("Error de red. Comprueba tu conexión e inténtalo de nuevo.");
      setSubmitStatus("error");
    }
  }

  return (
    <>
      <header className="header">
        <nav className="navbar container">
          <a href="#inicio" className="brand">
            <img src="/Logo.png" alt="Logo de Tecnovia" />
            <img src="/logoletras.png" alt="Tecnovia" />
          </a>

          <button
            className="menu-toggle"
            aria-label="Abrir menú"
            onClick={() => setMenuOpen((v) => !v)}
          >
            ☰
          </button>

          <div className={`nav-links${menuOpen ? " open" : ""}`}>
            <a href="#inicio" onClick={() => setMenuOpen(false)}>Inicio</a>
            <a href="#servicios" onClick={() => setMenuOpen(false)}>Servicios</a>
            <a href="#proceso" onClick={() => setMenuOpen(false)}>Proceso</a>
            <a href="#proyectos" onClick={() => setMenuOpen(false)}>Proyectos</a>
            <a href="#contacto" className="nav-cta" onClick={() => setMenuOpen(false)}>
              Solicitar presupuesto
            </a>
          </div>
        </nav>
      </header>

      <main>
        <section id="inicio" className="hero">
          <div className="hero-glow glow-one"></div>
          <div className="hero-glow glow-two"></div>

          <div className="container hero-content">
            <div className="hero-text">
              <span className="eyebrow">✦ Diseño web · Desarrollo · Innovación</span>

              <h1>
                Tu negocio merece una web que
                <span> impulse sus ideas.</span>
              </h1>

              <p>
                Diseñamos y desarrollamos páginas web modernas, rápidas y adaptadas
                a las necesidades de cada empresa.
              </p>

              <div className="hero-buttons">
                <a href="#contacto" className="btn btn-primary">
                  Empezar proyecto <span>→</span>
                </a>

                <a href="#proyectos" className="btn btn-secondary">
                  Ver proyectos
                </a>
              </div>

              <div className="trust">
                <div className="avatars">
                  <span>J</span>
                  <span>M</span>
                  <span>A</span>
                </div>

                <div>
                  <strong>Proyectos pensados para crecer</strong>
                  <small>Diseño profesional y tecnología actual</small>
                </div>
              </div>
            </div>

            <div className="hero-visual">
              <div className="browser-card">
                <div className="browser-top">
                  <div className="dots">
                    <i></i>
                    <i></i>
                    <i></i>
                  </div>

                  <span>tecnovia.es</span>
                </div>

                <div className="browser-body">
                  <div className="mini-nav">
                    <b>TECNO<span>VIA</span></b>

                    <div>
                      <i></i>
                      <i></i>
                      <i></i>
                    </div>
                  </div>

                  <div className="mini-content">
                    <div className="mini-copy">
                      <small>CREATIVE DIGITAL STUDIO</small>

                      <h3>Ideas que se convierten en experiencias.</h3>

                      <div className="mini-line"></div>
                      <div className="mini-line short"></div>
                    </div>

                    <div className="mini-shape">
                      <div className="shape-inner"></div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="floating-card card-speed">
                <span>⚡</span>

                <div>
                  <strong>Rápida</strong>
                  <small>Optimizada</small>
                </div>
              </div>

              <div className="floating-card card-responsive">
                <span>▣</span>

                <div>
                  <strong>100%</strong>
                  <small>Responsive</small>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="stats">
          <div className="container stats-grid">
            <div>
              <strong>100%</strong>
              <span>Diseños adaptados</span>
            </div>

            <div>
              <strong>24/7</strong>
              <span>Tu web disponible</span>
            </div>

            <div>
              <strong>∞</strong>
              <span>Posibilidades</span>
            </div>

            <div>
              <strong>1</strong>
              <span>Equipo a tu lado</span>
            </div>
          </div>
        </section>

        <section id="servicios" className="section">
          <div className="container">
            <div className="section-heading">
              <div>
                <span className="eyebrow">NUESTROS SERVICIOS</span>

                <h2>
                  Todo lo que necesitas para
                  <span> estar en Internet.</span>
                </h2>
              </div>

              <p>Desde una idea inicial hasta una web lista para recibir clientes.</p>
            </div>

            <div className="services-grid">
              <article className="service-card featured">
                <div className="icon">✦</div>
                <h3>Diseño web</h3>
                <p>
                  Creamos interfaces atractivas y profesionales que representan
                  la identidad de tu empresa.
                </p>
                <a href="#contacto">Más información →</a>
              </article>

              <article className="service-card">
                <div className="icon">⌘</div>
                <h3>Desarrollo web</h3>
                <p>
                  Convertimos el diseño en una página funcional, rápida y
                  preparada para crecer.
                </p>
                <a href="#contacto">Más información →</a>
              </article>

              <article className="service-card">
                <div className="icon">▣</div>
                <h3>Diseño responsive</h3>
                <p>
                  Tu web se adapta perfectamente a ordenadores, tablets y
                  teléfonos móviles.
                </p>
                <a href="#contacto">Más información →</a>
              </article>

              <article className="service-card">
                <div className="icon">↗</div>
                <h3>Optimización</h3>
                <p>
                  Mejoramos velocidad, usabilidad y estructura para ofrecer
                  una mejor experiencia.
                </p>
                <a href="#contacto">Más información →</a>
              </article>
            </div>
          </div>
        </section>

        <section id="proceso" className="section process-section">
          <div className="container">
            <div className="section-heading centered">
              <span className="eyebrow">CÓMO TRABAJAMOS</span>

              <h2>
                De la idea al
                <span> resultado.</span>
              </h2>

              <p>
                Un proceso sencillo y transparente para que tengas el control
                en cada etapa.
              </p>
            </div>

            <div className="process-grid">
              <div className="process-step">
                <span>01</span>
                <div className="step-icon">◎</div>
                <h3>Analizamos</h3>
                <p>
                  Conocemos tu negocio, tus objetivos y las necesidades
                  de tus clientes.
                </p>
              </div>

              <div className="process-line"></div>

              <div className="process-step">
                <span>02</span>
                <div className="step-icon">◇</div>
                <h3>Diseñamos</h3>
                <p>
                  Preparamos una propuesta visual moderna y alineada
                  con tu marca.
                </p>
              </div>

              <div className="process-line"></div>

              <div className="process-step">
                <span>03</span>
                <div className="step-icon">⌘</div>
                <h3>Desarrollamos</h3>
                <p>
                  Construimos una web funcional, rápida y compatible
                  con todos los dispositivos.
                </p>
              </div>

              <div className="process-line"></div>

              <div className="process-step">
                <span>04</span>
                <div className="step-icon">✓</div>
                <h3>Publicamos</h3>
                <p>Revisamos cada detalle y ponemos tu proyecto en marcha.</p>
              </div>
            </div>
          </div>
        </section>

        <section id="proyectos" className="section projects-section">
          <div className="container">
            <div className="section-heading">
              <div>
                <span className="eyebrow">PROYECTOS</span>

                <h2>
                  Diseños creados para
                  <span> cada negocio.</span>
                </h2>
              </div>

              <p>
                Algunos ejemplos ficticios del tipo de proyectos que puede
                desarrollar Tecnovia.
              </p>
            </div>

            <div className="projects-grid">
              <article className="project project-large">
                <div className="project-image project-blue">
                  <div className="mock-window">
                    <span>NEXA<span>FIT</span></span>
                    <strong>
                      MOVE<br />
                      YOUR<br />
                      LIMITS.
                    </strong>
                    <div className="mock-button">EMPEZAR</div>
                  </div>
                </div>

                <div className="project-info">
                  <div>
                    <h3>NexaFit</h3>
                    <span>Web corporativa · Fitness</span>
                  </div>
                  <span className="arrow">↗</span>
                </div>
              </article>

              <article className="project">
                <div className="project-image project-cyan">
                  <div className="cafe-card">
                    <small>URBAN</small>
                    <strong>CAFÉ</strong>
                    <span>COFFEE · FOOD · PEOPLE</span>
                  </div>
                </div>

                <div className="project-info">
                  <div>
                    <h3>Urban Café</h3>
                    <span>Web corporativa · Hostelería</span>
                  </div>
                  <span className="arrow">↗</span>
                </div>
              </article>

              <article className="project">
                <div className="project-image project-dark">
                  <div className="arch-card">
                    <span>ARQ</span>
                    <strong>STUDIO</strong>
                    <i></i>
                  </div>
                </div>

                <div className="project-info">
                  <div>
                    <h3>ArqStudio</h3>
                    <span>Portfolio · Arquitectura</span>
                  </div>
                  <span className="arrow">↗</span>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* CONTACTO */}
        <section className="contact-section" id="contacto">
          <div className="container contact-container">
            <div className="contact-info">
              <span className="eyebrow">¿TIENES UN PROYECTO?</span>

              <h2>
                Hablemos de tu
                <span> próxima web.</span>
              </h2>

              <p>
                Cuéntanos tu idea y estudiaremos cómo podemos convertirla
                en una experiencia digital.
              </p>

              <div className="contact-details">
                <div>
                  <span className="contact-icon">✉</span>
                  <div>
                    <strong>Correo</strong>
                    <p>hola@tecnovia.es</p>
                  </div>
                </div>

                <div>
                  <span className="contact-icon">⌕</span>
                  <div>
                    <strong>Ubicación</strong>
                    <p>Zaragoza, España</p>
                  </div>
                </div>
              </div>
            </div>

            <div className="contact-form-wrapper">
              {submitStatus === "success" ? (
                <div className="contact-form">
                  <div className="form-alert success">
                    ¡Gracias! Hemos recibido tu mensaje y te contactaremos muy pronto.
                  </div>
                  <button type="button" className="form-button" onClick={() => setSubmitStatus("idle")}>
                    Enviar otro mensaje
                  </button>
                </div>
              ) : (
                <form className="contact-form" onSubmit={handleSubmit(onSubmit)} noValidate>
                  {submitStatus === "error" && serverError && (
                    <div className="form-alert error">{serverError}</div>
                  )}

                  <div className="form-row">
                    <div className="form-group">
                      <label htmlFor="nombre">Nombre</label>
                      <input
                        type="text"
                        id="nombre"
                        placeholder="Tu nombre"
                        {...register("nombre")}
                      />
                      {errors.nombre && <span className="field-error">{errors.nombre.message}</span>}
                    </div>

                    <div className="form-group">
                      <label htmlFor="apellidos">Apellidos</label>
                      <input
                        type="text"
                        id="apellidos"
                        placeholder="Tus apellidos"
                        {...register("apellidos")}
                      />
                      {errors.apellidos && <span className="field-error">{errors.apellidos.message}</span>}
                    </div>
                  </div>

                  <div className="form-group">
                    <label htmlFor="correo">Correo de la empresa</label>
                    <input
                      type="email"
                      id="correo"
                      placeholder="nombre@empresa.com"
                      {...register("correo")}
                    />
                    {errors.correo && <span className="field-error">{errors.correo.message}</span>}
                  </div>

                  <div className="form-group">
                    <label htmlFor="mensaje">Mensaje</label>
                    <textarea
                      id="mensaje"
                      rows={6}
                      placeholder="Cuéntanos brevemente qué necesitas..."
                      {...register("mensaje")}
                    ></textarea>
                    {errors.mensaje && <span className="field-error">{errors.mensaje.message}</span>}
                  </div>

                  {/* Honeypot anti-spam: invisible para humanos, visible para bots */}
                  <div className="visually-hidden" aria-hidden="true">
                    <label htmlFor="website">No rellenar este campo</label>
                    <input id="website" type="text" tabIndex={-1} autoComplete="off" {...register("website")} />
                  </div>

                  <button type="submit" className="form-button" disabled={isSubmitting}>
                    {isSubmitting ? "Enviando..." : "Enviar mensaje"}
                    <span>→</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="container footer-grid">
          <div>
            <a href="#inicio" className="footer-brand">
              <img src="/Logo.png" alt="Logo de Tecnovia" />
            </a>
            <p>Diseñamos el futuro digital de tu negocio.</p>
          </div>

          <div>
            <h4>Empresa</h4>
            <a href="#servicios">Servicios</a>
            <a href="#proceso">Proceso</a>
            <a href="#proyectos">Proyectos</a>
          </div>

          <div>
            <h4>Contacto</h4>
            <a href="mailto:hola@tecnovia.es">hola@tecnovia.es</a>
            <a href="tel:+34976000000">+34 976 000 000</a>
            <span>Zaragoza, España</span>
          </div>

          <div>
            <h4>Social</h4>
            <a href="#">Instagram</a>
            <a href="#">LinkedIn</a>
            <a href="#">GitHub</a>
          </div>
        </div>

        <div className="container footer-bottom">
          <span>© 2026 Tecnovia. Todos los derechos reservados.</span>
          <span>Diseño y desarrollo por Tecnovia</span>
        </div>
      </footer>
    </>
  );
}
