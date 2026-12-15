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

1. Haal een **gratis Groq-key** op: https://console.groq.com/keys → Create API Key (`gsk_…`).
2. `chrome://extensions` → Developer mode aan → **Load unpacked** → kies deze map
   (of download `startpage-ai-v*.zip` bij een workflow-run onder Actions → build → Artifacts en pak uit).
3. Klik het extensie-icoon → plak je Groq-key (blijft lokaal in `chrome.storage`), kies model, Opslaan.
4. Zoek op https://www.startpage.com → AI-overzicht verschijnt bovenaan.

> Handmatig een zip bouwen: Actions → **build** → Run workflow. Bij een `v*`-tag (bv. `v1.0.0`) wordt de zip automatisch als GitHub Release gepubliceerd.

## Exa (optioneel)

- Persoonlijk gebruik: plak je Exa-key in dezelfde popup.
- Repo/CI: zet de key als GitHub secret **`EXA_API_KEY`** (Settings → Secrets and variables → Actions → New repository secret). De workflow `.github/workflows/test.yml` gebruikt `secrets.EXA_API_KEY` voor `npm run test:exa` (`scripts/test-exa.mjs`). Zonder secret wordt de test netjes geskipt.

## Bestanden

| Bestand | Rol |
|---|---|
| `manifest.json` | MV3-manifest (startpage + groq/exa hosts, storage) |
| `content.js` | Scrapen, tab + panel injecteren, markdown renderen |
| `background.js` | Exa-verrijking + Groq-aanroep (service worker) |
| `popup.html` / `popup.js` | Keys + model opslaan |
| `styles.css` | Donker Google-overview thema |
| `scripts/test-exa.mjs` | CI-rooktest met `EXA_API_KEY` |
