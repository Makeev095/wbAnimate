import { normalizeWhitespace } from "./marketplaces.js";

const DEFAULT_W = 900;
const DEFAULT_H = 1200; // 3:4 — подходит для Ozon/Market; WB принимает >=700x900

function createCanvas(w = DEFAULT_W, h = DEFAULT_H) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D недоступен.");
  return { c, ctx };
}

function roundedRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function drawShadowedImageContain(ctx, img, box) {
  const { x, y, w, h } = box;
  const iw = img.width;
  const ih = img.height;
  const s = Math.min(w / iw, h / ih);
  const dw = iw * s;
  const dh = ih * s;
  const dx = x + (w - dw) / 2;
  const dy = y + (h - dh) / 2;

  // Shadow "under" product (simple ellipse)
  ctx.save();
  ctx.translate(x + w / 2, y + h * 0.82);
  ctx.scale(w * 0.32, h * 0.06);
  ctx.fillStyle = "rgba(0,0,0,0.18)";
  ctx.beginPath();
  ctx.ellipse(0, 0, 1, 1, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.drawImage(img, dx, dy, dw, dh);
}

function wrapLines(ctx, text, maxWidth) {
  const t = normalizeWhitespace(text);
  if (!t) return [];
  const words = t.split(" ");
  const lines = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function truncateToLines(lines, maxLines) {
  if (lines.length <= maxLines) return lines;
  const out = lines.slice(0, maxLines);
  out[maxLines - 1] = out[maxLines - 1].replace(/\s+$/, "") + "…";
  return out;
}

async function fileToImageBitmap(file) {
  if (!file) return null;
  const blob = file instanceof Blob ? file : null;
  if (!blob) return null;
  // createImageBitmap быстрее, но не везде; fallback на HTMLImageElement
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(blob);
    } catch {
      // ignore
    }
  }
  return await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Не удалось загрузить изображение."));
    };
    img.src = url;
  });
}

function canvasToPngBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

export async function renderMainPhotoPng({ photoFile, w = DEFAULT_W, h = DEFAULT_H }) {
  const { c, ctx } = createCanvas(w, h);

  // Белый фон — самый безопасный вариант для главного фото.
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  // Safe area margins
  const pad = Math.round(w * 0.08);
  const box = { x: pad, y: pad, w: w - pad * 2, h: h - pad * 2 };

  const img = await fileToImageBitmap(photoFile);
  if (img) {
    drawShadowedImageContain(ctx, img, box);
  } else {
    // Placeholder
    ctx.fillStyle = "rgba(0,0,0,0.06)";
    roundedRect(ctx, box.x, box.y, box.w, box.h, 28);
    ctx.fill();
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.font = "700 34px Unbounded, Inter, system-ui";
    ctx.fillText("Добавьте фото", box.x + 34, box.y + 80);
    ctx.font = "500 18px Inter, system-ui";
    ctx.fillStyle = "rgba(0,0,0,0.42)";
    ctx.fillText("Для главного изображения нужен исходник", box.x + 34, box.y + 116);
  }

  const blob = await canvasToPngBlob(c);
  if (!blob) throw new Error("Не удалось сформировать PNG.");
  return blob;
}

export async function renderInfographicPng({
  photoFile,
  title,
  bullets,
  style = "bold",
  w = DEFAULT_W,
  h = DEFAULT_H,
}) {
  const { c, ctx } = createCanvas(w, h);

  // Background
  const g = ctx.createLinearGradient(0, 0, w, h);
  if (style === "clean") {
    g.addColorStop(0, "#0b1020");
    g.addColorStop(0.6, "#10183a");
    g.addColorStop(1, "#0b1020");
  } else {
    g.addColorStop(0, "#0b1020");
    g.addColorStop(0.45, "#5b5bff");
    g.addColorStop(1, "#ff4d7d");
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Subtle noise overlay
  ctx.fillStyle = "rgba(255,255,255,0.06)";
  for (let i = 0; i < 220; i++) {
    const x = (Math.random() * w) | 0;
    const y = (Math.random() * h) | 0;
    ctx.fillRect(x, y, 1, 1);
  }

  const pad = Math.round(w * 0.07);
  const panelW = Math.round(w * 0.56);
  const panelH = Math.round(h * 0.40); // держим текстовую область <= ~30% картинки
  const panelX = pad;
  const panelY = pad;

  // Panel
  ctx.save();
  roundedRect(ctx, panelX, panelY, panelW, panelH, 28);
  ctx.fillStyle = "rgba(0,0,0,0.26)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.18)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Title
  ctx.fillStyle = "rgba(255,255,255,0.95)";
  ctx.font = "700 38px Unbounded, Inter, system-ui";
  const titleLines = truncateToLines(wrapLines(ctx, title, panelW - 44), 2);
  let ty = panelY + 48;
  for (const line of titleLines) {
    ctx.fillText(line, panelX + 22, ty);
    ty += 44;
  }

  // Bullets
  ctx.font = "600 20px Inter, system-ui";
  ctx.fillStyle = "rgba(255,255,255,0.88)";
  const b = (bullets || []).filter(Boolean).slice(0, 5);
  ty += 8;
  for (const bullet of b) {
    const lines = truncateToLines(wrapLines(ctx, bullet, panelW - 64), 2);
    ctx.fillStyle = "rgba(66,255,211,0.92)";
    ctx.fillText("•", panelX + 22, ty);
    ctx.fillStyle = "rgba(255,255,255,0.88)";
    for (let i = 0; i < lines.length; i++) {
      ctx.fillText(lines[i], panelX + 44, ty);
      ty += 26;
    }
    ty += 8;
    if (ty > panelY + panelH - 26) break;
  }

  // Photo area (right/bottom)
  const img = await fileToImageBitmap(photoFile);
  const box = {
    x: Math.round(w * 0.40),
    y: Math.round(h * 0.32),
    w: Math.round(w * 0.56),
    h: Math.round(h * 0.62),
  };

  if (img) {
    // Card behind
    ctx.save();
    roundedRect(ctx, box.x, box.y, box.w, box.h, 34);
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.stroke();
    ctx.clip();

    // Draw contain
    drawShadowedImageContain(ctx, img, { x: box.x + 18, y: box.y + 18, w: box.w - 36, h: box.h - 36 });
    ctx.restore();
  } else {
    ctx.save();
    roundedRect(ctx, box.x, box.y, box.w, box.h, 34);
    ctx.fillStyle = "rgba(255,255,255,0.07)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.14)";
    ctx.stroke();
    ctx.restore();
  }

  // Footer microline (no CTA / no prices)
  ctx.font = "600 14px Inter, system-ui";
  ctx.fillStyle = "rgba(255,255,255,0.62)";
  ctx.fillText("Инфографика: без цен/акций/контактов", pad, h - pad);

  const blob = await canvasToPngBlob(c);
  if (!blob) throw new Error("Не удалось сформировать PNG.");
  return blob;
}

export async function generateImagePack({ mpId, photoFile, payload, style }) {
  const base = mpId === "ym" ? "market" : mpId;
  const safeTitle = normalizeWhitespace(payload?.title || "Товар");
  const bullets = Array.isArray(payload?.bullets) ? payload.bullets : [];

  const files = [];

  // Main photo (always)
  files.push({
    filename: `${base}-main-900x1200.png`,
    blob: await renderMainPhotoPng({ photoFile }),
  });

  // Infographic: safest to generate for Ozon/Market.
  // For WB in строгом режиме лучше не добавлять текст на изображениях.
  if (mpId === "ozon" || mpId === "ym") {
    files.push({
      filename: `${base}-info-900x1200.png`,
      blob: await renderInfographicPng({ photoFile, title: safeTitle, bullets, style }),
    });
  }

  return files;
}

