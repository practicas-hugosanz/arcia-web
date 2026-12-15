# La web de Arcia

Página estática: HTML escrito a mano (lo que lee Google está en el HTML, no lo
pinta JavaScript), GSAP para el scroll y three.js para la escena de la portada.

```powershell
cd web
npm install
npm run dev       # http://localhost:5173
npm run build     # deja la web en dist/
npm run preview   # sirve dist/ en http://localhost:4173
```

## Antes de publicarla

Todo se cambia en `sitio.config.ts`, y el build lo aplica a las páginas, los
datos estructurados, `robots.txt` y `sitemap.xml`:

| Qué | Dónde | Por qué importa |
|---|---|---|
| **El dominio** | `url` | Es la URL canónica de cada página: `https://arcia.es` |
| **La red social** | `tiktok` | El enlace del pie y el `sameAs` que ata la cuenta a la web. Vacío, no sale ninguno |
| **El precio** | `precioMes` | 30 €. Vacío, la web no enseña cifra y Google no recibe oferta |
| **Los datos legales** | `aviso-legal.html` y `privacidad.html`, lo marcado entre corchetes; luego `legalCompleto: true` | La LSSI obliga a identificar al titular. Mientras falten, esas páginas van con `noindex` |
| **La descarga** | `descarga` | Ahora abre la página de la última versión en GitHub |

## Publicarla

El dominio es **arcia.es**. El repositorio `arcia-web` lo publica solo en cada
push a `main` con `.github/workflows/pages.yml`, y `public/CNAME` es lo que le
dice a GitHub Pages cuál es el dominio: sin ese fichero, cada despliegue lo
borra de los ajustes del repositorio y la web vuelve a github.io.

En el registrador, para servir el dominio desnudo:

```
@     A       185.199.108.153
@     A       185.199.109.153
@     A       185.199.110.153
@     A       185.199.111.153
www   CNAME   practicas-hugosanz.github.io
```

Luego, en Settings → Pages del repositorio, «Enforce HTTPS» cuando GitHub haya
emitido el certificado (tarda hasta una hora desde que el DNS propaga).

Cualquier otro alojamiento estático sirve igual: Cloudflare Pages, Netlify o
Vercel, con carpeta `web`, orden `npm run build` y salida `dist`. `404.html` ya
está en la raíz de `dist/`, que es donde lo buscan los tres.

Después, en Google Search Console: verificar el dominio y enviar
`https://arcia.es/sitemap.xml`.

## Las imágenes

Son la app de verdad con **datos inventados**: `scripts/doble-de-tauri.js`
contesta a la interfaz con negocios, ciudades, cifras, guion y vendedor que no
salen de ninguna base real. Estas imágenes son públicas: no se capturan nunca
con datos de un usuario.

```powershell
node scripts/capturas.mjs   # compila la app y la fotografía con la ventana a 1100 px, para que se lea
node scripts/imagenes.mjs   # AVIF y WebP recortes redondeados, iconos
node scripts/og.mjs         # la tarjeta de 1200×630 para WhatsApp, LinkedIn o X
npm run build
```

`capturas.mjs` hace dos cosas para que nada salga cortado a medias:

* Busca, para cada pantalla, el alto de ventana más cercano a 1000 px (a 1600 de ancho, la app a pantalla completa) en el que
  el borde de abajo no parte ninguna tarjeta, fila ni texto. Si no lo encuentra
  lo dice con un `AVISO`: en Prospección pasó con cuatro escaneos, y se arregló
  con un quinto en el doble.
* Recorta las tarjetas por su caja real en la página (título de la tarjeta, o
  filas y columnas de la tabla), y guarda su radio para que `imagenes.mjs`
  redondee las esquinas en transparente.

`SOLO=leads` rehace solo esa pantalla, `RECORTE=suweb` solo ese recorte; `SONDA=scan` lista las tarjetas de una
pantalla con su posición, para ver por qué no encuentra alto limpio.

## Medirla

Lighthouse sobre `npm run preview` (2026-09-14): rendimiento 99, accesibilidad
100, buenas prácticas 100, SEO 100. LCP 2,0 s, CLS 0.

Para revisarla sin abrir el navegador a mano, `scripts/mirar.mjs` saca capturas
a las alturas que se le pidan y mide lo que se le pase en `EVAL`:

```powershell
npm run preview   # en otra consola
node scripts/mirar.mjs capturas/movil 390 844 claro secciones
$env:EVAL = 'document.documentElement.scrollHeight'; node scripts/mirar.mjs capturas/alto 390 844
```

**Chrome sin cabeza cree la página oculta** si no se emula el foco, y entonces
no corre `requestAnimationFrame`: la escena sale vacía y las entradas de GSAP se
quedan a medias (llegó a salir una franja blanca que no existía). `mirar.mjs` ya
emula el foco; con `REDUCIDO=1` se ve el estado final sin animaciones.
