import * as calc from "./calc.js";
import * as P from "./prompt.js";
import * as Z from "./pezzi.js";

// Modello: Gemma 4 E2B in versione "mobile" (quantizzata a 2 bit, ~2,6 GB in tutto).
const MODELLO = "onnx-community/gemma-4-E2B-it-qat-mobile-ONNX";
const DTYPE = { embed_tokens: "q2f16", decoder_model_merged: "q2f16", vision_encoder: "fp16", audio_encoder: "q2f16" };
const CACHE = "transformers-cache";
const VERSIONE_APP = "6";
// Libreria ufficiale da npm (stessa versione collaudata), servita da jsDelivr; il service worker la salva per l'offline.
const LIBRERIA = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
let argomenti = {};
let T = null, processor = null, model = null, fermatore = null;
let foto = []; // data URL delle foto ridotte

// ---------- utilità ----------
function stato(el, testo, errore = false) {
  el.textContent = testo;
  el.classList.toggle("errore", errore);
}
const mb = (b) => (b / 1e6).toFixed(0) + " MB";

function riduci(file, lato = 1280) {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, lato / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      ok(c.toDataURL("image/jpeg", 0.9));
    };
    img.onerror = () => ko(new Error("Immagine non leggibile: " + file.name));
    img.src = URL.createObjectURL(file);
  });
}

// Separa il "ragionamento" (<|channel>thought ... <channel|>) dalla risposta e toglie i token speciali.
function pulisci(grezzo) {
  let pensiero = "";
  const risposta = grezzo.replace(/<\|channel>thought\n?([\s\S]*?)(<channel\|>|$)/g, (_, t) => { pensiero += t; return ""; });
  const via = (s) => s.replace(/<\|[a-z_]+>|<[a-z_]+\|>|<(eos|bos|pad)>/g, "").trim();
  return { pensiero: via(pensiero), risposta: via(risposta) };
}

function mostraVerifica(contenitore, testo) {
  const blocco = calc.estraiBlocco(testo);
  if (!blocco) {
    contenitore.innerHTML = "<p class='nota'>Nessun blocco <code>```calcoli</code> trovato: i numeri non sono stati verificati.</p>";
    return;
  }
  const righe = calc.esegui(blocco).map((r) => r.errore
    ? `<tr><td colspan="2">${esc(r.riga)}</td><td class="errore">${esc(r.errore)}</td></tr>`
    : `<tr><td>${esc(r.nome)}</td><td>${esc(r.espressione)}</td><td class="num">${esc(calc.formatta(r.valore))}</td></tr>`).join("");
  contenitore.innerHTML = `<h3>Verifica dei calcoli</h3>
    <p class="nota">Ricalcolati esattamente dal telefono a partire dalle formule del modello. Se non coincidono con la risposta,
    il modello ha sbagliato un conto: fidati di questi. Se però la formula è sbagliata, anche il calcolo esatto lo sarà.</p>
    <div class="scroll"><table><tr><th>Grandezza</th><th>Espressione</th><th>Valore</th></tr>${righe}</table></div>`;
}

// ---------- schede ----------
for (const b of document.querySelectorAll("[data-scheda]")) {
  b.onclick = () => {
    for (const x of document.querySelectorAll("[data-scheda]")) x.setAttribute("aria-selected", x === b);
    for (const p of document.querySelectorAll(".pannello")) p.hidden = p.id !== b.dataset.scheda;
    try { localStorage.setItem("scheda", b.dataset.scheda); } catch {}
  };
}

// ---------- argomenti ----------
async function caricaArgomenti() {
  const dati = await (await fetch("argomenti.json")).json();
  argomenti = Object.fromEntries(Object.entries(dati).filter(([k]) => !k.startsWith("_")));
  for (const sel of [$("argomento"), $("argomentoEst")]) {
    for (const [k, v] of Object.entries(argomenti)) sel.add(new Option(v.nome, k));
    sel.onchange = () => {
      try { localStorage.setItem("argomento", sel.value); } catch {}
      if (sel.id === "argomentoEst") aggiornaPromptEsterno();
    };
    try { const a = localStorage.getItem("argomento"); if (a && argomenti[a]) sel.value = a; } catch {}
  }
  aggiornaPromptEsterno();
}

// ---------- modalità 1: AI nel telefono ----------
async function modelloScaricato() {
  try { return (await Z.statoPezzi(MODELLO)).completo; } catch { return false; }
}

async function controllaDispositivo() {
  const gpu = "gpu" in navigator && (await navigator.gpu.requestAdapter().catch(() => null));
  const scaricato = await modelloScaricato();
  let spazio = "";
  try {
    const s = await navigator.storage.estimate();
    spazio = ` · spazio disponibile per l'app: ${(s.quota / 1e9).toFixed(1)} GB`;
  } catch {}
  $("dispositivo").innerHTML =
    (gpu ? "✓ WebGPU disponibile (usa la scheda grafica del telefono)" : "✗ WebGPU non disponibile: il modello userebbe solo il processore, molto lento. Serve iOS 26 o Chrome recente su Android.") +
    "<br>" + (scaricato ? "✓ Modello già scaricato: funziona offline" : "Modello non ancora scaricato (~2,6 GB, serve il Wi-Fi una volta sola)") + spazio;
  $("btnCarica").textContent = scaricato ? "Carica il modello" : "Scarica e carica il modello (2,6 GB)";
  $("btnElimina").hidden = !scaricato;
  diagnostica(gpu);
  // La tabella embed_tokens è un unico blocco da 1,3 GB: se la scheda grafica non lo accetta,
  // l'unica configurazione possibile è metterla sul processore.
  try {
    if (gpu && gpu.limits.maxBufferSize < 1296564224 && !$("dove").dataset.scelto) {
      $("dove").value = "misto";
      $("dove").options[0].disabled = true;
      $("dove").options[0].textContent = "Tutto sulla scheda grafica (non possibile su questo dispositivo)";
    }
  } catch {}
  return !!gpu;
}

// ---------- diagnostica: cosa è già salvato e cosa permette la scheda grafica ----------
const registro = [];
function annota(testo) {
  const ora = new Date().toLocaleTimeString("it-IT");
  registro.push(`${ora}  ${testo}`);
  if (registro.length > 40) registro.shift();
  $("registro").textContent = registro.join("\n");
}

// errori e avvisi interni (libreria, scheda grafica) finiscono nel registro
for (const tipo of ["error", "warn"]) {
  const originale = console[tipo].bind(console);
  console[tipo] = (...a) => {
    originale(...a);
    try { annota(`${tipo === "error" ? "errore" : "avviso"} interno: ${a.map((x) => x?.message || String(x)).join(" ").slice(0, 300)}`); } catch {}
  };
}
addEventListener("error", (e) => annota("errore pagina: " + e.message));
addEventListener("unhandledrejection", (e) => annota("errore non gestito: " + (e.reason?.message || e.reason)));

$("btnCopiaDiag").onclick = async () => {
  const t = $("diagnostica").textContent + "\n\nREGISTRO\n" + $("registro").textContent;
  try { await navigator.clipboard.writeText(t); $("btnCopiaDiag").textContent = "Copiato ✓"; }
  catch { $("btnCopiaDiag").textContent = "Copia non riuscita: fai uno screenshot"; }
};

async function diagnostica(adattatore) {
  const righe = [];
  try {
    const c = await caches.open(CACHE);
    const chiavi = await c.keys();
    const modello = chiavi.filter((r) => r.url.includes("gemma-4"));
    let totale = 0;
    for (const r of modello) {
      const risp = await c.match(r);
      const n = Number(risp?.headers.get("content-length")) || 0;
      totale += n;
      righe.push(`  ${r.url.split("/").pop().padEnd(40)} ${n ? mb(n) : "?"}`);
    }
    righe.unshift(`File piccoli e medi salvati: ${modello.length} (${mb(totale)})`);
    const z = await Z.statoPezzi(MODELLO);
    righe.unshift(`File grandi: ${z.fatti} pezzi su ${z.totali} (${mb(z.byte)} di ${mb(Z.BYTE_GRANDI)})${z.completo ? " ✓" : ""}`);
  } catch (e) { righe.push("Cache non leggibile: " + e.message); }
  if (adattatore) {
    try {
      const L = adattatore.limits;
      righe.push(`Scheda grafica: maxBufferSize ${mb(L.maxBufferSize)}, maxStorageBufferBindingSize ${mb(L.maxStorageBufferBindingSize)}`);
      righe.push(`  shader-f16: ${adattatore.features.has("shader-f16") ? "sì" : "no"}`);
    } catch (e) { righe.push("Limiti della scheda grafica non leggibili: " + e.message); }
  }
  righe.push(`Versione app: ${VERSIONE_APP}`);
  righe.push(`Browser: ${navigator.userAgent}`);
  $("diagnostica").textContent = righe.join("\n");
}

$("btnCarica").onclick = async () => {
  $("btnCarica").disabled = true;
  const el = $("statoModello");
  try {
    if (navigator.storage?.persist) await navigator.storage.persist(); // chiede di non cancellare il modello
    if (!T) {
      stato(el, "Avvio della libreria…");
      T = await import(LIBRERIA);
      T.env.allowLocalModels = false;
      T.env.backends.onnx.wasm.wasmPaths = {
        mjs: new URL("lib/ort-wasm-simd-threaded.asyncify.mjs", location.href).href,
        wasm: new URL("lib/ort-wasm-simd-threaded.asyncify.wasm", location.href).href,
      };
    }
    const gpu = "gpu" in navigator && (await navigator.gpu.requestAdapter().catch(() => null));
    // Fasi: 1) lettura/scaricamento dei file (con percentuale) 2) preparazione nella scheda grafica.
    // Un orologio mostra da quanto dura la fase in corso, così si vede che l'app non è bloccata.
    const file = {};
    let fase = "avvio", testo = "Avvio…", inizioFase = Date.now();
    const mostra = () => stato(el, `${testo} · ${Math.round((Date.now() - inizioFase) / 1000)} s — non chiudere l'app`);
    // l'orologio riparte solo quando cambia la fase, non a ogni aggiornamento della percentuale
    const cambiaFase = (nuova, t) => { if (nuova !== fase) inizioFase = Date.now(); fase = nuova; testo = t; mostra(); };
    const orologio = setInterval(mostra, 1000);
    const ultimoStato = {};
    const progresso = (i) => {
      // nel registro: inizio/fine di ogni file, non ogni singolo pezzo scaricato
      if (i.file && i.status !== "progress" && ultimoStato[i.file] !== i.status) {
        ultimoStato[i.file] = i.status;
        annota(`${i.status}: ${i.file}`);
      }
      if (i.status === "progress" && i.total) {
        file[i.file] = [i.loaded, i.total];
        const [l, t] = Object.values(file).reduce((a, [x, y]) => [a[0] + x, a[1] + y], [0, 0]);
        cambiaFase("file", `Scaricamento o lettura dei file: ${mb(l)} di ${mb(t)} (${Math.floor((100 * l) / t)}%)`);
      }
    };
    // Dove eseguire: "gpu" = tutto sulla scheda grafica; "misto" = la tabella embed_tokens (1,3 GB,
    // usata solo per cercare righe) e l'audio sul processore, il resto sulla scheda grafica.
    const scelta = $("dove").value;
    const base = gpu ? "webgpu" : "wasm";
    const device = scelta === "misto" && gpu
      ? { embed_tokens: "wasm", audio_encoder: "wasm", decoder_model_merged: "webgpu", vision_encoder: "webgpu" }
      : base;
    annota(`Avvio caricamento · dispositivo: ${JSON.stringify(device)}`);
    try {
      // 1) i due file grandi, a pezzi da 50 MB (riprende da dove si era fermato)
      await Z.scaricaGrandi(MODELLO, (b, t, f, n) =>
        cambiaFase("pezzi", `Scaricamento dei file grandi: ${mb(b)} di ${mb(t)} (${Math.floor((100 * b) / t)}%) · pezzo ${f} di ${n}`), annota);
      annota("File grandi completi");
      // 2) la libreria legge i file grandi dai pezzi, tutti gli altri dalla sua cache normale
      T.env.useCustomCache = true;
      T.env.customCache = await Z.cachePersonalizzata(MODELLO, CACHE);
      processor = await T.AutoProcessor.from_pretrained(MODELLO, { progress_callback: progresso });
      annota("Processore pronto");
      const caricamento = T.Gemma4ForConditionalGeneration.from_pretrained(MODELLO, {
        dtype: DTYPE, device,
        progress_callback: (i) => {
          progresso(i);
          // quando tutti i file noti sono completi, resta solo la preparazione nella scheda grafica
          // il modello ha 4 file di pesi (.onnx_data): embed_tokens, decoder, vision_encoder, audio_encoder
          const pesi = Object.entries(file).filter(([n]) => n.endsWith(".onnx_data"));
          if (i.status === "done" && pesi.length >= 4 && pesi.every(([, [l, t]]) => l >= t)) {
            cambiaFase("prep", "File pronti. Preparazione del modello nella scheda grafica (può richiedere alcuni minuti)");
            annota("Tutti i file pronti: preparazione nella scheda grafica");
          }
        },
      });
      model = await caricamento;
    } finally { clearInterval(orologio); }
    annota("Modello pronto");
    stato(el, "Modello pronto ✓");
    $("lavoro").hidden = false;
    $("btnCarica").hidden = true;
  } catch (e) {
    console.error(e);
    annota("ERRORE: " + (e?.stack || e?.message || e));
    stato(el, "Errore: " + (e?.message || e) + " — se il telefono ha poca memoria, usa la modalità «Con app esterna».", true);
    $("btnCarica").disabled = false;
  }
  controllaDispositivo();
};

$("btnElimina").onclick = async () => {
  if (!$("btnElimina").dataset.conferma) {
    $("btnElimina").dataset.conferma = "1";
    $("btnElimina").textContent = "Tocca di nuovo per confermare";
    return;
  }
  await caches.delete(CACHE);
  await caches.delete(Z.CACHE_PEZZI);
  delete $("btnElimina").dataset.conferma;
  $("btnElimina").textContent = "Elimina il modello dal telefono";
  stato($("statoModello"), "Modello eliminato.");
  controllaDispositivo();
};

$("foto").onchange = async () => {
  try {
    foto = await Promise.all([...$("foto").files].map((f) => riduci(f)));
    $("anteprime").innerHTML = foto.map((s) => `<img src="${s}" alt="foto del problema">`).join("");
    $("btnLeggi").disabled = foto.length === 0;
  } catch (e) { stato($("statoLeggi"), e.message, true); }
};

// Esegue il modello mostrando il testo man mano che arriva. Restituisce il testo grezzo.
async function genera({ sistema, testo, immagini = [], maxToken, pensa, suTesto }) {
  const contenuto = [...immagini.map(() => ({ type: "image" })), { type: "text", text: testo }];
  const messaggi = [...(sistema ? [{ role: "system", content: sistema }] : []), { role: "user", content: contenuto }];
  const prompt = processor.apply_chat_template(messaggi, { enable_thinking: pensa, add_generation_prompt: true });
  const img = immagini.length ? await Promise.all(immagini.map((s) => T.load_image(s))) : null;
  processor.image_processor.max_soft_tokens = $("dettaglio").checked ? 560 : 280;
  const inputs = await processor(prompt, img, null, { add_special_tokens: false });
  let grezzo = "";
  fermatore = new T.InterruptableStoppingCriteria();
  const streamer = new T.TextStreamer(processor.tokenizer, {
    skip_prompt: true, skip_special_tokens: false,
    callback_function: (pezzo) => { grezzo += pezzo; suTesto(grezzo); },
  });
  await model.generate({ ...inputs, max_new_tokens: maxToken, do_sample: false, streamer, stopping_criteria: fermatore });
  fermatore = null;
  return grezzo;
}

function occupato(si) {
  for (const id of ["btnLeggi", "btnRisolvi"]) $(id).disabled = si;
  $("btnFerma").hidden = !si;
}
$("btnFerma").onclick = () => fermatore?.interrupt();

$("btnLeggi").onclick = async () => {
  occupato(true);
  const t0 = Date.now();
  stato($("statoLeggi"), "Sto leggendo la foto…");
  try {
    const grezzo = await genera({
      testo: P.TRASCRIZIONE, immagini: foto, maxToken: 700, pensa: false,
      suTesto: (g) => { $("testo").value = pulisci(g).risposta; stato($("statoLeggi"), `Sto leggendo la foto… ${Math.round((Date.now() - t0) / 1000)} s`); },
    });
    $("testo").value = pulisci(grezzo).risposta;
    stato($("statoLeggi"), "Fatto. Controlla e correggi il testo qui sotto.");
  } catch (e) { stato($("statoLeggi"), "Errore: " + (e?.message || e), true); }
  occupato(false);
};

$("btnRisolvi").onclick = async () => {
  const testo = $("testo").value.trim();
  if (!testo) return stato($("statoRisolvi"), "Scrivi o leggi prima il testo del problema.", true);
  occupato(true);
  $("risultato").hidden = false;
  $("verifica").innerHTML = "";
  const pensa = $("pensa").checked;
  const t0 = Date.now();
  try {
    const grezzo = await genera({
      sistema: P.risoluzione(argomenti[$("argomento").value]), testo: "Ecco il problema:\n\n" + testo,
      maxToken: pensa ? 3000 : 1500, pensa,
      suTesto: (g) => {
        const { pensiero, risposta } = pulisci(g);
        $("pensiero").hidden = !pensiero;
        $("pensieroTesto").textContent = pensiero;
        $("soluzione").textContent = risposta || (pensiero ? "(sta ragionando…)" : "");
        stato($("statoRisolvi"), `Sto risolvendo… ${Math.round((Date.now() - t0) / 1000)} s`);
      },
    });
    const { risposta } = pulisci(grezzo);
    $("soluzione").textContent = risposta.replace(/```(?:calcoli|calc|python)?[ \t]*\n[\s\S]*?```\s*$/, "").trim();
    mostraVerifica($("verifica"), risposta);
    stato($("statoRisolvi"), `Fatto in ${Math.round((Date.now() - t0) / 1000)} s.`);
  } catch (e) { stato($("statoRisolvi"), "Errore: " + (e?.message || e), true); }
  occupato(false);
};

// ---------- modalità 2: con app esterna ----------
function aggiornaPromptEsterno() {
  const a = argomenti[$("argomentoEst").value];
  if (a) $("promptEst").value = P.esterno(a);
}
$("btnCopia").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("promptEst").value);
    stato($("statoCopia"), "Copiato ✓ Ora incollalo nell'app insieme alla foto.");
  } catch {
    $("promptEst").select();
    stato($("statoCopia"), "Copia automatica non riuscita: il testo è selezionato, usa «Copia» del telefono.");
  }
};
$("btnVerificaEst").onclick = () => mostraVerifica($("verificaEst"), $("rispostaEst").value);

// ---------- avvio ----------
try { const s = localStorage.getItem("scheda"); if (s) document.querySelector(`[data-scheda="${s}"]`)?.click(); } catch {}
caricaArgomenti().catch((e) => stato($("statoModello"), "Errore nel caricare gli argomenti: " + e.message, true));
controllaDispositivo();
$("versione").textContent = "Versione " + VERSIONE_APP;
if ("serviceWorker" in navigator) {
  // Quando arriva una versione nuova dell'app, ricarica la pagina una volta per usarla subito.
  const cerano = !!navigator.serviceWorker.controller;
  let ricaricata = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (cerano && !ricaricata && !model) { ricaricata = true; location.reload(); }
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
    .then((r) => r.update()).catch(() => {});
}
