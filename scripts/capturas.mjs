// Fotografía la app para la web, con datos inventados y sin nada cortado a
// medias.
//
//   node scripts/capturas.mjs
//
// 1. Compila la interfaz de la app en una carpeta temporal y le mete delante
//    `doble-de-tauri.js`, que contesta a la interfaz con datos inventados.
// 2. Abre cada pantalla en Chrome sin cabeza con la ventana a 1100 px, casi la
//    más pequeña que deja la app, y a 2,4 de densidad. Hasta el 15/12/2026 iba a
//    1600, pero en la web se enseña a unos 900 y la letra quedaba a 7 px: él
//    dijo que no se leía nada. A 1100 se queda en 11.
// 3. Busca el alto de ventana más cercano a 690 en el que el borde de abajo del
//    panel no parte ninguna tarjeta, fila ni línea de texto.
// 4. Recorta las tarjetas que usa la web por su caja real en la página, no por
//    coordenadas medidas a ojo, y guarda su radio para redondear las esquinas.
//
// 5. Para el móvil, un trozo de cada pantalla (`MOVIL`), cortado entre dos
//    columnas o por el borde de una tarjeta, nunca por medio de una palabra.
//
// Deja `fuentes/capturas/<vista>[-movil]-<tema>.png`, `fuentes/recortes/<nombre>-<tema>.png`
// y `fuentes/recortes/radios.json`. Después: `node scripts/imagenes.mjs`.
//
// `SOLO=leads` rehace solo esa pantalla; `RECORTE=suweb`, solo ese recorte
// (`RECORTE=-` ninguno). `MOVIL=no` se salta las del móvil.

import { execSync, spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const APP = resolve(WEB, "..");
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const ANCHO = 1100;
const ALTO = 690;
const DENSIDAD = 2.4;
// Los recortes sí salen de la app a lo ancho: son tarjetas sueltas.
const ANCHO_RECORTES = 1600;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

const VISTAS = ["scan", "call", "leads", "agenda", "email"];
const TEMAS = ["claro", "oscuro"];
// Lo que se pulsa antes de fotografiar una pantalla entera: una búsqueda a
// medio escribir se entiende mejor que el formulario vacío y el botón apagado.
const PULSAR = { scan: ["Peluquería"] };
const ESCRIBIR = { scan: ["Escribe la ciudad", "Madrid"] };
// Las del móvil: `ancho` es el de la ventana —el que deja la app ampliada con
// Ctrl y +— y `caja`, el trozo, en píxeles CSS. `col(t)` es la x donde empieza
// la columna t; `tarjeta(t)`, la caja de la tarjeta que lleva ese título.
const MOVIL = {
  scan: { ancho: 560, alto: 1000, caja: `tarjeta("Nueva búsqueda")` },
  leads: { ancho: 905, alto: 900, caja: `(() => { const t = tabla(); return { x: t.left, y: t.top, right: col("Estado") - 4, bottom: fila(7) }; })()` },
  call: { ancho: 860, alto: 900, caja: `(() => { const a = texto("Apertura"), b = texto("Cierre"), p = tarjetaDe(a).getBoundingClientRect(), u = tarjetaDe(b).getBoundingClientRect(); const h = [...document.querySelectorAll("h1, h2")].find((e) => e.offsetParent && e.textContent.includes("Carmen Vidal")).getBoundingClientRect(); return { x: p.left - 18, y: h.top - 18, right: p.right + 18, bottom: u.bottom + 18 }; })()` },
  email: { ancho: 1060, alto: 900, caja: `(() => { const t = tabla(); return { x: t.left, y: t.top, right: col("Último envío") - 4, bottom: fila(7) }; })()` },
  agenda: { ancho: 880, alto: 900, caja: `(() => { const v = tarjeta("Vencidos"), h = tarjeta("Hoy"); const x = Math.min(...[...document.querySelectorAll("button")].filter((e) => e.offsetParent && e.textContent.trim().startsWith("Otro día")).map((e) => e.getBoundingClientRect().left)); return { x: v.left - 14, y: v.top - 14, right: x - 8, bottom: h.bottom + 14 }; })()` },
};
const AYUDAS = `
  const texto = (t) => [...document.querySelectorAll("h1, h2, h3, h4, p, span")].filter((e) => e.offsetParent && !e.closest("aside")?.querySelector("nav")).filter((e) => e.textContent.trim() === t || e.firstChild?.textContent?.trim() === t).sort((a, b) => ancho(b) - ancho(a))[0];
  const ancho = (e) => tarjetaDe(e)?.offsetWidth ?? 0;
  const tarjetaDe = (e) => { for (let x = e; x && x !== document.body; x = x.parentElement) { const s = getComputedStyle(x); if (parseFloat(s.borderTopLeftRadius) >= 12 && x.offsetWidth > 200 && !/rgba\\(0, 0, 0, 0\\)|transparent/.test(s.backgroundColor)) return x; } };
  const tarjeta = (t) => { const b = tarjetaDe(texto(t)).getBoundingClientRect(); return { x: b.left, y: b.top, left: b.left, top: b.top, right: b.right, bottom: b.bottom }; };
  const tabla = () => tarjetaDe(document.querySelector("table")).getBoundingClientRect();
  const fila = (n) => document.querySelectorAll("tbody tr")[n - 1].getBoundingClientRect().bottom - 1;
  const col = (t) => [...document.querySelectorAll("th")].find((e) => e.textContent.trim() === t).getBoundingClientRect().left;
`;
// El aviso de los seguimientos tapa 56 px y sale en todas: fuera antes de la foto.
const QUITAR_AVISO = `document.querySelector('[aria-label="Ocultar el aviso hasta mañana"]')?.click()`;
// Cada recorte abre su pantalla de cero, pulsa lo que diga `pulsar` —por el
// texto visible, en orden— y recorta la tarjeta que lleva `titulo`, o el panel
// lateral que empieza por la tarjeta de `panel`.
const RECORTES = [
  // Más estrecha que la app entera: la web la pone en una celda de 520 px, y a
  // lo ancho de Resultados las barras salían de un dedo de alto.
  { nombre: "horas", vista: "embudo", titulo: "A qué hora contestan más", ancho: 700 },
  { nombre: "hoy", vista: "agenda", titulo: "Hoy" },
  // La ficha de un negocio con web mala: sus fallos y sus señales.
  { nombre: "suweb", vista: "leads", pulsar: ["Web mala", "Asador Casa Julián"], titulo: "Su web" },
  { nombre: "enlace", vista: "leads", pulsar: ["Peluquería Carmen Vidal", "Venta"], titulo: "Enlace para enseñársela" },
  // El panel «Pendiente» de Correos: el agente, las respuestas y las secuencias.
  { nombre: "bandeja", vista: "email", pulsar: ["Pendiente"], panel: "Borradores automáticos" },
];

const temporal = mkdtempSync(join(tmpdir(), "arcia-capturas-"));
const dist = join(temporal, "dist");
mkdirSync(join(WEB, "fuentes/capturas"), { recursive: true });
mkdirSync(join(WEB, "fuentes/recortes"), { recursive: true });

console.log("Compilando la interfaz de la app…");
execSync(`npx vite build --outDir "${dist}" --emptyOutDir`, { cwd: APP, stdio: "ignore" });
// Con los términos de ahora aceptados: con los de antes, todas las capturas
// salen con la pantalla de «Los términos han cambiado».
const terminos = /VERSION_TERMINOS = "([^"]+)"/.exec(readFileSync(join(APP, "src/lib/terminos.ts"), "utf8"))[1];
const doble = readFileSync(join(WEB, "scripts/doble-de-tauri.js"), "utf8");
writeFileSync(join(dist, "doble.js"), doble.replace(/(terms_status: \{ version: )"[^"]+"/, `$1"${terminos}"`));
const indice = join(dist, "index.html");
writeFileSync(indice, readFileSync(indice, "utf8").replace("<head>", '<head><script src="/doble.js"></script>'));

const TIPOS = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".svg": "image/svg+xml" };
const servidor = createServer((req, res) => {
  let f = join(dist, decodeURIComponent(req.url.split("?")[0]));
  if (!existsSync(f) || statSync(f).isDirectory()) f = indice;
  res.writeHead(200, { "content-type": TIPOS[extname(f)] ?? "application/octet-stream" });
  createReadStream(f).pipe(res);
});
await new Promise((r) => servidor.listen(0, r));
const puertoWeb = servidor.address().port;

const puertoChrome = 9700 + Math.floor(Math.random() * 200);
const chrome = spawn(CHROME, [
  "--headless=new",
  `--remote-debugging-port=${puertoChrome}`,
  "--hide-scrollbars",
  `--user-data-dir=${join(temporal, "perfil")}`,
  "about:blank",
]);

let ws;
const pendientes = new Map();
let id = 0;
const cdp = (method, params = {}) =>
  new Promise((r) => {
    const n = ++id;
    pendientes.set(n, r);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evaluar = async (expression) =>
  (await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;

/** ¿Parte el borde de abajo de algún panel con scroll una caja visible? */
const CORTES = `(() => {
  const paneles = [...document.querySelectorAll("*")].filter((e) => {
    const s = getComputedStyle(e);
    return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 2;
  });
  const cortadas = [];
  for (const panel of paneles) {
    const fondo = panel.getBoundingClientRect().bottom;
    for (const e of panel.querySelectorAll("*")) {
      const b = e.getBoundingClientRect();
      if (b.height < 8 || b.width < 24 || b.top >= fondo - 1 || b.bottom <= fondo + 1) continue;
      const s = getComputedStyle(e);
      const tieneCaja =
        !/rgba\\(0, 0, 0, 0\\)|transparent/.test(s.backgroundColor) ||
        parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0 ||
        ["TR", "P", "SPAN", "H1", "H2", "H3", "H4", "BUTTON", "A", "TD", "LI", "IMG", "svg"].includes(e.tagName);
      if (tieneCaja) cortadas.push(e.tagName + " " + String(e.className).slice(0, 40));
    }
  }
  return cortadas;
})()`;

/** La caja de una tarjeta y su radio, en píxeles CSS. */
const cajaDe = (r) => `(() => {
  const tarjeta = (e) => {
    for (let x = e; x && x !== document.body; x = x.parentElement) {
      const s = getComputedStyle(x);
      if (parseFloat(s.borderTopLeftRadius) >= 12 && !/rgba\\(0, 0, 0, 0\\)|transparent/.test(s.backgroundColor)) return x;
    }
    return null;
  };
  let caja, fondo, derecha;
  ${
    r.panel
      ? `// El panel lateral desde la tarjeta que empieza por ese texto hasta la
         // última, sin el hueco vacío de debajo.
         const t = [...document.querySelectorAll("p, span")].find((e) => e.offsetParent && e.textContent.trim().startsWith(${JSON.stringify(r.panel)}));
         caja = tarjeta(t);
         const tarjetas = [...caja.parentElement.children].filter((e) => e.offsetParent);
         fondo = tarjetas[tarjetas.length - 1].getBoundingClientRect().bottom;
         derecha = Math.max(...tarjetas.map((e) => e.getBoundingClientRect().right));`
      : `// Entre todos los textos iguales, el de la tarjeta más grande: «Hoy»
         // sale también en la baldosa de la cabecera, y esa no es la que se quiere.
         // Se compara el primer y el último texto del elemento y no todo su texto:
         // el título del bloque lleva el contador o el icono pegados.
         // Nunca la barra de la izquierda: «Hoy» es también una de sus secciones,
         // y la barra entera es la tarjeta más grande de todas.
         caja = [...document.querySelectorAll("h1, h2, h3, h4, p, span, dt")]
           .filter((e) => e.offsetParent)
           .filter((e) => e.textContent.trim() === ${JSON.stringify(r.titulo)} || e.firstChild?.textContent?.trim() === ${JSON.stringify(r.titulo)} || e.lastChild?.textContent?.trim() === ${JSON.stringify(r.titulo)})
           .map(tarjeta)
           // La barra es el <aside> que lleva el <nav>; la ficha es otro <aside>.
           .filter((x) => x && !x.closest("aside")?.querySelector("nav"))
           .sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
         caja.scrollIntoView({ block: "center" });`
  }
  const b = caja.getBoundingClientRect();
  return { x: b.left, y: b.top, width: (derecha ?? b.right) - b.left, height: (fondo ?? b.bottom) - b.top, radio: parseFloat(getComputedStyle(caja).borderTopLeftRadius) };
})()`;

/** Pulsa el primer elemento visible con ese texto, como haría alguien. */
const pulsar = (texto) => `(() => {
  const t = ${JSON.stringify(texto)};
  const e = [...document.querySelectorAll("button, [role=tab], td, p, span, a")]
    // Un botón puede llevar algo más detrás: «Pendiente 1 interesado».
    .filter((x) => x.offsetParent && (x.textContent.trim() === t || (x.tagName === "BUTTON" && x.textContent.trim().startsWith(t))))[0];
  if (!e) return false;
  (e.closest("button, [role=tab], tr") || e).click();
  return true;
})()`;

async function abrir(vista, tema, alto, ancho = ANCHO) {
  await cdp("Emulation.setDeviceMetricsOverride", { width: ancho, height: alto, deviceScaleFactor: DENSIDAD, mobile: false });
  await cdp("Page.navigate", { url: `http://localhost:${puertoWeb}/?vista=${vista}&tema=${tema}` });
  await espera(4500);
  await evaluar(QUITAR_AVISO);
  await espera(500);
}

/** Pulsa lo de `PULSAR` y quita el foco, que dejaba un anillo en la foto. */
async function preparar(vista) {
  for (const t of PULSAR[vista] ?? []) {
    if (!(await evaluar(pulsar(t)))) throw new Error(`${vista}: no encuentro «${t}» para pulsar`);
    await espera(700);
  }
  if (ESCRIBIR[vista]) {
    const [hueco, texto] = ESCRIBIR[vista];
    await evaluar(`document.querySelector('input[placeholder="${hueco}"]').focus()`);
    await cdp("Input.insertText", { text: texto });
    await espera(500);
    for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  }
  await evaluar(`document.activeElement?.blur()`);
  await espera(300);
}

try {
  let pestanas = [];
  for (let i = 0; i < 60 && !pestanas.some((p) => p.type === "page"); i++) {
    try {
      pestanas = await (await fetch(`http://127.0.0.1:${puertoChrome}/json`)).json();
    } catch {}
    await espera(250);
  }
  ws = new WebSocket(pestanas.find((p) => p.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pendientes.has(m.id)) {
      pendientes.get(m.id)(m.result);
      pendientes.delete(m.id);
    }
  });

  // SONDA=scan: lista las tarjetas de esa pantalla con su posición y sale.
  // Sirve para ver por qué una pantalla no encuentra alto limpio.
  if (process.env.SONDA) {
    await abrir(process.env.SONDA, "claro", ALTO);
    console.log(
      await evaluar(`[...document.querySelectorAll(".card, table, [class*=bloque]")].map((e) => {
        const b = e.getBoundingClientRect();
        const t = (e.querySelector("h1, h2, h3, h4") || e).textContent.trim().slice(0, 32);
        return Math.round(b.left) + "," + Math.round(b.top) + " → " + Math.round(b.bottom) + "  " + t;
      }).join("\\n")`),
    );
    process.exit(0);
  }

  const vistas = process.env.SOLO ? process.env.SOLO.split(",").filter((v) => VISTAS.includes(v)) : VISTAS;
  for (const vista of vistas) {
    // El alto se busca con el tema claro y se reutiliza en el oscuro: la web
    // reserva un solo hueco por pantalla y los dos temas tienen que casar.
    let altoDeLaVista = null;
    for (const tema of TEMAS) {
      await abrir(vista, tema, altoDeLaVista ?? ALTO);
      await preparar(vista);
      // El alto limpio más cercano a 690: 690, 688, 692… hasta ±200.
      let elegido = altoDeLaVista;
      for (let d = 0; d <= 200 && elegido === null; d += 2) {
        for (const alto of d ? [ALTO - d, ALTO + d] : [ALTO]) {
          await cdp("Emulation.setDeviceMetricsOverride", { width: ANCHO, height: alto, deviceScaleFactor: DENSIDAD, mobile: false });
          await espera(120);
          if ((await evaluar(CORTES)).length === 0) {
            elegido = alto;
            break;
          }
        }
      }
      if (elegido === null) {
        elegido = ALTO;
        await cdp("Emulation.setDeviceMetricsOverride", { width: ANCHO, height: ALTO, deviceScaleFactor: DENSIDAD, mobile: false });
        await espera(300);
        console.log(`  AVISO ${vista}-${tema}: ningún alto sin cortes; queda cortado`, await evaluar(CORTES));
      }
      if (altoDeLaVista !== null) {
        const cortadas = await evaluar(CORTES);
        if (cortadas.length) console.log(`  AVISO ${vista}-${tema}: con el alto del claro corta`, cortadas.slice(0, 3));
      }
      altoDeLaVista = elegido;
      await espera(500);
      const { data } = await cdp("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(WEB, `fuentes/capturas/${vista}-${tema}.png`), Buffer.from(data, "base64"));
      console.log(`  ${vista}-${tema}: ${ANCHO * DENSIDAD}×${Math.round(elegido * DENSIDAD)}`);
    }
    if (process.env.MOVIL === "no") continue;
    const movil = MOVIL[vista];
    for (const tema of TEMAS) {
      await abrir(vista, tema, movil.alto, movil.ancho);
      await preparar(vista);
      const c = await evaluar(`(() => { ${AYUDAS} const c = ${movil.caja}; return { x: c.x, y: c.y, width: c.right - c.x, height: c.bottom - c.y }; })()`);
      if (!c) throw new Error(`${vista}-movil: no encuentro el trozo`);
      const foto = await cdp("Page.captureScreenshot", { format: "png", clip: { ...c, scale: 1.25 } });
      writeFileSync(join(WEB, `fuentes/capturas/${vista}-movil-${tema}.png`), Buffer.from(foto.data, "base64"));
      console.log(`  ${vista}-movil-${tema}: ${Math.round(c.width)}×${Math.round(c.height)} px CSS`);
    }
  }

  const radios = {};
  const recortes = process.env.RECORTE
    ? RECORTES.filter((r) => process.env.RECORTE.split(",").includes(r.nombre))
    : process.env.SOLO
      ? []
      : RECORTES;
  for (const r of recortes) {
    for (const tema of TEMAS) {
      await abrir(r.vista, tema, 1300, r.ancho ?? ANCHO_RECORTES);
      for (const texto of r.pulsar ?? []) {
        if (!(await evaluar(pulsar(texto)))) throw new Error(`${r.nombre}: no encuentro «${texto}» para pulsar`);
        await espera(1500);
      }
      const caja = await evaluar(cajaDe(r));
      if (!caja) throw new Error(`${r.nombre}: no encuentro la tarjeta`);
      await espera(500);
      const recorte = await cdp("Page.captureScreenshot", {
        format: "png",
        clip: { x: caja.x, y: caja.y, width: caja.width, height: caja.height, scale: 1 },
      });
      writeFileSync(join(WEB, `fuentes/recortes/${r.nombre}-${tema}.png`), Buffer.from(recorte.data, "base64"));
      radios[r.nombre] = Math.round(caja.radio * DENSIDAD);
      console.log(`    recorte ${r.nombre}-${tema}: ${Math.round(caja.width * DENSIDAD)}×${Math.round(caja.height * DENSIDAD)}`);
    }
  }
  // Se mezcla con lo que había: con RECORTE=hoy, los radios de los recortes que
  // no se han rehecho no pueden perderse.
  const rutaRadios = join(WEB, "fuentes/recortes/radios.json");
  const previos = existsSync(rutaRadios) ? JSON.parse(readFileSync(rutaRadios, "utf8")) : {};
  writeFileSync(rutaRadios, `${JSON.stringify({ ...previos, ...radios }, null, 2)}\n`);
  ws.close();
} finally {
  chrome.kill();
  servidor.close();
  await espera(800);
  rmSync(temporal, { recursive: true, force: true });
}
