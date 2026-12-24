/** Crea elementos; los textos entran siempre como texto, nunca como HTML. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(3).filter((c) => c != null && c !== false && c !== ''));
  return el;
}

export const safeUrl = (raw) => (/^https?:\/\//i.test(raw || '') ? raw : '#');

export const link = (url, text, cls) =>
  h('a', { href: safeUrl(url), target: '_blank', rel: 'noopener noreferrer', class: cls }, text);

const dateFmt = new Intl.DateTimeFormat('es-ES', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  timeZone: 'Europe/Madrid',
});
export const formatDate = (iso) => dateFmt.format(new Date(iso));

export function ago(iso) {
  const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 6e4));
  if (min < 60) return `hace ${min} min`;
  if (min < 48 * 60) return `hace ${Math.round(min / 60)} h`;
  return `hace ${Math.round(min / 1440)} días`;
}

export const pct = (x) => (x === 0 ? '0' : x < 1 ? '<1' : String(Math.round(x)));
/** Con un decimal, para comparar valores pequeños entre sí. */
export const pct1 = (x) => x.toLocaleString('es-ES', { maximumFractionDigits: x < 10 ? 1 : 0 });
export const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
