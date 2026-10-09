// Popup: keys + voorkeuren opslaan in chrome.storage.local
const $ = (id) => document.getElementById(id);

(async () => {
  const MODEL_ALIASES = {
    "llama-3.3-70b-versatile": "openai/gpt-oss-120b",
    "llama-3.1-8b-instant": "openai/gpt-oss-20b",
    "mixtral-8x7b-32768": "openai/gpt-oss-120b",
    "gemma2-9b-it": "openai/gpt-oss-20b",
    "qwen/qwen3-32b": "openai/gpt-oss-120b",
  };
  const s = await chrome.storage.local.get(["groqApiKey", "exaApiKey", "groqModel"]);
  if (s.groqApiKey) $("groq").value = s.groqApiKey;
  if (s.exaApiKey) $("exa").value = s.exaApiKey;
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
  await chrome.storage.local.set({
    groqApiKey,
    exaApiKey,
    groqModel: $("model").value,
    autoGenerate: false,
  });
  const st = $("status");
  st.textContent = groqApiKey ? "✓ Opgeslagen. Herlaad een Startpage-pagina." : "⚠ Opgeslagen, maar vul nog een Groq-key in.";
  setTimeout(() => (st.textContent = ""), 3000);
});

async function testKey(kind) {
  const isGroq = kind === "groq";
  const btn = $(isGroq ? "testGroq" : "testExa");
  const out = $(isGroq ? "groqStatus" : "exaStatus");
  const apiKey = $(isGroq ? "groq" : "exa").value.trim();
  out.className = "test-status";
  if (!apiKey) {
    out.textContent = "Vul eerst een key in.";
    out.classList.add("err");
    return;
  }
  btn.disabled = true;
  out.textContent = "Testen…";
  try {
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
