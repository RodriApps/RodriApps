export type ProjectCategory = 'todos' | 'finanzas' | 'videojuegos' | 'tecnologia' | 'seguridad';

export interface WebProject {
  id: 'costabank' | 'rey-del-perro' | 'rodri-hydrogen' | 'rodri-alarmas-2-pro';
  index: string;
  title: string;
  subtitle: string;
  buttonLabel: string;
  url: string;
  internalRoute?: string;
  domain: string;
  category: Exclude<ProjectCategory, 'todos'>;
  categoryLabel: string;
  year: string;
  summary: string;
  highlights: string[];
}

export const PROJECTS: WebProject[] = [
  {
    id: 'costabank',
    index: '01',
    title: 'CostaBank',
    subtitle: 'Banco Familiar',
    buttonLabel: 'CostaBank',
    url: 'https://id871087268.ai.studio',
    domain: 'id871087268.ai.studio',
    category: 'finanzas',
    categoryLabel: 'Finanzas',
    year: '2026',
    summary:
      'Plataforma de banca familiar pensada para organizar ahorros compartidos, cuentas del hogar y movimientos diarios con claridad visual.',
    highlights: [
      'Gestión de cuentas familiares',
      'Control visual de ingresos y metas',
      'Interfaz clara y accesible',
    ],
  },
  {
    id: 'rey-del-perro',
    index: '02',
    title: 'El rey Del Perro',
    subtitle: 'Videojuego',
    buttonLabel: 'El rey del Perro',
    url: 'https://el-rey-del-perro.ai.studio',
    domain: 'el-rey-del-perro.ai.studio',
    category: 'videojuegos',
    categoryLabel: 'Videojuego',
    year: '2026',
    summary:
      'Videojuego web de ritmo ágil y humor propio protagonizado por un monarca canino, listo para jugar directamente desde el navegador.',
    highlights: [
      'Partidas directas en navegador',
      'Controles rápidos y responsivos',
      'Estética arcade hecha a medida',
    ],
  },
  {
    id: 'rodri-hydrogen',
    index: '03',
    title: 'Rodri-Hydrogen',
    subtitle: 'Plataforma Web',
    buttonLabel: 'Rodri-Hydrogen',
    url: 'https://rodrihydrogen.ai.studio/',
    domain: 'rodrihydrogen.ai.studio',
    category: 'tecnologia',
    categoryLabel: 'Tecnología',
    year: '2026',
    summary:
      'Experiencia web interactiva centrada en velocidad, arquitectura limpia y exploración tecnológica dentro del ecosistema creado por Rodri.',
    highlights: [
      'Arquitectura ligera y rápida',
      'Diseño experimental en la nube',
      'Acceso directo desde navegador',
    ],
  },
  {
    id: 'rodri-alarmas-2-pro',
    index: '04',
    title: 'Rodri-Alarmas 2 Pro',
    subtitle: 'Seguridad y Emergencias',
    buttonLabel: 'Rodri-Alarmas 2 Pro',
    url: '#rodri-alarmas-2-pro',
    internalRoute: '#rodri-alarmas-2-pro',
    domain: 'rodri-cloud / alarmas',
    category: 'seguridad',
    categoryLabel: 'Seguridad',
    year: '2026',
    summary:
      'Alarma de seguridad inteligente que detecta fuego o asaltos mediante la cámara con IA del dispositivo y permite activación inmediata con un botón y sonidos diferenciados.',
    highlights: [
      'Detección de fuego y asaltos con cámara IA',
      'Activación instantánea con un solo botón',
      'Sirenas distintas para fuego y asalto',
    ],
  },
];
