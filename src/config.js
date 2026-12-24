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

/** Días de capturas que se conservan en docs/data/snapshots/. */
export const HISTORY_DAYS = 30;

/** Días que cubre docs/data/radar.json, el resumen que lee la web. */
export const RADAR_DAYS = 10;

export const OUTLETS = [
  {
    id: 'elpais',
    name: 'El País',
    short: 'País',
    url: 'https://elpais.com/',
    // Enlace oficial de edición España para evitar redirección a edición EE. UU. desde runners de GitHub Actions
    captureUrl: 'https://elpais.com/s/setEspana.html',
    domain: 'elpais.com',
  },
  {
    id: 'eldiario',
    name: 'elDiario.es',
    short: 'elDiario',
    url: 'https://www.eldiario.es/',
    domain: 'eldiario.es',
  },
  {
    id: 'elconfidencial',
    name: 'El Confidencial',
    short: 'Confid.',
    url: 'https://www.elconfidencial.com/',
    domain: 'elconfidencial.com',
  },
  {
    id: 'vozpopuli',
    name: 'Vozpópuli',
    short: 'Vozp.',
    url: 'https://www.vozpopuli.com/',
    domain: 'vozpopuli.com',
  },
  {
    id: 'larazon',
    name: 'La Razón',
    short: 'Razón',
    url: 'https://www.larazon.es/',
    domain: 'larazon.es',
  },
  {
    id: 'abc',
    name: 'ABC',
    short: 'ABC',
    url: 'https://www.abc.es/',
    domain: 'abc.es',
  },
];

export const EMBEDDING_MODEL = 'Xenova/paraphrase-multilingual-mpnet-base-v2';

/** Similitud coseno que en este modelo equivale a "sin relación". */
export const SEMANTIC_BASELINE = 0.2;
/** Peso del significado frente a las palabras y nombres compartidos. */
export const SEMANTIC_WEIGHT = 0.5;
/** Umbrales ajustados con dos capturas etiquetadas a mano: unir titulares… */
export const CLUSTER_THRESHOLD = 0.26;
/** …y después unir grupos del mismo asunto ("García Ortiz" y "ex fiscal general"). */
export const MERGE_THRESHOLD = 0.45;
