// Calcolatrice sicura: ricalcola i passaggi numerici scritti dal modello.
// Non usa eval(): ha un piccolo analizzatore che accetta solo numeri, variabili,
// + - * / ^ ** %, parentesi e le funzioni matematiche elencate qui sotto.

const FUNZIONI = {
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan, atan2: Math.atan2,
  exp: Math.exp, log: Math.log, ln: Math.log, log10: Math.log10,
  abs: Math.abs, min: Math.min, max: Math.max, hypot: Math.hypot, round: Math.round,
  radians: (x) => (x * Math.PI) / 180, degrees: (x) => (x * 180) / Math.PI,
};
const COSTANTI = {
  pi: Math.PI, e: Math.E, g: 9.81, G: 6.674e-11, k_e: 8.988e9, eps0: 8.854e-12,
  mu0: 1.2566e-6, q_e: 1.602e-19, m_e: 9.109e-31, c: 2.998e8, R: 8.314,
  k_B: 1.381e-23, N_A: 6.022e23, sigma: 5.67e-8, h: 6.626e-34,
};

function tokenizza(s) {
  const re = /\s*(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*|\*\*|[-+*/^%(),])/y;
  const out = [];
  let m;
  re.lastIndex = 0;
  while (re.lastIndex < s.length) {
    if (/^\s*$/.test(s.slice(re.lastIndex))) break;
    m = re.exec(s);
    if (!m) throw new Error("simbolo non riconosciuto vicino a: " + s.slice(re.lastIndex, re.lastIndex + 10));
    out.push(m[1]);
  }
  return out;
}

// Grammatica: espr = termine (('+'|'-') termine)* ; termine = unario (('*'|'/'|'%') unario)*
// unario = ('-'|'+') unario | potenza ; potenza = primario (('^'|'**') unario)?
function valuta(espressione, variabili) {
  const t = tokenizza(espressione);
  let i = 0;
  const guarda = () => t[i];
  const prendi = (atteso) => {
    if (atteso && t[i] !== atteso) throw new Error(`atteso '${atteso}'`);
    return t[i++];
  };
  function espr() {
    let v = termine();
    while (guarda() === "+" || guarda() === "-") v = prendi() === "+" ? v + termine() : v - termine();
    return v;
  }
  function termine() {
    let v = unario();
    while (["*", "/", "%"].includes(guarda())) {
      const op = prendi(), b = unario();
      v = op === "*" ? v * b : op === "/" ? v / b : v % b;
    }
    return v;
  }
  function unario() {
    if (guarda() === "-") { prendi(); return -unario(); }
    if (guarda() === "+") { prendi(); return unario(); }
    return potenza();
  }
  function potenza() {
    const base = primario();
    if (guarda() === "^" || guarda() === "**") { prendi(); return Math.pow(base, unario()); }
    return base;
  }
  function primario() {
    const tok = prendi();
    if (tok === undefined) throw new Error("espressione incompleta");
    if (tok === "(") { const v = espr(); prendi(")"); return v; }
    if (/^[\d.]/.test(tok)) return parseFloat(tok);
    if (/^[A-Za-z_]/.test(tok)) {
      if (guarda() === "(") {
        if (!Object.hasOwn(FUNZIONI, tok)) throw new Error("funzione non permessa: " + tok);
        prendi("(");
        const args = [];
        if (guarda() !== ")") { args.push(espr()); while (guarda() === ",") { prendi(); args.push(espr()); } }
        prendi(")");
        return FUNZIONI[tok](...args);
      }
      if (Object.hasOwn(variabili, tok)) return variabili[tok];
      if (Object.hasOwn(COSTANTI, tok)) return COSTANTI[tok];
      throw new Error("variabile non definita: " + tok);
    }
    throw new Error("simbolo inatteso: " + tok);
  }
  const v = espr();
  if (i < t.length) throw new Error("simbolo in più: " + t[i]);
  if (!Number.isFinite(v)) throw new Error("risultato non numerico (divisione per zero o radice di negativo?)");
  return v;
}

/** Restituisce il contenuto dell'ultimo blocco ```calcoli``` nel testo, oppure null. */
export function estraiBlocco(testo) {
  const blocchi = [...testo.matchAll(/```(?:calcoli|calc|python)?[ \t]*\n([\s\S]*?)```/g)];
  return blocchi.length ? blocchi[blocchi.length - 1][1] : null;
}

/** Esegue le righe "nome = espressione" e restituisce un risultato per riga. */
export function esegui(blocco) {
  const variabili = {}, risultati = [];
  for (let riga of blocco.split("\n")) {
    riga = riga.split("#")[0].trim();
    if (!riga) continue;
    const pos = riga.indexOf("=");
    if (pos < 0) { risultati.push({ riga, errore: "manca 'nome = espressione'" }); continue; }
    const nome = riga.slice(0, pos).trim();
    // virgola decimale italiana (m = 2,5) -> punto; solo se non ci sono parentesi,
    // dove la virgola separa gli argomenti di una funzione (es. max(2,5))
    let espressione = riga.slice(pos + 1).trim();
    if (!espressione.includes("(")) espressione = espressione.replace(/(\d),(\d)/g, "$1.$2");
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(nome)) { risultati.push({ riga, errore: "nome non valido: " + nome }); continue; }
    try {
      const valore = valuta(espressione, variabili);
      variabili[nome] = valore;
      risultati.push({ nome, espressione, valore });
    } catch (e) {
      risultati.push({ riga, errore: e.message });
    }
  }
  return risultati;
}

export function formatta(x) {
  if (x === 0) return "0";
  const a = Math.abs(x);
  return a >= 1e5 || a < 1e-3 ? x.toExponential(4) : String(+x.toPrecision(6));
}
