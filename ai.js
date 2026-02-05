import { normalizeWhitespace, splitFeatures } from "./marketplaces.js";

const OLLAMA_URL = "http://localhost:11434";

function safeJsonParse(s) {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function stripCodeFences(s) {
  return String(s || "")
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();
}

export async function fileToBase64(file) {
  if (!file) return null;
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function ollamaGenerate({ model, prompt, images, signal }) {
  const res = await fetch(`${OLLAMA_URL}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      prompt,
      stream: false,
      images: images?.length ? images : undefined,
    }),
    signal,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Ollama HTTP ${res.status}. ${text}`.trim());
  }

  const data = await res.json();
  const response = typeof data?.response === "string" ? data.response : "";
  return response.trim();
}

export function buildAiPrompt({ inputs, category, imageCaption }) {
  const features = splitFeatures(inputs.features);
  const facts = [
    inputs.productName ? `Товар: ${normalizeWhitespace(inputs.productName)}` : "",
    inputs.brand ? `Бренд: ${normalizeWhitespace(inputs.brand)}` : "",
    inputs.model ? `Модель/серия: ${normalizeWhitespace(inputs.model)}` : "",
    inputs.color ? `Цвет: ${normalizeWhitespace(inputs.color)}` : "",
    inputs.material ? `Материал: ${normalizeWhitespace(inputs.material)}` : "",
    inputs.size ? `Размеры: ${normalizeWhitespace(inputs.size)}` : "",
    inputs.country ? `Страна: ${normalizeWhitespace(inputs.country)}` : "",
    inputs.bundle ? `Комплектация: ${normalizeWhitespace(inputs.bundle)}` : "",
    imageCaption ? `Что на фото: ${normalizeWhitespace(imageCaption)}` : "",
    features.length ? `Ключевые характеристики: ${features.join(", ")}` : "",
    category ? `Категория (для лимитов описания WB): ${category}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  return normalizeWhitespace(`
Ты — помощник по созданию карточек товара для маркетплейсов (Wildberries/Ozon/Яндекс Маркет).

Нужно сгенерировать КОРОТКИЙ и ФАКТИЧЕСКИЙ текст без воды, без преувеличений, без сравнений с конкурентами.
Запрещено: ссылки, домены, контакты, цены, акции, обещания "лучший/№1", упоминания других площадок, эмодзи.
Пиши на русском.

Сделай результат в СТРОГОМ JSON (без комментариев и без Markdown), вот схема:
{
  "title": "строка, максимум 60 символов",
  "bullets": ["4-6 пунктов, каждый до 110 символов"],
  "description": "1-3 абзаца, максимум 1500 символов",
  "image_caption": "краткое описание товара по фото или пустая строка"
}

Факты о товаре:
${facts}

Сгенерируй так, чтобы title был максимально информативным (тип товара + бренд/модель + 1-2 ключевых параметра).
`.trim());
}

export async function generateWithOllama({ inputs, category, model, photoFile, onProgress }) {
  const ac = new AbortController();
  const timeout = setTimeout(() => ac.abort(), 45_000);
  try {
    let imageCaption = "";
    const base64 = photoFile ? await fileToBase64(photoFile) : null;

    // 1) Caption (optional)
    if (base64) {
      onProgress?.("Анализирую фото…");
      // В идеале vision-модель (llava) — но если пользователь выбрал другую, попробуем всё равно.
      const captionPrompt = normalizeWhitespace(`
Опиши одним предложением, что изображено на фото (товар и заметные свойства). Без брендов, если не уверена.
Только русский язык. Без эмодзи. Без кавычек.
`.trim());
      try {
        const cap = await ollamaGenerate({
          model,
          prompt: captionPrompt,
          images: [base64],
          signal: ac.signal,
        });
        imageCaption = normalizeWhitespace(cap).replace(/[.]{2,}/g, ".").slice(0, 220);
      } catch {
        // Мягкий фоллбек: caption пустой
        imageCaption = "";
      }
    }

    // 2) Main generation
    onProgress?.("Генерирую текст…");
    const prompt = buildAiPrompt({ inputs, category, imageCaption });
    const raw = await ollamaGenerate({ model, prompt, signal: ac.signal });
    const cleaned = stripCodeFences(raw);

    const parsed = safeJsonParse(cleaned);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Не удалось распарсить JSON от модели. Переключите режим на «Шаблонный» или попробуйте другую модель.");
    }

    return {
      titleBase: normalizeWhitespace(parsed.title || ""),
      bullets: Array.isArray(parsed.bullets) ? parsed.bullets.map(normalizeWhitespace).filter(Boolean).slice(0, 8) : [],
      descriptionBase: normalizeWhitespace(parsed.description || ""),
      imageCaption: normalizeWhitespace(parsed.image_caption || imageCaption || ""),
    };
  } finally {
    clearTimeout(timeout);
  }
}

export function generateTemplateOnly({ inputs }) {
  // Минимальный, но стабильный режим — без ИИ.
  const features = splitFeatures(inputs.features);
  const bullets = features.length ? features.slice(0, 6) : [];
  const title = normalizeWhitespace([inputs.productName, inputs.brand, inputs.model].filter(Boolean).join(" "));
  const desc = normalizeWhitespace(
    [
      `${title || "Товар"} — описание и характеристики.`,
      inputs.material ? `Материал: ${inputs.material}.` : "",
      inputs.size ? `Размеры: ${inputs.size}.` : "",
      inputs.color ? `Цвет: ${inputs.color}.` : "",
      inputs.bundle ? `Комплектация: ${inputs.bundle}.` : "",
      bullets.length ? `Преимущества: ${bullets.join("; ")}.` : "",
    ]
      .filter(Boolean)
      .join("\n\n")
  );

  return {
    titleBase: title || "Товар",
    bullets,
    descriptionBase: desc,
    imageCaption: "",
  };
}

export function explainOllamaSetup() {
  return normalizeWhitespace(`
Чтобы использовать «ИИ (Ollama)» бесплатно:
1) Установите Ollama: https://ollama.com
2) Скачайте модель, например:
   - llama3.1:8b-instruct
   - qwen2.5:7b-instruct
   - mistral
3) Убедитесь, что Ollama запущен и доступен по http://localhost:11434

Если генерация с фото не работает, используйте vision-модель (например, llava) или переключитесь на «Шаблонный» режим.
`.trim());
}

