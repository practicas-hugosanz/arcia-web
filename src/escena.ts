/**
 * La escena de la portada: un pueblo visto desde arriba, hecho de puntos.
 *
 * Cada punto es un negocio. Un anillo sale del centro y recorre el pueblo, y a
 * su paso se encienden en cian y se levantan los que no tienen web. Es lo que
 * hace la app —rastrear una zona y apartar a quien le falta la web—, y el
 * anillo es el arco del nombre.
 *
 * Encima van dos cosas en HTML, porque los puntos solos no decían qué eran:
 * unas fichas que salen sobre algunos negocios cuando se encienden, con su
 * nombre y su nota, y el contador del escaneo, que sube al ritmo del anillo
 * como sube el de la app.
 *
 * Todo el pueblo va en un único `Points` con un shader propio: miles de puntos
 * en una sola llamada de dibujo. Se para cuando la portada sale de la pantalla
 * o la pestaña se oculta, y con movimiento reducido se pinta un solo fotograma
 * con el barrido ya hecho.
 */

import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  ColorManagement,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  NormalBlending,
  PerspectiveCamera,
  Points,
  RingGeometry,
  Scene,
  ShaderMaterial,
  Vector3,
  WebGLRenderer,
} from "three";

// El shader escribe el color tal cual, sin pasar a sRGB al final. Con la
// gestión de color encendida, `Color("#00c7fb")` se guarda en lineal y el cian
// de la marca salía azul oscuro. Apagada, lo que entra es lo que se pinta.
ColorManagement.enabled = false;

const RADIO = 7.2;
const ALCANCE = RADIO * 1.35; // hasta dónde llega el anillo
const CICLO = 9; // segundos por barrido
const BARRIDO = 6.2; // de ellos, lo que tarda el anillo en cruzar el pueblo

/** Lo que dice el contador al acabar, como una búsqueda normal de la app. */
const FICHAS = 60;

/**
 * Los negocios de las fichas. Inventados, con la forma de los que salen de
 * verdad: oficio y nombre propio, y una nota de Google creíble.
 */
const NEGOCIOS: [string, string][] = [
  ["Peluquería Nuria Estilistas", "4,7"],
  ["Taller Hermanos Ruiz", "4,4"],
  ["Floristería La Camelia", "4,9"],
  ["Panadería Horno San José", "4,3"],
  ["Carpintería Martínez", "4,6"],
  ["Fisioterapia Movimiento", "4,9"],
  ["Autoescuela Vía Libre", "4,5"],
  ["Óptica Visión Clara", "4,8"],
  ["Tintorería Colón", "4,2"],
  ["Clínica Dental Sonríe", "4,8"],
];

/** Números al azar repetibles: el pueblo sale igual en cada visita. */
function azar(semilla: number) {
  let s = semilla >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pueblo = {
  geometria: BufferGeometry;
  posiciones: number[];
  distancias: number[];
  /** Índices de los negocios sin web. */
  sinWeb: number[];
  /** Distancias ordenadas, para contar cuántos ha cruzado ya el anillo. */
  todasOrdenadas: Float32Array;
  sinWebOrdenadas: Float32Array;
};

function pueblo(): Pueblo {
  const r = azar(20260914);
  const posiciones: number[] = [];
  const marcas: number[] = [];
  const aleatorio: number[] = [];
  const distancias: number[] = [];
  const sinWeb: number[] = [];
  const paso = 0.13;
  const lado = Math.ceil(RADIO / paso);

  for (let i = -lado; i <= lado; i++) {
    for (let j = -lado; j <= lado; j++) {
      // Calles: cada pocas filas y columnas no hay nada, y una avenida en
      // diagonal. Sin calles, una rejilla de puntos es un tejido, no un pueblo.
      if (i % 9 === 0 || j % 7 === 0) continue;
      if (Math.abs(i - j * 0.75 - 6) < 1.2) continue;

      const x = i * paso + (r() - 0.5) * 0.05;
      const z = j * paso + (r() - 0.5) * 0.05;
      const d = Math.hypot(x, z);
      // Borde irregular y menos densidad hacia fuera, como un casco urbano.
      const borde = RADIO * (0.78 + 0.22 * Math.sin(Math.atan2(z, x) * 3 + 1.3) * 0.5 + 0.11);
      if (d > borde) continue;
      if (r() > 1 - (d / borde) * 0.62) continue;
      // Solares vacíos.
      if (r() < 0.12) continue;

      const esSinWeb = r() < 0.19;
      if (esSinWeb) sinWeb.push(distancias.length);
      posiciones.push(x, 0, z);
      marcas.push(esSinWeb ? 1 : 0);
      aleatorio.push(r());
      distancias.push(d);
    }
  }

  const geometria = new BufferGeometry();
  geometria.setAttribute("position", new Float32BufferAttribute(posiciones, 3));
  geometria.setAttribute("aSinWeb", new Float32BufferAttribute(marcas, 1));
  geometria.setAttribute("aAzar", new Float32BufferAttribute(aleatorio, 1));
  geometria.setAttribute("aDistancia", new Float32BufferAttribute(distancias, 1));

  return {
    geometria,
    posiciones,
    distancias,
    sinWeb,
    todasOrdenadas: Float32Array.from(distancias).sort(),
    sinWebOrdenadas: Float32Array.from(sinWeb.map((i) => distancias[i])).sort(),
  };
}

/** Cuántos valores de una lista ordenada son menores que `r`. */
function contar(ordenadas: Float32Array, r: number) {
  let bajo = 0;
  let alto = ordenadas.length;
  while (bajo < alto) {
    const medio = (bajo + alto) >> 1;
    if (ordenadas[medio] < r) bajo = medio + 1;
    else alto = medio;
  }
  return bajo;
}

const vertice = /* glsl */ `
  attribute float aSinWeb;
  attribute float aAzar;
  attribute float aDistancia;
  uniform float uTiempo;
  uniform float uBarrido;
  uniform float uVisible;
  uniform float uPixel;
  uniform float uTamano;
  uniform float uRealce;
  varying float vEncendido;
  varying float vAnillo;

  void main() {
    vec3 p = position;
    float detras = uBarrido - aDistancia;
    float anillo = exp(-pow((aDistancia - uBarrido) * 2.6, 2.0));
    float encendido = aSinWeb * smoothstep(0.0, 0.7, detras) * uVisible;

    p.y += encendido * (0.22 + 0.07 * sin(uTiempo * 1.7 + aAzar * 6.2831));
    p.y += anillo * 0.1;

    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uTamano * uPixel * (1.0 + encendido * uRealce + anillo * 0.7) * (7.0 / -mv.z);

    vEncendido = encendido;
    vAnillo = anillo;
  }
`;

const fragmento = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uMarca;
  uniform float uAlfaBase;
  varying float vEncendido;
  varying float vAnillo;

  void main() {
    float d = length(gl_PointCoord - 0.5);
    if (d > 0.5) discard;
    float suave = smoothstep(0.5, 0.32, d);
    float mezcla = clamp(vEncendido + vAnillo * 0.55, 0.0, 1.0);
    vec3 color = mix(uBase, uMarca, mezcla);
    float alfa = suave * mix(uAlfaBase, 1.0, clamp(vEncendido + vAnillo * 0.8, 0.0, 1.0));
    gl_FragColor = vec4(color, alfa);
  }
`;

export type Escena = {
  /** 0 arriba del todo, 1 cuando la portada ya ha salido por arriba. */
  progreso(p: number): void;
  destruir(): void;
};

type Ficha = { el: HTMLElement; indice: number; nombre: string; nota: string };

export function montar(lienzo: HTMLCanvasElement, reducido: boolean): Escena | null {
  let render: WebGLRenderer;
  try {
    render = new WebGLRenderer({ canvas: lienzo, antialias: false, alpha: true, powerPreference: "low-power" });
  } catch {
    return null;
  }
  const oscuro = window.matchMedia("(prefers-color-scheme: dark)");
  const contenedor = lienzo.parentElement!;
  const capa = contenedor.querySelector<HTMLElement>("[data-escena-capa]");
  const contadorLeidas = contenedor.querySelector<HTMLElement>("[data-escaneo-leidas]");
  const contadorSinWeb = contenedor.querySelector<HTMLElement>("[data-escaneo-sinweb]");

  const escena = new Scene();
  const camara = new PerspectiveCamera(38, 1, 0.1, 100);
  const desde = new Vector3(0, 12.5, 15.5);
  const hasta = new Vector3(0, 7.5, 9);

  /**
   * Cuánto se echa atrás la cámara en una pantalla estrecha.
   *
   * El fov de una `PerspectiveCamera` es el vertical: lo que se ve de ancho
   * sale de multiplicarlo por el aspecto. Con 38° y 1440×900 entran 57,8° de
   * ancho; en un móvil de 390×523 entran 28,8°, la mitad justa. El pueblo es
   * un disco ancho, así que ahí salía recortado por los lados y pegado a los
   * dos bordes: es lo que se veía apretado, y no tenía que ver con el alto del
   * hueco sino con el aspecto.
   *
   * Compensarlo del todo (`REF / aspecto`) deja el pueblo diminuto en el
   * centro, porque también se aleja en vertical, que es donde sobra sitio.
   * La raíz cuadrada se queda a medio camino: a 390×523 son 1,32, el pueblo
   * mengua un tercio y aparece margen a los lados sin que el barrido del
   * anillo pierda tamaño.
   */
  const REF = 1.3;
  /**
   * Y en el móvil la cámara se acerca, en vez de alejarse.
   *
   * Desde que el pueblo tiene su propia fila —unos 211 px en un teléfono de
   * 390—, lo que lo hace pequeño es que su tamaño en pantalla sale del alto
   * del lienzo, no del ancho: a la distancia de siempre medía 205 px de ancho
   * en una pantalla de 390 y parecía un adorno. Acercando la cámara al 66 % de
   * su distancia mide 334 (medido), como cuando la escena ocupaba la portada
   * entera, y se sale un poco por arriba y por abajo: por eso la máscara
   * difumina por los dos lados y no solo por abajo.
   *
   * El 2026-12-07 la fila pasó a 270–360 px y la cámara al 52 %: el pueblo se
   * sale por los lados y se funde, como en el ordenador, en vez de verse
   * entero como un disco pequeño («queda muy comprimido»).
   */
  const ZOOM_MOVIL = 0.52;
  /**
   * Y sube el encuadre un 23,2 % del alto. El pueblo no cae en el centro del
   * lienzo —la cámara lo mira desde arriba y en picado—, y al acercarla se
   * iba hacia abajo: medido, el centro del disco quedaba en 154 de una fila de
   * 211. Con esto queda en 100.
   */
  const SUBE_MOVIL = 0.232;
  /**
   * Medido el 2026-09-22, con la escena ya en su propia fila del móvil: el
   * pueblo ocupa el 66 % del alto del lienzo y acaba al 90 %, sea cual sea el
   * hueco. O sea que cabe entero mientras la fila no baje de 200 px, que es lo
   * que asegura la rejilla. No hace falta echar la cámara atrás por lo ancho:
   * lo que se probó —compensar el aspecto— dejaba el pueblo en 105 px dentro
   * de una banda de 200 y parecía una mancha. Lo que lo recortaba era el
   * difuminado, que empezaba al 62 %.
   */
  let retirada = 1;
  const recalcularRetirada = () => {
    retirada = ancho >= 1024 ? (camara.aspect < REF ? Math.sqrt(REF / camara.aspect) : 1) : ZOOM_MOVIL;
  };
  /** La cámara en su punto del vuelo, ya retirada si la pantalla es estrecha. */
  const colocar = (avance: number) => {
    camara.position.lerpVectors(desde, hasta, avance).multiplyScalar(retirada);
    camara.lookAt(0, 0, 0);
  };
  camara.position.copy(desde);
  camara.lookAt(0, 0, 0);

  const grupo = new Group();
  escena.add(grupo);

  const datos = pueblo();
  const material = new ShaderMaterial({
    vertexShader: vertice,
    fragmentShader: fragmento,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTiempo: { value: 0 },
      uBarrido: { value: reducido ? ALCANCE : 0 },
      uVisible: { value: 1 },
      uPixel: { value: 1 },
      // A la distancia de la cámara (unas 16 unidades) sale un punto de unos
      // 3,5 px, y los encendidos rondan los 9. Con 2,2 salía de 1 px y no se
      // veía el pueblo.
      uTamano: { value: 8 },
      // Cuánto engorda un negocio encendido. Ver `encajar`.
      uRealce: { value: 1.5 },
      uBase: { value: new Color() },
      uMarca: { value: new Color("#00c7fb") },
      uAlfaBase: { value: 0.5 },
    },
  });
  const puntos = new Points(datos.geometria, material);
  grupo.add(puntos);

  const materialAnillo = new MeshBasicMaterial({ color: "#00c7fb", transparent: true, opacity: 0, depthWrite: false });
  const anillo = new Mesh(new RingGeometry(0.985, 1, 160), materialAnillo);
  anillo.rotation.x = -Math.PI / 2;
  anillo.position.y = 0.02;
  grupo.add(anillo);

  let ancho = 0;
  let alto = 0;

  /* --- Las fichas ---------------------------------------------------------- */

  const proyectado = new Vector3();
  /** Dónde cae en pantalla el negocio `i`, en píxeles del contenedor. */
  const aPantalla = (i: number) => {
    proyectado
      .set(datos.posiciones[i * 3], 0.3, datos.posiciones[i * 3 + 2])
      .applyMatrix4(grupo.matrixWorld)
      .project(camara);
    return { x: ((proyectado.x + 1) / 2) * ancho, y: ((1 - proyectado.y) / 2) * alto, delante: proyectado.z < 1 };
  };

  // La zona donde una ficha se puede leer entera. Se mide sobre el punto, y la
  // tarjeta sale centrada encima de él, así que los márgenes guardan media
  // tarjeta a cada lado. En escritorio, lejos del difuminado que deja leer el
  // titular y por encima del contador; en móvil, por debajo del contador, que
  // va arriba.
  // Entre 1024 y 1280 px el titular ocupa más de media pantalla: ahí la zona
  // empieza más a la derecha o la primera ficha tapaba «clientes».
  //
  // En móvil la franja se mide contra lo que tiene encima y debajo —el
  // contador y el titular— y no en fracciones del lienzo: el hueco entre esos
  // dos no crece al mismo ritmo que la pantalla. Con fracciones, a 320×700
  // salía una tarjeta metida detrás del contador y otra encima de «Encuentra
  // clientes», mientras que a 390×844 quedaban bien. Si en un teléfono muy
  // bajo no cabe ninguna, no sale ninguna: es mejor que verlas pisando el
  // texto.
  /** Lo que ocupa una ficha por encima de su punto: la tarjeta y su hilo. */
  const altoTarjeta = () => (ancho >= 1024 ? 76 : 60);
  /**
   * Lo que se respeta por arriba y por abajo, contra el contador y el titular.
   *
   * Se probó a bajarlo a 22 para ver si entraba una ficha más en las pantallas
   * justas y no cambió ninguna cuenta —ni a 360×780 ni a 375×667—, así que se
   * queda en 30: la misma ficha con más aire alrededor.
   */
  const AIRE = 30;
  let franja = { y0: 0, y1: 0 };
  const medirFranja = () => {
    const r = lienzo.getBoundingClientRect();
    // En el teléfono el contador no se pinta: un elemento con `display: none`
    // devuelve una caja de ceros, y sin esto el techo salía negativo.
    const caja = contenedor.querySelector(".escaneo")?.getBoundingClientRect();
    const contador = caja && caja.height > 0 ? caja : null;
    const titulo = document.querySelector(".hero-titulo")?.getBoundingClientRect();
    // La tarjeta se dibuja encima de su punto, así que arriba hay que guardar
    // su alto entero; abajo basta con el hilo que la une al punto.
    // Sin contador el techo es el borde de arriba, no un quinto del lienzo: ese
    // 0,2 era el apaño de cuando en el móvil siempre había contador, y en el
    // teléfono se comía 42 de los 211 px de la fila —justo los que faltaban
    // para que cupieran dos fichas—.
    // En el teléfono el contador va abajo, al pie del pueblo (2026-12-07): ahí
    // no marca el techo sino el suelo de la franja.
    const abajo = contador ? contador.top - r.top > alto / 2 : false;
    const techo = contador && !abajo ? contador.bottom - r.top : 0;
    // Tope en el borde del lienzo: en el móvil el pueblo ya no está debajo del
    // texto, sino en su propia fila encima, así que el titular cae fuera y sin
    // el tope la franja se salía por abajo con las fichas dentro.
    const suelo = Math.min(titulo ? titulo.top - r.top : alto * 0.8, alto, contador && abajo ? contador.top - r.top : alto);
    // El aire de arriba guarda el contador; cuando no se pinta —el teléfono—
    // basta con no pegar la tarjeta al borde, y esos 20 px de más son los que
    // dejan cabar dos fichas en vez de una.
    franja = { y0: techo + altoTarjeta() + (contador && !abajo ? AIRE : 10), y1: suelo - (abajo ? 16 : AIRE) };
  };
  const base = () =>
    ancho >= 1280
      ? { x0: ancho * 0.63, x1: ancho * 0.88, y0: alto * 0.22, y1: alto * 0.74 }
      : ancho >= 1024
        ? { x0: ancho * 0.74, x1: ancho * 0.88, y0: alto * 0.3, y1: alto * 0.74 }
        : { x0: ancho * 0.24, x1: ancho * 0.74, y0: franja.y0, y1: franja.y1 };

  // El pueblo gira despacio, y en lo que tarda el anillo en llegar a un
  // negocio su punto se mueve decenas de píxeles. Si se exigía la misma zona
  // al elegir y al enseñar, las fichas de los bordes salían de ella antes de
  // encenderse: en la primera pasada solo se veían 2 de 4 (medido). Por eso se
  // elige con margen hacia dentro y se enseña con holgura hacia fuera, salvo
  // por la izquierda, que es donde está el titular.
  const MARGEN = 70;
  const HOLGURA = 90;
  const zonaParaElegir = () => {
    const z = base();
    // En móvil la zona mide unos 140 px de ancho: el margen no puede comérsela.
    // Y ahí se usa uno fijo y pequeño: el ancho se abrió de 0,32–0,68 a
    // 0,24–0,74 para que haya de dónde elegir, y un margen de la cuarta parte
    // se comía lo abierto y devolvía las fichas al centro. La deriva del giro
    // es hacia la derecha —60 px en un barrido, medidos—, y por ese lado ya la
    // aguanta la holgura de `zona()`.
    const m = ancho >= 1024 ? Math.min(MARGEN, (z.x1 - z.x0) / 4) : 24;
    return { x0: z.x0 + m, x1: z.x1 - m, y0: z.y0 + m * 0.5, y1: z.y1 - m * 0.5 };
  };
  const zona = () => {
    const z = base();
    // La holgura de 90 px vale donde sobra sitio. En móvil la franja está
    // medida contra el contador y el titular: estirarla 90 px es volver a
    // pisarlos, así que ahí se deja solo lo justo para que una ficha no
    // desaparezca por moverse su punto mientras el anillo llega.
    const suelta = ancho >= 1024 ? HOLGURA : 24;
    return {
      x0: z.x0,
      x1: Math.min(z.x1 + HOLGURA, ancho - 110),
      y0: Math.max(z.y0 - suelta, 80),
      y1: Math.min(z.y1 + suelta, alto - 30),
    };
  };
  const dentro = (p: { x: number; y: number }, z: { x0: number; x1: number; y0: number; y1: number }) =>
    p.x > z.x0 && p.x < z.x1 && p.y > z.y0 && p.y < z.y1;

  let fichas: Ficha[] = [];
  let tanda = 0;

  /**
   * Elige sobre qué negocios salen fichas en este barrido: repartidos por la
   * distancia al centro, para que se enciendan uno detrás de otro, y separados
   * en pantalla para que no se pisen.
   */
  const elegir = () => {
    if (!capa || !ancho) return;
    // La cámara solo recalcula su matriz al dibujar. Sin esto, en la primera
    // pasada —antes del primer dibujado— todos los negocios se proyectaban
    // fuera de la pantalla y no salía ninguna ficha hasta la segunda vuelta.
    camara.updateMatrixWorld();
    grupo.updateMatrixWorld();
    const z = zonaParaElegir();
    const cuantas = ancho >= 1024 ? 4 : 2;
    const candidatos = datos.sinWeb
      .map((i) => ({ i, d: datos.distancias[i], p: aPantalla(i) }))
      .filter((c) => c.p.delante && dentro(c.p, z) && c.d > 0.8)
      .sort((a, b) => a.d - b.d);

    // Dos fichas se pisan si están cerca en horizontal Y en vertical: una
    // encima de otra caben. Exigir distancia en línea recta dejaba en móvil y a
    // 1024 px una sola ficha, porque la zona es estrecha.
    // 96 y no 78: una ficha mide unos 58 px de alto, y con el giro del pueblo
    // dos que empezaban separadas acababan tocándose. En móvil la tarjeta es
    // más baja —47 px— y la franja donde caben mide unos 160: con 96 solo
    // entraba una, que es lo que se veía.
    // 64 en el móvil: la tarjeta mide 47 px de alto, así que dos separadas 64
    // se quedan a 17 de aire y aguantan la deriva del giro. Con los 76 de
    // antes no entraba la segunda en la franja, que ahí mide 87 px.
    const aparte = ancho >= 1024 ? 96 : 64;
    const libre = (c: (typeof candidatos)[number], elegidos: typeof candidatos) =>
      elegidos.every((e) => Math.abs(e.p.x - c.p.x) > 210 || Math.abs(e.p.y - c.p.y) > aparte);

    const elegidos: typeof candidatos = [];
    for (let k = 0; k < cuantas && candidatos.length; k++) {
      // Primero, uno de su tramo de distancia, para que se enciendan uno
      // detrás de otro; si ahí no cabe ninguno, cualquiera que no se pise.
      const desdeAqui = Math.floor((candidatos.length * k) / cuantas);
      const hastaAqui = Math.floor((candidatos.length * (k + 1)) / cuantas);
      const tramo = candidatos.slice(desdeAqui, hastaAqui).filter((c) => libre(c, elegidos));
      // Del tramo no se coge siempre el de en medio, sino uno distinto en cada
      // barrido. Con el de en medio las fichas salían barrido tras barrido en
      // los mismos dos puntos —medido a 390×844: y=220 y y=305 en las tres
      // pasadas seguidas—, y lo único que cambiaba era el nombre. `tanda` ya
      // cuenta las fichas que se han enseñado, así que sirve de turno y la
      // escena sigue siendo la misma en cada carga: nada de azar, que estas
      // páginas se fotografían.
      const elegido =
        tramo[(tanda + k) % tramo.length] ??
        candidatos.find((c) => !elegidos.includes(c) && libre(c, elegidos));
      if (elegido) elegidos.push(elegido);
    }
    elegidos.sort((a, b) => a.d - b.d);

    capa.replaceChildren();
    fichas = elegidos.map((c, k) => {
      const [nombre, nota] = NEGOCIOS[(tanda + k) % NEGOCIOS.length];
      const el = document.createElement("div");
      el.className = "ficha";
      el.innerHTML = `<div class="ficha-tarjeta"><p class="ficha-nombre"></p><p class="ficha-meta"><span class="ficha-sinweb">Sin web</span><span class="ficha-nota"></span></p></div>`;
      el.querySelector(".ficha-nombre")!.textContent = nombre;
      el.querySelector(".ficha-nota")!.textContent = `${nota} en Google`;
      capa.append(el);
      return { el, indice: c.i, nombre, nota };
    });
    tanda += elegidos.length;
  };

  const colocarFichas = (barrido: number, visible: number) => {
    const z = zona();
    for (const f of fichas) {
      const p = aPantalla(f.indice);
      const encendida = barrido > datos.distancias[f.indice] + 0.35 && visible > 0.6 && p.delante && dentro(p, z);
      f.el.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
      f.el.classList.toggle("visible", encendida);
    }
  };

  /* --- El contador ---------------------------------------------------------- */

  let ultimoLeidas = -1;
  let ultimoSinWeb = -1;
  const contarEscaneo = (barrido: number) => {
    const total = datos.distancias.length;
    const leidas = Math.round((contar(datos.todasOrdenadas, barrido) / total) * FICHAS);
    const sinWeb = Math.round((contar(datos.sinWebOrdenadas, barrido) / total) * FICHAS);
    // Solo se toca el DOM cuando cambia la cifra, no en cada fotograma.
    if (contadorLeidas && leidas !== ultimoLeidas) contadorLeidas.textContent = String((ultimoLeidas = leidas));
    if (contadorSinWeb && sinWeb !== ultimoSinWeb) contadorSinWeb.textContent = String((ultimoSinWeb = sinWeb));
  };

  /* --- Colores, tamaño y puntero ------------------------------------------- */

  // Los colores salen de la paleta de la página, así que siguen al tema del
  // sistema sin duplicar valores aquí.
  const colores = () => {
    const css = getComputedStyle(document.documentElement);
    material.uniforms.uBase.value.set(css.getPropertyValue("--escena-punto").trim() || "#9c9a96");
    material.uniforms.uAlfaBase.value = oscuro.matches ? 0.42 : 0.55;
    material.blending = oscuro.matches ? AdditiveBlending : NormalBlending;
    material.needsUpdate = true;
    if (reducido) dibujar(0);
  };

  // En escritorio el pueblo va a la derecha: el titular vive a la izquierda.
  // En móvil, centrado y por encima del texto.
  const encajar = () => {
    ancho = lienzo.clientWidth;
    alto = lienzo.clientHeight;
    if (!ancho || !alto) return;
    // En el móvil, a 1,5: los puntos no lo notan y el scroll va más suelto
    // (una auditoría del 18/11/2026 vio el navegador atascarse al bajar).
    const dpr = Math.min(window.devicePixelRatio, ancho < 768 ? 1.5 : 2);
    render.setPixelRatio(dpr);
    render.setSize(ancho, alto, false);
    material.uniforms.uPixel.value = dpr;
    camara.aspect = ancho / alto;
    recalcularRetirada();
    // El tamaño del punto sale de `7 / -mv.z`, o sea que crece cuando la
    // cámara se acerca: con el acercamiento del móvil los puntos salían el
    // doble de gordos que por la mañana y el pueblo se veía emborronado en vez
    // de limpio. Multiplicando por la retirada, lo que se ve mide lo mismo
    // esté la cámara donde esté. El 6 del móvil y el 8 del escritorio son la
    // proporción de punto contra pueblo de cada sitio: el pueblo del móvil
    // mide 334 px de ancho y el del escritorio 880.
    material.uniforms.uTamano.value = (ancho >= 1024 ? 8 : 6) * retirada;
    // Y el encendido engorda menos en el móvil. Los mismos 600 puntos caben
    // ahí en un pueblo de 334 px de ancho en vez de 880, o sea siete veces más
    // apretados por centímetro: con el realce del escritorio, dos negocios
    // vecinos encendidos se fundían en una mancha —y encima en oscuro la
    // mezcla es aditiva, así que donde se tocan brilla el doble—.
    material.uniforms.uRealce.value = ancho >= 1024 ? 1.5 : 0.9;
    medirFranja();
    if (ancho >= 1024) camara.setViewOffset(ancho, alto, -ancho * 0.27, alto * 0.03, ancho, alto);
    else camara.setViewOffset(ancho, alto, 0, alto * SUBE_MOVIL, ancho, alto);
    camara.updateProjectionMatrix();
    if (reducido) {
      // La cámara antes de elegir, o las fichas se colocan con la posición sin
      // retirar y la de después: con movimiento reducido no hay más fotogramas
      // que arreglen el desajuste.
      colocar(0);
      elegir();
      dibujar(0);
    }
  };

  let puntero = { x: 0, y: 0 };
  const suave = { x: 0, y: 0 };
  const alMover = (e: PointerEvent) => {
    puntero = { x: (e.clientX / window.innerWidth) * 2 - 1, y: (e.clientY / window.innerHeight) * 2 - 1 };
  };

  /* --- El fotograma --------------------------------------------------------- */

  let avance = 0;
  let faseAnterior = Infinity;
  function dibujar(t: number) {
    let barrido = ALCANCE;
    let visible = 1;
    if (!reducido) {
      const fase = t % CICLO;
      const nuevaVuelta = fase < faseAnterior;
      faseAnterior = fase;

      barrido = Math.min(fase / BARRIDO, 1) * ALCANCE;
      // Al final de cada ciclo se apagan despacio antes del siguiente barrido.
      visible = fase > CICLO - 0.9 ? (CICLO - fase) / 0.9 : 1;
      material.uniforms.uTiempo.value = t;
      material.uniforms.uBarrido.value = barrido;
      material.uniforms.uVisible.value = visible;
      anillo.scale.setScalar(Math.max(barrido, 0.001));
      materialAnillo.opacity = fase < BARRIDO ? 0.55 * (1 - barrido / ALCANCE) : 0;

      suave.x += (puntero.x - suave.x) * 0.04;
      suave.y += (puntero.y - suave.y) * 0.04;
      grupo.rotation.y = t * 0.035 + suave.x * 0.18;
      grupo.rotation.x = suave.y * 0.05;

      // Empieza un barrido nuevo: fichas nuevas, sobre otros negocios. Se
      // eligen con la cámara ya colocada para este fotograma.
      if (nuevaVuelta) {
        colocar(avance);
        elegir();
      }
    }
    colocar(avance);
    grupo.updateMatrixWorld();
    render.render(escena, camara);
    colocarFichas(barrido, visible);
    contarEscaneo(barrido);
  }

  let enPantalla = true;
  let pedido = 0;
  const inicio = performance.now();
  const bucle = () => {
    pedido = 0;
    if (!enPantalla || document.hidden) return;
    dibujar((performance.now() - inicio) / 1000);
    pedido = requestAnimationFrame(bucle);
  };
  const arrancar = () => {
    if (!reducido && !pedido && enPantalla && !document.hidden) pedido = requestAnimationFrame(bucle);
  };

  const observador = new IntersectionObserver(([entrada]) => {
    enPantalla = entrada.isIntersecting;
    arrancar();
  });
  observador.observe(lienzo);
  const tamano = new ResizeObserver(encajar);
  tamano.observe(lienzo);
  document.addEventListener("visibilitychange", arrancar);
  oscuro.addEventListener("change", colores);
  if (!reducido) window.addEventListener("pointermove", alMover, { passive: true });

  encajar();
  colores();
  arrancar();
  // El titular mide otra cosa con la tipografía ya cargada, y de él sale el
  // suelo de la franja: sin esto la primera tanda de fichas se coloca contra
  // un titular más corto del que se acaba viendo.
  document.fonts?.ready.then(encajar);

  return {
    progreso(p) {
      avance = Math.min(Math.max(p, 0), 1);
      if (reducido) dibujar(0);
    },
    destruir() {
      cancelAnimationFrame(pedido);
      observador.disconnect();
      tamano.disconnect();
      document.removeEventListener("visibilitychange", arrancar);
      oscuro.removeEventListener("change", colores);
      window.removeEventListener("pointermove", alMover);
      capa?.replaceChildren();
      datos.geometria.dispose();
      material.dispose();
      anillo.geometry.dispose();
      materialAnillo.dispose();
      render.dispose();
    },
  };
}
