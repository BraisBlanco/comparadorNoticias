# Radar de Portadas

Prueba de concepto 100 % gratuita (GitHub Actions + GitHub Pages + embeddings locales en CPU) que captura cada **30 minutos** las portadas de 6 periódicos españoles, mide la **relevancia visual** de cada titular (posición + tamaño en pantalla) y **agrupa semánticamente** los titulares que hablan de la misma noticia para detectar coincidencias y omisiones.

## Medios incluidos

- **El País** (`elpais.com`)
- **elDiario.es** (`eldiario.es`)
- **El Confidencial** (`elconfidencial.com`)
- **Vozpópuli** (`vozpopuli.com`)
- **La Razón** (`larazon.es`)
- **ABC** (`abc.es`)

## Cómo funciona

1. **Captura visual (`src/collect.js`)**: Playwright abre cada portada en un viewport fijo de escritorio (`1440×900`), descarta banners de cookies y extrae los titulares visibles dentro de la zona de portada junto con su caja real (`x, y, width, height`), tamaño tipográfico (`fontSize`), entradilla y presencia de imagen.
2. **Indicador de relevancia (`src/prominence.js`)**: Normalizado dentro de cada medio en una escala `0–100`:
   - **Posición (55 %):** cercanía al arranque de portada y visibilidad *above the fold*.
   - **Tamaño (45 %):** área del módulo en pantalla + cuerpo tipográfico relativo + fotografía asociada.
   - Clasifica cada noticia en `Apertura`, `Destacada`, `Secundaria` o `Breve`.
3. **Agrupación semántica (`src/cluster.js`)**: Calcula embeddings multilingües locales en CPU (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`, sin APIs de pago) y aplica clustering aglomerativo para reunir los titulares que tratan la misma noticia y señalar qué medios la omiten.
4. **Web estática (`docs/`)**: Lee los JSON generados en `docs/data/` y ofrece una **Matriz de Cobertura (Tema × Periódico)** con filtro de omisiones por medio, selector histórico de capturas y vista de portadas por periódico.

## Uso en local

```bash
npm install
npx playwright install chromium
npm run pipeline
npm run serve
```

Abre `http://localhost:4173` en tu navegador. Desde el botón **Actualizar** de la barra superior puedes lanzar una nueva captura en directo cuando quieras (en GitHub Pages el mismo botón recarga la última captura publicada).

## Publicación gratuita en GitHub

1. Crea un repositorio **público** en GitHub y sube este proyecto a la rama `main`.
2. En **Settings → Pages**, selecciona **Deploy from a branch**, rama `main` y carpeta `/docs`.
3. En **Settings → Actions → General → Workflow permissions**, asegúrate de tener habilitado **Read and write permissions** para que el workflow pueda guardar los snapshots en `docs/data/`.
4. En la pestaña **Actions**, puedes lanzar manualmente **Capturar portadas cada 30 minutos** (*Run workflow*) o dejar que se ejecute automáticamente cada 30 minutos (`7,37 * * * *`).
