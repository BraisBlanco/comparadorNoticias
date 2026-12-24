import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import {
  MAX_ITEMS_PER_OUTLET,
  MAX_PORTADA_Y,
  OUTLETS,
  VIEWPORT,
} from './config.js';
import { scoreOutletItems } from './prominence.js';
import { fetchFrontPageRss } from './rss.js';

const BLOCKED_HOST_PATTERNS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adnxs.com',
  'taboola.com',
  'outbrain.com',
  'amazon-adsystem.com',
  'criteo.com',
  'criteo.net',
  'rubiconproject.com',
  'pubmatic.com',
  'openx.net',
  'smartadserver.com',
  'scorecardresearch.com',
  'chartbeat.net',
  'hotjar.com',
  'teads.tv',
  'seedtag.com',
];

const COOKIE_BUTTON_SELECTORS = [
  '#didomi-notice-agree-button',
  'button#onetrust-accept-btn-handler',
  'button[aria-label*="Aceptar" i]',
  'button[title*="Aceptar" i]',
  '.qc-cmp2-summary-buttons button[mode="primary"]',
  'button.didomi-components-button--color',
  'button:has-text("Aceptar y continuar")',
  'button:has-text("Aceptar todo")',
  'button:has-text("Aceptar todas")',
  'button:has-text("Aceptar")',
  'button:has-text("Consentir")',
];

async function launchBrowser() {
  const launchOpts = {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
    ],
  };

  try {
    return await chromium.launch(launchOpts);
  } catch (err) {
    // Fallback útil en local si el binario exacto de Playwright aún no se descargó
    console.warn(
      `[browser] Chromium por defecto no disponible (${err.message.split('\n')[0]}). Probando channel="chrome"...`
    );
    return await chromium.launch({ ...launchOpts, channel: 'chrome' });
  }
}

async function dismissCookies(page) {
  // Probar tanto en la página principal como en iframes de CMP (ej. Sourcepoint)
  const targets = [page, ...page.frames()];
  for (const frame of targets) {
    for (const selector of COOKIE_BUTTON_SELECTORS) {
      try {
        const loc = frame.locator(selector).first();
        if (await loc.isVisible({ timeout: 350 })) {
          await loc.click({ timeout: 1200 });
          await page.waitForTimeout(500);
          return true;
        }
      } catch {
        // Ignorar selectores que no existan o frames cross-origin cerrados
      }
    }
  }

  // Ocultar overlays fijos de consentimiento si siguieran bloqueando la vista
  try {
    await page.evaluate(() => {
      const overlaySelectors = [
        '#didomi-host',
        '.didomi-popup-container',
        '#onetrust-consent-sdk',
        '[id*="sp_message_container"]',
        '.qc-cmp2-container',
      ];
      for (const sel of overlaySelectors) {
        document.querySelectorAll(sel).forEach((el) => el.remove());
      }
      document.documentElement.style.overflow = 'auto';
      document.body.style.overflow = 'auto';
    });
  } catch {
    // noop
  }
  return false;
}

async function extractHeadlinesFromPage(page, outlet) {
  return await page.evaluate(
    ({ maxY, viewportHeight, outletDomain }) => {
      const cleanText = (str) =>
        (str || '')
          .replace(/\s+/g, ' ')
          .replace(/\u00a0/g, ' ')
          .trim();

      const normalizeUrl = (rawHref) => {
        try {
          const u = new URL(rawHref, location.href);
          if (!['http:', 'https:'].includes(u.protocol)) return null;
          // Descartar enlaces a otros dominios completamente ajenos
          const host = u.hostname.replace(/^www\./, '');
          if (!host.endsWith(outletDomain)) return null;
          // Quitar parámetros de tracking y fragmentos
          const dropParams = [
            'utm_source',
            'utm_medium',
            'utm_campaign',
            'utm_content',
            'utm_term',
            'fbclid',
            'gclid',
            'outputType',
            'ref',
          ];
          for (const p of dropParams) u.searchParams.delete(p);
          u.hash = '';
          const pathLower = u.pathname.toLowerCase();
          if (
            pathLower === '/' ||
            pathLower.length < 12 ||
            /\/(autor|autores|redaccion|temas|tema|tags|tag|suscrip|newsletter|juegos|pasatiempos|hemeroteca|servicios|podcast|videos?)\b/.test(
              pathLower
            )
          ) {
            return null;
          }
          return u.toString();
        } catch {
          return null;
        }
      };

      const isVisible = (el) => {
        if (!el) return false;
        const style = getComputedStyle(el);
        if (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          parseFloat(style.opacity || '1') === 0
        ) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width >= 20 && rect.height >= 10;
      };

      const isInExcludedZone = (el) => {
        if (
          el.closest(
            'nav, footer, [role="navigation"], [role="banner"], [role="contentinfo"], .site-header, .site-footer, .menu, .nav'
          )
        ) {
          return true;
        }
        // Solo excluir <header> de cabecera de sitio (fuera de <article> y <main>)
        const hdr = el.closest('header');
        if (hdr && !hdr.closest('article') && !hdr.closest('main')) {
          return true;
        }
        return false;
      };

      const getEffectiveFontSize = (el) => {
        let maxFs = parseFloat(getComputedStyle(el).fontSize) || 0;
        const descendants = el.querySelectorAll('h1, h2, h3, h4, span, p, strong, div, a');
        for (const d of descendants) {
          if ((d.innerText || '').trim().length >= 12) {
            const fs = parseFloat(getComputedStyle(d).fontSize) || 0;
            if (fs > maxFs) maxFs = fs;
          }
        }
        return Math.round(maxFs * 10) / 10;
      };

      const isJunkHeadline = (text) => {
        if (!text || text.length < 20 || text.length > 260) return true;
        const words = text.split(/\s+/).filter(Boolean);
        if (words.length < 4) return true;
        const lower = text.toLowerCase();
        if (
          /^(suscr[ií]bete|inicia sesi[oó]n|ver m[aá]s|lo m[aá]s le[ií]do|lo m[aá]s visto|newsletter|podcast|directo|en directo|última hora|ultimas noticias|nuestra pol[ií]tica de privacidad)$/.test(
            lower
          )
        ) {
          return true;
        }
        return false;
      };

      // Mapear para cada <article> cuál es su titular principal (mayor fuente / más alto)
      const articlePrimaryMap = new WeakMap();
      const rawNodes = new Set(
        document.querySelectorAll(
          'h1, h2, h3, article h4, article a[class*="title" i], article a[class*="headline" i], article [class*="title" i] > a'
        )
      );

      const candidates = [];

      for (const h of rawNodes) {
        if (isInExcludedZone(h) || !isVisible(h)) continue;

        // Buscar enlace dentro del elemento, el propio elemento si es <a>, o envolviéndolo
        let anchor =
          h.tagName === 'A'
            ? h
            : h.querySelector('a[href]') || h.closest('a[href]');
        if (!anchor) continue;

        const url = normalizeUrl(anchor.getAttribute('href'));
        if (!url) continue;

        // Texto limpio del titular (preferir texto del enlace si está dentro del heading)
        const rawTitle = cleanText(
          h.contains(anchor) && cleanText(anchor.innerText).length >= 20
            ? anchor.innerText
            : h.innerText
        );
        if (isJunkHeadline(rawTitle)) continue;

        const hRect = h.getBoundingClientRect();
        const absY = hRect.top + window.scrollY;
        const absX = hRect.left + window.scrollX;

        if (absY < 0 || absY > maxY) continue;

        const fontSize = Math.max(
          getEffectiveFontSize(h),
          getEffectiveFontSize(anchor)
        );

        const article = h.closest('article');
        const cand = {
          h,
          anchor,
          article,
          url,
          title: rawTitle,
          fontSize: Math.round(fontSize * 10) / 10,
          hBox: {
            x: Math.round(absX),
            y: Math.round(absY),
            width: Math.round(hRect.width),
            height: Math.round(hRect.height),
          },
        };
        candidates.push(cand);

        if (article) {
          const prev = articlePrimaryMap.get(article);
          if (
            !prev ||
            cand.fontSize > prev.fontSize + 1 ||
            (Math.abs(cand.fontSize - prev.fontSize) <= 1 &&
              cand.hBox.y < prev.hBox.y)
          ) {
            articlePrimaryMap.set(article, cand);
          }
        }
      }

      const results = [];
      const seenUrls = new Map();

      for (const cand of candidates) {
        const isPrimaryInArticle =
          cand.article && articlePrimaryMap.get(cand.article) === cand;

        // Determinar contenedor visual del módulo (para medir tamaño real en portada)
        let cardEl = cand.h;
        if (isPrimaryInArticle && cand.article) {
          const aRect = cand.article.getBoundingClientRect();
          // Evitar contenedores gigantes que envuelven media portada entera
          if (aRect.width <= 1460 && aRect.height <= 1400 && aRect.height >= cand.hBox.height) {
            cardEl = cand.article;
          }
        } else {
          // Para titulares sin <article> o secundarios dentro de un <article>, subir 1 nivel si es razonable
          const parent = cand.h.parentElement;
          if (parent && parent !== cand.article) {
            const pRect = parent.getBoundingClientRect();
            const childHeadings = parent.querySelectorAll('h1, h2, h3, h4').length;
            if (
              childHeadings === 1 &&
              pRect.width <= 1000 &&
              pRect.height <= 700 &&
              pRect.height >= cand.hBox.height
            ) {
              cardEl = parent;
            }
          }
        }

        const cRect = cardEl.getBoundingClientRect();
        const box = {
          x: Math.round(cRect.left + window.scrollX),
          y: Math.round(cRect.top + window.scrollY),
          width: Math.round(cRect.width),
          height: Math.round(cRect.height),
        };

        if (box.y > maxY || box.width < 80 || box.height < 18) continue;

        // Imagen/vídeo asociado dentro del contenedor visual
        let imageArea = 0;
        let hasImage = false;
        let imageUrl = '';
        let imageBox = null;
        let isVideo = false;

        const resolveMediaUrl = (raw) => {
          if (!raw) return '';
          const trimmed = raw.trim();
          if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
            return '';
          }
          try {
            const u = new URL(trimmed, location.href);
            if (!['http:', 'https:'].includes(u.protocol)) return '';
            if (/\.svg(\?|$)/i.test(u.pathname)) return '';
            return u.toString();
          } catch {
            return '';
          }
        };

        const pickImageUrl = (el) => {
          if (el.tagName === 'VIDEO') {
            return resolveMediaUrl(el.getAttribute('poster'));
          }
          const direct = [
            el.currentSrc,
            el.getAttribute('src'),
            el.getAttribute('data-src'),
            el.getAttribute('data-lazy-src'),
            el.getAttribute('data-original'),
          ];
          for (const c of direct) {
            const resolved = resolveMediaUrl(c);
            if (resolved) return resolved;
          }
          // Fallback a srcset del <img> o de un <picture><source>
          const srcset =
            el.getAttribute('srcset') ||
            el.getAttribute('data-srcset') ||
            el.closest('picture')?.querySelector('source[srcset]')?.getAttribute('srcset') ||
            '';
          if (srcset) {
            const first = srcset.split(',')[0]?.trim().split(/\s+/)[0];
            const resolved = resolveMediaUrl(first);
            if (resolved) return resolved;
          }
          return '';
        };

        if (cardEl !== cand.h) {
          const mediaEls = cardEl.querySelectorAll('img, picture img, video');
          for (const m of mediaEls) {
            const mr = m.getBoundingClientRect();
            if (mr.width >= 90 && mr.height >= 55) {
              const area = Math.round(mr.width * mr.height);
              if (area > imageArea) {
                imageArea = area;
                hasImage = true;
                imageUrl = pickImageUrl(m);
                isVideo = m.tagName === 'VIDEO';
                imageBox = {
                  width: Math.round(mr.width),
                  height: Math.round(mr.height),
                };
              }
            }
          }

          // Fallback para vídeos embebidos (iframe/Dailymotion/YouTube) o Schema.org thumbnailUrl
          if (!imageUrl) {
            const thumbMeta = cardEl.querySelector(
              'meta[itemprop="thumbnailUrl"], meta[itemprop="image"]'
            );
            const metaUrl = resolveMediaUrl(thumbMeta?.getAttribute('content'));
            const mediaContainer =
              thumbMeta?.closest('figure, [class*="media"]') ||
              cardEl.querySelector('figure iframe, [class*="media"] iframe') ||
              cardEl.querySelector('figure');

            if (mediaContainer) {
              const mr = mediaContainer.getBoundingClientRect();
              if (mr.width >= 90 && mr.height >= 55) {
                const area = Math.round(mr.width * mr.height);
                if (area > imageArea || metaUrl) {
                  imageArea = Math.max(imageArea, area);
                  hasImage = true;
                  if (metaUrl) imageUrl = metaUrl;
                  isVideo = Boolean(
                    cardEl.querySelector('iframe, video, [itemtype*="VideoObject"]')
                  );
                  imageBox = {
                    width: Math.round(mr.width),
                    height: Math.round(mr.height),
                  };
                }
              }
            }
          }
        }

        // Entradilla / subtítulo (ayuda mucho a agrupar noticias entre medios)
        let subtitle = '';
        if (cardEl !== cand.h) {
          const paras = Array.from(cardEl.querySelectorAll('p'));
          for (const p of paras) {
            if (!isVisible(p) || p.contains(cand.h)) continue;
            const t = cleanText(p.innerText);
            if (t.length >= 30 && t.length <= 320 && t !== cand.title && !/^elDiario\.es /.test(t)) {
              subtitle = t;
              break;
            }
          }
        }

        const item = {
          title: cand.title,
          subtitle,
          url: cand.url,
          fontSize: cand.fontSize,
          box,
          headlineY: cand.hBox.y,
          aboveFold: cand.hBox.y < viewportHeight,
          hasImage,
          isVideo,
          imageArea,
          imageUrl,
          imageBox,
        };

        const existing = seenUrls.get(cand.url);
        if (!existing) {
          seenUrls.set(cand.url, item);
          results.push(item);
        } else {
          // Quedarse con la aparición más prominente (más arriba o mayor área)
          const oldArea = existing.box.width * existing.box.height;
          const newArea = item.box.width * item.box.height;
          if (item.box.y < existing.box.y - 100 || newArea > oldArea * 1.25) {
            const idx = results.indexOf(existing);
            if (idx >= 0) results[idx] = item;
            seenUrls.set(cand.url, item);
          }
        }
      }

      return results;
    },
    {
      maxY: MAX_PORTADA_Y,
      viewportHeight: VIEWPORT.height,
      outletDomain: outlet.domain,
    }
  );
}

export async function collectOutlet(browser, outlet) {
  const startedAt = Date.now();
  const context = await browser.newContext({
    viewport: VIEWPORT,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
  });

  const page = await context.newPage();

  // Bloquear redes de anuncios/trackers pesados para carga limpia y rápida
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (BLOCKED_HOST_PATTERNS.some((host) => url.includes(host))) {
      return route.abort();
    }
    return route.continue();
  });

  try {
    const targetUrl = outlet.captureUrl || outlet.url;
    const response = await page.goto(targetUrl, {
      waitUntil: 'domcontentloaded',
      timeout: 35000,
    });
    const httpStatus = response ? response.status() : null;

    // Esperar a que termine de pintar el layout inicial
    await page.waitForTimeout(2200);
    await dismissCookies(page);
    await page.waitForTimeout(800);

    // Hacer un pequeño scroll y volver arriba para activar lazy-load de imágenes iniciales
    await page.evaluate(async () => {
      window.scrollTo(0, 900);
      await new Promise((r) => setTimeout(r, 350));
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(500);

    const rawItems = await extractHeadlinesFromPage(page, outlet);
    const scored = scoreOutletItems(rawItems)
      .sort((a, b) => a.readingOrder - b.readingOrder)
      .slice(0, MAX_ITEMS_PER_OUTLET)
      .map(({ headlineY, aboveFold, relY, ...item }) => item);

    if (scored.length === 0) {
      const diag = await page.evaluate(() => ({
        title: (document.title || '').trim(),
        url: location.href,
        hasAntiBotFrame: Boolean(
          document.querySelector(
            'iframe[src*="captcha-delivery"], iframe[src*="datadome"], iframe[src*="turnstile"], iframe[src*="recaptcha"]'
          )
        ),
        bodySample: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 140),
      }));

      const looksBlocked =
        httpStatus === 403 ||
        httpStatus === 429 ||
        diag.hasAntiBotFrame ||
        /access denied|captcha|verify you are human|just a moment|attention required|datadome/i.test(
          `${diag.title} ${diag.bodySample}`
        );

      return {
        outletId: outlet.id,
        name: outlet.name,
        url: outlet.url,
        status: looksBlocked ? 'blocked' : 'empty',
        httpStatus,
        finalUrl: diag.url,
        error: looksBlocked
          ? `Bloqueado por protección anti-bot (HTTP ${httpStatus ?? '?'})`
          : `Sin titulares extraídos (HTTP ${httpStatus ?? '?'}, título: "${diag.title.slice(0, 60)}")`,
        itemCount: 0,
        durationMs: Date.now() - startedAt,
        items: [],
      };
    }

    return {
      outletId: outlet.id,
      name: outlet.name,
      url: outlet.url,
      status: 'ok',
      httpStatus,
      finalUrl: page.url(),
      itemCount: scored.length,
      durationMs: Date.now() - startedAt,
      items: scored,
    };
  } catch (err) {
    return {
      outletId: outlet.id,
      name: outlet.name,
      url: outlet.url,
      status: 'error',
      error: err.message.split('\n')[0],
      itemCount: 0,
      durationMs: Date.now() - startedAt,
      items: [],
    };
  } finally {
    await context.close();
  }
}

/** Captura visual y, si no hay manera, el RSS oficial de portada del medio. */
async function collectWithFallback(browser, outlet) {
  let result = await collectOutlet(browser, outlet);
  // Un fallo puntual de carga se reintenta una vez; un bloqueo, no
  if (['error', 'empty'].includes(result.status)) result = await collectOutlet(browser, outlet);
  if (result.status === 'ok' || !outlet.rss) return result;
  try {
    const items = await fetchFrontPageRss(outlet.rss);
    return { ...result, status: 'ok', source: 'rss', itemCount: items.length, items };
  } catch (err) {
    return { ...result, error: `${result.error}; ${err.message}` };
  }
}

export async function collectAllOutlets() {
  const browser = await launchBrowser();
  const capturedAt = new Date().toISOString();
  const results = [];

  try {
    // Ejecutar de 2 en 2 para ir rápido sin saturar memoria en runners gratuitos
    for (let i = 0; i < OUTLETS.length; i += 2) {
      const batch = OUTLETS.slice(i, i + 2);
      const batchResults = await Promise.all(
        batch.map((outlet) => collectWithFallback(browser, outlet))
      );
      results.push(...batchResults);
    }
  } finally {
    await browser.close();
  }

  return {
    capturedAt,
    viewport: VIEWPORT,
    outlets: results,
  };
}

// Permite ejecutar `npm run collect` directamente para depurar
const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) ===
    path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  const raw = await collectAllOutlets();
  const outDir = path.resolve('docs/data');
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(
    path.join(outDir, 'raw-latest.json'),
    JSON.stringify(raw, null, 2),
    'utf8'
  );

  for (const o of raw.outlets) {
    console.log(
      `\n=== ${o.name} [${o.status}] (${o.itemCount} titulares, ${o.durationMs}ms)${o.error ? ' ERROR: ' + o.error : ''} ===`
    );
    for (const it of o.items.slice(0, 5)) {
      console.log(
        `  #${it.prominenceRank} [${it.tier.toUpperCase()} ${it.prominence} | ${it.box ? `${it.fontSize}px ${it.box.width}x${it.box.height} y:${it.box.y}` : 'RSS'}${it.hasImage ? ' IMG' : ''}] ${it.title}`
      );
    }
  }
}
