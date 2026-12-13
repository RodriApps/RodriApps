import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, X } from 'lucide-react';
import type { WebProject } from '../data/projects';
import { ProjectArtwork } from './ProjectArtwork';

interface ProjectModalProps {
  project: WebProject | null;
  onClose: () => void;
  onOpenInternal: (project: WebProject) => void;
}

export function ProjectModal({ project, onClose, onOpenInternal }: ProjectModalProps) {
  useEffect(() => {
    if (!project) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [project, onClose]);

  return (
    <AnimatePresence>
      {project && (
        <motion.div
          key="project-modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-project-title"
        >
          <motion.div
            key="project-modal-card"
            initial={{ opacity: 0, y: 16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.97 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
              <div className="flex items-center gap-2 text-xs text-zinc-500">
                <span className="font-mono tabular-nums">{project.index}</span>
                <span aria-hidden="true">·</span>
                <span>{project.subtitle}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{project.domain}</span>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar vista previa"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-6">
              <div className="h-64 w-full overflow-hidden rounded-xl border border-zinc-200">
                <ProjectArtwork projectId={project.id} hovered />
              </div>

              <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3
                    id="modal-project-title"
                    className="font-display text-2xl font-bold tracking-tight text-zinc-950"
                  >
                    {project.title}
                  </h3>
                  <p className="mt-1 text-sm text-zinc-500">
                    {project.subtitle} · Publicado en {project.year}
                  </p>
                </div>

                {project.internalRoute ? (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenInternal(project);
                    }}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-all duration-150 hover:bg-blue-700 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                  >
                    <span>{project.buttonLabel}</span>
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : (
                  <a
                    href={project.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-all duration-150 hover:bg-blue-700 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
                  >
                    <span>{project.buttonLabel}</span>
                    <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                  </a>
                )}
              </div>

              <p className="mt-4 text-sm leading-relaxed text-zinc-600">
                {project.summary}
              </p>

              <div className="mt-5 grid grid-cols-1 gap-3 border-t border-zinc-100 pt-5 sm:grid-cols-3">
                {project.highlights.map((item, idx) => (
                  <div key={item} className="text-xs text-zinc-700">
                    <span className="block font-mono text-[11px] text-zinc-400 tabular-nums">
                      0{idx + 1}.
                    </span>
                    <span className="mt-1 block font-medium">{item}</span>
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
