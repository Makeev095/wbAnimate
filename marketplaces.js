/**
 * Marketplace constraints + validation helpers.
 *
 * Sources (reference):
 * - Wildberries: https://seller.wildberries.ru/instructions/ru/ru/material/card-creation-rules
 * - Yandex Market: https://yandex.ru/support/marketplace/ru/assortment/fields/
 *
 * Notes:
 * - Marketplace rules change; keep constraints configurable.
 */

export const MARKETPLACE_IDS = /** @type {const} */ (["wb", "ozon", "ym"]);

export function wbDescriptionLimitByCategory(category) {
  switch (category) {
    case "health":
      return 5000;
    case "home":
      return 4000;
    case "special3000":
      return 3000;
    case "alcohol":
      return 1000;
    default:
      return 2000;
  }
}

export const MARKETPLACES = {
  wb: {
    id: "wb",
    label: "Wildberries",
    titleMax: 60,
    descMax: (category) => wbDescriptionLimitByCategory(category),
    bannedTitleChars: null,
    bannedCharsHint: null,
  },
  ozon: {
    id: "ozon",
    label: "Ozon",
    titleMax: 200,
    descMax: () => 6000,
    bannedTitleChars: null,
    bannedCharsHint: null,
  },
  ym: {
    id: "ym",
    label: "Яндекс Маркет",
    titleMax: 90,
    descMax: () => 2500,
    // По справке Маркета: запрещены кавычки, скобки, знаки |, \, /, ', *, ″, ×
    // Делаем мягко: подсказка/валидация + авто-замена на пробел (кроме "/")
    bannedTitleChars: /[()"[\]{}|\\/'*″×]/g,
    bannedCharsHint: `Запрещены: кавычки, скобки, |, \\\\, /, ', *, ″, ×`,
  },
};

const URL_LIKE = /(?:https?:\/\/|www\.|(?:\.ru\b)|(?:\.com\b)|(?:\.net\b)|(?:\.org\b))/i;
const CONTACT_LIKE = /(?:@|tg|telegram|whatsapp|wa\.me|vk\.com|instagram|тел\.|телефон|\+7|\b8\s?\d{3})/i;

export function normalizeWhitespace(s) {
  return String(s || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function stripLinksAndContacts(s) {
  // Агрессивно вычищаем ссылки/контакты (в шаблонном режиме это уменьшает риск модерации).
  let out = String(s || "");
  out = out.replace(/https?:\/\/\S+/gi, "").replace(/www\.\S+/gi, "");
  out = out.replace(/\b\S+\.(?:ru|com|net|org)\b/gi, "");
  out = out.replace(/\b(?:t\.me|vk\.com|wa\.me)\/\S+\b/gi, "");
  out = out.replace(/\b(?:тел\.?|телефон)\s*[:\-]?\s*[\d +()-]{6,}\b/gi, "");
  out = out.replace(/\+?\d[\d\s()-]{8,}\d/g, "");
  return normalizeWhitespace(out);
}

export function enforceMarketplaceTitleRules(mpId, title) {
  const mp = MARKETPLACES[mpId];
  let t = normalizeWhitespace(title);
  t = stripLinksAndContacts(t);
  if (mp?.bannedTitleChars) t = t.replace(mp.bannedTitleChars, " ").replace(/\s{2,}/g, " ").trim();
  if (mp?.titleMax) t = hardTrim(t, mp.titleMax);
  return t;
}

export function enforceMarketplaceDescriptionRules(mpId, desc, category) {
  const mp = MARKETPLACES[mpId];
  let d = normalizeWhitespace(desc);
  d = stripLinksAndContacts(d);
  const max = typeof mp?.descMax === "function" ? mp.descMax(category) : 0;
  if (max) d = hardTrim(d, max);
  return d;
}

export function hardTrim(s, maxChars) {
  const str = String(s || "");
  if (!maxChars || str.length <= maxChars) return str;
  // Обрезаем по словам, но гарантируем <= maxChars
  const slice = str.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(" ");
  if (lastSpace > Math.max(18, maxChars - 60)) return slice.slice(0, lastSpace).trim();
  return slice.trim();
}

export function validateTitle(mpId, title) {
  const mp = MARKETPLACES[mpId];
  const issues = [];
  const t = String(title || "");
  if (!t.trim()) issues.push({ type: "error", text: "Название пустое." });
  if (mp?.titleMax && t.length > mp.titleMax) issues.push({ type: "error", text: `Слишком длинное: ${t.length}/${mp.titleMax}.` });

  if (URL_LIKE.test(t)) issues.push({ type: "warn", text: "Похоже на ссылку/домен — лучше убрать." });
  if (CONTACT_LIKE.test(t)) issues.push({ type: "warn", text: "Похоже на контакты/мессенджеры — лучше убрать." });

  if (mp?.bannedTitleChars && mp.bannedTitleChars.test(t)) {
    issues.push({ type: "warn", text: mp.bannedCharsHint || "Есть запрещённые символы." });
  }
  return issues;
}

export function validateDescription(mpId, desc, category) {
  const mp = MARKETPLACES[mpId];
  const issues = [];
  const d = String(desc || "");
  const max = typeof mp?.descMax === "function" ? mp.descMax(category) : 0;
  if (!d.trim()) issues.push({ type: "warn", text: "Описание пустое — можно добавить." });
  if (max && d.length > max) issues.push({ type: "error", text: `Слишком длинное: ${d.length}/${max}.` });

  if (URL_LIKE.test(d)) issues.push({ type: "warn", text: "В описании есть ссылка/домен — лучше убрать." });
  if (CONTACT_LIKE.test(d)) issues.push({ type: "warn", text: "В описании есть контакты/мессенджеры — лучше убрать." });
  return issues;
}

export function splitFeatures(featuresText) {
  const raw = String(featuresText || "").trim();
  if (!raw) return [];
  return raw
    .split(/[,\n;•]+/g)
    .map((s) => normalizeWhitespace(s))
    .filter(Boolean)
    .slice(0, 12);
}

export function buildAttributesFromInputs(inputs) {
  const attrs = {};
  const add = (k, v) => {
    const val = normalizeWhitespace(v);
    if (val) attrs[k] = val;
  };

  add("product", inputs.productName);
  add("brand", inputs.brand);
  add("model", inputs.model);
  add("color", inputs.color);
  add("material", inputs.material);
  add("size", inputs.size);
  add("country", inputs.country);
  add("bundle", inputs.bundle);

  const features = splitFeatures(inputs.features);
  if (features.length) attrs.features = features;

  if (inputs.imageCaption) add("image_caption", inputs.imageCaption);
  return attrs;
}

export function buildBulletsFromInputs(inputs) {
  const out = [];

  const features = splitFeatures(inputs.features);
  for (const f of features) out.push(f);

  // Добавим пару буллетов из отдельных полей, если не дублируются
  const extra = [
    inputs.material ? `Материал: ${normalizeWhitespace(inputs.material)}` : "",
    inputs.size ? `Размер: ${normalizeWhitespace(inputs.size)}` : "",
    inputs.bundle ? `Комплектация: ${normalizeWhitespace(inputs.bundle)}` : "",
  ].filter(Boolean);

  for (const e of extra) if (!out.some((x) => x.toLowerCase() === e.toLowerCase())) out.push(e);

  // Укорачиваем до 6 буллетов
  return out
    .map((x) => hardTrim(x, 120))
    .filter(Boolean)
    .slice(0, 6);
}

export function buildTemplateText({ titleBase, bullets, attrs, mpId }) {
  // Шаблонный режим: максимально “сухо” и фактически.
  const parts = [];
  if (attrs.brand || attrs.model) {
    const brandModel = [attrs.brand, attrs.model].filter(Boolean).join(" ");
    if (brandModel) parts.push(brandModel);
  }
  if (attrs.color) parts.push(`Цвет: ${attrs.color}.`);
  if (attrs.material) parts.push(`Материал: ${attrs.material}.`);
  if (attrs.size) parts.push(`Размеры: ${attrs.size}.`);
  if (attrs.bundle) parts.push(`Комплектация: ${attrs.bundle}.`);

  const bulletsText = bullets.length ? `\n\nКлючевые преимущества:\n- ${bullets.join("\n- ")}` : "";

  const intro = mpId === "ozon" ? `${titleBase} — описание и характеристики.` : `${titleBase}.`;
  return normalizeWhitespace(`${intro}\n\n${parts.join(" ")}${bulletsText}`);
}

export function assembleOutputs({ inputs, selected, category, gen }) {
  /**
   * gen: { titleBase, bullets, descriptionBase }
   */
  const attrs = buildAttributesFromInputs({ ...inputs, imageCaption: gen.imageCaption || inputs.imageCaption });
  const bullets = gen.bullets?.length ? gen.bullets : buildBulletsFromInputs(inputs);

  const out = {};
  for (const mpId of selected) {
    const title = enforceMarketplaceTitleRules(mpId, gen.titleBase || buildFallbackTitle(inputs, mpId));
    const descRaw =
      gen.descriptionBase ||
      buildTemplateText({
        titleBase: title,
        bullets,
        attrs,
        mpId,
      });
    const description = enforceMarketplaceDescriptionRules(mpId, descRaw, category);

    out[mpId] = {
      marketplace: mpId,
      title,
      bullets,
      description,
      attributes: attrs,
      limits: {
        titleMax: MARKETPLACES[mpId].titleMax,
        descMax: MARKETPLACES[mpId].descMax(category),
      },
    };
  }
  return out;
}

export function buildFallbackTitle(inputs, mpId) {
  const core = normalizeWhitespace(inputs.productName);
  const brand = normalizeWhitespace(inputs.brand);
  const model = normalizeWhitespace(inputs.model);

  const pieces = [core, brand, model].filter(Boolean);
  let t = pieces.join(" ");
  if (!t) t = "Товар";

  // Минимальная оптимизация: WB коротко, остальные чуть длиннее
  if (mpId === "wb") t = hardTrim(t, 60);
  if (mpId === "ym") t = hardTrim(t, 90);
  return t;
}

export function toExportJson(outputs) {
  return JSON.stringify(outputs, null, 2);
}

export function toExportCsv(outputs) {
  // Универсальный CSV: marketplace, title, bullets, description, attributes_json
  const headers = ["marketplace", "title", "bullets", "description", "attributes_json"];
  const rows = [headers];

  for (const [mpId, payload] of Object.entries(outputs)) {
    const row = [
      mpId,
      payload.title,
      payload.bullets.join(" | "),
      payload.description,
      JSON.stringify(payload.attributes),
    ].map(csvCell);
    rows.push(row);
  }

  return rows.map((r) => r.join(",")).join("\n");
}

function csvCell(v) {
  const s = String(v ?? "");
  const needs = /[",\n]/.test(s);
  const escaped = s.replace(/"/g, '""');
  return needs ? `"${escaped}"` : escaped;
}

