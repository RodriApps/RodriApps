import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Atom, Crown, Landmark, ShieldAlert } from 'lucide-react';
import { PROJECTS, type WebProject } from '../data/projects';

interface ProjectArtworkProps {
  projectId: WebProject['id'];
  hovered?: boolean;
}

export function ProjectArtwork({ projectId, hovered = false }: ProjectArtworkProps) {
  if (projectId === 'costabank') {
    return (
      <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-slate-900 via-slate-900 to-blue-950 p-6 select-none">
        {/* Subtle geometric blueprint grid */}
        <svg
          aria-hidden="true"
          className="absolute inset-0 h-full w-full opacity-20"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="costa-grid" width="28" height="28" patternUnits="userSpaceOnUse">
              <path d="M 28 0 L 0 0 0 28" fill="none" stroke="#93C5FD" strokeWidth="0.6" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#costa-grid)" />
        </svg>

        {/* Animated vector bank card & growth curves */}
        <div className="relative z-10 flex h-full flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-blue-200/80 font-mono">
            <span>COSTABANK · FAMILIA</span>
            <span className="tabular-nums">01 / FINANZAS</span>
          </div>

          <motion.div
            animate={{ y: hovered ? -4 : 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="mx-auto my-2 w-full max-w-[300px] rounded-xl border border-white/15 bg-white/10 p-4 backdrop-blur-sm"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-white">
                <Landmark className="h-4 w-4 text-blue-300" aria-hidden="true" />
                <span className="font-display text-sm font-semibold tracking-tight">
                  CostaBank
                </span>
              </div>
              <svg width="32" height="20" viewBox="0 0 32 20" aria-hidden="true">
                <circle cx="11" cy="10" r="8" fill="#60A5FA" fillOpacity="0.85" />
                <circle cx="21" cy="10" r="8" fill="#34D399" fillOpacity="0.75" />
              </svg>
            </div>

            <div className="mt-5">
              <div className="text-[11px] text-blue-200/75">Fondo Familiar</div>
              <div className="mt-0.5 font-mono text-lg font-medium text-white tabular-nums">
                $ 12.480,00
              </div>
            </div>

            {/* Animated SVG savings curve */}
            <svg
              viewBox="0 0 240 48"
              className="mt-3 h-10 w-full overflow-visible"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="costa-area" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.4" />
                  <stop offset="100%" stopColor="#60A5FA" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path
                d="M 0 38 C 40 36, 55 24, 95 26 C 135 28, 160 12, 240 6 L 240 48 L 0 48 Z"
                fill="url(#costa-area)"
              />
              <motion.path
                d="M 0 38 C 40 36, 55 24, 95 26 C 135 28, 160 12, 240 6"
                fill="none"
                stroke="#93C5FD"
                strokeWidth="2"
                strokeLinecap="round"
                initial={{ pathLength: 0.7 }}
                animate={{ pathLength: hovered ? 1 : 0.85 }}
                transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
              />
              <motion.circle
                cx="240"
                cy="6"
                r="3.5"
                fill="#34D399"
                animate={{ scale: hovered ? 1.3 : 1 }}
                transition={{ duration: 0.2 }}
              />
            </svg>
          </motion.div>

          <div className="flex items-center justify-between text-[11px] font-mono text-blue-200/70">
            <span>CUENTA COMPARTIDA</span>
            <span>id871087268.ai.studio</span>
          </div>
        </div>
      </div>
    );
  }

  if (projectId === 'rodri-hydrogen') {
    return (
      <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-zinc-950 via-slate-900 to-teal-950 p-6 select-none">
        {/* Subtle radial technical grid */}
        <svg
          aria-hidden="true"
          className="absolute inset-0 h-full w-full opacity-20"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="hydrogen-grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#2DD4BF" strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#hydrogen-grid)" />
        </svg>

        <div className="relative z-10 flex h-full flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-teal-200/80 font-mono">
            <span>RODRI-HYDROGEN · H2</span>
            <span className="tabular-nums">03 / TECNOLOGÍA</span>
          </div>

          {/* Custom geometric vector illustration: Hydrogen Atom Orbital */}
          <motion.div
            animate={{ y: hovered ? -4 : 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="mx-auto my-2 flex flex-col items-center"
          >
            <svg
              viewBox="0 0 200 130"
              className="h-32 w-48 overflow-visible"
              aria-hidden="true"
            >
              {/* Outer electron orbit */}
              <motion.circle
                cx="100"
                cy="65"
                r="48"
                fill="none"
                stroke="#2DD4BF"
                strokeOpacity="0.35"
                strokeWidth="1.25"
                strokeDasharray="4 4"
                animate={{ rotate: hovered ? 45 : 0 }}
                transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
                style={{ transformOrigin: '100px 65px' }}
              />

              {/* Elliptical orbital rings */}
              <motion.ellipse
                cx="100"
                cy="65"
                rx="54"
                ry="20"
                fill="none"
                stroke="#5EEAD4"
                strokeOpacity="0.55"
                strokeWidth="1.5"
                transform="rotate(-24 100 65)"
              />
              <motion.ellipse
                cx="100"
                cy="65"
                rx="54"
                ry="20"
                fill="none"
                stroke="#99F6E4"
                strokeOpacity="0.4"
                strokeWidth="1.5"
                transform="rotate(24 100 65)"
              />

              {/* Orbiting electron */}
              <motion.g
                animate={{ rotate: hovered ? 360 : 120 }}
                transition={{ duration: 3.5, repeat: Infinity, ease: 'linear' }}
                style={{ transformOrigin: '100px 65px' }}
              >
                <circle cx="148" cy="65" r="4.5" fill="#5EEAD4" />
                <circle cx="148" cy="65" r="8" fill="#5EEAD4" fillOpacity="0.2" />
              </motion.g>

              {/* Central Hydrogen Nucleus */}
              <motion.circle
                cx="100"
                cy="65"
                r="17"
                fill="#0F766E"
                stroke="#5EEAD4"
                strokeWidth="1.75"
                animate={{ scale: hovered ? 1.08 : 1 }}
                transition={{ duration: 0.25 }}
                style={{ transformOrigin: '100px 65px' }}
              />
              <text
                x="100"
                y="70"
                textAnchor="middle"
                fill="#F0FDFA"
                fontSize="14"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                H
              </text>
            </svg>
          </motion.div>

          <div className="flex items-center justify-between text-[11px] font-mono text-teal-200/70">
            <span className="flex items-center gap-1.5">
              <Atom className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
              NÚCLEO WEB
            </span>
            <span>rodrihydrogen.ai.studio</span>
          </div>
        </div>
      </div>
    );
  }

  if (projectId === 'rodri-alarmas-2-pro') {
    return (
      <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-slate-950 via-zinc-950 to-red-950 p-6 select-none">
        {/* Subtle tactical grid */}
        <svg
          aria-hidden="true"
          className="absolute inset-0 h-full w-full opacity-20"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <pattern id="alarm-grid" width="26" height="26" patternUnits="userSpaceOnUse">
              <path d="M 26 0 L 0 0 0 26" fill="none" stroke="#F87171" strokeWidth="0.5" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#alarm-grid)" />
        </svg>

        <div className="relative z-10 flex h-full flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-red-200/80 font-mono">
            <span>RODRI-ALARMAS 2 PRO</span>
            <span className="tabular-nums">04 / SEGURIDAD</span>
          </div>

          {/* Custom geometric vector illustration: Security Beacon & Radar Waves */}
          <motion.div
            animate={{ y: hovered ? -4 : 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            className="mx-auto my-2 flex flex-col items-center"
          >
            <svg
              viewBox="0 0 220 130"
              className="h-32 w-52 overflow-visible"
              aria-hidden="true"
            >
              {/* Concentric acoustic wave rings */}
              <motion.circle
                cx="110"
                cy="66"
                r="46"
                fill="none"
                stroke="#EF4444"
                strokeOpacity="0.28"
                strokeWidth="1.5"
                animate={{ scale: hovered ? [1, 1.08, 1] : 1 }}
                transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                style={{ transformOrigin: '110px 66px' }}
              />
              <motion.circle
                cx="110"
                cy="66"
                r="32"
                fill="none"
                stroke="#F59E0B"
                strokeOpacity="0.45"
                strokeWidth="1.5"
                animate={{ scale: hovered ? [1, 1.06, 1] : 1 }}
                transition={{ duration: 1.1, repeat: Infinity, ease: 'easeInOut' }}
                style={{ transformOrigin: '110px 66px' }}
              />

              {/* Central Shield + Beacon Dome */}
              <path
                d="M 110 34 L 136 45 V 68 C 136 84 124 96 110 101 C 96 96 84 84 84 68 V 45 L 110 34 Z"
                fill="#18181B"
                stroke="#F87171"
                strokeWidth="2"
              />
              {/* Siren light dome */}
              <path
                d="M 99 69 C 99 59 103 54 110 54 C 117 54 121 59 121 69 Z"
                fill="#EF4444"
              />
              <rect x="96" y="69" width="28" height="6" rx="2" fill="#FCA5A5" />

              {/* Dual sensor indicators (Fire / Assault) */}
              <circle cx="52" cy="66" r="10" fill="#7F1D1D" stroke="#F87171" strokeWidth="1.5" />
              <path d="M 52 60 C 55 64 56 68 52 71 C 48 68 49 64 52 60 Z" fill="#FCA5A5" />

              <circle cx="168" cy="66" r="10" fill="#78350F" stroke="#FBBF24" strokeWidth="1.5" />
              <path d="M 168 60 L 173 69 H 163 Z" fill="#FDE68A" />
            </svg>
          </motion.div>

          <div className="flex items-center justify-between text-[11px] font-mono text-red-200/75">
            <span className="flex items-center gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
              FUEGO · ASALTO · IA
            </span>
            <span>rodri-cloud / alarmas</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-gradient-to-br from-amber-950 via-stone-900 to-zinc-950 p-6 select-none">
      {/* Subtle diagonal vector pattern */}
      <svg
        aria-hidden="true"
        className="absolute inset-0 h-full w-full opacity-15"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id="perro-grid" width="24" height="24" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1" fill="#FBBF24" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#perro-grid)" />
      </svg>

      <div className="relative z-10 flex h-full flex-col justify-between">
        <div className="flex items-center justify-between text-xs text-amber-200/80 font-mono">
          <span>EL REY DEL PERRO · ARCADE</span>
          <span className="tabular-nums">02 / JUEGO</span>
        </div>

        {/* Custom geometric vector illustration: Royal Crown & Stylized Dog Crest */}
        <motion.div
          animate={{ y: hovered ? -5 : 0, rotate: hovered ? -1 : 0 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
          className="mx-auto my-2 flex flex-col items-center"
        >
          <svg
            viewBox="0 0 220 130"
            className="h-32 w-56 overflow-visible"
            aria-hidden="true"
          >
            {/* Floating crown */}
            <motion.g
              animate={{ y: hovered ? -4 : 0 }}
              transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            >
              <path
                d="M 80 34 L 88 14 L 110 26 L 132 14 L 140 34 Z"
                fill="#F59E0B"
                stroke="#FDE68A"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
              <circle cx="88" cy="12" r="2.5" fill="#FEF3C7" />
              <circle cx="110" cy="10" r="3" fill="#FEF3C7" />
              <circle cx="132" cy="12" r="2.5" fill="#FEF3C7" />
            </motion.g>

            {/* Geometric stylized royal dog silhouette */}
            <g transform="translate(0, 6)">
              {/* Ears */}
              <path d="M 76 46 L 62 72 L 82 68 Z" fill="#D97706" />
              <path d="M 144 46 L 158 72 L 138 68 Z" fill="#D97706" />
              {/* Head */}
              <rect
                x="78"
                y="40"
                width="64"
                height="54"
                rx="18"
                fill="#FDE68A"
              />
              {/* Snout */}
              <rect
                x="92"
                y="64"
                width="36"
                height="24"
                rx="11"
                fill="#FFFBEB"
              />
              {/* Eyes */}
              <circle cx="96" cy="57" r="4" fill="#1C1917" />
              <circle cx="124" cy="57" r="4" fill="#1C1917" />
              <circle cx="97.5" cy="55.5" r="1.2" fill="#FFFFFF" />
              <circle cx="125.5" cy="55.5" r="1.2" fill="#FFFFFF" />
              {/* Nose */}
              <ellipse cx="110" cy="71" rx="6" ry="4" fill="#1C1917" />
              {/* Smile */}
              <path
                d="M 103 79 Q 110 85 117 79"
                fill="none"
                stroke="#1C1917"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </g>

            {/* Decorative geometric stars */}
            <motion.path
              d="M 38 42 L 41 48 L 47 51 L 41 54 L 38 60 L 35 54 L 29 51 L 35 48 Z"
              fill="#FBBF24"
              animate={{ scale: hovered ? 1.25 : 0.95, opacity: hovered ? 1 : 0.65 }}
              transition={{ duration: 0.25 }}
              style={{ transformOrigin: '38px 51px' }}
            />
            <motion.path
              d="M 182 36 L 184 41 L 189 43 L 184 45 L 182 50 L 180 45 L 175 43 L 180 41 Z"
              fill="#FDE68A"
              animate={{ scale: hovered ? 1.3 : 0.9, opacity: hovered ? 1 : 0.6 }}
              transition={{ duration: 0.3 }}
              style={{ transformOrigin: '182px 43px' }}
            />
          </svg>
        </motion.div>

        <div className="flex items-center justify-between text-[11px] font-mono text-amber-200/70">
          <span className="flex items-center gap-1.5">
            <Crown className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
            MODO HISTORIA
          </span>
          <span>el-rey-del-perro.ai.studio</span>
        </div>
      </div>
    </div>
  );
}

interface HeroShowcaseProps {
  activeId: WebProject['id'];
  onSelect: (id: WebProject['id']) => void;
  onOpenInternal: (project: WebProject) => void;
}

export function HeroShowcase({ activeId, onSelect, onOpenInternal }: HeroShowcaseProps) {
  const activeProject = PROJECTS.find((p) => p.id === activeId) ?? PROJECTS[0];

  return (
    <div className="flex h-full flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      {/* Interactive switcher bar inside the hero visual */}
      <div className="flex items-center justify-between gap-4 border-b border-zinc-100 pb-4">
        <div className="flex items-center gap-1 overflow-x-auto rounded-lg bg-zinc-100 p-1">
          {PROJECTS.map((proj) => {
            const isActive = proj.id === activeId;
            return (
              <button
                key={proj.id}
                type="button"
                onClick={() => onSelect(proj.id)}
                className={`relative rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                  isActive ? 'text-zinc-950' : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="hero-preview-tab"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 rounded-md bg-white shadow-xs"
                  />
                )}
                <span className="relative z-10">{proj.title}</span>
              </button>
            );
          })}
        </div>

        <span className="hidden sm:inline font-mono text-xs text-zinc-500 truncate">
          {activeProject.domain}
        </span>
      </div>

      {/* Animated cross-fade vector showcase */}
      <div className="relative my-4 flex-1 min-h-[250px] overflow-hidden rounded-xl border border-zinc-200">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeProject.id}
            initial={{ opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.985 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="h-full w-full"
          >
            <ProjectArtwork projectId={activeProject.id} hovered />
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Direct action bar for the active previewed project */}
      <div className="flex items-center justify-between gap-4 pt-1">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-zinc-950 truncate">
            {activeProject.title}
          </p>
          <p className="text-xs text-zinc-500 truncate">
            {activeProject.subtitle} · {activeProject.categoryLabel}
          </p>
        </div>

        {activeProject.internalRoute ? (
          <button
            type="button"
            onClick={() => onOpenInternal(activeProject)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-all duration-150 hover:bg-blue-700 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            <span>{activeProject.buttonLabel}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <a
            href={activeProject.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-all duration-150 hover:bg-blue-700 active:scale-[0.98] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
          >
            <span>{activeProject.buttonLabel}</span>
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
    </div>
  );
}
