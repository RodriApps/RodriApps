import { useState } from 'react';
import { motion } from 'motion/react';
import { ArrowUpRight, Eye } from 'lucide-react';
import type { WebProject } from '../data/projects';
import { ProjectArtwork } from './ProjectArtwork';

interface ProjectCardProps {
  project: WebProject;
  index: number;
  onInspect: (project: WebProject) => void;
  onOpenInternal: (project: WebProject) => void;
}

export function ProjectCard({ project, index, onInspect, onOpenInternal }: ProjectCardProps) {
  const [hovered, setHovered] = useState(false);

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{
        duration: 0.32,
        delay: index * 0.08,
        ease: [0.16, 1, 0.3, 1],
      }}
      onHoverStart={() => setHovered(true)}
      onHoverEnd={() => setHovered(false)}
      className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-zinc-200 bg-white p-5 transition-colors duration-200 hover:border-zinc-300"
    >
      <div>
        {/* Pure SVG/CSS animated artwork container (zero AI images) */}
        <div
          onClick={() => onInspect(project)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onInspect(project);
            }
          }}
          aria-label={`Ver detalles de ${project.title}`}
          className="h-60 w-full cursor-pointer overflow-hidden rounded-xl border border-zinc-200 transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <ProjectArtwork projectId={project.id} hovered={hovered} />
        </div>

        {/* Unboxed metadata line */}
        <div className="mt-5 flex items-center gap-2 text-xs text-zinc-500">
          <span className="font-mono tabular-nums text-zinc-900">{project.index}</span>
          <span aria-hidden="true">·</span>
          <span>{project.subtitle}</span>
          <span aria-hidden="true">·</span>
          <span>{project.categoryLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{project.year}</span>
        </div>

        <h3 className="mt-2 font-display text-2xl font-bold tracking-tight text-zinc-950">
          {project.title}
        </h3>

        <p className="mt-2.5 text-sm leading-relaxed text-zinc-600">
          {project.summary}
        </p>
      </div>

      {/* Action Footer */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-5">
        {project.internalRoute ? (
          <button
            type="button"
            onClick={() => onOpenInternal(project)}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-all duration-150 hover:bg-blue-700 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            <span>{project.buttonLabel}</span>
            <ArrowUpRight
              className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
              aria-hidden="true"
            />
          </button>
        ) : (
          <a
            href={project.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-all duration-150 hover:bg-blue-700 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            <span>{project.buttonLabel}</span>
            <ArrowUpRight
              className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
              aria-hidden="true"
            />
          </a>
        )}

        <button
          type="button"
          onClick={() => onInspect(project)}
          className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Vista previa</span>
        </button>
      </div>
    </motion.article>
  );
}
