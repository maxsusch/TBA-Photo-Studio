/**
 * Локальный сервер AI Photo Studio (Шаг 2)
 * Отвечает за:
 * 1. Раздачу интерфейса студии (папка public/) и 3D-моделей (public/assets/)
 * 2. Безопасную отправку 3D-рендера в облако Fal.ai (FLUX.1 Kontext [pro]) с твоим ключом из .env
 * 3. Автоматическое сохранение "оживленных" фотореалистичных моделей в папку library/
 */

const express = require('express');
const fs = require('fs');
const path = require('path');
const dns = require('dns');
const https = require('https');
require('dotenv').config();

// Исправляет частую ошибку "fetch failed" в Node.js на Windows при работе с IPv6
dns.setDefaultResultOrder('ipv4first');

/**
 * Надёжный HTTP/1.1 запрос через встроенный модуль https (обходит сбои http2ErrorCode: 2 и ECONNRESET)
 * - agent: false + Connection: close: не переиспользует устаревшие keep-alive сокеты (главная причина ECONNRESET на Windows/HF)
 * - авто-повтор (до 3 попыток) при временных сетевых сбросах ECONNRESET / EPIPE / ETIMEDOUT
 */
const RETRYABLE_NET_CODES = new Set(['ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'ECONNABORTED', 'EAI_AGAIN']);

function httpsRequestOnce(urlString, { method = 'GET', headers = {}, body = null, timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const urlObj = new URL(urlString);
    const reqHeaders = {
      'Connection': 'close',
      'User-Agent': 'AI-Photo-Studio/1.0',
      ...headers
    };
    const req = https.request(
      {
        hostname: urlObj.hostname,
        port: urlObj.port || 443,
        path: urlObj.pathname + urlObj.search,
        method,
        headers: reqHeaders,
        agent: false,
        timeout: timeoutMs
      },
      (res) => {
        // Автоматический переход по редиректам (301/302/307/308)
        if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location) {
          res.resume();
          const nextUrl = new URL(res.headers.location, urlString).toString();
          return resolve(httpsRequest(nextUrl, { method: 'GET', timeoutMs }));
        }
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            ok: res.statusCode >= 200 && res.statusCode < 300,
            buffer: Buffer.concat(chunks)
          });
        });
        res.on('error', reject);
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Таймаут ожидания ответа от ${urlObj.hostname} (${Math.round(timeoutMs / 1000)} сек)`));
    });
    req.on('error', reject);

    if (body) {
      req.write(body);
    }
    req.end();
  });
}

async function httpsRequest(urlString, options = {}) {
  const maxRetries = options.retries ?? 2;
  const urlObj = new URL(urlString);
  const label = `${options.method || 'GET'} ${urlObj.hostname}${urlObj.pathname}`;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await httpsRequestOnce(urlString, options);
    } catch (err) {
      const code = err?.code || err?.cause?.code || '';
      const isRetryable = RETRYABLE_NET_CODES.has(code) || /ECONNRESET|socket hang up/i.test(err?.message || '');
      if (!isRetryable || attempt >= maxRetries) {
        err.message = `[${label}] ${err.message}`;
        throw err;
      }
      const delayMs = 800 * (attempt + 1);
      console.warn(`[Net Retry ${attempt + 1}/${maxRetries}] ${label} -> ${code || err.message}, повтор через ${delayMs}мс...`);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
}

const app = express();
const PORT = process.env.PORT || 3000;

// Увеличиваем лимит JSON, чтобы спокойно передавать скриншот 3D-сцены в PNG (base64)
app.use(express.json({ limit: '25mb' }));

// Папки проекта
const PUBLIC_DIR = path.join(__dirname, 'public');
const ASSETS_DIR = path.join(PUBLIC_DIR, 'assets');
const LIBRARY_DIR = path.join(__dirname, 'library');
const CONFIG_DIR = path.join(__dirname, 'config');
const LIGHTING_FILE = path.join(CONFIG_DIR, 'lighting.json');
const OPENAI_USAGE_FILE = path.join(CONFIG_DIR, 'openai_usage.json');

// Автоматически создаем нужные папки, если их ещё нет
[PUBLIC_DIR, ASSETS_DIR, LIBRARY_DIR, CONFIG_DIR].forEach((dir) => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// =========================================================================
// СИСТЕМА УПРАВЛЕНИЯ СХЕМОЙ СВЕТА (LIGHT LOCK — config/lighting.json)
// =========================================================================
const DEFAULT_LIGHTING_PRESETS = [
  {
    id: 'catalog_5500k',
    name: 'Каталог 5500K (База)',
    builtin: true,
    config: {
      name: 'Каталог 5500K (База)',
      kelvin: 5500,
      exposure: 1.1,
      backgroundColor: '#11131a',
      backgroundLabel: 'neutral light-grey',
      floorColor: '#161923',
      floorRoughness: 0.75,
      hemi: { intensity: 0.65, skyColor: '#f8fafc', groundColor: '#1e293b' },
      key: { enabled: true, color: '#fffcf5', intensity: 1.15, azimuth: 42, elevation: 40, distance: 4.1, softness: 0.7 },
      fill: { enabled: true, color: '#e0f2fe', intensity: 0.55, azimuth: -50, elevation: 26, distance: 4.0 },
      rim: { enabled: true, color: '#ffffff', intensity: 0.7, azimuth: 180, elevation: 42, distance: 3.6 }
    }
  },
  {
    id: 'ecom_white',
    name: 'Белая циклорама (E-Com)',
    builtin: true,
    config: {
      name: 'Белая циклорама (E-Com)',
      kelvin: 5600,
      exposure: 1.28,
      backgroundColor: '#e5e7eb',
      backgroundLabel: 'pure white seamless',
      floorColor: '#d1d5db',
      floorRoughness: 0.65,
      hemi: { intensity: 0.95, skyColor: '#ffffff', groundColor: '#cbd5e1' },
      key: { enabled: true, color: '#ffffff', intensity: 1.25, azimuth: 28, elevation: 38, distance: 4.2, softness: 0.9 },
      fill: { enabled: true, color: '#f8fafc', intensity: 0.85, azimuth: -35, elevation: 28, distance: 4.0 },
      rim: { enabled: true, color: '#ffffff', intensity: 0.55, azimuth: 180, elevation: 45, distance: 3.8 }
    }
  },
  {
    id: 'editorial_contrast',
    name: 'Editorial Контраст',
    builtin: true,
    config: {
      name: 'Editorial Контраст',
      kelvin: 5200,
      exposure: 1.0,
      backgroundColor: '#18181b',
      backgroundLabel: 'dark charcoal editorial',
      floorColor: '#141418',
      floorRoughness: 0.82,
      hemi: { intensity: 0.3, skyColor: '#d4d4d8', groundColor: '#09090b' },
      key: { enabled: true, color: '#fff7ed', intensity: 1.9, azimuth: 62, elevation: 34, distance: 3.8, softness: 0.25 },
      fill: { enabled: true, color: '#cbd5e1', intensity: 0.2, azimuth: -65, elevation: 20, distance: 4.4 },
      rim: { enabled: true, color: '#e0f2fe', intensity: 1.25, azimuth: -155, elevation: 38, distance: 3.2 }
    }
  },
  {
    id: 'warm_lookbook',
    name: 'Тёплый Lookbook (4300K)',
    builtin: true,
    config: {
      name: 'Тёплый Lookbook (4300K)',
      kelvin: 4300,
      exposure: 1.12,
      backgroundColor: '#3a332e',
      backgroundLabel: 'warm beige studio',
      floorColor: '#2d2622',
      floorRoughness: 0.78,
      hemi: { intensity: 0.6, skyColor: '#fef3c7', groundColor: '#292524' },
      key: { enabled: true, color: '#ffedd5', intensity: 1.35, azimuth: 38, elevation: 32, distance: 4.0, softness: 0.75 },
      fill: { enabled: true, color: '#fef9c3', intensity: 0.45, azimuth: -48, elevation: 22, distance: 4.2 },
      rim: { enabled: true, color: '#fed7aa', intensity: 0.75, azimuth: 165, elevation: 40, distance: 3.6 }
    }
  },
  {
    id: 'cool_minimal',
    name: 'Холодный Минимал (6500K)',
    builtin: true,
    config: {
      name: 'Холодный Минимал (6500K)',
      kelvin: 6500,
      exposure: 1.15,
      backgroundColor: '#1e2430',
      backgroundLabel: 'cool slate-grey',
      floorColor: '#181e28',
      floorRoughness: 0.68,
      hemi: { intensity: 0.7, skyColor: '#e0f2fe', groundColor: '#0f172a' },
      key: { enabled: true, color: '#f0f9ff', intensity: 1.3, azimuth: -40, elevation: 44, distance: 4.0, softness: 0.65 },
      fill: { enabled: true, color: '#dbeafe', intensity: 0.6, azimuth: 45, elevation: 28, distance: 4.1 },
      rim: { enabled: true, color: '#bae6fd', intensity: 0.9, azimuth: 180, elevation: 46, distance: 3.4 }
    }
  }
];

function sanitizeHexColor(val, fallback) {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim().toLowerCase() : fallback;
}

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
}

function sanitizeLightSource(src, defaults) {
  const s = src && typeof src === 'object' ? src : {};
  return {
    enabled: s.enabled !== undefined ? Boolean(s.enabled) : defaults.enabled,
    color: sanitizeHexColor(s.color, defaults.color),
    intensity: clampNum(s.intensity, 0, 3.5, defaults.intensity),
    azimuth: Math.round(clampNum(s.azimuth, -180, 180, defaults.azimuth)),
    elevation: Math.round(clampNum(s.elevation, 5, 85, defaults.elevation)),
    distance: Math.round(clampNum(s.distance, 1.5, 6.5, defaults.distance) * 10) / 10,
    ...(defaults.softness !== undefined ? { softness: Math.round(clampNum(s.softness, 0, 1, defaults.softness) * 100) / 100 } : {})
  };
}

function sanitizeLightingConfig(raw) {
  const d = DEFAULT_LIGHTING_PRESETS[0].config;
  const r = raw && typeof raw === 'object' ? raw : {};
  const validBgLabels = ['neutral light-grey', 'pure white seamless', 'dark charcoal editorial', 'warm beige studio', 'cool slate-grey'];
  const bgLabel = validBgLabels.includes(r.backgroundLabel) ? r.backgroundLabel : d.backgroundLabel;
  return {
    name: String(r.name || d.name).trim().slice(0, 60) || d.name,
    kelvin: Math.round(clampNum(r.kelvin, 2700, 7500, d.kelvin)),
    exposure: Math.round(clampNum(r.exposure, 0.5, 2.0, d.exposure) * 100) / 100,
    backgroundColor: sanitizeHexColor(r.backgroundColor, d.backgroundColor),
    backgroundLabel: bgLabel,
    floorColor: sanitizeHexColor(r.floorColor, d.floorColor),
    floorRoughness: Math.round(clampNum(r.floorRoughness, 0.1, 1.0, d.floorRoughness) * 100) / 100,
    hemi: {
      intensity: clampNum(r.hemi?.intensity, 0, 2.0, d.hemi.intensity),
      skyColor: sanitizeHexColor(r.hemi?.skyColor, d.hemi.skyColor),
      groundColor: sanitizeHexColor(r.hemi?.groundColor, d.hemi.groundColor)
    },
    key: sanitizeLightSource(r.key, d.key),
    fill: sanitizeLightSource(r.fill, d.fill),
    rim: sanitizeLightSource(r.rim, d.rim)
  };
}

function readLightingStore() {
  try {
    if (fs.existsSync(LIGHTING_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(LIGHTING_FILE, 'utf8'));
      const customPresets = Array.isArray(parsed.customPresets) ? parsed.customPresets : [];
      const active = sanitizeLightingConfig(parsed.active);
      return {
        activePresetId: typeof parsed.activePresetId === 'string' ? parsed.activePresetId : 'catalog_5500k',
        active,
        presets: [...DEFAULT_LIGHTING_PRESETS, ...customPresets.map((p) => ({
          id: String(p.id),
          name: String(p.name || 'Схема студии').slice(0, 60),
          builtin: false,
          config: sanitizeLightingConfig(p.config)
        }))],
        customPresets
      };
    }
  } catch (err) {
    console.warn('[Lighting] Ошибка чтения lighting.json, использую базу:', err.message);
  }
  return {
    activePresetId: 'catalog_5500k',
    active: DEFAULT_LIGHTING_PRESETS[0].config,
    presets: [...DEFAULT_LIGHTING_PRESETS],
    customPresets: []
  };
}

function writeLightingStore(store) {
  const payload = {
    activePresetId: store.activePresetId || 'custom',
    active: sanitizeLightingConfig(store.active),
    customPresets: (store.customPresets || []).map((p) => ({
      id: String(p.id),
      name: String(p.name || 'Схема студии').slice(0, 60),
      config: sanitizeLightingConfig(p.config)
    })),
    updatedAt: new Date().toISOString()
  };
  fs.writeFileSync(LIGHTING_FILE, JSON.stringify(payload, null, 2), 'utf8');
  return readLightingStore();
}

function describeLightingForPrompt(cfgInput) {
  const cfg = sanitizeLightingConfig(cfgInput);
  const tempMood = cfg.kelvin < 4000
    ? 'warm golden tungsten-balanced'
    : (cfg.kelvin < 4900
      ? 'slightly warm daylight-balanced'
      : (cfg.kelvin <= 6000
        ? 'neutral crisp daylight'
        : 'cool clean overcast-balanced'));

  const parts = [`${cfg.kelvin}K ${tempMood} commercial studio lighting`];
  if (cfg.key.enabled && cfg.key.intensity > 0.05) {
    const side = cfg.key.azimuth > 12 ? 'camera-right' : (cfg.key.azimuth < -12 ? 'camera-left' : 'front-on');
    const softness = cfg.key.softness >= 0.65 ? 'soft diffused' : (cfg.key.softness >= 0.35 ? 'medium-soft' : 'crisp directional');
    parts.push(`${softness} key light at ${Math.abs(cfg.key.azimuth)} degrees ${side} (${cfg.key.elevation} deg elevation)`);
  }
  if (cfg.fill.enabled && cfg.fill.intensity > 0.05) {
    const fillLevel = cfg.fill.intensity >= 0.7 ? 'bright even fill' : (cfg.fill.intensity >= 0.35 ? 'gentle fill light' : 'subtle minimal fill for deep contrast');
    parts.push(fillLevel);
  } else {
    parts.push('no fill light (high-contrast shadows)');
  }
  if (cfg.rim.enabled && cfg.rim.intensity > 0.05) {
    parts.push(cfg.rim.intensity >= 0.9 ? 'strong rim backlight separation' : 'subtle rim separation');
  }
  return {
    backgroundLabel: cfg.backgroundLabel,
    kelvin: cfg.kelvin,
    lightingClause: parts.join(', ')
  };
}

// Раздача статических файлов интерфейса и библиотеки готовых моделей
app.use(express.static(PUBLIC_DIR));
app.use('/library', express.static(LIBRARY_DIR));

function readOpenaiUsage() {
  const limit = Math.max(1, parseInt(process.env.OPENAI_IMAGE_LIMIT, 10) || 10);
  try {
    if (fs.existsSync(OPENAI_USAGE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(OPENAI_USAGE_FILE, 'utf8'));
      return {
        used: Math.max(0, parseInt(parsed.used, 10) || 0),
        limit,
        history: Array.isArray(parsed.history) ? parsed.history.slice(-30) : []
      };
    }
  } catch {}
  return { used: 0, limit, history: [] };
}

function recordOpenaiUsage({ endpoint, model, size, quality }) {
  const current = readOpenaiUsage();
  const next = {
    used: current.used + 1,
    limit: current.limit,
    history: [
      ...current.history,
      { at: new Date().toISOString(), endpoint, model, size, quality }
    ].slice(-30)
  };
  fs.writeFileSync(OPENAI_USAGE_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

/**
 * Проверка статуса сервера, ключей API и наличия 3D-модели base_body.glb
 */
app.get('/api/status', (req, res) => {
  const baseBodyPath = path.join(ASSETS_DIR, 'base_body.glb');
  const hasCloudflare = Boolean(
    process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_ACCOUNT_ID.trim().length > 5 &&
    process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_API_TOKEN.trim().length > 5
  );
  const usage = readOpenaiUsage();
  res.json({
    ok: true,
    hasHfToken: Boolean(process.env.HF_TOKEN && process.env.HF_TOKEN.trim().length > 5),
    hasFalKey: Boolean(process.env.FAL_KEY && process.env.FAL_KEY.trim().length > 5),
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 5),
    hasOpenaiKey: Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 5),
    openaiUsage: { used: usage.used, limit: usage.limit },
    openaiModel: (process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2').trim(),
    hasCloudflare,
    hasBaseBodyGlb: fs.existsSync(baseBodyPath),
    baseBodyUrl: '/assets/base_body.glb'
  });
});

/**
 * Схема света студии (Light Lock)
 */
app.get('/api/lighting', (req, res) => {
  try {
    const store = readLightingStore();
    res.json({
      ok: true,
      activePresetId: store.activePresetId,
      active: store.active,
      presets: store.presets,
      promptPreview: describeLightingForPrompt(store.active)
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.put('/api/lighting', (req, res) => {
  try {
    const store = readLightingStore();
    const nextActive = sanitizeLightingConfig(req.body?.active || req.body);
    const nextPresetId = typeof req.body?.activePresetId === 'string' ? req.body.activePresetId : 'custom';
    const saved = writeLightingStore({
      activePresetId: nextPresetId,
      active: nextActive,
      customPresets: store.customPresets
    });
    console.log(`[Lighting] Сохранена схема света: "${saved.active.name}" (${saved.active.kelvin}K)`);
    res.json({
      ok: true,
      activePresetId: saved.activePresetId,
      active: saved.active,
      presets: saved.presets,
      promptPreview: describeLightingForPrompt(saved.active)
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post('/api/lighting/presets', (req, res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0, 60);
    if (!name) {
      return res.status(400).json({ ok: false, error: 'Укажите название схемы света' });
    }
    const store = readLightingStore();
    const cfg = sanitizeLightingConfig({ ...(req.body?.config || store.active), name });
    const id = `custom_${Date.now()}`;
    const customPresets = [...store.customPresets, { id, name, config: cfg }];
    const saved = writeLightingStore({ activePresetId: id, active: cfg, customPresets });
    console.log(`[Lighting] Создан пресет света: "${name}" (${id})`);
    res.json({
      ok: true,
      id,
      activePresetId: saved.activePresetId,
      active: saved.active,
      presets: saved.presets,
      promptPreview: describeLightingForPrompt(saved.active)
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.delete('/api/lighting/presets/:id', (req, res) => {
  try {
    const id = String(req.params.id || '');
    if (DEFAULT_LIGHTING_PRESETS.some((p) => p.id === id)) {
      return res.status(400).json({ ok: false, error: 'Встроенные пресеты нельзя удалить' });
    }
    const store = readLightingStore();
    const filtered = store.customPresets.filter((p) => p.id !== id);
    if (filtered.length === store.customPresets.length) {
      return res.status(404).json({ ok: false, error: 'Пресет не найден' });
    }
    const nextActiveId = store.activePresetId === id ? 'catalog_5500k' : store.activePresetId;
    const nextActive = store.activePresetId === id ? DEFAULT_LIGHTING_PRESETS[0].config : store.active;
    const saved = writeLightingStore({ activePresetId: nextActiveId, active: nextActive, customPresets: filtered });
    res.json({
      ok: true,
      activePresetId: saved.activePresetId,
      active: saved.active,
      presets: saved.presets,
      promptPreview: describeLightingForPrompt(saved.active)
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Утилита: универсальный лёгкий Vision / Text AI-помощник (Gemini Flash или Cloudflare Workers AI)
 * Используется для:
 * 1. Автоопределения категории и описания одежды (Virtual Try-On)
 * 2. Перевода и усиления коммерческих промптов в 3D-студии
 */
async function callAssistantAI({ systemPrompt, userText, imageObj = null, expectJson = false, provider = 'auto', maxTokens = 350 }) {
  const cfAccount = process.env.CLOUDFLARE_ACCOUNT_ID ? process.env.CLOUDFLARE_ACCOUNT_ID.trim() : '';
  const cfToken = process.env.CLOUDFLARE_API_TOKEN ? process.env.CLOUDFLARE_API_TOKEN.trim() : '';
  const geminiKey = process.env.GEMINI_API_KEY ? process.env.GEMINI_API_KEY.trim() : '';
  const hasCf = Boolean(cfAccount && cfToken);

  const runCloudflare = async () => {
    const cfModel = imageObj ? '@cf/meta/llama-3.2-11b-vision-instruct' : '@cf/meta/llama-3.1-8b-instruct';
    const endpoint = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(cfAccount)}/ai/v1/chat/completions`;
    const userContent = imageObj
      ? [
          { type: 'text', text: userText },
          { type: 'image_url', image_url: { url: imageObj.dataUrl } }
        ]
      : userText;

    const payloadStr = JSON.stringify({
      model: cfModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent }
      ],
      max_tokens: maxTokens,
      temperature: 0.2
    });

    const apiRes = await httpsRequest(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${cfToken}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payloadStr)
      },
      body: payloadStr
    });

    const parsed = JSON.parse(apiRes.buffer.toString('utf8'));
    if (!apiRes.ok) {
      const msg = parsed?.errors?.[0]?.message || parsed?.error?.message || `Cloudflare HTTP ${apiRes.status}`;
      throw new Error(msg);
    }
    const text = parsed?.choices?.[0]?.message?.content || '';
    return { text: String(text).trim(), model: `Cloudflare (${cfModel})` };
  };

  const useCloudflareOnly = (provider === 'cloudflare') || (provider === 'auto' && !geminiKey && hasCf);
  if (useCloudflareOnly) {
    if (!hasCf) {
      throw new Error('Не заданы CLOUDFLARE_ACCOUNT_ID и CLOUDFLARE_API_TOKEN в файле .env.');
    }
    return runCloudflare();
  }

  // По умолчанию — Google Gemini Flash (актуальная модель gemini-3.8-flash с авто-fallback на Cloudflare)
  if (!geminiKey) {
    throw new Error('Не найден GEMINI_API_KEY (или пара CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN) в файле .env.');
  }

  const envModel = process.env.GEMINI_TEXT_MODEL ? process.env.GEMINI_TEXT_MODEL.trim() : '';
  const modelsToTry = [...new Set([envModel, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.8-flash'].filter(Boolean))];
  let lastError = 'Ошибка Gemini API';

  for (const modelName of modelsToTry) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const parts = [{ text: userText }];
    if (imageObj) {
      parts.push({ inlineData: { mimeType: imageObj.mimeType, data: imageObj.buffer.toString('base64') } });
    }

    const generationConfig = { temperature: 0.2, maxOutputTokens: maxTokens };
    if (expectJson) generationConfig.responseMimeType = 'application/json';

    const payloadStr = JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts }],
      generationConfig
    });

    let apiRes;
    try {
      apiRes = await httpsRequest(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payloadStr)
        },
        body: payloadStr,
        timeoutMs: 15000
      });
    } catch (netErr) {
      lastError = netErr.message;
      console.warn(`[Assistant AI] ${modelName} сетевая ошибка/таймаут: ${lastError}`);
      continue;
    }

    let parsed = {};
    try {
      parsed = JSON.parse(apiRes.buffer.toString('utf8'));
    } catch {
      parsed = { error: { message: apiRes.buffer.toString('utf8').slice(0, 300) } };
    }

    if (apiRes.ok) {
      const replyParts = parsed?.candidates?.[0]?.content?.parts || [];
      const text = replyParts.map((p) => p.text).filter(Boolean).join(' ').trim();
      if (text) return { text, model: modelName };
      lastError = 'Gemini вернул пустой ответ.';
      continue;
    }

    lastError = parsed?.error?.message || `HTTP ${apiRes.status}`;
    console.warn(`[Assistant AI] ${modelName} ошибка (${apiRes.status}): ${lastError}`);
    if (![400, 404, 429, 500, 503].includes(apiRes.status)) {
      break;
    }
  }

  // Автоматический fallback на Cloudflare Workers AI, если Gemini модели недоступны
  if (provider === 'auto' && hasCf) {
    console.warn('[Assistant AI] Fallback на Cloudflare Workers AI...');
    try {
      return await runCloudflare();
    } catch (cfErr) {
      console.warn(`[Assistant AI] Cloudflare fallback ошибка: ${cfErr.message}`);
      throw new Error(`${lastError} (Cloudflare fallback: ${cfErr.message})`);
    }
  }

  throw new Error(lastError);
}

/**
 * Извлечение JSON-объекта даже если модель обернула его в ```json ... ```
 */
function parseJsonSafely(rawText) {
  const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) {
    return JSON.parse(cleaned.slice(start, end + 1));
  }
  return JSON.parse(cleaned);
}

/**
 * Vision API: автоопределение категории одежды и генерация точного EN-описания для VTON
 */
app.post('/api/analyze-garment', async (req, res) => {
  try {
    const { garmentImage, provider = 'auto' } = req.body;
    const garmentImg = resolveImageInput(garmentImage);
    if (!garmentImg) {
      return res.status(400).json({ ok: false, error: 'Не загружено изображение одежды для анализа.' });
    }

    const systemPrompt = [
      'You are an e-commerce fashion catalog Vision assistant for Virtual Try-On (IDM-VTON / Gemini).',
      'Analyze the item in the image and respond ONLY with a valid JSON object with these keys:',
      '{"category":"upper_body"|"lower_body"|"dresses"|"footwear"|"accessories","description":"short precise English item description (6-16 words: color, style, material, key details)","color":"main color in English","fabric":"likely material/fabric in English"}.',
      'Rules: tops/shirts/blouses/jackets/hoodies/blazers/sweaters/coats => upper_body; pants/jeans/shorts/skirts/leggings => lower_body; dresses/jumpsuits/full one-piece outfits => dresses; shoes/sneakers/boots/cleats/heels/sandals => footwear; bags/backpacks/hats/caps/sunglasses/glasses/scarves/belts/jewelry/watches => accessories.'
    ].join(' ');

    const result = await callAssistantAI({
      systemPrompt,
      userText: 'Classify this fashion item and write a crisp English Virtual Try-On description.',
      imageObj: garmentImg,
      expectJson: true,
      provider
    });

    const data = parseJsonSafely(result.text);
    const validCats = ['upper_body', 'lower_body', 'dresses', 'footwear', 'accessories'];
    const category = validCats.includes(data.category) ? data.category : 'upper_body';
    const description = String(data.description || '').trim();
    if (!description) {
      throw new Error('Не удалось сформировать описание одежды.');
    }

    console.log(`[Garment Vision (${result.model})]: ${category} | "${description}"`);
    res.json({
      ok: true,
      category,
      description,
      color: String(data.color || '').trim(),
      fabric: String(data.fabric || '').trim(),
      model: result.model
    });
  } catch (err) {
    console.error('[Analyze Garment Error]:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Умный перевод и усиление промптов в 3D-студии (RU/EN -> чистый студийный EN)
 */
app.post('/api/enhance-prompt', async (req, res) => {
  try {
    const {
      customNotes = '',
      gender = 'female',
      age = 26,
      emotion = 'calm',
      outfit = 'sport',
      hairName = '',
      eyeName = '',
      provider = 'auto'
    } = req.body;

    const systemPrompt = [
      'You are a commercial fashion photography prompt engineer.',
      'Convert the user notes (which may be in Russian or English) into a concise, vivid, natural English phrase describing realistic appearance, styling, skin micro-details, hair texture, or grooming details for a 5500K studio catalog photograph.',
      'Rules: Do NOT mention lighting changes, background changes, poses, or camera angles (those are locked). Do NOT add markdown, quotes, labels, or explanations. Output ONLY the enhanced English phrase (max 35 words).'
    ].join(' ');

    const contextLine = customNotes.trim()
      ? `User notes: "${customNotes.trim()}"\nModel context: ${gender}, ${age} y/o, hair: ${hairName || 'natural'}, eyes: ${eyeName || 'natural'}, expression: ${emotion}, outfit: ${outfit}.`
      : `No custom notes provided. Suggest subtle, tasteful photorealistic styling details matching: ${gender}, ${age} y/o, hair: ${hairName || 'natural'}, eyes: ${eyeName || 'natural'}, expression: ${emotion}, outfit: ${outfit}.`;

    const result = await callAssistantAI({
      systemPrompt,
      userText: contextLine,
      expectJson: false,
      provider
    });

    const enhancedNotes = result.text.replace(/^["']|["']$/g, '').trim();
    console.log(`[Prompt Enhance (${result.model})]: "${enhancedNotes}"`);
    res.json({
      ok: true,
      enhancedNotes,
      model: result.model
    });
  } catch (err) {
    console.error('[Enhance Prompt Error]:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * AI-генератор параметров 3D-модели по текстовому описанию (Text-to-Sliders)
 */
app.post('/api/generate-model-params', async (req, res) => {
  try {
    const prompt = String(req.body?.prompt || '').trim();
    const provider = req.body?.provider || 'auto';
    if (!prompt) {
      return res.status(400).json({ ok: false, error: 'Введите описание желаемой модели.' });
    }

    const systemPrompt = [
      'You convert a human fashion model description (in Russian or English) into realistic 3D mannequin slider parameters.',
      'Respond ONLY with a valid JSON object containing these keys:',
      '{',
      '  "summary": "short Russian summary (4-10 words)",',
      '  "gender": "female" | "male",',
      '  "genderBlend": integer 0..100 (0=female, 100=male),',
      '  "age": integer 4..70,',
      '  "height": integer 105..200 (cm),',
      '  "chest": integer 55..130 (cm),',
      '  "waist": integer 48..115 (cm),',
      '  "hips": integer 58..140 (cm),',
      '  "shoeSize": number 26..46 (step 0.5),',
      '  "muscle": integer 0..100 (50=average),',
      '  "weightOffset": integer -100..100 (0=neutral),',
      '  "proportions": integer -100..100 (0=neutral),',
      '  "shoulderWidth": integer -100..100,',
      '  "neckLength": integer -100..100,',
      '  "headSize": integer -100..100,',
      '  "legLength": integer -100..100,',
      '  "face_eye_size": integer -100..100,',
      '  "face_eye_spacing": integer -100..100,',
      '  "face_eye_tilt": integer -100..100,',
      '  "face_nose_width": integer -100..100,',
      '  "face_nose_length": integer -100..100,',
      '  "face_nose_height": integer -100..100,',
      '  "face_forehead": integer -100..100,',
      '  "face_cheekbones": integer -100..100,',
      '  "face_jaw_width": integer -100..100,',
      '  "face_chin": integer -100..100,',
      '  "face_ear_size": integer -100..100,',
      '  "face_lips": integer -100..100,',
      '  "face_mouth_width": integer -100..100,',
      '  "hairName": "Блонд"|"Русый"|"Каштановый"|"Черный"|"Рыжий"|"Пепельный",',
      '  "eyeName": "Карий"|"Голубой"|"Зеленый"|"Серый"|"Ореховый",',
      '  "pose": "catalog"|"three_quarter"|"apose"|"step",',
      '  "emotion": "calm"|"smile"|"editorial",',
      '  "aiNotes": "short English appearance details for AI photo generation (hairstyle, freckles, beard, etc.)"',
      '}.',
      'Use tasteful realistic proportions. Leave unspecified facial traits near 0 (within -20..20).'
    ].join('\n');

    const result = await callAssistantAI({
      systemPrompt,
      userText: `Model description: "${prompt}"`,
      expectJson: true,
      provider,
      maxTokens: 700
    });

    const raw = parseJsonSafely(result.text);
    const clampInt = (v, min, max, fallback) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.round(Math.max(min, Math.min(max, n))) : fallback;
    };

    const gender = raw.gender === 'male' ? 'male' : 'female';
    const age = clampInt(raw.age, 4, 70, 26);

    const hairMap = {
      'Блонд': '#E6C875',
      'Русый': '#9E7B56',
      'Каштановый': '#4A2C11',
      'Черный': '#1A1715',
      'Рыжий': '#C44A26',
      'Пепельный': '#8C8885'
    };
    const eyeMap = {
      'Карий': '#4A2C11',
      'Голубой': '#2B7A9E',
      'Зеленый': '#2E6B3E',
      'Серый': '#708090',
      'Ореховый': '#8B5A2B'
    };
    const hairName = hairMap[raw.hairName] ? raw.hairName : 'Каштановый';
    const eyeName = eyeMap[raw.eyeName] ? raw.eyeName : 'Карий';
    const pose = ['catalog', 'three_quarter', 'apose', 'step'].includes(raw.pose) ? raw.pose : 'catalog';
    const emotion = ['calm', 'smile', 'editorial'].includes(raw.emotion) ? raw.emotion : 'calm';

    const params = {
      gender,
      genderBlend: clampInt(raw.genderBlend, 0, 100, gender === 'male' ? 100 : 0),
      age,
      height: clampInt(raw.height, 105, 200, gender === 'male' ? 182 : 174),
      chest: clampInt(raw.chest, 55, 130, gender === 'male' ? 100 : 90),
      waist: clampInt(raw.waist, 48, 115, gender === 'male' ? 84 : 68),
      hips: clampInt(raw.hips, 58, 140, gender === 'male' ? 98 : 96),
      shoeSize: Math.round(Math.max(26, Math.min(46, Number(raw.shoeSize) || (gender === 'male' ? 42 : 39))) * 2) / 2,
      muscle: clampInt(raw.muscle, 0, 100, 50),
      weightOffset: clampInt(raw.weightOffset, -100, 100, 0),
      proportions: clampInt(raw.proportions, -100, 100, 0),
      shoulderWidth: clampInt(raw.shoulderWidth, -100, 100, 0),
      neckLength: clampInt(raw.neckLength, -100, 100, 0),
      headSize: clampInt(raw.headSize, -100, 100, 0),
      legLength: clampInt(raw.legLength, -100, 100, 0),
      face_eye_size: clampInt(raw.face_eye_size, -100, 100, 0),
      face_eye_spacing: clampInt(raw.face_eye_spacing, -100, 100, 0),
      face_eye_tilt: clampInt(raw.face_eye_tilt, -100, 100, 0),
      face_nose_width: clampInt(raw.face_nose_width, -100, 100, 0),
      face_nose_length: clampInt(raw.face_nose_length, -100, 100, 0),
      face_nose_height: clampInt(raw.face_nose_height, -100, 100, 0),
      face_forehead: clampInt(raw.face_forehead, -100, 100, 0),
      face_cheekbones: clampInt(raw.face_cheekbones, -100, 100, 0),
      face_jaw_width: clampInt(raw.face_jaw_width, -100, 100, 0),
      face_chin: clampInt(raw.face_chin, -100, 100, 0),
      face_ear_size: clampInt(raw.face_ear_size, -100, 100, 0),
      face_lips: clampInt(raw.face_lips, -100, 100, 0),
      face_mouth_width: clampInt(raw.face_mouth_width, -100, 100, 0),
      hairName,
      hairColor: hairMap[hairName],
      eyeName,
      eyeColor: eyeMap[eyeName],
      pose,
      emotion,
      aiNotes: String(raw.aiNotes || '').trim().slice(0, 200)
    };

    console.log(`[Text-to-3D (${result.model})]: ${raw.summary || prompt}`);
    res.json({
      ok: true,
      summary: String(raw.summary || 'Параметры модели настроены').trim(),
      params,
      model: result.model
    });
  } catch (err) {
    console.error('[Generate Model Params Error]:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

const LIBRARY_IMAGE_EXT_RE = /\.(jpg|jpeg|png|webp)$/i;

/**
 * Безопасное разрешение имени файла внутри LIBRARY_DIR (защита от path traversal)
 */
function resolveSafeLibraryPath(rawName) {
  if (typeof rawName !== 'string' || !rawName.trim()) return null;
  let decoded = rawName;
  try {
    decoded = decodeURIComponent(rawName);
  } catch {
    return null;
  }
  const trimmed = decoded.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.includes('/') || trimmed.includes('\\') || trimmed === '.' || trimmed === '..' || trimmed.startsWith('.')) {
    return null;
  }
  if (!LIBRARY_IMAGE_EXT_RE.test(trimmed)) return null;
  const fullPath = path.resolve(LIBRARY_DIR, trimmed);
  if (!fullPath.startsWith(LIBRARY_DIR + path.sep)) return null;
  return { filename: trimmed, fullPath };
}

/**
 * Санитизация нового имени файла для сохранения в library/ (сохраняет расширение)
 */
function sanitizeLibraryFilename(rawName, originalExt) {
  if (typeof rawName !== 'string') return null;
  const ext = (originalExt || '.jpg').toLowerCase();
  let base = rawName.trim();
  // Убираем расширение, если пользователь ввёл его сам
  if (LIBRARY_IMAGE_EXT_RE.test(base)) {
    base = base.replace(LIBRARY_IMAGE_EXT_RE, '');
  }
  // Удаляем запрещённые символы и управляющие байты
  base = base
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim();

  if (!base || base === '.' || base === '..') return null;
  if (base.length > 80) base = base.slice(0, 80).trim();
  return `${base}${ext}`;
}

function buildLibraryItem(filename) {
  const fullPath = path.join(LIBRARY_DIR, filename);
  const stat = fs.statSync(fullPath);
  return {
    filename,
    url: `/library/${encodeURIComponent(filename)}`,
    type: filename.startsWith('tryon_') ? 'tryon' : 'model',
    size: stat.size,
    mtimeMs: stat.mtimeMs,
    createdAt: stat.mtime.toISOString()
  };
}

/**
 * Список всех сохраненных "живых" базовых моделей и примерок в папке library/
 */
app.get('/api/library', (req, res) => {
  try {
    const items = fs.readdirSync(LIBRARY_DIR)
      .filter((f) => LIBRARY_IMAGE_EXT_RE.test(f) && !f.startsWith('.'))
      .map((filename) => {
        try {
          return buildLibraryItem(filename);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
    res.json({ ok: true, items });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Переименование файла в library/
 */
app.patch('/api/library/:filename', (req, res) => {
  try {
    const target = resolveSafeLibraryPath(req.params.filename);
    if (!target) {
      return res.status(400).json({ ok: false, error: 'Некорректное имя файла' });
    }
    if (!fs.existsSync(target.fullPath)) {
      return res.status(404).json({ ok: false, error: 'Файл не найден' });
    }

    const origExt = path.extname(target.filename);
    const nextFilename = sanitizeLibraryFilename(req.body?.newName, origExt);
    if (!nextFilename) {
      return res.status(400).json({ ok: false, error: 'Укажите корректное новое имя файла' });
    }

    const nextPath = path.resolve(LIBRARY_DIR, nextFilename);
    if (!nextPath.startsWith(LIBRARY_DIR + path.sep)) {
      return res.status(400).json({ ok: false, error: 'Недопустимое имя файла' });
    }

    if (nextFilename === target.filename) {
      return res.json({ ok: true, oldFilename: target.filename, ...buildLibraryItem(target.filename) });
    }

    if (fs.existsSync(nextPath)) {
      return res.status(409).json({ ok: false, error: `Файл «${nextFilename}» уже существует` });
    }

    fs.renameSync(target.fullPath, nextPath);
    console.log(`[Library] Переименовано: ${target.filename} -> ${nextFilename}`);
    res.json({ ok: true, oldFilename: target.filename, ...buildLibraryItem(nextFilename) });
  } catch (err) {
    console.error('[Library Rename Error]:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Удаление файла из library/
 */
app.delete('/api/library/:filename', (req, res) => {
  try {
    const target = resolveSafeLibraryPath(req.params.filename);
    if (!target) {
      return res.status(400).json({ ok: false, error: 'Некорректное имя файла' });
    }
    if (!fs.existsSync(target.fullPath)) {
      return res.status(404).json({ ok: false, error: 'Файл не найден' });
    }

    fs.unlinkSync(target.fullPath);
    console.log(`[Library] Удалено: ${target.filename}`);
    res.json({ ok: true, filename: target.filename });
  } catch (err) {
    console.error('[Library Delete Error]:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Сборка профессионального студийного промпта для превращения 3D-модели в живого человека
 */
function buildStudioPrompt(params) {
  const genderText = params.gender === 'male' ? 'real male fashion model' : 'real female fashion model';
  const ageText = params.age ? `${params.age} years old` : '26 years old';

  const emotionMap = {
    calm: 'calm confident natural gaze directly at camera, relaxed realistic facial muscles',
    smile: 'subtle warm natural half-smile, authentic friendly eyes, genuine human expression',
    editorial: 'composed serious high-fashion editorial look, natural poise'
  };
  const emotionText = emotionMap[params.emotion] || emotionMap.calm;

  const outfitMap = {
    sport: 'wearing a fitted matte dark-grey athletic t-shirt and fitted dark-grey athletic shorts (clean commercial sportswear)',
    bodysuit: 'wearing a fitted matte beige long-sleeve studio turtleneck top and neutral fitted leggings',
    casual: 'wearing a simple plain white fitted t-shirt and black fitted jeans'
  };
  const outfitText = outfitMap[params.outfit] || outfitMap.sport;

  const ruToEnColors = {
    'Блонд': 'blonde',
    'Русый': 'light brown',
    'Каштановый': 'chestnut brown',
    'Черный': 'jet black',
    'Рыжий': 'ginger copper',
    'Пепельный': 'ash grey',
    'Карий': 'warm brown',
    'Голубой': 'blue',
    'Зеленый': 'green',
    'Серый': 'grey',
    'Ореховый': 'hazel'
  };
  const hairColorEn = ruToEnColors[params.hairName] || params.hairName || 'natural';
  const eyeColorEn = ruToEnColors[params.eyeName] || params.eyeName || 'natural';

  const hairDesc = `${hairColorEn} natural styled hair with realistic individual strands`;
  const eyeDesc = `${eyeColorEn} eyes with realistic natural catchlights`;

  const extra = params.customNotes ? ` Additional details: ${params.customNotes}.` : '';

  const lighting = describeLightingForPrompt(readLightingStore().active);

  return [
    `Transform this grey 3D studio mannequin into an ultra-realistic raw commercial studio photograph of a ${genderText}, ${ageText}.`,
    `STRICTLY preserve the exact body proportions, height, limb positions, camera angle, framing, and pose from the reference mannequin.`,
    `Appearance: natural human skin texture with subtle pores and realistic micro-imperfections (no plastic or airbrushed CGI look), ${hairDesc}, ${eyeDesc}, ${emotionText}.`,
    `Clothing: ${outfitText}.`,
    `Environment & Lighting: clean ${lighting.backgroundLabel} studio cyclorama background, ${lighting.lightingClause}, natural floor contact shadows, shot on 85mm medium format commercial camera, sharp focus, true-to-life colors.${extra}`
  ].join(' ');
}

/**
 * Ошибка конкретного провайдера с HTTP-статусом и флагом retryable для failover-роутера
 */
function createProviderError(message, status = 500, retryable = true) {
  const err = new Error(message);
  err.status = status;
  err.retryable = retryable;
  return err;
}

const RETRYABLE_IMAGE_STATUSES = new Set([404, 408, 409, 425, 429, 500, 502, 503, 504]);

function isRetryableImageError(err) {
  if (!err) return true;
  if (err.retryable === false) return false;
  if (Number.isFinite(err.status)) return RETRYABLE_IMAGE_STATUSES.has(err.status);
  // Сетевые ошибки и таймауты всегда считаем подходящими для failover
  return true;
}

function buildProviderChain(requested, { allowed = ['hf', 'gemini', 'fal'], defaultOrder = ['hf', 'gemini', 'fal'] } = {}) {
  const allowedSet = new Set(allowed);
  const req = typeof requested === 'string' ? requested.trim().toLowerCase() : 'auto';
  if (req && req !== 'auto' && allowedSet.has(req)) {
    return [req, ...defaultOrder.filter((p) => p !== req && allowedSet.has(p))];
  }
  return defaultOrder.filter((p) => allowedSet.has(p));
}

function getProviderKeyPresence(providerId) {
  if (providerId === 'hf') return Boolean(process.env.HF_TOKEN && process.env.HF_TOKEN.trim().length > 5);
  if (providerId === 'fal') return Boolean(process.env.FAL_KEY && process.env.FAL_KEY.trim().length > 5);
  if (providerId === 'gemini') return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 5);
  if (providerId === 'openai') return Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY.trim().length > 5);
  return false;
}

/**
 * Вызов OpenAI-совместимого Images Edits API (GPT Image 2) через HTTP/1.1 multipart/form-data
 * Строго ручной режим: НЕ включается в auto-failover и защищён локальным лимитом запросов.
 */
async function callOpenaiImageEdit({ label, images, prompt, size = '768x1024', quality = 'medium', endpointName = '/api/revive' }) {
  const apiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) {
    throw createProviderError('Не найден ключ OPENAI_API_KEY в файле .env.', 400, false);
  }

  const usage = readOpenaiUsage();
  if (usage.used >= usage.limit) {
    throw createProviderError(`Лимит тестовых запросов GPT Image 2 исчерпан (${usage.used}/${usage.limit}).`, 429, false);
  }

  const baseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
  const modelName = (process.env.OPENAI_IMAGE_MODEL || 'gpt-image-2').trim();
  const endpoint = `${baseUrl}/images/edits`;

  const boundary = '----StudioOpenAiBoundary' + Date.now().toString(16) + Math.random().toString(16).slice(2);
  const chunks = [];
  const pushField = (name, value) => {
    chunks.push(Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${name}"\r\n\r\n` +
      `${value}\r\n`
    ));
  };

  pushField('model', modelName);
  pushField('prompt', prompt);
  pushField('size', size);
  pushField('quality', quality);
  pushField('n', '1');

  const fieldName = images.length > 1 ? 'image[]' : 'image';
  images.forEach((img, idx) => {
    const ext = img.mimeType?.includes('png') ? 'png' : (img.mimeType?.includes('webp') ? 'webp' : 'jpg');
    const mime = img.mimeType || 'image/jpeg';
    chunks.push(Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="input_${idx + 1}.${ext}"\r\n` +
      `Content-Type: ${mime}\r\n\r\n`
    ));
    chunks.push(img.buffer);
    chunks.push(Buffer.from('\r\n'));
  });
  chunks.push(Buffer.from(`--${boundary}--\r\n`));

  const multipartBody = Buffer.concat(chunks);
  console.log(`[${label} / GPT Image 2] Запрос ${usage.used + 1}/${usage.limit} -> ${endpoint} (model=${modelName}, size=${size}, quality=${quality})`);

  const apiRes = await httpsRequest(endpoint, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': multipartBody.length
    },
    body: multipartBody,
    timeoutMs: 120000
  });

  let parsed = {};
  try {
    parsed = JSON.parse(apiRes.buffer.toString('utf8'));
  } catch {
    parsed = { error: { message: apiRes.buffer.toString('utf8').slice(0, 300) } };
  }

  if (!apiRes.ok) {
    const errMsg = parsed?.error?.message || parsed?.message || parsed?.detail || `HTTP ${apiRes.status}`;
    throw createProviderError(`GPT Image 2: ${typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg)}`, apiRes.status, false);
  }

  const item = parsed?.data?.[0];
  let imgBuffer = null;
  let ext = 'png';

  if (item?.b64_json) {
    imgBuffer = Buffer.from(item.b64_json, 'base64');
    // Простая проверка сигнатуры JPEG/PNG
    if (imgBuffer[0] === 0xff && imgBuffer[1] === 0xd8) ext = 'jpg';
    else if (imgBuffer[0] === 0x52 && imgBuffer[1] === 0x49) ext = 'webp';
    else ext = 'png';
  } else if (item?.url) {
    const dl = await httpsRequest(item.url, { method: 'GET', timeoutMs: 45000 });
    if (!dl.ok) {
      throw createProviderError(`Не удалось скачать результат GPT Image 2 (${dl.status})`, dl.status, false);
    }
    imgBuffer = dl.buffer;
    const lowerUrl = item.url.toLowerCase();
    ext = lowerUrl.includes('.jpg') || lowerUrl.includes('.jpeg') ? 'jpg' : (lowerUrl.includes('.webp') ? 'webp' : 'png');
  } else {
    throw createProviderError('GPT Image 2 не вернул изображение (ни b64_json, ни url).', 502, false);
  }

  const updated = recordOpenaiUsage({ endpoint: endpointName, model: modelName, size, quality });
  console.log(`[GPT Image 2] Успешно! Использовано запросов: ${updated.used}/${updated.limit}`);

  return {
    imgBuffer,
    ext,
    usedModel: `${modelName} (${updated.used}/${updated.limit})`,
    openaiUsage: { used: updated.used, limit: updated.limit }
  };
}

/**
 * Универсальный облачный failover-роутер для Image/VTON генерации.
 * Перебирает цепочку провайдеров при отсутствии ключа, HTTP 429/500/503/404, таймауте или падении очереди.
 * Все запросы внутри раннеров строго идут через httpsRequest() (HTTP/1.1 + ipv4first).
 */
async function runImageFailover({ label, chain, runners, allowFallback = true }) {
  const fallbackTrace = [];
  let lastErr = null;

  for (let i = 0; i < chain.length; i++) {
    const providerId = chain[i];
    const runner = runners[providerId];
    if (!runner) continue;

    if (!getProviderKeyPresence(providerId)) {
      const reason = `нет ключа для ${providerId.toUpperCase()} в .env`;
      fallbackTrace.push({ provider: providerId, status: 0, skipped: true, error: reason });
      console.warn(`[${label} Failover] Пропуск ${providerId}: ${reason}`);
      continue;
    }

    try {
      const result = await runner();
      return {
        ...result,
        usedProvider: providerId,
        fallbackTrace
      };
    } catch (err) {
      lastErr = err;
      const shortMsg = String(err.message || 'Unknown error').slice(0, 260);
      const status = Number.isFinite(err.status) ? err.status : 500;
      fallbackTrace.push({ provider: providerId, status, skipped: false, error: shortMsg });
      console.warn(`[${label} Failover] ${providerId} ошибка (${status}): ${shortMsg}`);

      if (!allowFallback || !isRetryableImageError(err)) {
        break;
      }
      if (i < chain.length - 1) {
        console.log(`[${label} Failover] Переключаюсь на резервный провайдер...`);
      }
    }
  }

  const summary = fallbackTrace
    .map((t) => `${t.provider}${t.skipped ? ' (skip)' : ` (${t.status})`}: ${t.error}`)
    .join(' | ');
  const finalErr = new Error(summary || lastErr?.message || 'Ни один провайдер генерации не ответил.');
  finalErr.status = lastErr?.status && !fallbackTrace.some((t) => !t.skipped) ? lastErr.status : 502;
  finalErr.fallbackTrace = fallbackTrace;
  throw finalErr;
}

/**
 * Повтор вызова Gemini Image по моделям с поддержкой retry на 404 / 429 / 500 / 503 и таймаутах
 */
async function callGeminiImageWithRetry({ label, parts, aspectRatio = '3:4', timeoutMs = 90000 }) {
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!geminiKey) {
    throw createProviderError('Не найден ключ GEMINI_API_KEY в файле .env.', 400, true);
  }

  const envImageModel = process.env.GEMINI_IMAGE_MODEL ? process.env.GEMINI_IMAGE_MODEL.trim() : '';
  const modelsToTry = [...new Set([envImageModel, 'gemini-3.1-flash-image', 'gemini-2.5-flash-image'].filter(Boolean))];
  let lastError = 'Ошибка ответа Gemini Image API';
  let lastStatus = 500;

  for (const modelName of modelsToTry) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const payloadStr = JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        responseModalities: ['IMAGE', 'TEXT'],
        imageConfig: { aspectRatio }
      }
    });

    let apiResponse;
    try {
      apiResponse = await httpsRequest(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payloadStr)
        },
        body: payloadStr,
        timeoutMs
      });
    } catch (netErr) {
      lastError = netErr.message;
      lastStatus = 504;
      console.warn(`[${label}] Модель ${modelName} сетевая ошибка/таймаут: ${lastError}`);
      continue;
    }

    let parsed = {};
    try {
      parsed = JSON.parse(apiResponse.buffer.toString('utf8'));
    } catch {
      parsed = { error: { message: apiResponse.buffer.toString('utf8').slice(0, 300) } };
    }

    if (apiResponse.ok) {
      const replyParts = parsed?.candidates?.[0]?.content?.parts || [];
      const imgPart = replyParts.find((p) => p.inlineData && p.inlineData.data);
      if (imgPart) {
        const outMime = imgPart.inlineData.mimeType || 'image/png';
        return {
          imgBuffer: Buffer.from(imgPart.inlineData.data, 'base64'),
          ext: outMime.includes('jpeg') || outMime.includes('jpg') ? 'jpg' : 'png',
          usedModel: modelName
        };
      }
      const textReply = replyParts.map((p) => p.text).filter(Boolean).join(' ');
      lastError = textReply || 'Gemini не вернул изображение.';
      lastStatus = 502;
      console.warn(`[${label}] Модель ${modelName} без картинки: ${lastError}`);
      continue;
    }

    lastStatus = apiResponse.status;
    lastError = parsed?.error?.message || `HTTP ${apiResponse.status}`;
    console.warn(`[${label}] Модель ${modelName} ошибка (${apiResponse.status}): ${lastError}`);
    if (!RETRYABLE_IMAGE_STATUSES.has(apiResponse.status)) {
      throw createProviderError(lastError, apiResponse.status, false);
    }
  }

  throw createProviderError(lastError, lastStatus, true);
}

/**
 * Главный эндпоинт: оживление 3D-кадра через failover-роутер (HF / Gemini / Fal.ai)
 */
app.post('/api/revive', async (req, res) => {
  try {
    const { imageDataUrl, params = {}, provider = 'auto' } = req.body;
    if (!imageDataUrl || !imageDataUrl.startsWith('data:image/')) {
      return res.status(400).json({ ok: false, error: 'Не передан скриншот 3D-сцены.' });
    }

    const imgMatch = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!imgMatch) {
      return res.status(400).json({ ok: false, error: 'Некорректный формат изображения (base64).' });
    }
    const inputMimeType = imgMatch[1];
    const inputBase64 = imgMatch[2];
    const imgInputBuf = Buffer.from(inputBase64, 'base64');

    const prompt = buildStudioPrompt(params);
    // Если в доп. деталях осталась кириллица — мягко переводим её на английский через AI-помощник
    let finalPrompt = prompt;
    if (params.customNotes && /[а-яА-ЯёЁ]/.test(params.customNotes)) {
      try {
        const tr = await callAssistantAI({
          systemPrompt: 'You are a concise translator for commercial fashion photography prompts. Translate the user note into short natural English photography details. Return plain text only, no quotes, no commentary.',
          userText: params.customNotes
        });
        if (tr.text) {
          finalPrompt = buildStudioPrompt({ ...params, customNotes: tr.text.trim() });
          console.log(`[Prompt Auto-Translate (${tr.model})]:`, tr.text.trim());
        }
      } catch (trErr) {
        console.warn('[Prompt Auto-Translate skipped]:', trErr.message);
      }
    }

    const isManualOpenai = provider === 'openai';
    const chain = isManualOpenai
      ? ['openai']
      : buildProviderChain(provider, {
          allowed: ['hf', 'gemini', 'fal'],
          defaultOrder: ['hf', 'gemini', 'fal']
        });
    console.log(`\n[Revive Router] Цепочка (запрошен="${provider}"): ${chain.join(' → ')}`);

    const result = await runImageFailover({
      label: 'Revive',
      chain,
      allowFallback: !isManualOpenai,
      runners: {
        // 1. Hugging Face Space ZeroGPU (FLUX.1-Kontext-Dev)
        hf: async () => {
          const spaceBase = 'https://black-forest-labs-flux-1-kontext-dev.hf.space';
          const token = process.env.HF_TOKEN.trim();
          const authHeader = {
            'Authorization': `Bearer ${token}`,
            'X-HF-Authorization': `Bearer ${token}`
          };
          console.log('[HF Space ZeroGPU] Загрузка 3D-кадра в FLUX.1-Kontext-Dev...');
          console.log('[Prompt]:', finalPrompt);

          let fnIndex = 0;
          const cfgRes = await httpsRequest(`${spaceBase}/config`, { method: 'GET', headers: authHeader, timeoutMs: 20000 });
          if (cfgRes.ok) {
            try {
              const cfg = JSON.parse(cfgRes.buffer.toString('utf8'));
              const dep = (cfg.dependencies || []).find((d) => d.api_name === 'infer');
              if (dep && typeof dep.id === 'number') fnIndex = dep.id;
            } catch {}
          }

          const boundary = '----StudioFormBoundary' + Date.now().toString(16);
          const multipartBody = Buffer.concat([
            Buffer.from(
              `--${boundary}\r\n` +
              `Content-Disposition: form-data; name="files"; filename="render.jpg"\r\n` +
              `Content-Type: image/jpeg\r\n\r\n`
            ),
            imgInputBuf,
            Buffer.from(`\r\n--${boundary}--\r\n`)
          ]);

          const uploadRes = await httpsRequest(`${spaceBase}/gradio_api/upload`, {
            method: 'POST',
            headers: {
              ...authHeader,
              'Content-Type': `multipart/form-data; boundary=${boundary}`,
              'Content-Length': multipartBody.length
            },
            body: multipartBody,
            timeoutMs: 45000
          });
          if (!uploadRes.ok) {
            const errText = uploadRes.buffer.toString('utf8').slice(0, 260);
            throw createProviderError(`HF Space upload (${uploadRes.status}): ${errText}`, uploadRes.status, true);
          }

          const uploadedPaths = JSON.parse(uploadRes.buffer.toString('utf8'));
          const uploadedPath = uploadedPaths?.[0];
          if (!uploadedPath) {
            throw createProviderError('HF Space не вернул путь загруженного кадра.', 502, true);
          }

          const sessionHash = 'studio_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
          const joinPayload = JSON.stringify({
            data: [
              { path: uploadedPath, meta: { _type: 'gradio.FileData' }, orig_name: 'render.jpg' },
              finalPrompt,
              0,
              true,
              2.5,
              20
            ],
            fn_index: fnIndex,
            session_hash: sessionHash
          });

          const joinRes = await httpsRequest(`${spaceBase}/gradio_api/queue/join`, {
            method: 'POST',
            headers: {
              ...authHeader,
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(joinPayload)
            },
            body: joinPayload,
            timeoutMs: 30000
          });
          if (!joinRes.ok) {
            const errText = joinRes.buffer.toString('utf8').slice(0, 260);
            throw createProviderError(`HF Space queue/join (${joinRes.status}): ${errText}`, joinRes.status, true);
          }

          console.log(`[HF Space ZeroGPU] В очереди (fn_index=${fnIndex}, session=${sessionHash}), ждём рендер...`);

          const streamRes = await httpsRequest(`${spaceBase}/gradio_api/queue/data?session_hash=${encodeURIComponent(sessionHash)}`, {
            method: 'GET',
            headers: authHeader,
            timeoutMs: 120000
          });

          const sseText = streamRes.buffer.toString('utf8');
          let completedEvent = null;
          for (const line of sseText.split(/\r?\n/)) {
            if (!line.startsWith('data:')) continue;
            try {
              const msgObj = JSON.parse(line.slice(5).trim());
              if (msgObj.msg === 'process_completed') completedEvent = msgObj;
            } catch {}
          }

          if (!completedEvent) {
            console.error('[HF Space Raw SSE]:', sseText.slice(0, 400));
            throw createProviderError(`HF Space не завершил задачу: ${sseText.slice(0, 200)}`, 504, true);
          }
          if (!completedEvent.success) {
            const errDetail = completedEvent?.output?.error || completedEvent?.title || JSON.stringify(completedEvent.output || completedEvent);
            throw createProviderError(`HF Space ZeroGPU: ${errDetail}`, 502, true);
          }

          const outObj = completedEvent?.output?.data?.[0];
          const outUrl = outObj?.url || (outObj?.path ? `${spaceBase}/gradio_api/file=${outObj.path}` : null);
          if (!outUrl) {
            throw createProviderError('Не удалось извлечь ссылку на готовое фото из ответа HF Space.', 502, true);
          }

          const dl = await httpsRequest(outUrl, { method: 'GET', headers: authHeader, timeoutMs: 45000 });
          if (!dl.ok) throw createProviderError(`Не удалось скачать фото с HF Space (${dl.status})`, dl.status, true);

          return {
            imgBuffer: dl.buffer,
            ext: outUrl.toLowerCase().includes('.png') ? 'png' : 'jpg',
            usedModel: 'HF Space (ZeroGPU FLUX.1-Kontext-Dev)'
          };
        },

        // 2. Fal.ai (FLUX.1 Kontext [pro])
        fal: async () => {
          const falKey = process.env.FAL_KEY.trim();
          console.log('[Fal.ai] Отправка 3D-кадра в FLUX.1 Kontext [pro]...');
          console.log('[Prompt]:', finalPrompt);

          const payloadStr = JSON.stringify({
            prompt: finalPrompt,
            image_url: imageDataUrl,
            aspect_ratio: '3:4',
            output_format: 'jpeg'
          });

          const falRes = await httpsRequest('https://fal.run/fal-ai/flux-pro/kontext', {
            method: 'POST',
            headers: {
              'Authorization': `Key ${falKey}`,
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payloadStr)
            },
            body: payloadStr,
            timeoutMs: 90000
          });

          let parsed = {};
          try {
            parsed = JSON.parse(falRes.buffer.toString('utf8'));
          } catch {
            parsed = { detail: falRes.buffer.toString('utf8').slice(0, 300) };
          }

          if (!falRes.ok) {
            const errMsg = parsed?.detail || parsed?.error || `HTTP ${falRes.status}`;
            throw createProviderError(`Fal.ai: ${typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg)}`, falRes.status, true);
          }

          const imageUrl = parsed?.images?.[0]?.url;
          if (!imageUrl) {
            throw createProviderError('Fal.ai не вернул ссылку на изображение.', 502, true);
          }

          const dl = await httpsRequest(imageUrl, { method: 'GET', timeoutMs: 45000 });
          if (!dl.ok) throw createProviderError(`Не удалось скачать фото с Fal.ai (${dl.status})`, dl.status, true);

          return {
            imgBuffer: dl.buffer,
            ext: imageUrl.toLowerCase().includes('.png') ? 'png' : 'jpg',
            usedModel: 'Fal.ai / FLUX.1 Kontext [pro]'
          };
        },

        // 3. Google Gemini Image API (Nano Banana 2)
        gemini: async () => {
          console.log('[Gemini Image] Отправка 3D-кадра на оживление...');
          console.log('[Prompt]:', finalPrompt);
          return callGeminiImageWithRetry({
            label: 'Gemini Image',
            parts: [
              { text: finalPrompt },
              { inlineData: { mimeType: inputMimeType, data: inputBase64 } }
            ],
            aspectRatio: '3:4',
            timeoutMs: 90000
          });
        },

        // 4. OpenAI-совместимый GPT Image 2 (строго ручной режим с лимитом 10 запросов)
        openai: async () => {
          console.log('[Prompt]:', finalPrompt);
          return callOpenaiImageEdit({
            label: 'Revive',
            images: [{ buffer: imgInputBuf, mimeType: inputMimeType }],
            prompt: finalPrompt,
            size: '768x1024',
            quality: 'medium',
            endpointName: '/api/revive'
          });
        }
      }
    });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `model_${params.gender || 'female'}_${params.height || 174}cm_${timestamp}.${result.ext}`;
    const savePath = path.join(LIBRARY_DIR, filename);

    fs.writeFileSync(savePath, result.imgBuffer);
    console.log(`[Library] Сохранено (${result.usedModel}): ${savePath}`);

    res.json({
      ok: true,
      localUrl: `/library/${filename}`,
      filename,
      model: result.usedModel,
      usedProvider: result.usedProvider,
      fallbackTrace: result.fallbackTrace,
      openaiUsage: result.openaiUsage || null,
      prompt: finalPrompt
    });
  } catch (err) {
    const causeCode = err?.cause?.code || '';
    const causeMsg = err?.cause?.message || '';
    const detail = [err.message, causeCode, causeMsg].filter(Boolean).join(' | ');
    console.error('[Revive Server Error]:', detail);
    if (err.cause) console.error('[Cause]:', err.cause);
    res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
      ok: false,
      error: detail,
      fallbackTrace: err.fallbackTrace || []
    });
  }
});

/**
 * Утилита: декодировать dataURL или прочитать файл из library/ в { buffer, mimeType }
 */
function resolveImageInput(input) {
  if (!input || typeof input !== 'string') return null;

  if (input.startsWith('data:image/')) {
    const match = input.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) return null;
    return {
      mimeType: match[1],
      buffer: Buffer.from(match[2], 'base64'),
      dataUrl: input
    };
  }

  if (input.startsWith('/library/')) {
    const resolved = resolveSafeLibraryPath(input.slice('/library/'.length));
    if (!resolved || !fs.existsSync(resolved.fullPath)) return null;
    const ext = path.extname(resolved.filename).toLowerCase();
    const mimeType = ext === '.png' ? 'image/png' : (ext === '.webp' ? 'image/webp' : 'image/jpeg');
    const buffer = fs.readFileSync(resolved.fullPath);
    return {
      mimeType,
      buffer,
      dataUrl: `data:${mimeType};base64,${buffer.toString('base64')}`
    };
  }

  return null;
}

/**
 * Утилита: загрузка одного бинарного файла в Gradio Space через HTTP/1.1 multipart
 */
async function uploadToGradio(spaceBase, apiPrefix, authHeader, imgObj, filename) {
  const boundary = '----StudioVtonBoundary' + Date.now().toString(16) + Math.random().toString(16).slice(2);
  const multipartBody = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="files"; filename="${filename}"\r\n` +
      `Content-Type: ${imgObj.mimeType}\r\n\r\n`
    ),
    imgObj.buffer,
    Buffer.from(`\r\n--${boundary}--\r\n`)
  ]);

  const uploadRes = await httpsRequest(`${spaceBase}${apiPrefix}/upload`, {
    method: 'POST',
    headers: {
      ...authHeader,
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      'Content-Length': multipartBody.length
    },
    body: multipartBody
  });

  if (!uploadRes.ok) {
    const errText = uploadRes.buffer.toString('utf8').slice(0, 300);
    throw new Error(`HF Space upload (${uploadRes.status}): ${errText}`);
  }

  const uploadedPaths = JSON.parse(uploadRes.buffer.toString('utf8'));
  const uploadedPath = uploadedPaths?.[0];
  if (!uploadedPath) {
    throw new Error('HF Space не вернул путь загруженного файла.');
  }
  return uploadedPath;
}

/**
 * Сборка промпта для Virtual Try-On (используется в Gemini и как описание вещи для IDM-VTON)
 */
function buildTryOnPrompt(category, garmentDes) {
  const catConfig = {
    upper_body: {
      label: 'upper body garment (top/shirt/jacket)',
      instruction: 'Dress the person from the FIRST image in the exact upper body clothing item shown in the SECOND image'
    },
    lower_body: {
      label: 'bottom garment (pants/skirt/shorts)',
      instruction: 'Dress the person from the FIRST image in the exact lower body clothing item shown in the SECOND image'
    },
    dresses: {
      label: 'full dress / one-piece outfit',
      instruction: 'Dress the person from the FIRST image in the exact full dress or one-piece outfit shown in the SECOND image'
    },
    footwear: {
      label: 'shoes / sneakers / boots / footwear',
      instruction: 'Replace ONLY the footwear on both feet of the person from the FIRST image with the exact pair of shoes shown in the SECOND image (keep all clothing unchanged)'
    },
    accessories: {
      label: 'fashion accessory (bag, eyewear, headwear, scarf, belt, jewelry)',
      instruction: 'Naturally equip or wear the exact fashion accessory shown in the SECOND image on the person from the FIRST image in the anatomically correct place (keep all clothing unchanged)'
    }
  };
  const cfg = catConfig[category] || catConfig.upper_body;
  const desc = garmentDes && garmentDes.trim()
    ? garmentDes.trim()
    : `commercial studio ${cfg.label}`;

  const lighting = describeLightingForPrompt(readLightingStore().active);

  return [
    `Virtual Try-On task: ${cfg.instruction} (${desc}).`,
    `STRICTLY preserve the person's face, hair, skin tone, body proportions, exact pose, hands, framing, ${lighting.backgroundLabel} studio background, and ${lighting.lightingClause} from the FIRST image.`,
    `Transfer the exact shape, cut, materials, texture, stitching, color, logos, and details from the SECOND image naturally onto the person with realistic perspective, fit, and contact shadows.`,
    `Output a sharp, raw, photorealistic commercial fashion catalog photograph (no collage, no split view, no text).`
  ].join(' ');
}

/**
 * Шаг 3: Эндпоинт виртуальной примерки через failover-роутер (HF IDM-VTON / Gemini Image / Fal FASHN)
 */
app.post('/api/tryon', async (req, res) => {
  try {
    const {
      modelImage,
      garmentImage,
      category = 'upper_body',
      garmentDescription = '',
      provider = 'auto'
    } = req.body;

    const modelImg = resolveImageInput(modelImage);
    const garmentImg = resolveImageInput(garmentImage);

    if (!modelImg) {
      return res.status(400).json({ ok: false, error: 'Не выбрана или не найдена фотография модели.' });
    }
    if (!garmentImg) {
      return res.status(400).json({ ok: false, error: 'Не загружено изображение одежды.' });
    }

    const fallbackDescMap = {
      upper_body: 'shirt / top',
      lower_body: 'pants / skirt',
      dresses: 'dress',
      footwear: 'shoes / sneakers',
      accessories: 'fashion accessory'
    };
    const garmentDes = (garmentDescription || '').trim() || fallbackDescMap[category] || 'fashion item';

    // HF IDM-VTON и Fal FASHN поддерживают только одежду (верх/низ/платья).
    // Для обуви и аксессуаров используем Gemini Image (или явно выбранный GPT Image 2).
    const isNonClothing = category === 'footwear' || category === 'accessories';
    const isManualOpenai = provider === 'openai';
    let chain;
    if (isManualOpenai) {
      chain = ['openai'];
    } else if (isNonClothing) {
      if (!getProviderKeyPresence('gemini')) {
        return res.status(400).json({
          ok: false,
          error: `Категория «${category === 'footwear' ? 'Обувь' : 'Аксессуары'}» поддерживается через Gemini Image или GPT Image 2. Добавьте ключ в .env.`
        });
      }
      chain = ['gemini'];
    } else {
      chain = buildProviderChain(provider, {
        allowed: ['hf', 'gemini', 'fal'],
        defaultOrder: ['hf', 'gemini', 'fal']
      });
    }
    console.log(`\n[Try-On Router] category=${category}, запрошен="${provider}", цепочка: ${chain.join(' → ')}`);

    const result = await runImageFailover({
      label: 'Try-On',
      chain,
      allowFallback: !isManualOpenai,
      runners: {
        // 1. Hugging Face Space ZeroGPU (yisol/IDM-VTON)
        hf: async () => {
          const spaceBase = 'https://yisol-idm-vton.hf.space';
          const token = process.env.HF_TOKEN.trim();
          const authHeader = {
            'Authorization': `Bearer ${token}`,
            'X-HF-Authorization': `Bearer ${token}`
          };
          console.log(`[HF IDM-VTON] Запуск примерки (category=${category}, desc="${garmentDes}")...`);

          let fnIndex = 2;
          let apiPrefix = '/gradio_api';
          const cfgRes = await httpsRequest(`${spaceBase}/config`, { method: 'GET', headers: authHeader, timeoutMs: 20000 });
          if (cfgRes.ok) {
            try {
              const cfg = JSON.parse(cfgRes.buffer.toString('utf8'));
              apiPrefix = typeof cfg.api_prefix === 'string' ? cfg.api_prefix : '';
              const dep = (cfg.dependencies || []).find((d) => d.api_name === 'tryon');
              if (dep && typeof dep.id === 'number') fnIndex = dep.id;
            } catch {}
          }

          const modelExt = modelImg.mimeType.includes('png') ? 'png' : 'jpg';
          const garmentExt = garmentImg.mimeType.includes('png') ? 'png' : 'jpg';

          const modelPath = await uploadToGradio(spaceBase, apiPrefix, authHeader, modelImg, `model.${modelExt}`);
          const garmentPath = await uploadToGradio(spaceBase, apiPrefix, authHeader, garmentImg, `garment.${garmentExt}`);

          const sessionHash = 'vton_' + Math.random().toString(36).slice(2) + Date.now().toString(36);
          const modelFileData = { path: modelPath, meta: { _type: 'gradio.FileData' }, orig_name: `model.${modelExt}` };
          const garmentFileData = { path: garmentPath, meta: { _type: 'gradio.FileData' }, orig_name: `garment.${garmentExt}` };

          const joinPayload = JSON.stringify({
            data: [
              { background: modelFileData, layers: [], composite: null },
              garmentFileData,
              garmentDes,
              true,
              false,
              30,
              42
            ],
            fn_index: fnIndex,
            session_hash: sessionHash
          });

          const joinRes = await httpsRequest(`${spaceBase}${apiPrefix}/queue/join`, {
            method: 'POST',
            headers: {
              ...authHeader,
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(joinPayload)
            },
            body: joinPayload,
            timeoutMs: 30000
          });
          if (!joinRes.ok) {
            const errText = joinRes.buffer.toString('utf8').slice(0, 260);
            throw createProviderError(`HF IDM-VTON queue/join (${joinRes.status}): ${errText}`, joinRes.status, true);
          }

          console.log(`[HF IDM-VTON] В очереди (prefix="${apiPrefix}", fn_index=${fnIndex}, session=${sessionHash}), ждём результат...`);

          const streamRes = await httpsRequest(`${spaceBase}${apiPrefix}/queue/data?session_hash=${encodeURIComponent(sessionHash)}`, {
            method: 'GET',
            headers: authHeader,
            timeoutMs: 120000
          });

          const sseText = streamRes.buffer.toString('utf8');
          let completedEvent = null;
          for (const line of sseText.split(/\r?\n/)) {
            if (!line.startsWith('data:')) continue;
            try {
              const msgObj = JSON.parse(line.slice(5).trim());
              if (msgObj.msg === 'process_completed') completedEvent = msgObj;
            } catch {}
          }

          if (!completedEvent) {
            console.error('[HF IDM-VTON Raw SSE]:', sseText.slice(0, 400));
            throw createProviderError(`HF IDM-VTON не завершил задачу: ${sseText.slice(0, 200)}`, 504, true);
          }
          if (!completedEvent.success) {
            const errDetail = completedEvent?.output?.error || completedEvent?.title || JSON.stringify(completedEvent.output || completedEvent);
            throw createProviderError(`HF IDM-VTON: ${errDetail}`, 502, true);
          }

          const outObj = completedEvent?.output?.data?.[0];
          const outUrl = outObj?.url || (outObj?.path ? `${spaceBase}${apiPrefix}/file=${outObj.path}` : null);
          if (!outUrl) {
            throw createProviderError('Не удалось извлечь ссылку на результат из ответа HF IDM-VTON.', 502, true);
          }

          const dl = await httpsRequest(outUrl, { method: 'GET', headers: authHeader, timeoutMs: 45000 });
          if (!dl.ok) throw createProviderError(`Не удалось скачать результат с HF IDM-VTON (${dl.status})`, dl.status, true);

          return {
            imgBuffer: dl.buffer,
            ext: outUrl.toLowerCase().includes('.png') ? 'png' : 'jpg',
            usedModel: 'HF Space (IDM-VTON)'
          };
        },

        // 2. Fal.ai (FASHN Try-On v1.6)
        fal: async () => {
          const falKey = process.env.FAL_KEY.trim();
          const falCatMap = {
            upper_body: 'tops',
            lower_body: 'bottoms',
            dresses: 'one-pieces'
          };
          const falCategory = falCatMap[category] || 'auto';
          console.log(`[Fal.ai FASHN] Запуск примерки (category=${falCategory})...`);

          const payloadStr = JSON.stringify({
            model_image: modelImg.dataUrl,
            garment_image: garmentImg.dataUrl,
            category: falCategory,
            mode: 'balanced'
          });

          const falRes = await httpsRequest('https://fal.run/fal-ai/fashn/tryon/v1.6', {
            method: 'POST',
            headers: {
              'Authorization': `Key ${falKey}`,
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payloadStr)
            },
            body: payloadStr,
            timeoutMs: 90000
          });

          let parsed = {};
          try {
            parsed = JSON.parse(falRes.buffer.toString('utf8'));
          } catch {
            parsed = { detail: falRes.buffer.toString('utf8').slice(0, 300) };
          }

          if (!falRes.ok) {
            const errMsg = parsed?.detail || parsed?.error || `HTTP ${falRes.status}`;
            throw createProviderError(`Fal.ai: ${typeof errMsg === 'string' ? errMsg : JSON.stringify(errMsg)}`, falRes.status, true);
          }

          const imageUrl = parsed?.images?.[0]?.url || parsed?.image?.url;
          if (!imageUrl) {
            throw createProviderError('Fal.ai FASHN не вернул ссылку на изображение.', 502, true);
          }

          const dl = await httpsRequest(imageUrl, { method: 'GET', timeoutMs: 45000 });
          if (!dl.ok) throw createProviderError(`Не удалось скачать результат с Fal.ai (${dl.status})`, dl.status, true);

          return {
            imgBuffer: dl.buffer,
            ext: imageUrl.toLowerCase().includes('.png') ? 'png' : 'jpg',
            usedModel: 'Fal.ai / FASHN Try-On v1.6'
          };
        },

        // 3. Google Gemini Image API (Nano Banana 2)
        gemini: async () => {
          const prompt = buildTryOnPrompt(category, garmentDes);
          console.log('[Gemini Try-On] Отправка пары (модель + вещь)...');
          console.log('[Prompt]:', prompt);
          return callGeminiImageWithRetry({
            label: 'Gemini Try-On',
            parts: [
              { text: prompt },
              { inlineData: { mimeType: modelImg.mimeType, data: modelImg.buffer.toString('base64') } },
              { inlineData: { mimeType: garmentImg.mimeType, data: garmentImg.buffer.toString('base64') } }
            ],
            aspectRatio: '3:4',
            timeoutMs: 90000
          });
        },

        // 4. OpenAI-совместимый GPT Image 2 (строго ручной режим с лимитом 10 запросов, все 5 категорий)
        openai: async () => {
          const prompt = buildTryOnPrompt(category, garmentDes);
          console.log('[Prompt]:', prompt);
          return callOpenaiImageEdit({
            label: 'Try-On',
            images: [modelImg, garmentImg],
            prompt,
            size: '768x1024',
            quality: 'medium',
            endpointName: '/api/tryon'
          });
        }
      }
    });

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safeCat = ['upper_body', 'lower_body', 'dresses', 'footwear', 'accessories'].includes(category) ? category : 'garment';
    const filename = `tryon_${safeCat}_${timestamp}.${result.ext}`;
    const savePath = path.join(LIBRARY_DIR, filename);

    fs.writeFileSync(savePath, result.imgBuffer);
    console.log(`[Library] Примерка сохранена (${result.usedModel}): ${savePath}`);

    res.json({
      ok: true,
      localUrl: `/library/${filename}`,
      filename,
      model: result.usedModel,
      usedProvider: result.usedProvider,
      fallbackTrace: result.fallbackTrace,
      openaiUsage: result.openaiUsage || null
    });
  } catch (err) {
    const causeCode = err?.cause?.code || '';
    const causeMsg = err?.cause?.message || '';
    const detail = [err.message, causeCode, causeMsg].filter(Boolean).join(' | ');
    console.error('[Try-On Server Error]:', detail);
    res.status(err.status && err.status >= 400 && err.status < 600 ? err.status : 500).json({
      ok: false,
      error: detail,
      fallbackTrace: err.fallbackTrace || []
    });
  }
});

app.listen(PORT, () => {
  console.log('====================================================');
  console.log(`  AI Photo Studio запущена: http://localhost:${PORT}`);
  console.log(`  Папка для 3D-моделей:     ${ASSETS_DIR}`);
  console.log(`  Папка готовых фото:       ${LIBRARY_DIR}`);
  console.log('====================================================');
});