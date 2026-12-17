# Startpage AI Overzicht

Chrome-extensie (Manifest V3) die een **Google-style AI-overzicht** injecteert in Startpage-zoekresultaten:

- Vaste knop **✦ AI-overzicht** rechtsonder in de resultaten → scrollt naar het panel.
- Panel **bovenaan de webresultaten**, donker Startpage-thema, met bronnen-chips `[1][2]`, inklapbaar + Opnieuw-knop. Zonder (of nog geen) zoekresultaten staat het panel ook goed: in de resultatenkolom boven de "geen resultaten"-melding, en op de homepage onder de zoekbalk.
- Antwoord via **gratis Groq API** (OpenAI-compatible, `openai/gpt-oss-120b`).
  > Groq schakelde `llama-3.3-70b-versatile` / `llama-3.1-8b-instant` uit op 16-08-2026; de extensie gebruikt `openai/gpt-oss-120b` (snel alternatief: `openai/gpt-oss-20b`) en migreert oude opgeslagen modelkeuzes automatisch.

![AI-overzicht bovenaan de Startpage-resultaten, met vaste knop rechtsonder](docs/ai-overview.png)

Uitgeklapt, met bronnenlijst onder het antwoord:

![AI-overzicht uitgeklapt met bronnen-chips](docs/ai-overview-bronnen.png)

## Hoe het antwoord tot stand komt

1. **Startpage-resultaten als basis (altijd, gratis).** Het content-script scrapet de top ~8 resultaten van de pagina zelf (titel + URL + snippet) en stuurt die als genummerde context naar Groq. Geen extra zoek-API nodig, privacy-vriendelijk.
2. **Optionele verrijking met Exa.** Is er een Exa-key ingevuld, dan haalt de background worker eerst `POST https://api.exa.ai/search` (neural + inhoud) op en voegt unieke resultaten toe (max ~10 bronnen). Zonder key → DOM-only fallback.
3. **Groq vat samen** met een Nederlandse system-prompt (max ~180 woorden, elke feitelijke claim met `[n]`-citatie, eerlijk "niet in bronnen" als het er niet staat).

## Installeren (developer mode)

1. `chrome://extensions` → Developer mode aan → **Load unpacked** → kies deze map
   (of download `startpage-ai-v*.zip` bij een workflow-run onder Actions → build → Artifacts en pak uit).
2. Bij de eerste installatie opent automatisch een **instelpagina**:
   - **Stap 1 – Groq (vereist):** knop opent https://console.groq.com/keys → Create API Key (`gsk_…`) → plak de key.
   - **Stap 2 – Exa (optioneel):** knop opent https://dashboard.exa.ai/api-keys → maak een key aan → plak hem, of sla over.
   - Klik op **Keys beveiligd opslaan**. De pagina test desgewenst eerst elke key.
3. Zoek op https://www.startpage.com → AI-overzicht verschijnt bovenaan (knop rechtsonder).
4. Later keys wijzigen/verwijderen kan via het extensie-icoon (popup) of Extension options (`chrome://extensions` → Details). De popup toont nooit de opgeslagen key zelf, alleen of hij is ingesteld.

## Beveiliging van je API-keys

- Je keys worden **versleuteld opgeslagen (AES-GCM-256, WebCrypto)** — nooit in platte tekst. `chrome.storage.local` bevat alleen ciphertext + IV; de bijbehorende sleutel is een niet-exporteerbare `CryptoKey` per installatie in IndexedDB (`keystore.js`). Een kopie van alleen de storage geeft dus geen bruikbare keys prijs.
- Alleen de **background service worker** ontsleutelt een key, in het geheugen, en stuurt hem uitsluitend over HTTPS naar `api.groq.com` resp. `api.exa.ai`. Het content-script en Startpage zien keys nooit; de popup/instelpagina kan ze nergens uitlezen en toont alleen de status.
- Keys uit oudere versies (≤ 1.2.4, platte tekst in `chrome.storage`) worden bij de eerste start automatisch versleuteld en daarna uit storage verwijderd.
- De eerlijke grens: wie dit volledige browserprofiel beheert én de extensie uitvoert, kan de keys gebruiken — dat geldt voor elke API-key in een browser. Bewaar je profiel dus als een wachtwoordhouder, en trek een key in de Groq-/Exa-console in als je hem wilt intrekken (verwijderen kan ook in de popup).

> Handmatig een zip bouwen: Actions → **build** → Run workflow. Bij een `v*`-tag (bv. `v1.0.0`) wordt de zip automatisch als GitHub Release gepubliceerd.

## Exa (optioneel)

- Persoonlijk gebruik: plak je Exa-key op de instelpagina (opent bij installatie) of in de popup — versleuteld opgeslagen, zie hierboven.
- Repo/CI: zet de key als GitHub secret **`EXA_API_KEY`** (Settings → Secrets and variables → Actions → New repository secret). De workflow `.github/workflows/test.yml` gebruikt `secrets.EXA_API_KEY` voor `npm run test:exa` (`scripts/test-exa.mjs`). Zonder secret wordt de test netjes geskipt.

## Bestanden

| Bestand | Rol |
|---|---|
| `manifest.json` | MV3-manifest (startpage + groq/exa hosts, storage) |
| `content.js` | Scrapen, tab + panel injecteren, markdown renderen |
| `background.js` | Exa-verrijking + Groq-aanroep (service worker), instelpagina openen bij installatie |
| `keystore.js` | AES-GCM-versleuteling van API-keys (alleen in de worker) |
| `welcome.html` / `welcome.js` / `welcome.css` | Instelpagina bij installatie (Groq vereist, Exa optioneel) |
| `popup.html` / `popup.js` | Keys vervangen/verwijderen + model (toont keys nooit) |
| `styles.css` | Donker Google-overview thema |
| `scripts/test-exa.mjs` | CI-rooktest met `EXA_API_KEY` |
