// Service worker: salva l'app nel dispositivo così si apre anche senza internet.
// I file del modello NON passano di qui: li salva la libreria transformers.js nella sua cache.
const VERSIONE = "fisica-ai-v6";
const LIBRERIA = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";
const FILE = [
  "./", "index.html", "app.js", "calc.js", "prompt.js", "pezzi.js", "argomenti.json", "manifest.webmanifest",
  "icona-180.png", "icona-512.png",
  "lib/ort-wasm-simd-threaded.asyncify.mjs", "lib/ort-wasm-simd-threaded.asyncify.wasm",
];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSIONE);
    // cache: "reload" = chiedi sempre i file al server, mai le copie vecchie nella memoria del browser
    await c.addAll(FILE.map((f) => new Request(f, { cache: "reload" })));
    // La libreria si salva a parte: se jsDelivr non risponde, l'app si installa comunque
    // (serve solo per la modalità «AI nel telefono» e verrà salvata al primo uso).
    try { await c.add(new Request(LIBRERIA, { mode: "cors" })); } catch {}
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((k) => Promise.all(k.filter((n) => /^fisica-ai-v\d+$/.test(n) && n !== VERSIONE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  const nostro = url.origin === location.origin;
  if (e.request.method !== "GET" || !(nostro || url.href === LIBRERIA)) return; // il resto (es. il modello) va in rete normalmente
  e.respondWith((async () => {
    const salvato = await caches.match(e.request, { ignoreSearch: nostro });
    if (salvato) return salvato;
    const risposta = await fetch(e.request);
    if (risposta.ok && !nostro) (await caches.open(VERSIONE)).put(e.request, risposta.clone());
    return risposta;
  })());
});
