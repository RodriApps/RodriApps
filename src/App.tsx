import { useEffect, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import { PROJECTS, type ProjectCategory, type WebProject } from './data/projects';
import { HeroShowcase } from './components/ProjectArtwork';
import { ProjectCard } from './components/ProjectCard';
import { ProjectModal } from './components/ProjectModal';
import { RodriAlarmasApp } from './components/RodriAlarmasApp';
import { ErrorBoundary } from './components/ErrorBoundary';

const FILTER_OPTIONS: { id: ProjectCategory; label: string }[] = [
  { id: 'todos', label: 'Todos' },
  { id: 'finanzas', label: 'Finanzas' },
  { id: 'videojuegos', label: 'Videojuegos' },
  { id: 'tecnologia', label: 'Tecnología' },
  { id: 'seguridad', label: 'Seguridad' },
];

const MARQUEE_ITEMS = [
  'Rodri Cloud',
  'CostaBank · Banco Familiar',
  'El rey Del Perro · Videojuego',
  'Rodri-Hydrogen · Plataforma Web',
  'Rodri-Alarmas 2 Pro · Seguridad',
  'Páginas web creadas por Rodri',
];

export default function App() {
  const [activeHeroProject, setActiveHeroProject] = useState<WebProject['id']>('costabank');
  const [filter, setFilter] = useState<ProjectCategory>('todos');
  const [selectedProject, setSelectedProject] = useState<WebProject | null>(null);
  const [activeInternalApp, setActiveInternalApp] = useState<string | null>(null);

  useEffect(() => {
    if (window.location.hash === '#rodri-alarmas-2-pro') {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  const openInternalProject = (project: WebProject) => {
    if (project.id === 'rodri-alarmas-2-pro') {
      setActiveInternalApp('rodri-alarmas-2-pro');
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  };

  const closeInternalProject = () => {
    setActiveInternalApp(null);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  if (activeInternalApp === 'rodri-alarmas-2-pro') {
    return (
      <ErrorBoundary>
        <RodriAlarmasApp onBack={closeInternalProject} />
      </ErrorBoundary>
    );
  }

  const visibleProjects =
    filter === 'todos' ? PROJECTS : PROJECTS.filter((p) => p.category === filter);

  const scrollToSection = (id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex flex-col">
        {/* Top Bar Contract: 3 exact zones (Brand — Nav Links — Primary Action) */}
        <header className="sticky top-0 z-40 border-b border-zinc-200/80 bg-[#FAFAFA]/90 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
            <a
              href="#inicio"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('inicio');
              }}
              className="font-display text-lg font-bold tracking-tight text-zinc-950 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-sm"
            >
              Rodri Cloud
            </a>

            <nav
              aria-label="Navegación principal"
              className="hidden md:flex items-center gap-7 text-sm font-medium text-zinc-600"
            >
              <a
                href="#inicio"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('inicio');
                }}
                className="relative py-1 transition-colors hover:text-zinc-950 after:absolute after:inset-x-0 after:bottom-0 after:h-px after:origin-left after:scale-x-0 after:bg-zinc-950 after:transition-transform after:duration-200 hover:after:scale-x-100 whitespace-nowrap shrink-0"
              >
                Inicio
              </a>
              <a
                href="#proyectos"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('proyectos');
                }}
                className="relative py-1 transition-colors hover:text-zinc-950 after:absolute after:inset-x-0 after:bottom-0 after:h-px after:origin-left after:scale-x-0 after:bg-zinc-950 after:transition-transform after:duration-200 hover:after:scale-x-100 whitespace-nowrap shrink-0"
              >
                Proyectos
              </a>
              <a
                href="#archivo"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('archivo');
                }}
                className="relative py-1 transition-colors hover:text-zinc-950 after:absolute after:inset-x-0 after:bottom-0 after:h-px after:origin-left after:scale-x-0 after:bg-zinc-950 after:transition-transform after:duration-200 hover:after:scale-x-100 whitespace-nowrap shrink-0"
              >
                Archivo
              </a>
              <a
                href="#contacto"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('contacto');
                }}
                className="relative py-1 transition-colors hover:text-zinc-950 after:absolute after:inset-x-0 after:bottom-0 after:h-px after:origin-left after:scale-x-0 after:bg-zinc-950 after:transition-transform after:duration-200 hover:after:scale-x-100 whitespace-nowrap shrink-0"
              >
                Enlaces
              </a>
            </nav>

            <button
              type="button"
              onClick={() => scrollToSection('proyectos')}
              className="rounded-lg bg-zinc-950 px-4 py-2 text-xs font-semibold text-white transition-all duration-150 hover:bg-zinc-800 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
            >
              Ver webs
            </button>
          </div>
        </header>

        <main className="flex-1">
          {/* Split-Screen Hero */}
          <section id="inicio" className="mx-auto max-w-6xl px-6 pt-12 pb-10 lg:pt-16 lg:pb-14">
            <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.38, ease: [0.16, 1, 0.3, 1] }}
                className="flex flex-col justify-between lg:col-span-6"
              >
                <div>
                  <p className="text-xs font-medium text-zinc-500">
                    Colección digital · Creada por Rodri
                  </p>

                  <h1 className="mt-4 font-display text-4xl font-bold tracking-tight text-zinc-950 sm:text-5xl lg:text-[3.4rem] lg:leading-[1.06] [text-wrap:balance]">
                    Todas las páginas web de Rodri en un solo lugar.
                  </h1>

                  <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-600">
                    Rodri Cloud reúne los proyectos web desarrollados por Rodri. Explora las
                    experiencias disponibles, revisa sus detalles o entra directamente a cada
                    aplicación con un clic.
                  </p>
                </div>

                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => scrollToSection('proyectos')}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-all duration-150 hover:bg-blue-700 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                  >
                    <span>Explorar proyectos</span>
                    <ArrowDown className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {PROJECTS.map((project) =>
                    project.internalRoute ? (
                      <button
                        key={project.id}
                        type="button"
                        onClick={() => openInternalProject(project)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-4 py-3 text-sm font-semibold text-zinc-900 transition-all duration-150 hover:border-zinc-300 hover:bg-zinc-50 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        <span>{project.buttonLabel}</span>
                        <ArrowUpRight className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                      </button>
                    ) : (
                      <a
                        key={project.id}
                        href={project.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-4 py-3 text-sm font-semibold text-zinc-900 transition-all duration-150 hover:border-zinc-300 hover:bg-zinc-50 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        <span>{project.buttonLabel}</span>
                        <ArrowUpRight className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                      </a>
                    )
                  )}
                </div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="lg:col-span-6"
              >
                <HeroShowcase
                  activeId={activeHeroProject}
                  onSelect={setActiveHeroProject}
                  onOpenInternal={openInternalProject}
                />
              </motion.div>
            </div>

            {/* Full-width summary metrics strip below the hero split */}
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="mt-10 grid grid-cols-1 divide-y divide-zinc-200 rounded-2xl border border-zinc-200 bg-white sm:grid-cols-3 sm:divide-x sm:divide-y-0"
            >
              <div className="px-6 py-5">
                <div className="font-mono text-2xl font-semibold text-zinc-950 tabular-nums">
                  04
                </div>
                <div className="mt-1 text-xs text-zinc-500">
                  Páginas web publicadas actualmente
                </div>
              </div>
              <div className="px-6 py-5">
                <div className="font-mono text-2xl font-semibold text-zinc-950 tabular-nums">
                  04
                </div>
                <div className="mt-1 text-xs text-zinc-500">
                  Categorías · Finanzas, Videojuegos, Tecnología y Seguridad
                </div>
              </div>
              <div className="px-6 py-5">
                <div className="font-mono text-2xl font-semibold text-zinc-950 tabular-nums">
                  100%
                </div>
                <div className="mt-1 text-xs text-zinc-500">
                  Acceso directo a cada proyecto web
                </div>
              </div>
            </motion.div>
          </section>

          {/* Animated Editorial Marquee Divider */}
          <div
            aria-hidden="true"
            className="overflow-hidden border-y border-zinc-200 bg-white py-3.5"
          >
            <div className="animate-marquee">
              {[...Array(2)].map((_, repeatIdx) => (
                <div key={repeatIdx} className="flex items-center gap-8 pr-8">
                  {MARQUEE_ITEMS.map((item, idx) => (
                    <span
                      key={`${repeatIdx}-${idx}`}
                      className="flex items-center gap-8 text-xs font-medium text-zinc-500 whitespace-nowrap"
                    >
                      <span>{item}</span>
                      <span className="text-zinc-300">·</span>
                    </span>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* Projects Showcase Directory */}
          <section id="proyectos" className="mx-auto max-w-6xl px-6 py-14 lg:py-20">
            <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-medium text-zinc-500">
                  Directorio actual
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-zinc-950 [text-wrap:balance]">
                  Páginas web creadas por Rodri
                </h2>
              </div>

              {/* Segmented Filter Tabs with layoutId sliding indicator */}
              <div
                role="tablist"
                aria-label="Filtrar proyectos por categoría"
                className="inline-flex items-center gap-1 self-start rounded-lg bg-zinc-100 p-1 sm:self-auto"
              >
                {FILTER_OPTIONS.map((option) => {
                  const isActive = filter === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setFilter(option.id)}
                      className={`relative rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                        isActive ? 'text-zinc-950' : 'text-zinc-600 hover:text-zinc-950'
                      }`}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="directory-filter-pill"
                          transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          className="absolute inset-0 rounded-md bg-white shadow-xs"
                        />
                      )}
                      <span className="relative z-10">{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <motion.div
              layout
              className="mt-10 grid grid-cols-1 gap-7 md:grid-cols-2"
            >
              <AnimatePresence mode="popLayout">
                {visibleProjects.map((project, index) => (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    index={index}
                    onInspect={setSelectedProject}
                    onOpenInternal={openInternalProject}
                  />
                ))}
              </AnimatePresence>
            </motion.div>
          </section>

          {/* Editorial Overview Section */}
          <section
            id="archivo"
            className="border-t border-zinc-200 bg-white py-14 lg:py-20"
          >
            <div className="mx-auto max-w-6xl px-6">
              <div className="max-w-2xl">
                <p className="text-xs font-medium text-zinc-500">
                  Sobre la plataforma
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-zinc-950 [text-wrap:balance]">
                  Un índice claro para cada nueva creación web
                </h2>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-8 border-t border-zinc-200 pt-10 md:grid-cols-3">
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.3 }}
                  transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
                >
                  <h3 className="font-display text-lg font-semibold text-zinc-950">
                    01. Acceso inmediato
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-600">
                    Cada proyecto tiene su botón directo para abrir la web sin pasos intermedios.
                  </p>
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.3 }}
                  transition={{ duration: 0.32, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                >
                  <h3 className="font-display text-lg font-semibold text-zinc-950">
                    02. Identidad propia
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-600">
                    Desde banca familiar con CostaBank y entretenimiento arcade con El rey Del
                    Perro hasta plataformas web como Rodri-Hydrogen.
                  </p>
                </motion.div>

                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.3 }}
                  transition={{ duration: 0.32, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
                >
                  <h3 className="font-display text-lg font-semibold text-zinc-950">
                    03. Colección viva
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-600">
                    Rodri Cloud seguirá creciendo conforme se publiquen nuevas páginas y experimentos
                    web.
                  </p>
                </motion.div>
              </div>
            </div>
          </section>
        </main>

        {/* Quiet Footer */}
        <footer id="contacto" className="border-t border-zinc-200 bg-[#FAFAFA]">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-6 py-8 sm:flex-row sm:items-center">
            <div>
              <span className="font-display text-base font-bold tracking-tight text-zinc-950">
                Rodri Cloud
              </span>
              <p className="mt-1 text-xs text-zinc-500">
                © 2026 Rodri Cloud · Páginas web creadas por Rodri
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-xs font-medium text-zinc-600">
              {PROJECTS.map((project) =>
                project.internalRoute ? (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => openInternalProject(project)}
                    className="inline-flex items-center gap-1 transition-colors hover:text-zinc-950 whitespace-nowrap"
                  >
                    <span>{project.buttonLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : (
                  <a
                    key={project.id}
                    href={project.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 transition-colors hover:text-zinc-950 whitespace-nowrap"
                  >
                    <span>{project.buttonLabel}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )
              )}
            </div>
          </div>
        </footer>

        <ProjectModal
          project={selectedProject}
          onClose={() => setSelectedProject(null)}
          onOpenInternal={openInternalProject}
        />
      </div>
    </MotionConfig>
  );
}
