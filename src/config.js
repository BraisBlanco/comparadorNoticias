export const VIEWPORT = {
  width: 1440,
  height: 900,
};

/**
 * Profundidad máxima vertical (en px desde arriba) que consideramos "portada".
 * Con viewport 1440x900, ~5400px equivale a unos 6 pantallazos de portada,
 * evitando módulos del footer, secciones secundarias y widgets de promociones.
 */
export const MAX_PORTADA_Y = 5400;

/** Número máximo de titulares relevantes a conservar por periódico en cada snapshot. */
export const MAX_ITEMS_PER_OUTLET = 35;

/** Máximo de snapshots históricos conservados en docs/data/snapshots/ (~4 días a 48/día). */
export const MAX_HISTORY_SNAPSHOTS = 192;

export const OUTLETS = [
  {
    id: 'elpais',
    name: 'El País',
    url: 'https://elpais.com/',
    // Enlace oficial de edición España para evitar redirección a edición EE. UU. desde runners de GitHub Actions
    captureUrl: 'https://elpais.com/s/setEspana.html',
    domain: 'elpais.com',
    color: '#1b6ca8',
  },
  {
    id: 'eldiario',
    name: 'elDiario.es',
    url: 'https://www.eldiario.es/',
    domain: 'eldiario.es',
    color: '#1c5d99',
  },
  {
    id: 'elconfidencial',
    name: 'El Confidencial',
    url: 'https://www.elconfidencial.com/',
    domain: 'elconfidencial.com',
    color: '#0f2c59',
  },
  {
    id: 'vozpopuli',
    name: 'Vozpópuli',
    url: 'https://www.vozpopuli.com/',
    domain: 'vozpopuli.com',
    color: '#c0392b',
  },
  {
    id: 'larazon',
    name: 'La Razón',
    url: 'https://www.larazon.es/',
    domain: 'larazon.es',
    color: '#2c7a7b',
  },
  {
    id: 'abc',
    name: 'ABC',
    url: 'https://www.abc.es/',
    domain: 'abc.es',
    color: '#111827',
  },
];

export const EMBEDDING_MODEL = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';

/** Umbral de similitud coseno para agrupar dos titulares en la misma noticia. */
export const CLUSTER_SIMILARITY_THRESHOLD = 0.66;
