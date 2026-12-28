import { showToast, escapeHtml } from './state.js';
import {
  init3D,
  applyLightingConfig,
  setLightGizmosVisible,
  loadRealGlbModel,
  transitionCamera,
  animate
} from './viewer3d.js';
import { kelvinToHex, buildLightingPromptPreview } from './lighting-utils.js';

let lightingStore = {
  activePresetId: 'catalog_5500k',
  active: null,
  presets: []
};
let savedActiveSnapshot = null;
let showGizmos = true;

const LAMPS = [
  { key: 'key', title: 'Key Light (Рисующий)', accent: 'text-amber-300', open: true, hasSoftness: true },
  { key: 'fill', title: 'Fill Light (Заполняющий)', accent: 'text-sky-300', open: false, hasSoftness: false },
  { key: 'rim', title: 'Rim Light (Контровой)', accent: 'text-purple-300', open: false, hasSoftness: false }
];

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function renderLampControls() {
  const container = document.getElementById('lampControlsContainer');
  if (!container) return;

  container.innerHTML = LAMPS.map((l) => `
    <details ${l.open ? 'open' : ''} class="rounded-xl bg-studio-800/50 border border-studio-700/60 overflow-hidden group">
      <summary class="px-3 py-2.5 cursor-pointer flex items-center justify-between hover:bg-studio-800 transition list-none">
        <span class="text-xs font-semibold ${l.accent}">${l.title}</span>
        <div class="flex items-center gap-2">
          <input type="checkbox" id="lamp-${l.key}-enabled" class="w-4 h-4 accent-amber-500 rounded" onclick="event.stopPropagation()">
          <span class="text-slate-500 text-xs transition group-open:rotate-180">▾</span>
        </div>
      </summary>
      <div class="px-3 pb-3 pt-2 space-y-2.5 border-t border-studio-700/40 text-xs">
        <label class="flex items-center justify-between">
          <span class="text-slate-400">Оттенок лампы</span>
          <input type="color" id="lamp-${l.key}-color" class="w-10 h-6 rounded bg-studio-900 border border-studio-700 cursor-pointer p-0.5">
        </label>

        <div class="space-y-1">
          <div class="flex justify-between"><span class="text-slate-400">Мощность</span><span id="val-${l.key}-intensity" class="font-mono text-slate-200">1.00</span></div>
          <input type="range" id="lamp-${l.key}-intensity" min="0" max="3" step="0.05" class="w-full">
        </div>

        <div class="space-y-1">
          <div class="flex justify-between"><span class="text-slate-400">Азимут (угол)</span><span id="val-${l.key}-azimuth" class="font-mono text-slate-200">0°</span></div>
          <input type="range" id="lamp-${l.key}-azimuth" min="-180" max="180" step="2" class="w-full">
        </div>

        <div class="space-y-1">
          <div class="flex justify-between"><span class="text-slate-400">Высота</span><span id="val-${l.key}-elevation" class="font-mono text-slate-200">35°</span></div>
          <input type="range" id="lamp-${l.key}-elevation" min="5" max="85" step="1" class="w-full">
        </div>

        <div class="space-y-1">
          <div class="flex justify-between"><span class="text-slate-400">Дистанция</span><span id="val-${l.key}-distance" class="font-mono text-slate-200">4.0 м</span></div>
          <input type="range" id="lamp-${l.key}-distance" min="1.5" max="6.5" step="0.1" class="w-full">
        </div>

        ${l.hasSoftness ? `
          <div class="space-y-1">
            <div class="flex justify-between"><span class="text-slate-400">Мягкость теней</span><span id="val-${l.key}-softness" class="font-mono text-slate-200">70%</span></div>
            <input type="range" id="lamp-${l.key}-softness" min="0" max="1" step="0.05" class="w-full">
          </div>
        ` : ''}
      </div>
    </details>
  `).join('');

  LAMPS.forEach((l) => {
    document.getElementById(`lamp-${l.key}-enabled`)?.addEventListener('change', (e) => {
      lightingStore.active[l.key].enabled = e.target.checked;
      syncPreview();
    });
    document.getElementById(`lamp-${l.key}-color`)?.addEventListener('input', (e) => {
      lightingStore.active[l.key].color = e.target.value;
      syncPreview();
    });
    ['intensity', 'azimuth', 'elevation', 'distance', ...(l.hasSoftness ? ['softness'] : [])].forEach((prop) => {
      document.getElementById(`lamp-${l.key}-${prop}`)?.addEventListener('input', (e) => {
        lightingStore.active[l.key][prop] = parseFloat(e.target.value);
        updateLampReadouts(l.key);
        syncPreview();
      });
    });
  });
}

function updateLampReadouts(key) {
  const s = lightingStore.active?.[key];
  if (!s) return;
  const set = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  set(`val-${key}-intensity`, Number(s.intensity).toFixed(2));
  set(`val-${key}-azimuth`, `${Math.round(s.azimuth)}°`);
  set(`val-${key}-elevation`, `${Math.round(s.elevation)}°`);
  set(`val-${key}-distance`, `${Number(s.distance).toFixed(1)} м`);
  if (s.softness !== undefined) {
    set(`val-${key}-softness`, `${Math.round(s.softness * 100)}%`);
  }
}

function syncControlsFromConfig() {
  const cfg = lightingStore.active;
  if (!cfg) return;

  document.getElementById('light-kelvin').value = cfg.kelvin;
  document.getElementById('light-exposure').value = cfg.exposure;
  document.getElementById('light-bgLabel').value = cfg.backgroundLabel;
  document.getElementById('light-bgColor').value = cfg.backgroundColor;
  document.getElementById('light-floorColor').value = cfg.floorColor;
  document.getElementById('light-floorRoughness').value = cfg.floorRoughness;
  document.getElementById('light-hemiIntensity').value = cfg.hemi.intensity;
  document.getElementById('light-hemiSky').value = cfg.hemi.skyColor;
  document.getElementById('light-hemiGround').value = cfg.hemi.groundColor;

  LAMPS.forEach((l) => {
    const s = cfg[l.key];
    if (!s) return;
    document.getElementById(`lamp-${l.key}-enabled`).checked = Boolean(s.enabled);
    document.getElementById(`lamp-${l.key}-color`).value = s.color;
    document.getElementById(`lamp-${l.key}-intensity`).value = s.intensity;
    document.getElementById(`lamp-${l.key}-azimuth`).value = s.azimuth;
    document.getElementById(`lamp-${l.key}-elevation`).value = s.elevation;
    document.getElementById(`lamp-${l.key}-distance`).value = s.distance;
    if (l.hasSoftness) {
      document.getElementById(`lamp-${l.key}-softness`).value = s.softness ?? 0.7;
    }
    updateLampReadouts(l.key);
  });

  syncPreview();
}

function syncPreview() {
  const cfg = lightingStore.active;
  if (!cfg) return;

  document.getElementById('val-kelvin').textContent = `${cfg.kelvin}K`;
  document.getElementById('kelvinSwatch').style.backgroundColor = kelvinToHex(cfg.kelvin);
  document.getElementById('val-exposure').textContent = Number(cfg.exposure).toFixed(2);
  document.getElementById('val-floorRoughness').textContent = Number(cfg.floorRoughness).toFixed(2);
  document.getElementById('val-hemiIntensity').textContent = Number(cfg.hemi.intensity).toFixed(2);
  document.getElementById('activeSchemeTitle').textContent = cfg.name || 'Пользовательская';
  document.getElementById('headerLightLockText').textContent = `LIGHT LOCK ${cfg.kelvin}K`;
  document.getElementById('lightingPromptPreview').textContent = buildLightingPromptPreview(cfg);

  applyLightingConfig(cfg);
  setLightGizmosVisible(showGizmos);
}

function renderPresetsList() {
  const box = document.getElementById('lightingPresetsList');
  if (!box) return;

  box.innerHTML = lightingStore.presets.map((p) => {
    const active = p.id === lightingStore.activePresetId;
    return `
      <div class="flex items-center gap-1.5">
        <button type="button" data-preset-id="${escapeHtml(p.id)}"
          class="lpreset-btn flex-1 text-left px-3 py-2 rounded-lg text-xs transition flex items-center justify-between gap-2 border ${active ? 'bg-amber-500/20 border-amber-500/60 text-amber-100 font-semibold' : 'bg-studio-800 border-studio-700 hover:border-slate-500 text-slate-300'}">
          <span class="truncate">${escapeHtml(p.name)}</span>
          <span class="text-[10px] font-mono opacity-75 shrink-0">${p.config.kelvin}K</span>
        </button>
        ${p.builtin ? '' : `
          <button type="button" data-del-id="${escapeHtml(p.id)}" title="Удалить схему"
            class="ldel-btn p-2 rounded-lg bg-studio-800 border border-studio-700 hover:border-rose-500/50 text-slate-400 hover:text-rose-300 transition shrink-0">
            <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"></path></svg>
          </button>
        `}
      </div>
    `;
  }).join('');

  box.querySelectorAll('.lpreset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = lightingStore.presets.find((p) => p.id === btn.dataset.presetId);
      if (!found) return;
      lightingStore.activePresetId = found.id;
      lightingStore.active = clone(found.config);
      syncControlsFromConfig();
      renderPresetsList();
    });
  });

  box.querySelectorAll('.ldel-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delId;
      const res = await fetch(`/api/lighting/presets/${encodeURIComponent(id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showToast(data.error || 'Не удалось удалить пресет');
        return;
      }
      lightingStore = data;
      savedActiveSnapshot = clone(data.active);
      syncControlsFromConfig();
      renderPresetsList();
      showToast('Схема удалена');
    });
  });
}

function bindGlobalControls() {
  const bind = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);

  bind('light-kelvin', 'input', (e) => { lightingStore.active.kelvin = parseInt(e.target.value, 10); syncPreview(); });
  bind('light-exposure', 'input', (e) => { lightingStore.active.exposure = parseFloat(e.target.value); syncPreview(); });
  bind('light-bgLabel', 'change', (e) => { lightingStore.active.backgroundLabel = e.target.value; syncPreview(); });
  bind('light-bgColor', 'input', (e) => { lightingStore.active.backgroundColor = e.target.value; syncPreview(); });
  bind('light-floorColor', 'input', (e) => { lightingStore.active.floorColor = e.target.value; syncPreview(); });
  bind('light-floorRoughness', 'input', (e) => { lightingStore.active.floorRoughness = parseFloat(e.target.value); syncPreview(); });
  bind('light-hemiIntensity', 'input', (e) => { lightingStore.active.hemi.intensity = parseFloat(e.target.value); syncPreview(); });
  bind('light-hemiSky', 'input', (e) => { lightingStore.active.hemi.skyColor = e.target.value; syncPreview(); });
  bind('light-hemiGround', 'input', (e) => { lightingStore.active.hemi.groundColor = e.target.value; syncPreview(); });

  bind('toggleGizmosBtn', 'click', (e) => {
    showGizmos = !showGizmos;
    setLightGizmosVisible(showGizmos);
    e.currentTarget.classList.toggle('bg-amber-500/20', showGizmos);
    e.currentTarget.classList.toggle('text-amber-200', showGizmos);
    e.currentTarget.classList.toggle('bg-studio-800', !showGizmos);
    e.currentTarget.classList.toggle('text-slate-400', !showGizmos);
  });

  document.querySelectorAll('.lcam-btn').forEach((btn) => {
    btn.addEventListener('click', () => transitionCamera(btn.dataset.cam));
  });

  bind('saveActiveLightingBtn', 'click', async () => {
    try {
      const res = await fetch('/api/lighting', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activePresetId: lightingStore.activePresetId,
          active: lightingStore.active
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Ошибка сохранения');
      lightingStore = data;
      savedActiveSnapshot = clone(data.active);
      renderPresetsList();
      showToast(`Light Lock обновлён (${data.active.kelvin}K)`);
    } catch (err) {
      showToast(`Ошибка: ${err.message}`);
    }
  });

  bind('revertLightingBtn', 'click', () => {
    if (!savedActiveSnapshot) return;
    lightingStore.active = clone(savedActiveSnapshot);
    syncControlsFromConfig();
    showToast('Возвращена сохранённая схема');
  });

  bind('saveNewPresetForm', 'submit', async (e) => {
    e.preventDefault();
    const input = document.getElementById('newLightingPresetName');
    const name = input.value.trim();
    if (!name) {
      showToast('Введите название новой схемы');
      return;
    }
    try {
      const res = await fetch('/api/lighting/presets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, config: lightingStore.active })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Ошибка сохранения пресета');
      input.value = '';
      lightingStore = data;
      savedActiveSnapshot = clone(data.active);
      syncControlsFromConfig();
      renderPresetsList();
      showToast(`Схема «${name}» сохранена`);
    } catch (err) {
      showToast(`Ошибка: ${err.message}`);
    }
  });
}

async function startLightingPage() {
  init3D();
  renderLampControls();
  bindGlobalControls();
  animate();

  try {
    const [statusRes, lightRes] = await Promise.all([
      fetch('/api/status'),
      fetch('/api/lighting')
    ]);
    const statusData = await statusRes.json();
    if (statusData.hasBaseBodyGlb) {
      loadRealGlbModel(statusData.baseBodyUrl, 'base_body.glb');
    }
    const lightData = await lightRes.json();
    if (lightData.ok) {
      lightingStore = lightData;
      savedActiveSnapshot = clone(lightData.active);
      syncControlsFromConfig();
      renderPresetsList();
    }
  } catch (err) {
    showToast('Не удалось загрузить схему света с сервера');
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startLightingPage);
} else {
  startLightingPage();
}
