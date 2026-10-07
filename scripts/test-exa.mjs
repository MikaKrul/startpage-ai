// Rooktest voor de optionele Exa-verrijking.
// Gebruikt het EXA_API_KEY-secret uit de repo (lokaal: .env of env-var).
// Wordt in CI aangeroepen via .github/workflows/test.yml.
const key = process.env.EXA_API_KEY;
if (!key) {
  console.log("SKIP: geen EXA_API_KEY gezet – Exa-verrijking is optioneel, extensie valt terug op DOM-resultaten.");
  process.exit(0);
}

const res = await fetch("https://api.exa.ai/search", {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-api-key": key },
  body: JSON.stringify({ query: "hoe werkt Startpage private search", numResults: 3, useAutoprompt: true }),
});

if (!res.ok) {
  console.error(`FAIL: Exa API gaf ${res.status}: ${(await res.text()).slice(0, 300)}`);
  process.exit(1);
}
const data = await res.json();
const n = data.results?.length ?? 0;
console.log(`OK: Exa gaf ${n} resultaten terug. Voorbeeld: ${data.results?.[0]?.title ?? "(geen titel)"}`);
if (!n) process.exit(1);
