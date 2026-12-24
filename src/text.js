/**
 * Utilidades de texto: limpieza de titulares, sección/género a partir de la URL
 * y extracción de nombres propios. Todo son reglas simples, sin modelos.
 */

export const norm = (s) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Vozpópuli antepone una palabra-etiqueta: "Calendario. Las Navidades de…". */
const KICKER = /^([\p{Lu}][\p{L}' -]{1,28})\. (?=[\p{Lu}"'“‘«¿¡\d])/u;

export function splitKicker(outletId, title) {
  if (outletId !== 'vozpopuli') return { kicker: '', title };
  const m = title.match(KICKER);
  return m ? { kicker: m[1], title: title.slice(m[0].length) } : { kicker: '', title };
}

const segments = (url) => {
  try {
    return new URL(url).pathname.split('/').filter(Boolean).map((s) => norm(s));
  } catch {
    return [];
  }
};

/** Páginas de autor, rejillas, etc. que se cuelan como si fueran titulares. */
export function isNotAHeadline(item) {
  const [first] = segments(item.url);
  return ['redaccion', 'autor', 'autores', 'firmas'].includes(first);
}

const OPINION = new Set([
  'opinion', 'editoriales', 'editorial', 'blog', 'blogs', 'tribuna', 'columnas', 'vinetas',
]);
const REGIONS = new Set([
  'cataluna', 'catalunya', 'madrid', 'andalucia', 'galicia', 'comunidad-valenciana',
  'comunitat-valenciana', 'pais-vasco', 'euskadi', 'castilla-y-leon', 'castilla-la-mancha',
  'aragon', 'extremadura', 'murcia', 'navarra', 'asturias', 'cantabria', 'baleares',
  'illes-balears', 'canarias', 'canariasahora', 'la-rioja', 'ceuta', 'melilla', 'sevilla',
  'toledo', 'cordoba-hoy', 'valencia', 'barcelona',
]);

export function isOpinion(outletId, url) {
  const [a, b] = segments(url);
  if (OPINION.has(a) || OPINION.has(b)) return true;
  // El Confidencial: las noticias llevan fecha (/espana/2026-12-24/…) y las
  // columnas el nombre de la firma (/espana/matacan/…).
  return (
    outletId === 'elconfidencial' &&
    a === 'espana' &&
    Boolean(b) &&
    !/^\d{4}-/.test(b) &&
    !REGIONS.has(b)
  );
}

export const SECTIONS = [
  { id: 'espana', name: 'España y política' },
  { id: 'opinion', name: 'Opinión' },
  { id: 'internacional', name: 'Internacional' },
  { id: 'economia', name: 'Economía' },
  { id: 'sociedad', name: 'Sociedad y ciencia' },
  { id: 'cultura', name: 'Cultura, tele y gente' },
  { id: 'deportes', name: 'Deportes' },
  { id: 'loteria', name: 'Lotería' },
  { id: 'otros', name: 'Otros' },
];

const SECTION_WORDS = {
  espana: ['espana', 'politica', 'tribunales', 'defensa', 'elecciones', 'casas-reales', 'casa-real', ...REGIONS],
  internacional: ['internacional', 'mundo', 'us', 'america', 'mexico', 'argentina', 'chile', 'america-colombia', 'america-futura', 'colombia', 'europa'],
  economia: ['economia', 'empresas', 'mercados', 'inmobiliario', 'vivienda', 'juridico', 'legal', 'empleo', 'negocios', 'finanzas', 'cincodias'],
  sociedad: ['sociedad', 'salud', 'salud-y-bienestar', 'sanitatem', 'educacion', 'ciencia', 'tecnologia', 'tecnologia-consumo', 'clima-y-medio-ambiente', 'medioambiente', 'sucesos', 'actualidad', 'planeta-futuro', 'desalambre', 'consumoclaro', 'era', 'el-tiempo', 'animales-mascotas', 'motor', 'familia', 'religion'],
  cultura: ['cultura', 'babelia', 'television', 'vertele', 'play', 'icon', 'smoda', 'gente', 'eps', 'ideas', 'altavoz', 'el-grito', 'estilo', 'lifestyle', 'dolcevita', 'gastronomia', 'gastropoli', 'viajes', 'historia', 'comunicacion', 'medios', 'xlsemanal', 'expres'],
  deportes: ['deportes', 'futbol', 'baloncesto'],
  loteria: ['loteria', 'loterias', 'loteria-de-navidad', 'sorteos-y-loterias'],
};
const SECTION_BY_WORD = new Map(
  Object.entries(SECTION_WORDS).flatMap(([id, words]) => words.map((w) => [w, id]))
);

export function sectionOf(outletId, url) {
  if (isOpinion(outletId, url)) return 'opinion';
  return SECTION_BY_WORD.get(segments(url)[0]) || 'otros';
}

const STOP = new Set(
  norm(
    `para como pero este esta esto estos estas entre sobre desde hasta cuando donde quien porque
     tras ante bajo contra según durante mediante sino aunque mientras más muy todo toda todos todas
     otro otra otros otras cada unos unas ellos ellas nosotros tiene tienen hace hacer será sido están
     había puede pueden debe deben dice años año día días gobierno españa nuevo nueva nuevos nuevas
     primera primer primero gran sin con que los las del una por sus son han fue ser hay así solo dos
     tres qué cómo quién cuál español española españoles españolas también esos esas nos les ese esa
     era eran está estaba van vez ver sea hoy ayer mañana siguen sigue cuatro cinco seis diez mil
     millones euros lunes martes miércoles jueves viernes sábado domingo directo última hora
     pide piden cree podría hemos fueron menos mejor peor
     muere sacude caído tras piden avisa acusa defiende critica anuncia
     hacia luego aún algo nada nadie ella él usted ustedes suyo muchos poco pocos parte medio`
  ).split(/\s+/)
);
export const isStopword = (w) => w.length < 3 || STOP.has(norm(w));

const isAllCaps = (t) => /\p{Lu}/u.test(t) && t === t.toUpperCase();

/** Raíces con peso: los nombres propios cuentan algo más. */
export function tokenWeights(text) {
  const out = new Map();
  const caps = isAllCaps(text);
  (text.match(/[\p{L}\d]+/gu) || []).forEach((word, i) => {
    if (isStopword(word)) return;
    const n = norm(word);
    const proper = i > 0 && !caps && /^\p{Lu}/u.test(word);
    const stem = n.length > 6 && !proper ? n.slice(0, 6) : n.replace(/s$/, '');
    out.set(stem, Math.max(out.get(stem) || 0, proper ? 1.4 : 1));
  });
  return out;
}

/* ---------- Nombres propios ---------- */

const NAME_RUN =
  /\p{Lu}[\p{L}\d'’-]*(?:(?: (?:de la|de los|de las|del|de|y(?= León)) | )\p{Lu}[\p{L}\d'’-]*)*/gu;
const BREAKS_AFTER = new Set([
  'gobierno', 'ministerio', 'consejo', 'congreso', 'senado', 'rey', 'reina', 'ley', 'justicia',
  'ejecutivo', 'audiencia', 'juez', 'presidente', 'mesa', 'fiscalia', 'comunidad', 'guerra',
]);
const NOT_A_NAME = new Set(
  norm(
    `navidad nochebuena gobierno estado ejecutivo justicia ley gordo españa la el los las un una
     lunes martes miércoles jueves viernes sábado domingo año dios mesa consejo
     ministros corte interior bajo`
  ).split(/\s+/)
);
const ALIASES = new Map(
  Object.entries({
    'partido popular': 'PP', 'partido socialista': 'PSOE', 'ee uu': 'EE UU', eeuu: 'EE UU',
    'ee.uu': 'EE UU', 'estados unidos': 'EE UU', 'tribunal supremo': 'Supremo', ts: 'Supremo',
    'isabel diaz ayuso': 'Ayuso', 'diaz ayuso': 'Ayuso', 'pedro sanchez': 'Sánchez',
    'nunez feijoo': 'Feijóo', 'alberto nunez feijoo': 'Feijóo', 'santiago abascal': 'Abascal',
    'la moncloa': 'Moncloa', cayetana: 'Álvarez de Toledo', 'g-20': 'G20', 'congreso de los diputados': 'Congreso',
    'donald trump': 'Trump', 'la eurocamara': 'Eurocámara', 'union europea': 'UE',
    'tribunal constitucional': 'Constitucional', 'exfiscal garcia ortiz': 'García Ortiz',
  })
);

/**
 * Extrae nombres propios de una colección de titulares y unifica variantes
 * ("Alberto Núñez Feijóo" → "Feijóo"). Devuelve un array de arrays.
 */
export function extractNames(titles) {
  // ¿Una palabra es nombre propio? Se decide por cómo aparece a mitad de frase.
  const mid = new Map();
  const low = new Map();
  const bump = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  const startsSentence = (t, i) => i === 0 || /(?:[.:?!…|] ?|["'“‘«¿¡(])$/u.test(t.slice(0, i));
  for (const t of titles) {
    if (isAllCaps(t)) continue;
    for (const m of t.matchAll(/[\p{L}\d'’-]+/gu)) {
      if (!/^\p{Lu}/u.test(m[0])) bump(low, norm(m[0]));
      else if (!startsSentence(t, m.index)) bump(mid, norm(m[0]));
    }
  }
  // "Frente Amplio" al empezar la frase vale si también aparece así a mitad de otra
  const midRuns = new Set();
  for (const t of titles) {
    if (isAllCaps(t)) continue;
    for (const m of t.matchAll(NAME_RUN)) if (m[0].includes(' ') && !startsSentence(t, m.index)) midRuns.add(m[0]);
  }
  const isProper = (w) => (mid.get(norm(w)) || 0) > (low.get(norm(w)) || 0);

  const raw = titles.map((t) => {
    if (isAllCaps(t)) return [];
    const found = [];
    const clean = t.replace(/EE\. ?UU\.?|EEUU|EE UU/g, 'EE UU');
    for (const m of clean.matchAll(NAME_RUN)) {
      let words = m[0].split(' ');
      if (startsSentence(clean, m.index) && !midRuns.has(m[0]) && !isProper(words[0]) && !/^\p{Lu}{2,}$/u.test(words[0])) {
        words = words.slice(1);
        while (words.length && !/^\p{Lu}/u.test(words[0])) words = words.slice(1);
      }
      // "Gobierno de Ayuso" son dos cosas distintas
      const cut = words.findIndex((w) => /^de/.test(w));
      const groups =
        cut > 0 && BREAKS_AFTER.has(norm(words[cut - 1]))
          ? [words.slice(0, cut), words.slice(cut).filter((w, i, a) => /^\p{Lu}/u.test(w) || a.slice(0, i).some((x) => /^\p{Lu}/u.test(x)))]
          : [words];
      for (const g of groups) {
        const name = g.join(' ').replace(/['’-]+$/, '');
        if (name.length >= 2 && !NOT_A_NAME.has(norm(name)) && !STOP.has(norm(name)) && norm(name) !== 'no' && !/^\d/.test(name)) found.push(name);
      }
    }
    return found;
  });

  const freq = new Map();
  const surface = new Map();
  for (const names of raw) {
    for (const n of new Set(names)) {
      const k = norm(n);
      bump(freq, k);
      if (!surface.has(k)) surface.set(k, new Map());
      bump(surface.get(k), n);
    }
  }
  const best = (k) => [...surface.get(k)].sort((a, b) => b[1] - a[1])[0][0];

  // Une cada nombre largo a su forma corta si esa forma corta es la habitual y
  // no es ambigua (p. ej. "García" no absorbe a "García Ortiz").
  const keys = [...freq.keys()];
  const longer = new Map();
  for (const k of keys) {
    if (!k.includes(' ')) continue;
    for (const s of keys) {
      if (s !== k && (k.endsWith(` ${s}`) || (s.includes(' ') && k.startsWith(`${s} `)))) {
        if (!longer.has(s)) longer.set(s, []);
        longer.get(s).push(k);
      }
    }
  }
  const canon = new Map();
  for (const [s, longs] of longer) {
    const total = longs.reduce((n, l) => n + freq.get(l), 0);
    const top = Math.max(...longs.map((l) => freq.get(l)));
    const given = longs.map((l) => l.slice(0, -s.length).trim().split(' ')[0]);
    const oneOwner = new Set(given).size === 1 || top / total >= 0.7;
    if (freq.get(s) >= 3 && oneOwner) for (const l of longs) if (!canon.has(l)) canon.set(l, s);
  }
  const resolve = (name) => {
    let k = norm(name);
    for (let i = 0; i < 4 && !ALIASES.has(k) && canon.has(k); i++) k = canon.get(k);
    return ALIASES.get(k) || best(k);
  };
  return raw.map((names) => [...new Set(names.map(resolve))]);
}
