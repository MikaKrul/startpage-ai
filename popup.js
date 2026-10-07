// Popup: keys + voorkeuren opslaan in chrome.storage.local
const $ = (id) => document.getElementById(id);

(async () => {
  const s = await chrome.storage.local.get(["groqApiKey", "exaApiKey", "groqModel", "autoGenerate"]);
  if (s.groqApiKey) $("groq").value = s.groqApiKey;
  if (s.exaApiKey) $("exa").value = s.exaApiKey;
  if (s.groqModel) $("model").value = s.groqModel;
  $("auto").checked = s.autoGenerate !== false;
})();

$("save").addEventListener("click", async () => {
  const groqApiKey = $("groq").value.trim();
  const exaApiKey = $("exa").value.trim();
  await chrome.storage.local.set({
    groqApiKey,
    exaApiKey,
    groqModel: $("model").value,
    autoGenerate: $("auto").checked,
  });
  const st = $("status");
  st.textContent = groqApiKey ? "✓ Opgeslagen. Herlaad een Startpage-pagina." : "⚠ Opgeslagen, maar vul nog een Groq-key in.";
  setTimeout(() => (st.textContent = ""), 3000);
});
