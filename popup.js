// Popup: keys vervangen/verwijderen en model kiezen.
// Opgeslagen keys worden NOOIT teruggelezen of getoond — alleen de status
// ("ingesteld of niet") komt uit de background worker. Een leeg veld bij
// Opslaan betekent "bestaande key behouden"; plakken + Opslaan vervangt hem.
const $ = (id) => document.getElementById(id);
let keyStatus = { groqSet: false, exaSet: false };

function setStatus(text, isErr) {
  const st = $("status");
  st.textContent = text || "";
  st.className = isErr ? "err" : "";
  if (text) setTimeout(() => { if (st.textContent === text) st.textContent = ""; }, 4000);
}

function refreshKeyStatus(s) {
  if (s) keyStatus = s;
  $("groqSaved").hidden = !keyStatus.groqSet;
  $("exaSaved").hidden = !keyStatus.exaSet;
  $("clearGroq").disabled = !keyStatus.groqSet;
  $("clearExa").disabled = !keyStatus.exaSet;
  if (keyStatus.groqSet) $("groq").placeholder = "••••••••  (ingesteld — plak nieuwe key om te vervangen)";
  if (keyStatus.exaSet) $("exa").placeholder = "••••••••  (ingesteld — plak nieuwe key om te vervangen)";
}

async function fetchKeyStatus() {
  const resp = await chrome.runtime.sendMessage({ type: "GET_KEY_STATUS" });
  if (resp?.ok) refreshKeyStatus(resp);
  return resp;
}

(async () => {
  const MODEL_ALIASES = {
    "llama-3.3-70b-versatile": "openai/gpt-oss-120b",
    "llama-3.1-8b-instant": "openai/gpt-oss-20b",
    "mixtral-8x7b-32768": "openai/gpt-oss-120b",
    "gemma2-9b-it": "openai/gpt-oss-20b",
    "qwen/qwen3-32b": "openai/gpt-oss-120b",
  };
  try { await fetchKeyStatus(); } catch { /* worker nog niet klaar */ }
  const s = await chrome.storage.local.get(["groqModel"]);
  const model = MODEL_ALIASES[s.groqModel] || s.groqModel;
  if (model) $("model").value = model;
  // Eenmalig migreren: stond er een uitgeschakeld model opgeslagen, sla de vervanger op
  if (s.groqModel && model !== s.groqModel) {
    await chrome.storage.local.set({ groqModel: model });
  }
})();

$("save").addEventListener("click", async () => {
  const groqApiKey = $("groq").value.trim();
  const exaApiKey = $("exa").value.trim();
  const msg = { type: "SAVE_API_KEYS", groqModel: $("model").value };
  if (groqApiKey) msg.groqApiKey = groqApiKey;
  if (exaApiKey) msg.exaApiKey = exaApiKey;
  try {
    const resp = await chrome.runtime.sendMessage(msg);
    if (!resp?.ok) throw new Error(resp?.error || "opslaan mislukt");
    $("groq").value = "";
    $("exa").value = "";
    $("groqStatus").textContent = "";
    $("exaStatus").textContent = "";
    refreshKeyStatus(resp);
    setStatus(
      resp.groqSet ? "✓ Opgeslagen. Herlaad een Startpage-pagina." : "⚠ Opgeslagen, maar vul nog een Groq-key in.",
      !resp.groqSet
    );
  } catch (e) {
    setStatus(`✗ ${String(e?.message || e).slice(0, 160)}`, true);
  }
});

async function clearKey(kind) {
  const cap = kind === "groq" ? "Groq" : "Exa";
  try {
    const resp = await chrome.runtime.sendMessage({ type: "SAVE_API_KEYS", [`clear${cap}`]: true });
    if (!resp?.ok) throw new Error(resp?.error || "verwijderen mislukt");
    refreshKeyStatus(resp);
    setStatus(`✓ ${cap}-key verwijderd.`);
  } catch (e) {
    setStatus(`✗ ${String(e?.message || e).slice(0, 160)}`, true);
  }
}
$("clearGroq").addEventListener("click", () => clearKey("groq"));
$("clearExa").addEventListener("click", () => clearKey("exa"));

$("openSetup").addEventListener("click", async (e) => {
  e.preventDefault();
  try { await chrome.runtime.sendMessage({ type: "OPEN_WELCOME_PAGE" }); } catch { /* tabblad opent niet; sluiten kan ook */ }
});

async function testKey(kind) {
  const isGroq = kind === "groq";
  const btn = $(isGroq ? "testGroq" : "testExa");
  const out = $(isGroq ? "groqStatus" : "exaStatus");
  const apiKey = $(isGroq ? "groq" : "exa").value.trim();
  out.className = "test-status";
  btn.disabled = true;
  out.textContent = "Testen…";
  try {
    // Leeg veld = opgeslagen key testen (worker valt daarop terug).
    const resp = await chrome.runtime.sendMessage(
      isGroq
        ? { type: "TEST_GROQ_KEY", apiKey, model: $("model").value }
        : { type: "TEST_EXA_KEY", apiKey }
    );
    if (resp?.ok) {
      out.textContent = "✓ Werkt";
      out.classList.add("ok");
    } else {
      out.textContent = `✗ ${(resp?.error || "mislukt").slice(0, 120)}`;
      out.classList.add("err");
    }
  } catch (e) {
    out.textContent = `✗ ${String(e?.message || e).slice(0, 120)}`;
    out.classList.add("err");
  } finally {
    btn.disabled = false;
  }
}

$("testGroq").addEventListener("click", () => testKey("groq"));
$("testExa").addEventListener("click", () => testKey("exa"));
