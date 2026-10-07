// Startpage AI Overzicht – background service worker (MV3)
// Aanroepen naar Groq + Exa gebeuren hier (geen CORS-problemen, key blijft uit de pagina).
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const EXA_URL = "https://api.exa.ai/search";
const DEFAULT_MODEL = "llama-3.3-70b-versatile";

function numberedContext(results) {
  return results
    .map((r, i) => `[${i + 1}] ${r.title}\nURL: ${r.url}\nSamenvatting: ${r.snippet || "(geen snippet)"}`)
    .join("\n\n");
}

async function searchExa(apiKey, query) {
  const res = await fetch(EXA_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify({
      query,
      numResults: 5,
      useAutoprompt: true,
      type: "neural",
      contents: { text: { maxCharacters: 2000 } },
    }),
  });
  if (!res.ok) throw new Error(`Exa ${res.status}`);
  const data = await res.json();
  return (data.results || []).map((r) => ({
    title: r.title || r.url,
    url: r.url,
    snippet: (r.text || r.snippet || "").slice(0, 600),
  }));
}

async function askGroq(apiKey, model, query, sources) {
  const system = `Je bent een Nederlandse AI-zoekassistent die een kort "AI-overzicht" schrijft zoals Google dat bovenaan zoekresultaten toont.
Regels:
- Antwoord in het Nederlands (tenzij de vraag duidelijk een andere taal vereist).
- Baseer je UITSLUITEND op de meegegeven zoekresultaten hieronder. Verzin geen feiten.
- Formaat: start met 2-4 zinnen direct antwoord, daarna max 5 bullets met details. Max ~180 woorden.
- Citeer ELKE feitelijke claim met een bronnummer zoals [1], [2] dat verwijst naar de genummerde bronnenlijst.
- Als de bronnen het antwoord niet bevatten, zeg dat eerlijk in één zin.
- Geen markdown-tabellen, geen lange inleiding.`;
  const user = `Zoekvraag: ${query}\n\nBronnen (genummerd):\n${numberedContext(sources)}`;

  const res = await fetch(GROQ_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: model || DEFAULT_MODEL,
      temperature: 0.3,
      max_tokens: 700,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Groq ${res.status}: ${t.slice(0, 200)}`);
  }
  const data = await res.json();
  const answer = data.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new Error("Leeg antwoord van Groq");
  return answer;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type !== "GENERATE_AI_OVERVIEW") return false;
  (async () => {
    const store = await chrome.storage.local.get(["groqApiKey", "exaApiKey", "groqModel"]);
    if (!store.groqApiKey) {
      sendResponse({ ok: false, code: "NO_GROQ_KEY", error: "Geen Groq API-key ingesteld" });
      return;
    }
    const domResults = Array.isArray(msg.results) ? msg.results.slice(0, 8) : [];
    let sources = domResults;
    let usedExa = false;
    // Optioneel: verrijk DOM-context met Exa (als key is ingevuld)
    if (store.exaApiKey) {
      try {
        const exa = await searchExa(store.exaApiKey, msg.query);
        const seen = new Set(sources.map((s) => s.url));
        for (const r of exa) {
          if (!seen.has(r.url)) {
            seen.add(r.url);
            sources.push(r);
          }
          if (sources.length >= 10) break;
        }
        usedExa = exa.length > 0;
      } catch (e) {
        console.warn("[sp-ai] Exa overgeslagen:", e?.message);
      }
    }
    if (!sources.length) {
      sendResponse({ ok: false, error: "Geen zoekresultaten gevonden om samen te vatten" });
      return;
    }
    try {
      const answer = await askGroq(store.groqApiKey, store.groqModel, msg.query, sources);
      sendResponse({ ok: true, answer, sources, usedExa });
    } catch (e) {
      sendResponse({ ok: false, error: String(e?.message || e) });
    }
  })();
  return true; // async sendResponse
});
