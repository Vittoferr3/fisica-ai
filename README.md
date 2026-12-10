# Fisica AI sul telefono — guida

L'app ha **due modalità**, nelle due schede in alto:

| | AI nel telefono | Con app esterna |
|---|---|---|
| Cosa fa | Il modello (Gemma 4 E2B, ~2,6 GB) gira **dentro questa app** | Usi l'app gratuita **Google AI Edge Gallery**; questa app ti dà le istruzioni da incollare e verifica i calcoli |
| Correzione della trascrizione | sì | no |
| Verifica esatta dei calcoli | sì, automatica | sì, incollando la risposta |
| Affidabilità su iPhone con ≤ 6 GB di RAM | **incerta**: il browser può chiudersi per mancanza di memoria | buona: l'app nativa usa la memoria meglio |
| Requisiti | iOS 26 o successivo (serve WebGPU) | iOS 17 o successivo |

Su un iPhone non recente, parti dalla modalità «AI nel telefono». Se si chiude o si ricarica da sola, passa a «Con app esterna».

---

## 1. Mettere l'app online (una volta sola, dal computer)

Per essere installata su iPhone, un'app web deve essere aperta almeno una volta da un indirizzo `https://`. Il modo gratuito più semplice è **GitHub Pages**:

1. Crea un account gratuito su https://github.com.
2. In alto a destra: **+ → New repository**. Nome: `fisica-ai`. Visibilità: **Public**. Poi **Create repository**.
3. Nella pagina del repository: **uploading an existing file**. Trascina **tutto il contenuto** della cartella `telefono`, cioè i file **e** la cartella `lib`, poi **Commit changes**.
4. **Settings → Pages → Branch: `main`, cartella `/ (root)` → Save**.
5. Dopo 1–2 minuti l'app è su `https://TUONOME.github.io/fisica-ai/`.

## 2. Installarla sull'iPhone

1. Controlla la versione: **Impostazioni → Generali → Info → Versione iOS**. Per la modalità «AI nel telefono» serve iOS 26.
2. Apri l'indirizzo in **Safari**.
3. Tocca **Condividi → Aggiungi alla schermata Home**.
4. **Da qui in poi apri l'app solo dall'icona.** L'icona e Safari hanno memorie separate: un modello scaricato in Safari non si vede dall'icona, e viceversa.
5. Collegati al Wi-Fi e tocca **Scarica e carica il modello** (2,6 GB). Tieni l'app aperta e lo schermo acceso finché il download non finisce.

Da quel momento puoi usare l'app **in modalità aereo**.

## 3. Modalità «Con app esterna»

1. Installa **Google AI Edge Gallery** dall'App Store. Dentro l'app scarica **Gemma 4 E2B**.
2. In Fisica AI apri la scheda **Con app esterna**, scegli l'argomento e tocca **Copia istruzioni**.
3. In Edge Gallery apri **Ask Image**, allega la foto e incolla le istruzioni.
4. Copia la risposta e incollala in Fisica AI, nel riquadro **Verifica la risposta**.

## Come usarla al meglio

- **Foto**: dritta, ben illuminata, un solo esercizio per foto, senza ombre sul testo.
- **Controlla sempre la trascrizione**, soprattutto esponenti (10^-6), unità e segni.
- **Scegli l'argomento giusto**: fornisce al modello le formule di riferimento.
- **«Ragionamento approfondito»**: più lento, ma a volte evita errori di impostazione.
- **Tabella dei calcoli**: se i numeri differiscono dalla risposta del modello, ha ragione la tabella. Se però è sbagliata la formula, è sbagliato anche il risultato.

## Limiti

- Gemma 4 E2B è un modello **piccolo**, compresso a 2 bit per stare in un telefono. Va bene su esercizi standard a 1–2 passaggi. Sbaglia spesso su problemi lunghi, su figure complesse (carrucole, circuiti) e quando bisogna capire "che tipo di problema è".
- **Lentezza**: su un iPhone non recente aspettati da 30 secondi a qualche minuto per problema.
- **Non ho potuto provare il modello vero** su un iPhone né nell'ambiente di sviluppo. Ho provato l'app, la modalità offline, la verifica dei calcoli e il flusso completo con un modello simulato. Se il caricamento dà errore, la modalità «Con app esterna» resta la strada sicura.

## Personalizzare gli argomenti

Modifica `argomenti.json` (nome, formule, consigli per ogni argomento) e ricaricalo su GitHub. Poi, in `sw.js`, cambia `VERSIONE` (es. `fisica-ai-v2`): così il telefono scarica la nuova versione.
