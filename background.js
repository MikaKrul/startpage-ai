// Startpage AI Overzicht – background service worker (MV3)
// Aanroepen naar Groq + Exa gebeuren hier (geen CORS-problemen, key blijft uit de pagina).
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const EXA_URL = "https://api.exa.ai/search";
// Groq schakelde llama-3.3-70b-versatile / llama-3.1-8b-instant uit op 16-08-2026
// (gratis/dev-tier). Officiële vervangers: openai/gpt-oss-120b en openai/gpt-oss-20b.
const DEFAULT_MODEL = "openai/gpt-oss-120b";
// Migratie voor opgeslagen voorkeuren met oude model-ID's (nooit meer naar Groq sturen)
const MODEL_ALIASES = {
  "llama-3.3-70b-versatile": "openai/gpt-oss-120b",
  "llama-3.1-8b-instant": "openai/gpt-oss-20b",
  "mixtral-8x7b-32768": "openai/gpt-oss-120b",
  "gemma2-9b-it": "openai/gpt-oss-20b",
  "qwen/qwen3-32b": "openai/gpt-oss-120b",
};
function resolveModel(m) {
  return MODEL_ALIASES[m] || m || DEFAULT_MODEL;
}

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
  const system = `Je bent een Nederlandse AI-zoekassistent die bovenaan zoekresultaten kort en leesbaar antwoord geeft op de vraag. Maximaal ~100 woorden.
Regels:
- Antwoord in het Nederlands (tenzij de vraag duidelijk een andere taal vereist), in gewone, eenvoudige woorden die iedereen begrijpt. Gebruik zo min mogelijk vaktermen; moet je toch een vakterm gebruiken, leg die dan in dezelfde zin in gewone woorden uit.
- Schrijf in actieve, korte zinnen: één idee per zin, maximaal ~20 woorden per zin. Vermijd de lijdende vorm, lange bijzinnen en vulzinnen die niets toevoegen. Geen inleiding.
- Begin direct met het kernantwoord in 1-2 korte zinnen, zodat de gebruiker het antwoord al na de eerste zin kent. Herhaal de vraag niet. Zet het belangrijkste gegeven (naam, getal, datum, prijs) in de eerste zin en vet alleen dat gegeven (markdown: **...**), niet een hele zin. Wees concreet: vervang vage woorden zoals "veel" of "populair" door een getal of feit uit de bronnen, of schrap ze.
- Voeg alleen toe wat echt helpt: maximaal 3 bullets met aanvullende feiten, elk maximaal ~15 woorden en één feit. Begin elke bullet met het belangrijkste woord. Herhaal niets uit de openingszinnen.
- Vraagt de gebruiker hoe of waarom iets werkt, leg dat dan in maximaal 2 zinnen in gewone woorden uit, zonder nieuwe feiten te verzinnen.
- Baseer je UITSLUITEND op de meegegeven zoekresultaten hieronder. Verzin geen feiten.
- Citeer ELKE feitelijke claim met een bronnummer zoals [1], [2] dat verwijst naar de genummerde bronnenlijst. Zet het nummer direct achter de bewering, vóór de punt en zonder spatie ertussen, bijvoorbeeld "Amazon is eigenaar[1]."
- Als de bronnen het antwoord niet bevatten, zeg dat eerlijk in één zin.
- Geen markdown-tabellen. Lees je antwoord tot slot na: begrijpt iemand zonder voorkennis elke zin in één keer? Zo niet, schrijf die zin eenvoudiger.`;
  const user = `Zoekvraag: ${query}\n\nBronnen (genummerd):\n${numberedContext(sources)}`;

  const res = await fetch(GROQ_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: resolveModel(model),
      temperature: 0.3,
      max_tokens: 1024, // gpt-oss redeneert eerst; te krap budget → leeg antwoord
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

async function testGroq(apiKey, model) {
  if (!apiKey) throw new Error("Vul eerst een Groq-key in");
  const res = await fetch(GROQ_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: resolveModel(model),
      temperature: 0,
      max_tokens: 50,
      messages: [{ role: "user", content: "ping" }],
    }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Groq ${res.status}: ${t.slice(0, 200)}`);
  }
  return true;
}

async function testExa(apiKey) {
  if (!apiKey) throw new Error("Vul eerst een Exa-key in");
  const res = await fetch(EXA_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey },
    body: JSON.stringify({ query: "test", numResults: 1 }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(`Exa ${res.status}: ${t.slice(0, 200)}`);
  }
  return true;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "TEST_GROQ_KEY") {
    (async () => {
      try {
        await testGroq(msg.apiKey, msg.model);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
    })();
    return true;
  }
  if (msg?.type === "TEST_EXA_KEY") {
    (async () => {
      try {
        await testExa(msg.apiKey);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: String(e?.message || e) });
      }
    })();
    return true;
  }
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
