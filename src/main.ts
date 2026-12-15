import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import type { Escena } from "./escena";
import { montarSimulacion } from "./simulacion";

gsap.registerPlugin(ScrollTrigger);

const reducido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const $ = <T extends Element = HTMLElement>(sel: string, raiz: ParentNode = document) => raiz.querySelector<T>(sel);
const $$ = <T extends Element = HTMLElement>(sel: string, raiz: ParentNode = document) => [...raiz.querySelectorAll<T>(sel)];

/* --- La escena 3D ---------------------------------------------------------
 * Se carga después de pintar la página: three.js es lo más pesado de la web y
 * el titular no puede esperarle. Quien pide ahorrar datos no la descarga. */
let escena: Escena | null = null;
const lienzo = $<HTMLCanvasElement>("[data-escena]");
const ahorro = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
if (lienzo && !ahorro) {
  const cargar = () =>
    import("./escena").then(({ montar }) => {
      escena = montar(lienzo, reducido);
      if (escena) lienzo.closest(".hero-escena")?.classList.add("lista");
    });
  if ("requestIdleCallback" in window) window.requestIdleCallback(() => void cargar(), { timeout: 1200 });
  else setTimeout(() => void cargar(), 300);
}

/* --- La cabecera se aparta al bajar y vuelve al subir ---------------------- */
const nav = $("[data-nav]");
if (nav) {
  ScrollTrigger.create({
    start: 0,
    end: "max",
    onUpdate(self) {
      const abajo = self.scroll() > 12;
      nav.classList.toggle("con-fondo", abajo);
      nav.classList.toggle("oculta", self.direction === 1 && self.scroll() > 240);
    },
  });
}

/* --- «Cómo funciona» y el menú del móvil ---------------------------------- */
// Con ratón, «Cómo funciona» lo abre el CSS al pasar; esto es para el dedo y el
// teclado. Se cierran al pulsar fuera, al elegir, con Escape y al salir el foco.
for (const grupo of document.querySelectorAll<HTMLElement>("[data-desplegable]")) {
  const boton = grupo.querySelector<HTMLButtonElement>("button[aria-expanded]");
  if (!boton) continue;
  const poner = (abierto: boolean) => {
    grupo.toggleAttribute("data-abierto", abierto);
    boton.setAttribute("aria-expanded", String(abierto));
  };
  boton.addEventListener("click", () => poner(!grupo.hasAttribute("data-abierto")));
  document.addEventListener("click", (e) => {
    if (!grupo.contains(e.target as Node)) poner(false);
  });
  grupo.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && grupo.hasAttribute("data-abierto")) {
      poner(false);
      boton.focus();
    }
  });
  grupo.addEventListener("focusout", (e) => {
    if (!grupo.contains(e.relatedTarget as Node | null)) poner(false);
  });
  // La página en la que se está, marcada.
  const aqui = location.pathname.replace(/\.html$/, "").replace(/\/$/, "");
  for (const a of grupo.querySelectorAll<HTMLAnchorElement>("a")) {
    if (a.getAttribute("href") === aqui) a.setAttribute("aria-current", "page");
    // «Precio» y «Preguntas» llevan a la misma portada: sin soltar el foco, la
    // cabecera se quedaba encima de la sección a la que se acaba de ir.
    a.addEventListener("click", () => {
      poner(false);
      a.blur();
    });
  }
}

const mm = gsap.matchMedia();

/**
 * Lo que esconde algo para luego enseñarlo, solo cuando el navegador pinta de
 * verdad. Si no corre `requestAnimationFrame` —una pestaña de fondo, un móvil
 * atascado, las herramientas de auditoría—, GSAP escondía el titular y no
 * llegaba a sacarlo: una auditoría del 18/11/2026 vio el título cortado y sin
 * botones durante 8 s. Así, sin fotogramas no se esconde nada y el texto está
 * desde el principio, que es lo que manda el HTML.
 */
const alPintar = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

mm.add("(prefers-reduced-motion: no-preference)", () => {
  // Lo de la portada solo donde hay portada: en las páginas de funciones GSAP
  // avisaba en la consola de cada selector que no encontraba.
  if ($(".hero")) {
    // Entrada del titular, línea a línea: lo primero que se lee es lo primero
    // que se mueve.
    alPintar(() =>
      gsap
        .timeline({ defaults: { ease: "power4.out" } })
        .from(".hero-titulo .linea > span", { yPercent: 110, duration: 0.9, stagger: 0.09 })
        .from(".hero-sub", { y: 16, opacity: 0, duration: 0.7 }, "-=0.55")
        // `fromTo` y no `from`: los botones tienen transición de `transform`, y
        // GSAP leía los 12 px de salida como si fueran los de llegada. Se
        // quedaban 12 px caídos, pegados a la nota, y sin moverse al pasar.
        .fromTo(
          ".hero-acciones > *",
          { y: 12, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.6, stagger: 0.07, clearProps: "transform,translate,rotate,scale,opacity" },
          "-=0.5",
        ),
    );

    // La escena se aleja y se apaga mientras la portada sale por arriba.
    // `fromTo` y no `to`: con `to`, GSAP toma como inicio la opacidad que haya
    // en ese momento, y si la escena no ha terminado de cargar, eso es un 0.
    gsap.fromTo(".hero-escena", { opacity: 1 }, {
      opacity: 0.2,
      ease: "none",
      scrollTrigger: {
        trigger: ".hero",
        start: "top top",
        end: "bottom top",
        scrub: true,
        onUpdate: (s) => escena?.progreso(s.progress),
      },
    });
  }

  // La ventana de la app se endereza al entrar: pasa de estar tumbada en la
  // mesa a quedarse de frente, que es cuando se lee.
  if ($(".escaparate-ventana")) {
    gsap.fromTo(
      ".escaparate-ventana",
      { rotateX: 16, scale: 0.9, yPercent: 4 },
      {
        rotateX: 0,
        scale: 1,
        yPercent: 0,
        ease: "none",
        scrollTrigger: { trigger: ".escaparate-escena", start: "top 95%", end: "top 25%", scrub: true },
      },
    );
  }

  // Aparecer al entrar, en grupo para que lo que está junto llegue junto.
  if ($(".aparece")) {
    alPintar(() => {
      gsap.set(".aparece", { opacity: 0, y: 28 });
      ScrollTrigger.batch(".aparece", {
        start: "top 88%",
        once: true,
        onEnter: (elementos) =>
          gsap.to(elementos, { opacity: 1, y: 0, duration: 0.8, ease: "power3.out", stagger: 0.08, overwrite: true }),
      });
    });
  }
});

/* --- Cómo funciona: los pasos fijados y la pantalla que cambia ------------
 * Solo en escritorio y con movimiento: en móvil, o con movimiento reducido,
 * cada paso lleva su propia captura debajo y no se fija nada. Vive en la
 * página /como-funciona desde que la portada se quedó en cinco secciones. */
mm.add("(min-width: 1024px) and (prefers-reduced-motion: no-preference)", () => {
  const seccion = $("[data-pasos]");
  if (!seccion) return;
  const pasos = $$(".paso", seccion);
  const vistas = $$(".visor-vista", seccion);
  const n = pasos.length;
  seccion.classList.add("fijada");

  let actual = -1;
  const activar = (i: number) => {
    if (i === actual) return;
    actual = i;
    pasos.forEach((p, k) => p.classList.toggle("activo", k === i));
    vistas.forEach((v, k) => {
      v.classList.toggle("activo", k === i);
      v.classList.toggle("pasada", k < i);
    });
  };
  activar(0);

  const disparador = ScrollTrigger.create({
    trigger: seccion,
    start: "top top",
    end: () => `+=${window.innerHeight * (n - 1) * 0.85}`,
    pin: true,
    invalidateOnRefresh: true,
    onUpdate(s) {
      const posicion = s.progress * n;
      const i = Math.min(n - 1, Math.floor(posicion));
      activar(i);
      pasos.forEach((p, k) => p.style.setProperty("--avance", String(Math.min(Math.max(posicion - k, 0), 1))));
    },
  });

  return () => {
    disparador.kill();
    seccion.classList.remove("fijada");
    pasos.forEach((p) => {
      p.classList.remove("activo");
      p.style.removeProperty("--avance");
    });
    vistas.forEach((v) => v.classList.remove("activo", "pasada"));
  };
});

/* --- La simulación de Prospección ------------------------------------------
 * Con movimiento reducido se queda en el estado final que ya trae el HTML. */
const simulacion = $("[data-sim]");
if (simulacion && !reducido) montarSimulacion(simulacion);

/* --- El carrusel de las IAs, también a mano --------------------------------
 * Lo mueve el CSS; aquí se coge esa misma animación y se adelanta o se atrasa
 * con el ratón o con el dedo. Al soltar sigue un poco con el impulso y vuelve a
 * su paso. Con movimiento reducido no hay animación y la lista está entera. */
const carrusel = $(".proveedores");
const cinta = $(".proveedores-cinta");
const giro = cinta?.getAnimations()[0];
if (carrusel && cinta && giro) {
  let agarrado = false;
  let encima = false;
  let anterior = 0;
  let instante = 0;
  let velocidad = 0; // px por ms, positiva hacia la derecha
  let inercia = 0;

  // La animación recorre media cinta en una vuelta, y las dos mitades son
  // iguales: pasarse de un extremo es aparecer en el otro sin que se note.
  const mover = (px: number) => {
    const vuelta = Number(giro.effect?.getComputedTiming().duration);
    const t = Number(giro.currentTime) - (px / (cinta.offsetWidth / 2)) * vuelta;
    giro.currentTime = ((t % vuelta) + vuelta) % vuelta;
  };
  const seguir = () => {
    if (!agarrado && !encima) giro.play();
  };

  carrusel.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse") return;
    encima = true;
    giro.pause();
  });
  carrusel.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse") return;
    encima = false;
    if (!inercia) seguir();
  });
  carrusel.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    cancelAnimationFrame(inercia);
    inercia = 0;
    agarrado = true;
    anterior = e.clientX;
    instante = e.timeStamp;
    velocidad = 0;
    giro.pause();
    carrusel.setPointerCapture(e.pointerId);
    carrusel.classList.add("agarrado");
  });
  carrusel.addEventListener("pointermove", (e) => {
    if (!agarrado || !e.isPrimary) return;
    const px = e.clientX - anterior;
    const ms = Math.max(1, e.timeStamp - instante);
    mover(px);
    velocidad = 0.7 * (px / ms) + 0.3 * velocidad;
    anterior = e.clientX;
    instante = e.timeStamp;
  });
  const soltar = (e: PointerEvent) => {
    if (!agarrado || !e.isPrimary) return;
    agarrado = false;
    carrusel.classList.remove("agarrado");
    // Si se ha parado antes de soltar, no lleva impulso.
    if (e.timeStamp - instante > 80) velocidad = 0;
    let ultimo = performance.now();
    const paso = (ahora: number) => {
      const ms = Math.min(40, Math.max(0, ahora - ultimo));
      ultimo = ahora;
      mover(velocidad * ms);
      velocidad *= Math.exp(-ms / 320);
      if (Math.abs(velocidad) > 0.03) {
        inercia = requestAnimationFrame(paso);
      } else {
        inercia = 0;
        seguir();
      }
    };
    inercia = requestAnimationFrame(paso);
  };
  carrusel.addEventListener("pointerup", soltar);
  // El navegador se queda el gesto cuando el dedo baja la página.
  carrusel.addEventListener("pointercancel", soltar);
}

/* --- Llegar a «Precio» o a «Preguntas» desde otra página ------------------- */
// Con la web ya en la caché, ScrollTrigger mide mientras el navegador baja a la
// sección, y la página se quedaba arriba del todo. Solo si se ha quedado ahí:
// al recargar a media página manda la posición que tenía.
const destino = location.hash.length > 1 ? document.getElementById(location.hash.slice(1)) : null;
if (destino) {
  window.addEventListener("load", () => {
    ScrollTrigger.refresh();
    requestAnimationFrame(() => {
      if (window.scrollY < 2) destino.scrollIntoView({ behavior: "instant" });
    });
  });
}

/* --- La barra de descarga en móvil -----------------------------------------
 * Aparece cuando el primer botón de descarga de la página (`data-cta`) ya ha
 * salido de la pantalla y se va al llegar al cierre, que trae el suyo: nunca
 * hay dos botones iguales a la vista. Solo se ve por debajo de 768 px; lo
 * decide el CSS. */
const barra = $("[data-barra]");
if (barra) {
  const primero = $("[data-cta]");
  const cierre = $(".final");
  let pendiente = false;
  const actualizar = () => {
    pendiente = false;
    const pasado = primero ? primero.getBoundingClientRect().bottom < 0 : true;
    const enCierre = cierre ? cierre.getBoundingClientRect().top < window.innerHeight : false;
    barra.classList.toggle("visible", pasado && !enCierre);
  };
  const pedir = () => {
    if (pendiente) return;
    pendiente = true;
    requestAnimationFrame(actualizar);
  };
  window.addEventListener("scroll", pedir, { passive: true });
  window.addEventListener("resize", pedir);
  actualizar();
}

/* --- Desde un teléfono no hay nada que descargar ---------------------------
 * Arcia es una app de Windows: quien abra la página desde el móvil no puede
 * bajársela, y un botón que promete un .exe en un iPhone es una puerta a
 * ninguna parte. Ahí los botones dicen a qué tienda va la app.
 *
 * Solo cambian los botones. Las notas de debajo —«Para Windows 10 y 11»— se
 * quedan como están: se probó a colgarles el enlace al instalador y él lo
 * quitó, no quiere nada más ahí.
 *
 * Se mira el sistema y no el ancho de la ventana: una ventana estrecha en un
 * ordenador sigue siendo un ordenador donde el instalador funciona. */
const tienda = () => {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return { id: "android", nombre: "Google Play" };
  // El iPad dice ser un Mac desde iPadOS 13; lo delata que acepte varios dedos.
  const iPadNuevo = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/i.test(ua) || iPadNuevo) return { id: "ios", nombre: "la App Store" };
  return null;
};

const suTienda = tienda();
if (suTienda) {
  // Y el «Para Windows 10 y 11» de debajo de los botones se va: en un móvil,
  // bajo un botón que dice «Próximamente en la App Store», no viene a cuento
  // (lo pidió él). Va por sistema y no por ancho, igual que los botones: en
  // una ventana estrecha de un ordenador la nota sigue valiendo.
  document.documentElement.classList.add("con-tienda");
  const logo = $(`[data-tiendas]`) as HTMLTemplateElement | null;
  const icono = logo?.content.querySelector(`[data-tienda="${suTienda.id}"]`)?.innerHTML ?? "";
  for (const boton of $$<HTMLAnchorElement>("[data-descarga]")) {
    // El de la cabecera solo dice «Descargar»: ahí no cabe el nombre entero.
    const corto = (boton.querySelector("span")?.textContent ?? "").trim() === "Descargar";
    boton.removeAttribute("href");
    boton.classList.add("boton-proximamente");
    boton.innerHTML = `${icono}<span>${corto ? "Próximamente" : `Próximamente en ${suTienda.nombre}`}</span>`;
  }
}
