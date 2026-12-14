// Startpage AI Overzicht – content script
// Wordt uitgevoerd op startpage.com. Taken:
// 1. Zoekopdracht + resultaten uit de DOM scrapen (gratis context, geen extra API nodig)
// 2. Vaste "AI-overzicht"-knop rechtsonder + panel boven webresultaten
// 3. Background service worker om Groq (/ Exa) aan te roepen vragen (geen CORS in content script)
(() => {
  const PANEL_ID = "sp-ai-overview-panel";
  const TAB_ID = "sp-ai-overview-tab";
  const FLOATING_ID = "sp-ai-floating-btn";
  const DEBUG = false;
  const log = (...a) => DEBUG && console.log("[sp-ai]", ...a);
  // Sterretje zoals in de mockup (SVG i.p.v. een tekenletter).
  const SPARK_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 2L14.5 9.5L22 12L14.5 14.5L12 22L9.5 14.5L2 12L9.5 9.5Z" fill="currentColor"/></svg>`;
  // Actie-iconen in de paneelkop: zelfde lijnstijl (stroke, ronde uiteinden).
  const REFRESH_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg>`;
  const CHEVRON_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg>`;

  const getQuery = () => {
    try {
      const url = new URL(location.href);
      for (const k of ["query", "q", "search", "text", "s", "keyword", "wd"]) {
        const v = url.searchParams.get(k);
        if (v && v.trim()) return v.trim();
      }
    } catch { /* geen geldige URL */ }
    // Startpage heeft meerdere inputs (soms verborgen/leeg); pak de langste
    // zichtbare waarde zodat we nooit per ongeluk een leeg veld pakken.
    let best = "";
    document
      .querySelectorAll('input[name="query"], input[name="q"], input[type="search"], input[type="text"], input:not([type])')
      .forEach((el) => {
        if (el.type === "hidden" || el.disabled) return;
        const v = (el.value || "").trim();
        if (v.length > best.length) best = v;
      });
    return best;
  };

  // ---- 1. Zoekresultaten scrapen ----
  // Startpage markup wisselt (w-gl__result / .result / .web-result). Daarom
  // meerdere selectoren + generieke fallback op externe links met snippet-tekst.
  function scrapeResults(max = 8) {
    const out = [];
    const seen = new Set();
    const cards = document.querySelectorAll(
      ".w-gl__result, div.result, .web-result, section[class*='result'], div[class*='w-gl__result-body']"
    );
    const pickText = (el) =>
      (el?.innerText || el?.textContent || "").replace(/\s+/g, " ").trim();

    const push = (title, url, snippet) => {
      if (!title || !url) return;
      try {
        const u = new URL(url, location.origin);
        if (!/^https?:/.test(u.protocol)) return;
        // Interne startpage-links overslaan
        if (u.hostname.includes("startpage.com")) {
          // behoud alleen echte out-links via ?url= / redirect-param
          const real = u.searchParams.get("url") || u.searchParams.get("u");
          if (!real) return;
          url = real;
        }
        const key = url.split("#")[0];
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ title: title.slice(0, 200), url: url.slice(0, 500), snippet: (snippet || "").slice(0, 600) });
      } catch { /* negeer */ }
    };

    cards.forEach((card) => {
      if (out.length >= max) return;
      const link =
        card.querySelector("a.w-gl__result-title, a.result-link, a[class*='title']") ||
        card.querySelector("a[href^='http']");
      const title = link ? pickText(link) : "";
      const url = link?.href || "";
      const snip =
        card.querySelector(".w-gl__description, p[class*='description'], p") || null;
      push(title, url, snip ? pickText(snip) : pickText(card).slice(title.length, title.length + 400));
    });

    // Fallback: losse externe links met omliggende tekst
    if (out.length < 3) {
      document.querySelectorAll("#main a[href^='http'], main a[href^='http']").forEach((a) => {
        if (out.length >= max) return;
        const title = pickText(a);
        if (title.length < 15 || title.length > 200) return;
        const parent = a.closest("div, li, section");
        const snippet = parent ? pickText(parent).slice(0, 400) : "";
        push(title, a.href, snippet);
      });
    }
    log("scraped", out.length, out);
    return out.slice(0, max);
  }

  // ---- 2a. AI-knop rechtsonder ----
  // Vaste AI-knop rechtsonder in mockup-stijl (zie styles.css).
  function ensureAiButton(query) {
    // Oude tab-kloon / hamburger-variant opruimen als die er nog staat
    document.getElementById(TAB_ID)?.remove();
    let btn = document.getElementById(FLOATING_ID);
    if (!btn) {
      btn = document.createElement("button");
      btn.id = FLOATING_ID;
      btn.type = "button";
      btn.title = "Toon AI-overzicht (toets A)";
      btn.setAttribute("aria-label", "Toon AI-overzicht");
      btn.innerHTML = `<span class="sp-ai-fab-spark">${SPARK_SVG}</span><span>AI-overzicht</span>`;
      btn.addEventListener("click", () => {
        // Query pas bij klik lezen: URL/input kan intussen zijn gevuld
        const q = getQuery() || query;
        if (!q) {
          // Geen stille no-op meer: toon het panel met een hint
          const panel = ensurePanel("");
          setPanelOpen(panel, true);
          panel.querySelector(".sp-ai-meta").textContent = "";
          panel.querySelector(".sp-ai-query").textContent = "";
          panel.querySelector(".sp-ai-body").innerHTML =
            `<p class="sp-ai-error">Geen zoekopdracht gevonden. Typ eerst iets in het zoekvak van Startpage en klik dan opnieuw op AI-overzicht.</p>`;
          return;
        }
        // Bewust geen scroll naar het panel: de pagina blijft staan waar
        // de gebruiker is; het panel verschijnt bovenaan de resultaten.
        generate(q, false);
      });
      (document.body || document.documentElement).appendChild(btn);
      log("AI-knop rechtsonder getoond");
    }
    btn.classList.remove("sp-ai-hamburger");
    if (!btn.isConnected) (document.body || document.documentElement).appendChild(btn);
    return true;
  }

  // Sneltoets: toets A opent het AI-overzicht (zelfde actie als de knop hierboven).
  // Nooit als de gebruiker ergens aan het typen is (zoekvak!) of een
  // modifiertoets vasthoudt — Ctrl/Cmd/Alt-combinaties blijven van de browser.
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.key || "").toLowerCase() !== "a") return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ""))) return;
    if (!/startpage\.com$/.test(location.hostname) && !location.hostname.endsWith(".startpage.com")) return;
    document.getElementById(FLOATING_ID)?.click();
  });

  // ---- 2b. Panel direct onder "Webresultaten" (Google-style) ----
  // Doelanker (door gebruiker aangeleverd):
  // <span class="w-gl-attribution css-3hwbs2">Webresultaten</span>
  // Het panel komt direct HIERRONDER, nergens anders.
  function findWebresultatenLabel() {
    const scoped = document.querySelectorAll("span.w-gl-attribution");
    for (const s of scoped) {
      if (/^\s*Webresultaten\s*$/i.test(s.textContent || "")) return s;
    }
    // Fallback: willekeurige node met exact die tekst (oude markup)
    return (
      [...document.querySelectorAll("div, p, h2, span")].find((el) =>
        /^\s*Webresultaten\s*$/i.test(el.textContent || "")
      ) || null
    );
  }
  // In-/uitgeklapt via één class op het panel (zie styles.css); de chevron
  // draait daar via CSS 180° als het panel ingeklapt is.
  function setPanelOpen(panel, open) {
    panel.classList.toggle("sp-ai-collapsed", !open);
    const btn = panel.querySelector(".sp-ai-toggle");
    if (!btn) return;
    btn.setAttribute("aria-expanded", String(open));
    btn.setAttribute("aria-label", open ? "AI-overzicht inklappen" : "AI-overzicht uitklappen");
    btn.title = open ? "Inklappen" : "Uitklappen";
  }

  function ensurePanel(query) {
    let panel = document.getElementById(PANEL_ID);
    if (panel) return panel;
    panel = document.createElement("section");
    panel.id = PANEL_ID;
    panel.setAttribute("aria-live", "polite");
    panel.innerHTML = `
      <div class="sp-ai-head">
        <div class="sp-ai-title"><span class="sp-ai-spark">${SPARK_SVG}</span>AI-overzicht</div>
        <div class="sp-ai-actions">
          <button class="sp-ai-retry" type="button" title="Opnieuw genereren">${REFRESH_SVG}Opnieuw</button>
          <button class="sp-ai-toggle" type="button" aria-expanded="true" aria-label="AI-overzicht inklappen" title="Inklappen">${CHEVRON_SVG}</button>
        </div>
      </div>
      <div class="sp-ai-collapsible">
        <div class="sp-ai-query"></div>
        <div class="sp-ai-body"><div class="sp-ai-skeleton"><span></span><span></span><span></span></div><p class="sp-ai-status">Antwoord genereren…</p></div>
        <div class="sp-ai-sources"></div>
        <button class="sp-ai-sources-btn" type="button" aria-expanded="false" hidden>Bekijk bronnen +</button>
      </div>
      <div class="sp-ai-meta"></div>`;

    panel.querySelector(".sp-ai-toggle").addEventListener("click", () => {
      setPanelOpen(panel, panel.classList.contains("sp-ai-collapsed"));
    });
    panel.querySelector(".sp-ai-retry").addEventListener("click", () => generate(query, true));
    panel.querySelector(".sp-ai-sources-btn").addEventListener("click", (e) => {
      const open = panel.classList.toggle("sp-ai-sources-open");
      e.currentTarget.setAttribute("aria-expanded", String(open));
      e.currentTarget.textContent = open ? "Verberg bronnen −" : "Bekijk bronnen +";
    });

    // Plaatsing: BOVENAAN, direct onder "Webresultaten" en boven het 1e resultaat.
    // Strategie: zet het panel vlak vóór de eerste ZICHTBARE resultaat-kaart. Die kaart
    // staat onder de "Webresultaten"-regel, dus het panel belandt er automatisch tussen.
    // Zonder resultaten (lege SERP / nog aan het laden): vóór het "geen resultaten"-
    // blok, of anders bovenaan de resultatenkolom (#main). Grote wrappers (<main> op
    // de SERP is een flex-container waarin ÓÓK de sidebar zit) nooit als anker
    // gebruiken — daar krijgt het panel een eigen smalle kolom naast de resultaten.
    // Verborgen kaarten (0x0, bv. ingeklapte wiki/kennis-kaart) overslaan — daarachter
    // zou het panel onzichtbaar worden.
    const RESULT_SEL = ".w-gl__result, div.result, .web-result, section[class*='result']";
    const firstVisibleCard = () => {
      const cards = [...document.querySelectorAll(RESULT_SEL)];
      for (const c of cards) {
        try {
          const b = c.getBoundingClientRect();
          if (b.width > 40 && b.height > 40) return c;
        } catch { /* volgende */ }
      }
      return null;
    };
    // "Geen resultaten"-blok zoeken (Startpage: div.noresults met de
    // "Uh-oh, er zijn geen resultaten"-melding). De melding zit genest
    // (div.noresults > div.noresults-empty), dus het BUITENSTE blok pakken.
    const findNoResultsBlock = () => {
      const scope = document.querySelector("#main") || document;
      const all = [...scope.querySelectorAll(
        ".noresults, .no-results, div[class*='noresult'], div[class*='no-result']"
      )];
      return all.find((el) => !all.some((o) => o !== el && o.contains(el))) || null;
    };
    const labelEl = findWebresultatenLabel();
    const firstCard = firstVisibleCard();
    if (firstCard) {
      try {
        firstCard.insertAdjacentElement("beforebegin", panel);
        if (panel.isConnected) return panel;
      } catch {
        // val door naar label-fallback
      }
    }
    if (labelEl) {
      try {
        // Direct na de span zelf = garandeert "hieronder", zonder groot wrapper-div
        // dat het panel naar onderaan de pagina duwt.
        labelEl.insertAdjacentElement("afterend", panel);
        if (panel.isConnected) return panel;
        const block = labelEl.closest("div") || labelEl.parentElement;
        if (block && block !== document.body) {
          block.insertAdjacentElement("afterend", panel);
          if (panel.isConnected) return panel;
        }
      } catch {
        // val door naar laatste fallback
      }
    }
    // Geen kaarten én geen "Webresultaten"-label: lege SERP (of resultaten
    // zijn nog aan het laden). Direct vóór het "geen resultaten"-blok is
    // exact de plek waar de webresultaten zouden beginnen — het panel
    // belandt dus in de resultatenkolom, net als bij een normale SERP.
    const noRes = findNoResultsBlock();
    if (noRes?.parentElement) {
      try {
        noRes.insertAdjacentElement("beforebegin", panel);
        if (panel.isConnected) return panel;
      } catch {
        // val door naar kolom-fallback
      }
    }
    // Resultatenkolom: #main (section) is de kolom zelf. NIET in <main>
    // prependen — dat is op de SERP een flex-wrapper waarin ook de sidebar
    // zit, waardoor het panel een eigen smalle kolom ernaast krijgt.
    const col = document.querySelector("#main");
    if (col) {
      try {
        col.prepend(panel);
        if (panel.isConnected) return panel;
      } catch {
        // val door naar zoekbalk-fallback
      }
    }
    // Geen resultatenkolom (bv. homepage): onder de zoekbalk plaatsen,
    // niet boven de pagina-header. Form#search is het zichtbare
    // zoekformulier; verborgen 0×0-formulieren overslaan.
    const searchForm =
      document.querySelector("form#search") ||
      [...document.querySelectorAll("form")].find((f) => {
        try {
          const b = f.getBoundingClientRect();
          return b.width > 200 && b.height > 20;
        } catch { return false; }
      });
    if (searchForm?.parentElement) {
      try {
        searchForm.insertAdjacentElement("afterend", panel);
        if (panel.isConnected) return panel;
      } catch {
        // val door naar laatste fallback
      }
    }
    // Laatste fallback: bovenaan de main-container, nooit onderaan
    const container = document.querySelector("main");
    if (container) {
      try {
        container.prepend(panel);
      } catch {
        document.body.prepend(panel);
      }
    } else {
      document.body.prepend(panel);
    }
    return panel;
  }

  function renderSources(sources) {
    const box = document.querySelector(`#${PANEL_ID} .sp-ai-sources`);
    if (!box) return;
    if (!sources?.length) {
      box.innerHTML = "";
      return;
    }
    box.innerHTML =
      `<div class="sp-ai-src-title">Bronnen</div>` +
      sources
        .map((s, i) => {
          let host = "";
          try { host = new URL(s.url).hostname.replace(/^www\./, ""); } catch { /* */ }
          const t = (s.title || host || s.url).replace(/</g, "&lt;");
          return `<a class="sp-ai-chip" href="${s.url}" target="_blank" rel="noopener"><span class="sp-ai-n">${i + 1}</span><span class="sp-ai-chip-t">${t}</span><span class="sp-ai-chip-h">${host}</span></a>`;
        })
        .join("");
  }

  // Mini-markdown → HTML (veilig: eerst escapen, dan formatteren)
  // Citations [n] worden klikbare links naar sources[n-1] (zelfde nummering
  // als de bronnenlijst onderaan het paneel en als de prompt in background.js).
  function mdToHtml(md, sources = []) {
    const citeHref = (n) => {
      const u = sources[Number(n) - 1]?.url || "";
      if (!/^https?:\/\//i.test(u)) return "";
      return u.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    };
    let esc = (md || "")
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    // code blocks ``` ```
    esc = esc.replace(/```([\s\S]*?)```/g, (_, c) => `<pre>${c}</pre>`);
    // headings
    esc = esc.replace(/^### (.*)$/gm, "<h4>$1</h4>").replace(/^## (.*)$/gm, "<h3>$1</h3>");
    // bold / italic
    esc = esc.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/(^|\W)\*(.+?)\*/g, "$1<em>$2</em>");
    // lijsten
    esc = esc.replace(/^\s*[-•] (.*)$/gm, "<li>$1</li>");
    esc = esc.replace(/((?:<li>.*<\/li>\n?)+)/g, "<ul>$1</ul>");
    esc = esc.replace(/^\s*\d+[.)] (.*)$/gm, "<li>$1</li>");
    // citaties [1] → klikbare link (fallback: alleen opmaak als de bron ontbreekt)
    esc = esc.replace(/\[(\d{1,2})\]/g, (_, n) => {
      const u = citeHref(n);
      return u
        ? `<a class="sp-ai-cite" href="${u}" title="${u}" target="_blank" rel="noopener">[${n}]</a>`
        : `<sup class="sp-ai-cite">[${n}]</sup>`;
    });
    // paragrafen
    esc = esc
      .split(/\n{2,}/)
      .map((p) => (/^<(h3|h4|ul|pre|li)/.test(p.trim()) ? p : `<p>${p.replace(/\n/g, "<br>")}</p>`))
      .join("");
    // links
    esc = esc.replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
    return esc;
  }

  async function generate(query, force = false) {
    const panel = ensurePanel(query);
    setPanelOpen(panel, true);
    const body = panel.querySelector(".sp-ai-body");
    const qEl = panel.querySelector(".sp-ai-query");
    qEl.textContent = `“${query}”`;
    if (!force && panel.dataset.q === query && panel.dataset.done === "1") return;
    if (!force && panel.dataset.busy === "1") return; // al bezig → geen dubbele aanroep
    panel.querySelector(".sp-ai-meta").textContent = "";
    panel.classList.remove("sp-ai-sources-open");
    const sourcesBtn = panel.querySelector(".sp-ai-sources-btn");
    sourcesBtn.hidden = true;
    sourcesBtn.setAttribute("aria-expanded", "false");
    sourcesBtn.textContent = "Bekijk bronnen +";
    panel.dataset.busy = "1";
    panel.dataset.q = query;

    const results = scrapeResults(8);
    if (!results.length && !force) {
      // Resultaten laden nog? eenmalig opnieuw proberen
      await new Promise((r) => setTimeout(r, 1500));
    }
    const fresh = scrapeResults(8);
    body.innerHTML = `<div class="sp-ai-skeleton"><span></span><span></span><span></span></div><p class="sp-ai-status">Antwoord genereren op basis van ${fresh.length || "de"} zoekresultaten…</p>`;
    renderSources(fresh);

    try {
      const resp = await chrome.runtime.sendMessage({
        type: "GENERATE_AI_OVERVIEW",
        query,
        results: fresh,
        url: location.href,
      });
      if (!resp?.ok) {
        panel.dataset.busy = "";
        if (resp?.code === "NO_GROQ_KEY") {
          body.innerHTML = `<p class="sp-ai-error">Voeg eerst je <strong>gratis Groq API-key</strong> toe via de extensie-popup (icoon in de werkbalk → <em>Startpage AI Overzicht</em>). Haal er een op via <code>console.groq.com/keys</code>.</p>`;
        } else {
          body.innerHTML = `<p class="sp-ai-error">Genereren mislukt: ${(resp?.error || "onbekende fout").toString().slice(0, 300)}</p>`;
        }
        return;
      }
      const effectiveSources = resp.sources?.length ? resp.sources : fresh;
      body.innerHTML = `<div class="sp-ai-answer">${mdToHtml(resp.answer, effectiveSources)}</div>`;
      panel.querySelector(".sp-ai-sources-btn").hidden = !effectiveSources.length;
      panel.querySelector(".sp-ai-meta").textContent = resp.usedExa
        ? "Verrijkt met Exa-zoekresultaten."
        : "Gebaseerd op Startpage-resultaten op deze pagina.";
      if (resp.sources?.length) renderSources(resp.sources);
      panel.dataset.done = "1";
      panel.dataset.busy = "";
    } catch (e) {
      panel.dataset.busy = "";
      body.innerHTML = `<p class="sp-ai-error">Genereren mislukt: ${String(e?.message || e).slice(0, 300)}</p>`;
    }
  }

  function boot() {
    if (!/startpage\.com$/.test(location.hostname) && !location.hostname.endsWith(".startpage.com")) return;
    // Click-to-show: bij laden ALLEEN de AI-knop injecteren, nooit het panel,
    // nooit automatisch genereren. Panel + generatie pas na klik op de AI-knop of toets A.
    // De knop staat altijd rechtsonder, ook zonder query.
    ensureAiButton(getQuery());
  }

  function keepAlive() {
    if (!/startpage\.com$/.test(location.hostname) && !location.hostname.endsWith(".startpage.com")) return;
    // Altijd herpositioneren: zo verhuist de knop mee zodra het hamburgermenu
    // (opnieuw) in de DOM staat, en komt hij terug na een re-render.
    ensureAiButton(getQuery());
    document.getElementById(TAB_ID)?.remove(); // legacy-tab restant opruimen
  }

  // Persistente bewaking: Startpage rendert de tab-balk client-side en kan onze
  // knop bij elke re-render weggooien. Deze observer leeft zolang de pagina leeft.
  let keepAliveScheduled = false;
  const keeper = new MutationObserver(() => {
    if (keepAliveScheduled) return;
    keepAliveScheduled = true;
    // Micro-debounce: één check per DOM-burst, geen loop (keepAlive muteert de
    // DOM alleen als de knop echt weg is).
    queueMicrotask(() => {
      keepAliveScheduled = false;
      keepAlive();
    });
  });
  keeper.observe(document.documentElement, { childList: true, subtree: true });

  // SPA-navigatie binnen Startpage opvangen (href-poll + history-hooks)
  function handleNav() {
    document.getElementById(PANEL_ID)?.remove();
    document.getElementById(TAB_ID)?.remove();
    document.getElementById(FLOATING_ID)?.remove();
    boot();
  }
  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      handleNav();
    } else {
      // Extra vangnet (max 1x per 2s): knop weg maar URL gelijk → herinjecteren
      keepAlive();
    }
  }, 2000);
  const _pushState = history.pushState.bind(history);
  history.pushState = (...args) => {
    const r = _pushState(...args);
    queueMicrotask(handleNav);
    return r;
  };
  const _replaceState = history.replaceState.bind(history);
  history.replaceState = (...args) => {
    const r = _replaceState(...args);
    queueMicrotask(handleNav);
    return r;
  };
  window.addEventListener("popstate", handleNav);

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
