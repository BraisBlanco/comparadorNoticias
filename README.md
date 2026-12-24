# Radar de Portadas

Compara a qué da importancia —y qué deja fuera— la portada de seis periódicos españoles: El País, elDiario.es, El Confidencial, Vozpópuli, La Razón y ABC.

**Web:** https://braisblanco.github.io/comparadorNoticias/

## Qué se puede ver

| Vista | Pregunta que responde |
| --- | --- |
| **Temas** | ¿Cuánto espacio da cada medio a cada tema, en cuál falta y cómo lo titula cada uno? |
| **Medio a medio** | ¿En qué se aparta un medio de los demás? Lo que infla, lo que minimiza y lo que solo cuenta él |
| **Quién y qué** | ¿De qué personas, partidos y secciones habla más cada portada? |
| **Portadas** | ¿Con qué abre cada medio, y con qué tamaño real? |

Todo se puede mirar en la última captura, 24 horas, 3 días o 7 días, con o sin artículos de opinión.

## Cómo funciona

1. **Captura** (`src/collect.js`): Playwright abre cada portada a 1440×900 y mide cada titular.
2. **Relevancia** (`src/prominence.js`): 0–100 dentro de cada medio; 55 % posición y 45 % tamaño.
3. **Temas** (`src/topics.js`): agrupa los titulares de los últimos 10 días combinando significado (embeddings locales) y nombres o palabras poco frecuentes en común.
4. **Resumen** (`src/radar.js`): escribe `docs/data/radar.json`, el único fichero que necesita la web para comparar.
5. **Comparación** (`docs/metrics.js`): calcula el **% de portada** (qué parte de su relevancia dedica cada medio a un tema) en el navegador.

Un medio solo aparece como «no detectado» en un tema si se capturó su portada mientras otros llevaban el tema. Si no, aparece como «sin datos».

## Limitaciones conocidas

- **Frecuencia:** el workflow pide una captura cada 30 minutos, pero GitHub ejecuta los `schedule` cuando puede: hoy son unas 4–6 al día.
- **El País** bloquea a menudo la captura automática, sobre todo desde los servidores de GitHub y a veces también desde una conexión normal. Sus huecos salen como «sin datos».
- **Agrupación automática:** acierta la mayoría de las veces, no todas. Los umbrales de `src/config.js` se ajustaron con dos capturas etiquetadas a mano.

## Uso en local

```bash
npm install
npx playwright install chromium
npm run serve      # http://localhost:4173, con botón «Capturar ahora»
```

Otros comandos: `npm run pipeline` (capturar y recalcular), `npm run radar` (recalcular sin capturar) y `npm test`.

## Publicación

GitHub Pages sirve la carpeta `/docs` de `main`. El workflow necesita permiso de escritura (**Settings → Actions → General → Workflow permissions**) para guardar cada captura.
