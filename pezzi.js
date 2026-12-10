// Scaricamento "a pezzi" dei due file grandi del modello (1,0 e 1,3 GB).
// Safari su iPhone/iPad non riesce a scaricare un file da oltre 1 GB in un colpo solo ("Load failed").
// Qui lo scarichiamo in pezzi da 50 MB (richieste HTTP Range), salvando ogni pezzo appena arriva:
// se l'app si chiude, alla volta successiva riparte dal pezzo mancante.
// Quando la libreria chiede il file intero, lo ricomponiamo dai pezzi senza duplicarlo su disco.

export const CACHE_PEZZI = "fisica-ai-pezzi";
const PEZZO = 50 * 1024 * 1024;
const IN_PARALLELO = 2;
const TENTATIVI = 4;

export const GRANDI = [
  { file: "onnx/decoder_model_merged_q2f16.onnx_data", size: 994621440 },
  { file: "onnx/embed_tokens_q2f16.onnx_data", size: 1296564224 },
];
export const BYTE_GRANDI = GRANDI.reduce((a, g) => a + g.size, 0);

export const indirizzo = (modello, file) => `https://huggingface.co/${modello}/resolve/main/${file}`;
const chiavePezzo = (u, i) => `${u}?pezzo=${i}`;
const numeroPezzi = (g) => Math.ceil(g.size / PEZZO);
const intervallo = (g, i) => [i * PEZZO, Math.min(g.size, (i + 1) * PEZZO) - 1];

/** Quanti pezzi (e byte) sono già salvati. */
export async function statoPezzi(modello) {
  const c = await caches.open(CACHE_PEZZI);
  let fatti = 0, totali = 0, byte = 0;
  for (const g of GRANDI) {
    const u = indirizzo(modello, g.file);
    for (let i = 0; i < numeroPezzi(g); i++) {
      totali++;
      if (await c.match(chiavePezzo(u, i))) {
        fatti++;
        const [a, b] = intervallo(g, i);
        byte += b - a + 1;
      }
    }
  }
  return { fatti, totali, byte, completo: fatti === totali };
}

async function scaricaPezzo(c, u, g, i) {
  const [a, b] = intervallo(g, i);
  let ultimoErrore;
  for (let t = 1; t <= TENTATIVI; t++) {
    try {
      const r = await fetch(u, { headers: { Range: `bytes=${a}-${b}` }, cache: "no-store" });
      if (r.status !== 206) throw new Error(`il server ha risposto ${r.status} invece di 206 (pezzo ${i})`);
      const dati = await r.blob();
      if (dati.size !== b - a + 1) throw new Error(`pezzo ${i} incompleto: ${dati.size} byte invece di ${b - a + 1}`);
      await c.put(chiavePezzo(u, i), new Response(dati, { headers: { "content-length": String(dati.size) } }));
      return dati.size;
    } catch (e) {
      ultimoErrore = e;
      await new Promise((ok) => setTimeout(ok, 1500 * t)); // attesa crescente prima di riprovare
    }
  }
  throw new Error(`pezzo ${i} di ${g.file.split("/").pop()} non scaricato dopo ${TENTATIVI} tentativi: ${ultimoErrore?.message}`);
}

/** Scarica i pezzi mancanti. aggiorna(byteFatti, byteTotali, pezziFatti, pezziTotali) viene chiamata a ogni pezzo. */
export async function scaricaGrandi(modello, aggiorna, annota = () => {}) {
  const c = await caches.open(CACHE_PEZZI);
  const lavori = [];
  let byte = 0, fatti = 0, totali = 0;
  for (const g of GRANDI) {
    const u = indirizzo(modello, g.file);
    for (let i = 0; i < numeroPezzi(g); i++) {
      totali++;
      if (await c.match(chiavePezzo(u, i))) {
        fatti++;
        const [a, b] = intervallo(g, i);
        byte += b - a + 1;
      } else lavori.push({ u, g, i });
    }
  }
  aggiorna(byte, BYTE_GRANDI, fatti, totali);
  if (!lavori.length) return;
  annota(`Pezzi da scaricare: ${lavori.length} (già salvati: ${fatti})`);

  // Tiene lo schermo acceso durante lo scaricamento, dove il browser lo permette.
  let blocco = null;
  try { blocco = await navigator.wakeLock?.request("screen"); } catch {}
  try {
    let prossimo = 0;
    const lavoratore = async () => {
      while (prossimo < lavori.length) {
        const { u, g, i } = lavori[prossimo++];
        byte += await scaricaPezzo(c, u, g, i);
        fatti++;
        aggiorna(byte, BYTE_GRANDI, fatti, totali);
      }
    };
    await Promise.all(Array.from({ length: IN_PARALLELO }, lavoratore));
  } finally {
    try { await blocco?.release(); } catch {}
  }
}

/** Ricompone il file intero dai pezzi salvati (undefined se ne manca qualcuno). */
async function rispostaDaPezzi(c, u, g) {
  const parti = [];
  for (let i = 0; i < numeroPezzi(g); i++) {
    const r = await c.match(chiavePezzo(u, i));
    if (!r) return undefined;
    parti.push(await r.blob());
  }
  return new Response(new Blob(parti), { headers: { "content-length": String(g.size) } });
}

/**
 * Cache da dare alla libreria (env.customCache): per i due file grandi ricompone i pezzi,
 * per tutti gli altri usa la cache normale della libreria.
 */
export async function cachePersonalizzata(modello, nomeCacheNormale) {
  const normale = await caches.open(nomeCacheNormale);
  const pezzi = await caches.open(CACHE_PEZZI);
  return {
    async match(richiesta) {
      const k = typeof richiesta === "string" ? richiesta : richiesta.url;
      const g = GRANDI.find((x) => k === indirizzo(modello, x.file));
      if (g) return rispostaDaPezzi(pezzi, k, g);
      return normale.match(richiesta);
    },
    async put(richiesta, risposta) {
      const k = typeof richiesta === "string" ? richiesta : richiesta.url;
      if (GRANDI.some((x) => k === indirizzo(modello, x.file))) return; // i grandi stanno già nei pezzi
      return normale.put(richiesta, risposta);
    },
  };
}
