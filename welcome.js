// Instelpagina (opent automatisch bij installatie en via Extension options).
// Keys gaan alleen als getypte waarde naar de background worker; de pagina
// leest ze nooit terug uit opslag en bewaart ze zelf nergens.
const $ = (id) => document.getElementById(id);
let status = { groqSet: false, exaSet: false };

function setStatus(text, kind) {
  const el = $("status");
  el.textContent = text || "";
  el.className = kind || "";
}

function refreshStatus(s) {
  if (s) status = s;
  $("groqSaved").hidden = !status.groqSet;
  $("exaSaved").hidden = !status.exaSet;
  if (status.groqSet) {
    $("groq").placeholder = "••••••••  (al ingesteld — plak een nieuwe key om te vervangen)";
    $("done").hidden = false;
  }
  if (status.exaSet) {
    $("exa").placeholder = "••••••••  (al ingesteld — plak een nieuwe key om te vervangen)";
  }
}

(async () => {
  try {
    const resp = await chrome.runtime.sendMessage({ type: "GET_KEY_STATUS" });
    if (resp?.ok) refreshStatus(resp);
  } catch { /* worker nog niet klaar; badges blijven gewoon uit */ }
})();

// Tonen/verbergen per veld. Na opslaan zetten we velden weer op "password".
function wireToggle(btnId, inputId) {
  const btn = $(btnId);
  const input = $(inputId);
  btn.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    btn.textContent = show ? "Verberg" : "Toon";
    btn.setAttribute("aria-pressed", String(show));
  });
}
wireToggle("toggleGroq", "groq");
wireToggle("toggleExa", "exa");

function resetField(inputId, toggleId) {
  const input = $(inputId);
  input.value = "";
  input.type = "password";
  const btn = $(toggleId);
  btn.textContent = "Toon";
  btn.setAttribute("aria-pressed", "false");
}

async function testKey(kind) {
  const isGroq = kind === "groq";
  const btn = $(isGroq ? "testGroq" : "testExa");
  const out = $(isGroq ? "groqStatus" : "exaStatus");
  const apiKey = $(isGroq ? "groq" : "exa").value.trim();
  out.className = "test-status";
  btn.disabled = true;
  out.textContent = "Testen…";
  try {
    // Leeg veld = de al opgeslagen key testen (worker valt daarop terug).
    const resp = await chrome.runtime.sendMessage(
      isGroq
        ? { type: "TEST_GROQ_KEY", apiKey, model: "openai/gpt-oss-120b" }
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

$("save").addEventListener("click", async () => {
  const groqApiKey = $("groq").value.trim();
  const exaApiKey = $("exa").value.trim();
  if (!groqApiKey && !status.groqSet) {
    setStatus("⚠ Vul eerst een Groq-key in — maak er gratis een aan via de knop bij stap 1.", "err");
    $("groq").focus();
    return;
  }
  const btn = $("save");
  btn.disabled = true;
  setStatus("Beveiligd opslaan…", "");
  try {
    const msg = { type: "SAVE_API_KEYS" };
    if (groqApiKey) msg.groqApiKey = groqApiKey;
    if (exaApiKey) msg.exaApiKey = exaApiKey;
    const resp = await chrome.runtime.sendMessage(msg);
    if (!resp?.ok) throw new Error(resp?.error || "opslaan mislukt");
    // Velden direct leegmaken: de platte key verdwijnt uit het formulier.
    resetField("groq", "toggleGroq");
    resetField("exa", "toggleExa");
    $("groqStatus").textContent = "";
    $("exaStatus").textContent = "";
    refreshStatus(resp);
    setStatus(
      resp.groqSet
        ? "✓ Opgeslagen. Je keys staan versleuteld op dit apparaat."
        : "⚠ Opgeslagen, maar vul nog een Groq-key in.",
      resp.groqSet ? "ok" : "err"
    );
  } catch (e) {
    setStatus(`✗ ${String(e?.message || e).slice(0, 200)}`, "err");
  } finally {
    btn.disabled = false;
  }
});
