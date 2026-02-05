import {
  MARKETPLACE_IDS,
  MARKETPLACES,
  assembleOutputs,
  validateDescription,
  validateTitle,
  enforceMarketplaceDescriptionRules,
  enforceMarketplaceTitleRules,
  normalizeWhitespace,
} from "./marketplaces.js";
import { generateTemplateOnly, generateWithOllama } from "./ai.js";
import { generateImagePack } from "./imagegen.js";

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  outputs: null,
  activeMp: "wb",
  lastPhotoFile: null,
};

function setupReveal() {
  const els = $$(".reveal");
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add("is-in");
          io.unobserve(e.target);
        }
      }
    },
    { threshold: 0.12 }
  );
  els.forEach((el) => io.observe(el));
}

function setupTabs() {
  const tabs = $$(".tab");
  const panels = $$(".panel");
  const setActive = (mpId) => {
    state.activeMp = mpId;
    tabs.forEach((t) => t.classList.toggle("is-active", t.dataset.tab === mpId));
    panels.forEach((p) => p.classList.toggle("is-active", p.dataset.panel === mpId));
  };
  tabs.forEach((t) => t.addEventListener("click", () => setActive(t.dataset.tab)));
}

function setupPhotoPreview() {
  const input = $("#photo");
  const preview = $("#photoPreview");
  const img = $("#photoImg");
  const clear = $("#photoClear");

  const hide = () => {
    preview.hidden = true;
    img.removeAttribute("src");
  };

  input.addEventListener("change", () => {
    const file = input.files?.[0];
    if (!file) return hide();
    const url = URL.createObjectURL(file);
    img.src = url;
    preview.hidden = false;
  });

  clear.addEventListener("click", () => {
    input.value = "";
    hide();
  });
}

function selectedMarketplaces(form) {
  const set = new Set();
  $$('input[name="mp"]:checked', form).forEach((el) => set.add(el.value));
  const list = MARKETPLACE_IDS.filter((id) => set.has(id));
  return list.length ? list : ["wb"];
}

function readInputs(form) {
  const fd = new FormData(form);
  const photoFile =
    fd.get("photo") instanceof File && fd.get("photo").size ? /** @type {File} */ (fd.get("photo")) : null;
  return {
    productName: String(fd.get("productName") || ""),
    brand: String(fd.get("brand") || ""),
    model: String(fd.get("model") || ""),
    category: String(fd.get("category") || "default"),
    features: String(fd.get("features") || ""),
    color: String(fd.get("color") || ""),
    material: String(fd.get("material") || ""),
    size: String(fd.get("size") || ""),
    country: String(fd.get("country") || ""),
    bundle: String(fd.get("bundle") || ""),
    aiMode: String(fd.get("aiMode") || "ollama"),
    ollamaModel: String(fd.get("ollamaModel") || "llama3.1:8b-instruct"),
    photoFile,
  };
}

function setStatus(text, isError = false) {
  const el = $("#status");
  if (!el) return;
  el.textContent = text || "";
  el.style.color = isError ? "rgba(255, 77, 125, 0.92)" : "rgba(255, 255, 255, 0.72)";
}

function setOutStatus(text) {
  const el = $("#outStatus");
  if (!el) return;
  el.textContent = text || "";
  window.clearTimeout(setOutStatus._t);
  setOutStatus._t = window.setTimeout(() => {
    el.textContent = "";
  }, 1600);
}
setOutStatus._t = 0;

function renderIssues(container, issues) {
  container.innerHTML = "";
  for (const i of issues) {
    const div = document.createElement("div");
    div.className = `issue ${i.type === "warn" ? "issue--warn" : ""}`.trim();
    div.textContent = i.text;
    container.appendChild(div);
  }
}

function wireFieldValidation(mpId, category) {
  const prefix = mpId === "wb" ? "wb" : mpId === "ozon" ? "ozon" : "ym";
  const t = $(`#${prefix}Title`);
  const d = $(`#${prefix}Desc`);
  const tN = $(`#${prefix}TitleN`);
  const dN = $(`#${prefix}DescN`);
  const tI = $(`#${prefix}TitleIssues`);
  const dI = $(`#${prefix}DescIssues`);

  const apply = () => {
    if (tN) tN.textContent = String((t?.value || "").length);
    if (dN) dN.textContent = String((d?.value || "").length);
    if (tI) renderIssues(tI, validateTitle(mpId, t?.value || ""));
    if (dI) renderIssues(dI, validateDescription(mpId, d?.value || "", category));
  };

  t?.addEventListener("input", apply);
  d?.addEventListener("input", apply);
  apply();
}

function renderOutputs(outputs, category) {
  state.outputs = outputs;

  const applyPanel = (mpId, prefix) => {
    const p = outputs[mpId];
    if (!p) return;
    $(`#${prefix}Title`).value = p.title;
    $(`#${prefix}Bullets`).value = p.bullets.map((x) => `- ${x}`).join("\n");
    $(`#${prefix}Desc`).value = p.description;
    $(`#${prefix}Attrs`).value = JSON.stringify(p.attributes, null, 2);
    wireFieldValidation(mpId, category);
  };

  applyPanel("wb", "wb");
  applyPanel("ozon", "ozon");
  applyPanel("ym", "ym");
}

function getCurrentPayloadFromUI(mpId, category) {
  const prefix = mpId === "wb" ? "wb" : mpId === "ozon" ? "ozon" : "ym";
  const title = enforceMarketplaceTitleRules(mpId, $(`#${prefix}Title`).value || "");
  const desc = enforceMarketplaceDescriptionRules(mpId, $(`#${prefix}Desc`).value || "", category);
  const bullets = normalizeWhitespace($(`#${prefix}Bullets`).value || "")
    .split("\n")
    .map((x) => normalizeWhitespace(x.replace(/^-+\s*/, "")))
    .filter(Boolean)
    .slice(0, 10);
  let attrs = {};
  try {
    attrs = JSON.parse($(`#${prefix}Attrs`).value || "{}");
  } catch {
    attrs = {};
  }
  return { marketplace: mpId, title, bullets, description: desc, attributes: attrs };
}

async function copyCurrent(category) {
  const mpId = state.activeMp;
  const payload = getCurrentPayloadFromUI(mpId, category);
  const text = normalizeWhitespace(`
${MARKETPLACES[mpId].label}

Название:
${payload.title}

Буллеты:
- ${payload.bullets.join("\n- ")}

Описание:
${payload.description}
`.trim());
  await navigator.clipboard.writeText(text);
  setOutStatus("Скопировано");
}

function downloadBlob(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function setupExportActions() {
  const box = $(".out__actions");
  if (!box) return;

  box.addEventListener("click", async (e) => {
    const t = /** @type {HTMLElement} */ (e.target);
    const copy = t.closest("[data-copy]");
    const dl = t.closest("[data-dl]");
    const dlimg = t.closest("[data-dlimg]");

    const form = $("#form");
    const category = String(new FormData(form).get("category") || "default");

    if (copy) {
      try {
        await copyCurrent(category);
      } catch {
        setOutStatus("Не удалось скопировать");
      }
      return;
    }

    if (dl) {
      const type = dl.getAttribute("data-dl");
      const payloads = {};
      for (const mpId of MARKETPLACE_IDS) {
        payloads[mpId] = getCurrentPayloadFromUI(mpId, category);
      }

      if (type === "json") {
        downloadBlob("wb-animate-cards.json", JSON.stringify(payloads, null, 2), "application/json;charset=utf-8");
        setOutStatus("Скачано JSON");
      } else {
        // CSV
        const csv = (() => {
          const headers = ["marketplace", "title", "bullets", "description", "attributes_json"];
          const rows = [headers];
          for (const [mpId, p] of Object.entries(payloads)) {
            rows.push([
              mpId,
              p.title,
              p.bullets.join(" | "),
              p.description,
              JSON.stringify(p.attributes),
            ]);
          }
          return rows.map((r) => r.map(csvCell).join(",")).join("\n");
        })();
        downloadBlob("wb-animate-cards.csv", csv, "text/csv;charset=utf-8");
        setOutStatus("Скачано CSV");
      }
    }

    if (dlimg) {
      try {
        setOutStatus("Готовлю PNG…");
        const payload = getCurrentPayloadFromUI(state.activeMp, category);
        const files = await generateImagePack({
          mpId: state.activeMp,
          photoFile: state.lastPhotoFile,
          payload,
          style: "bold",
        });
        for (const f of files) {
          downloadBlob(f.filename, f.blob, "image/png");
        }
        setOutStatus(`Скачано: ${files.length} PNG`);
      } catch (err) {
        setOutStatus("Не удалось сделать PNG");
        console.error(err);
      }
    }
  });
}

function csvCell(v) {
  const s = String(v ?? "");
  const needs = /[",\n]/.test(s);
  const escaped = s.replace(/"/g, '""');
  return needs ? `"${escaped}"` : escaped;
}

function setupForm() {
  const form = $("#form");
  const resetBtn = $("#resetBtn");
  const generateBtn = $("#generateBtn");

  resetBtn.addEventListener("click", () => {
    form.reset();
    setStatus("");
    state.outputs = null;
    $("#photoPreview").hidden = true;
    $("#photoImg").removeAttribute("src");
    // очистка output
    for (const id of ["wb", "ozon", "ym"]) {
      const prefix = id === "ym" ? "ym" : id;
      $(`#${prefix}Title`).value = "";
      $(`#${prefix}Bullets`).value = "";
      $(`#${prefix}Desc`).value = "";
      $(`#${prefix}Attrs`).value = "{}";
      $(`#${prefix}TitleN`).textContent = "0";
      $(`#${prefix}DescN`).textContent = "0";
      $(`#${prefix}TitleIssues`).innerHTML = "";
      $(`#${prefix}DescIssues`).innerHTML = "";
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    setStatus("");
    generateBtn.disabled = true;
    generateBtn.style.opacity = "0.75";

    try {
      const inputs = readInputs(form);
      state.lastPhotoFile = inputs.photoFile;
      const selected = selectedMarketplaces(form);
      const category = inputs.category;

      if (!normalizeWhitespace(inputs.productName)) {
        setStatus("Заполните поле «Товар (кратко)».", true);
        return;
      }

      let gen;
      if (inputs.aiMode === "ollama") {
        try {
          gen = await generateWithOllama({
            inputs,
            category,
            model: inputs.ollamaModel,
            photoFile: inputs.photoFile,
            onProgress: (t) => setStatus(t),
          });
        } catch (err) {
          // Мягкий фоллбек: шаблонный режим
          setStatus(`ИИ недоступен, использую шаблонный режим. (${String(err?.message || err)})`, true);
          gen = generateTemplateOnly({ inputs });
        }
      } else {
        setStatus("Генерирую по шаблону…");
        gen = generateTemplateOnly({ inputs });
      }

      setStatus("Собираю форматы площадок…");
      const outputs = assembleOutputs({
        inputs,
        selected,
        category,
        gen,
      });

      renderOutputs(outputs, category);
      setStatus("Готово");
    } finally {
      generateBtn.disabled = false;
      generateBtn.style.opacity = "1";
    }
  });
}

function addSmallUX() {
  // Slight parallax on orbs based on pointer
  const orbs = $$(".orb");
  let raf = 0;
  window.addEventListener("pointermove", (e) => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const x = (e.clientX / window.innerWidth - 0.5) * 18;
      const y = (e.clientY / window.innerHeight - 0.5) * 18;
      orbs.forEach((o, i) => {
        const k = (i + 1) * 0.5;
        o.style.transform = `translate3d(${x * k}px, ${y * k}px, 0)`;
      });
    });
  });
}

setupReveal();
setupTabs();
setupPhotoPreview();
setupForm();
setupExportActions();
addSmallUX();

