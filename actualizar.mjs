// Descarga el catálogo de pantallas y guarda datos.json con lo que necesita el bot.
// Corre solo en GitHub Actions. Los secretos CATALOGO_URL y CATALOGO_TOKEN se guardan en GitHub, no aquí.
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const URL_CATALOGO = process.env.CATALOGO_URL;
const TOKEN = process.env.CATALOGO_TOKEN;
const ARCHIVO_PRUEBA = process.env.CATALOGO_ARCHIVO; // solo para probar con una respuesta guardada

const fallar = (msg) => {
  console.error("ERROR: " + msg);
  process.exit(1);
};

// La respuesta del catálogo viene en formato "seroval". Este lector entiende los tipos que usa.
function decodificar(n) {
  switch (n.t) {
    case 0: // número
    case 1: // texto
      return n.s;
    case 2: // constantes: null, undefined, true, false
      return [null, undefined, true, false][n.s];
    case 9: // lista
      return n.a.map(decodificar);
    case 10: // objeto
    case 11: // objeto sin prototipo
      return Object.fromEntries(n.p.k.map((k, i) => [k, decodificar(n.p.v[i])]));
    default:
      throw new Error("Tipo de dato no soportado: " + n.t);
  }
}

async function pedirCatalogo() {
  if (ARCHIVO_PRUEBA) return JSON.parse(readFileSync(ARCHIVO_PRUEBA, "utf8"));
  if (!URL_CATALOGO || !TOKEN) fallar("Faltan los secretos CATALOGO_URL y CATALOGO_TOKEN en GitHub.");
  const cuerpo = {
    t: { t: 10, i: 0, p: { k: ["data"], v: [{ t: 10, i: 1, p: { k: ["enlace"], v: [{ t: 1, s: TOKEN }] }, o: 0 }] }, o: 0 },
    f: 127,
    m: [],
  };
  const r = await fetch(URL_CATALOGO, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", "x-tsr-serverFn": "true" },
    body: JSON.stringify(cuerpo),
  });
  const texto = await r.text();
  if (!r.ok) fallar(`El catálogo respondió ${r.status}. Inicio de la respuesta: ${texto.slice(0, 200)}`);
  try {
    return JSON.parse(texto);
  } catch {
    fallar("La respuesta no es JSON. Inicio de la respuesta: " + texto.slice(0, 200));
  }
}

// Errores de escritura en la marca que se corrigen al guardar.
const ARREGLOS = { infnix: "Infinix", samsumg: "Samsung", motores: "Motorola", realme: "Realme" };
function arreglar(marca, nombre) {
  const m = String(marca || "").trim();
  const bueno = ARREGLOS[m.toLowerCase()] || m;
  let n = String(nombre || "").trim();
  if (m && n.toLowerCase().startsWith(m.toLowerCase())) n = bueno + n.slice(m.length);
  return { marca: bueno, nombre: n };
}

const crudo = decodificar(await pedirCatalogo());
if (crudo.error) fallar("El catálogo devolvió un error.");
const res = crudo.result;
if (!res || res.ok !== true) fallar("El enlace del catálogo no es válido o está desactivado.");
if (!Array.isArray(res.productos)) fallar("La respuesta no trae la lista de productos.");

// Solo se guarda lo necesario. No salen fotos, cajones, referencias internas ni ids.
const productos = res.productos
  .map((p) => {
    const { marca, nombre } = arreglar(p.marca, p.nombre);
    return {
      marca,
      nombre,
      tipo: String(p.referencia || "").trim(),
      precio: Number(p.precio) || 0,
      precioMax: Number(p.precioMax) || Number(p.precio) || 0,
      disponibles: Number(p.disponibles) || 0,
    };
  })
  .sort((a, b) => a.marca.localeCompare(b.marca, "es") || a.nombre.localeCompare(b.nombre, "es"));

const SALIDA = process.env.SALIDA || "datos.json";
let anterior = null;
if (existsSync(SALIDA)) {
  try { anterior = JSON.parse(readFileSync(SALIDA, "utf8")); } catch {}
}
if (anterior && JSON.stringify(anterior.productos) === JSON.stringify(productos)) {
  console.log(`Sin cambios (${productos.length} pantallas).`);
} else {
  writeFileSync(SALIDA, JSON.stringify({ actualizado: res.actualizado || new Date().toISOString(), productos }, null, 1) + "\n");
  console.log(`Guardadas ${productos.length} pantallas.`);
}
