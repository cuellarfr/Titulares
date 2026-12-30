# Titulares

**Menos es más**. [Titulares](https://titulares.netlify.app) es un agregador de noticias minimalista al estilo de [The Brutalist Report](https://brutalist.report/). Es también un pequeño experimento personal hecho en una noche mientras mi pareja veía "Love is Blind" en Netflix.

[![Netlify Status](https://api.netlify.com/api/v1/badges/68073793-b6f9-4891-aa54-f3cdf0c100c7/deploy-status)](https://app.netlify.com/projects/titulares/deploys)

## Diseño

Usa [puchero](https://puchero.cuellar.fr), mi sistema de diseño. `theme.css` es una copia sin cambios de [su tema](https://github.com/cuellarfr/puchero/blob/v0.6.0/src/styles/theme.css) (v0.6.0): para actualizarlo, basta con sustituir el archivo. Las fuentes, Newsreader e IBM Plex Sans (OFL), están en `fonts/`.

## Titulares

`netlify/functions/feeds.mjs` lee los RSS de los periódicos y los sirve en `/api/feeds`. Netlify guarda la respuesta 10 minutos para todos los visitantes. Para añadir o quitar un periódico, edita la lista de ese archivo.

Para probar la web en local con la función: `npx netlify-cli dev`.
