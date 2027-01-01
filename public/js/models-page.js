import {
  state,
  PRESETS,
  FACE_MORPH_GROUPS,
  BREAST_DETAIL_SLIDERS,
  SKELETON_PROPORTION_SLIDERS,
  CLAY_TONES,
  createDefaultMorphExtras,
  lastRevivedModel,
  savedPresets,
  setSavedPresets,
  showToast
} from './state.js';
import {
  init3D,
  setGridVisible,
  selectHairColor,
  onCustomHairColorChange,
  selectEyeColor,
  onCustomEyeColorChange,
  updateMannequinMorphs,
  updateLaserGuides,
  applyPose,
  transitionCamera,
  loadRealGlbModel,
  loadStudioLighting,
  reviveModelWithFal,
  animate
} from './viewer3d.js';
import { enhanceStudioPromptWithAI } from './tryon.js';

// Генератор одного декларативного ползунка (с двойным кликом для сброса в 0)
function buildMorphSliderHtml(s) {
  const val = state[s.key] ?? 0;
  const formatted = val > 0 && s.min < 0 ? `+${val}` : `${val}`;
  return `
    <div class="space-y-1">
      <div class="flex justify-between items-center text-[11px]">
        <span class="font-medium text-slate-300 truncate pr-2">${s.label}</span>
        <span class="font-mono text-cyan-300 font-semibold shrink-0" id="val-morph-${s.key}">${formatted}</span>
      </div>
      <input type="range" data-morph-key="${s.key}" min="${s.min}" max="${s.max}" step="1" value="${val}" class="morph-extra-slider w-full" title="Двойной клик — сбросить в 0">
      <div class="flex justify-between text-[9px] text-slate-500"><span>${s.left || ''}</span><span>${s.right || ''}</span></div>
    </div>
  `;
}

function renderDynamicAppearanceControls() {
  // 1. Детали бюста
  const breastBox = document.getElementById('breastDetailSliders');
  if (breastBox) {
    breastBox.innerHTML = BREAST_DETAIL_SLIDERS.map(buildMorphSliderHtml).join('');
  }

  // 2. Пропорции скелета
  const skelBox = document.getElementById('skeletonProportionSliders');
  if (skelBox) {
    skelBox.innerHTML = SKELETON_PROPORTION_SLIDERS.map(buildMorphSliderHtml).join('');
  }

  // 3. Группы лица и взгляда (17 реальных морфов из base_body.glb)
  const faceContainer = document.getElementById('faceMorphGroupsContainer');
  if (faceContainer) {
    faceContainer.innerHTML = FACE_MORPH_GROUPS.map((group) => `
      <details ${group.open ? 'open' : ''} class="rounded-xl bg-studio-800/45 border border-studio-700/60 overflow-hidden group">
        <summary class="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-indigo-300 cursor-pointer flex items-center justify-between hover:bg-studio-800/80 transition list-none">
          <span>${group.title} <span class="text-slate-500 font-mono font-normal">(${group.sliders.length})</span></span>
          <span class="text-slate-500 text-xs transition group-open:rotate-180">▾</span>
        </summary>
        <div class="px-3 pb-3 pt-2 space-y-2.5 border-t border-studio-700/40">
          ${group.sliders.map(buildMorphSliderHtml).join('')}
        </div>
      </details>
    `).join('');
  }

  // 4. Палитра тонов студийной глины
  const clayPalette = document.getElementById('clayTonePalette');
  if (clayPalette) {
    clayPalette.innerHTML = CLAY_TONES.map((tone) => {
      const isActive = (state.clayColor || '').toLowerCase() === tone.hex.toLowerCase();
      return `
        <button type="button" data-clay-hex="${tone.hex}" data-clay-name="${tone.name}"
          class="clay-btn w-8 h-8 rounded-full transition transform hover:scale-110 shadow-md ${isActive ? 'ring-2 ring-white' : 'ring-1 ring-slate-600'}"
          style="background-color: ${tone.hex};" title="${tone.name}">
        </button>
      `;
    }).join('');

    clayPalette.querySelectorAll('.clay-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.clayColor = btn.dataset.clayHex;
        state.clayName = btn.dataset.clayName;
        const label = document.getElementById('clayToneName');
        if (label) label.textContent = state.clayName;
        clayPalette.querySelectorAll('.clay-btn').forEach((b) => {
          b.classList.remove('ring-2', 'ring-white');
          b.classList.add('ring-1', 'ring-slate-600');
        });
        btn.classList.remove('ring-1', 'ring-slate-600');
        btn.classList.add('ring-2', 'ring-white');
        updateMannequinMorphs();
      });
    });
  }

  // Привязка обработчиков ко всем динамическим слайдерам
  document.querySelectorAll('.morph-extra-slider').forEach((input) => {
    const key = input.dataset.morphKey;
    const min = parseFloat(input.min);
    const updateValLabel = (v) => {
      const lbl = document.getElementById(`val-morph-${key}`);
      if (lbl) lbl.textContent = v > 0 && min < 0 ? `+${v}` : `${v}`;
    };

    input.addEventListener('input', (e) => {
      const val = parseFloat(e.target.value);
      state[key] = val;
      updateValLabel(val);
      updateFaceActiveBadge();
      updateMannequinMorphs();
    });

    input.addEventListener('dblclick', () => {
      state[key] = 0;
      input.value = '0';
      updateValLabel(0);
      updateFaceActiveBadge();
      updateMannequinMorphs();
    });
  });
}

function updateFaceActiveBadge() {
  const badge = document.getElementById('faceActiveCountBadge');
  if (!badge) return;
  let active = 0;
  FACE_MORPH_GROUPS.forEach((g) => {
    g.sliders.forEach((s) => {
      if (Math.abs(state[s.key] ?? 0) > 0) active++;
    });
  });
  if (active > 0) {
    badge.textContent = String(active);
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

function updateGenderDependentUI() {
  const blend = state.genderBlend ?? (state.gender === 'male' ? 100 : 0);
  const ageVal = state.age ?? 26;
  const isMinor = ageVal < 18;
  const isMale = blend > 50 || state.gender === 'male';

  const valEl = document.getElementById('val-genderBlend');
  if (valEl) valEl.textContent = `${blend}%`;
  const ageLbl = document.getElementById('val-age');
  if (ageLbl) ageLbl.textContent = `${ageVal} лет`;

  const breastSec = document.getElementById('breastDetailSection');
  if (breastSec) {
    // Полностью скрываем секцию на детских и мужских моделях
    breastSec.classList.toggle('hidden', isMinor || isMale);
    breastSec.classList.remove('opacity-45');
  }
}

async function generateModelFromDescription() {
  const input = document.getElementById('aiModelDescInput');
  const btn = document.getElementById('aiBuildModelBtn');
  const spinner = document.getElementById('aiBuildModelSpinner');
  const btnText = document.getElementById('aiBuildModelBtnText');
  const metaEl = document.getElementById('aiBuildModelMeta');
  const prompt = (input?.value || '').trim();

  if (!prompt) {
    showToast('Сначала опишите желаемую модель');
    input?.focus();
    return;
  }

  try {
    btn.disabled = true;
    spinner.classList.remove('hidden');
    btnText.textContent = 'Подбираю параметры...';
    metaEl.classList.remove('hidden');
    metaEl.className = 'text-[10px] text-cyan-400 leading-snug';
    metaEl.textContent = 'AI анализирует описание и подбирает ползунки...';

    const resp = await fetch('/api/generate-model-params', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt })
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'Ошибка AI-подбора модели');
    }

    const p = data.params || {};
    Object.assign(state, createDefaultMorphExtras(), p);
    syncSlidersFromState();
    selectHairColor(state.hairColor, state.hairName);
    selectEyeColor(state.eyeColor, state.eyeName);

    if (p.emotion) {
      const emotionEl = document.getElementById('ai-emotion');
      if (emotionEl) emotionEl.value = p.emotion;
    }
    if (p.aiNotes !== undefined) {
      const notesEl = document.getElementById('ai-notes');
      if (notesEl) notesEl.value = p.aiNotes;
    }

    updateMannequinMorphs();

    if (p.pose) {
      applyPose(p.pose);
      document.querySelectorAll('.pose-btn').forEach(b => {
        const isActive = b.dataset.pose === p.pose;
        b.className = isActive
          ? "pose-btn text-xs py-2 px-2.5 rounded bg-indigo-600 border border-indigo-500 text-white font-medium transition text-center"
          : "pose-btn text-xs py-2 px-2.5 rounded bg-studio-800 border border-studio-700 hover:border-slate-500 text-slate-300 font-medium transition text-center";
      });
    }

    metaEl.className = 'text-[10px] text-emerald-400 leading-snug';
    metaEl.textContent = `✓ ${data.summary} (${data.model})`;
    showToast(`Модель настроена: ${data.summary}`);
  } catch (err) {
    console.error('[Text-to-3D]', err);
    metaEl.classList.remove('hidden');
    metaEl.className = 'text-[10px] text-rose-400 leading-snug';
    metaEl.textContent = `Ошибка: ${err.message}`;
    showToast(`Ошибка AI: ${err.message}`);
  } finally {
    btn.disabled = false;
    spinner.classList.add('hidden');
    btnText.textContent = 'Собрать по описанию';
  }
}

function syncSlidersFromState() {
  document.getElementById('slider-height').value = state.height;
  document.getElementById('slider-chest').value = state.chest;
  document.getElementById('slider-waist').value = state.waist;
  document.getElementById('slider-hips').value = state.hips;
  document.getElementById('slider-shoe').value = state.shoeSize;
  const sm = document.getElementById('slider-muscle');
  if (sm) sm.value = state.muscle ?? 50;
  const sp = document.getElementById('slider-proportions');
  if (sp) sp.value = state.proportions ?? 0;
  const sg = document.getElementById('slider-genderBlend');
  if (sg) sg.value = state.genderBlend ?? (state.gender === 'male' ? 100 : 0);
  const sw = document.getElementById('slider-weightOffset');
  if (sw) sw.value = state.weightOffset ?? 0;
  const vw = document.getElementById('val-weightOffset');
  if (vw) {
    const wo = state.weightOffset ?? 0;
    vw.textContent = wo > 0 ? `+${wo}` : `${wo}`;
  }

  const genderEl = document.getElementById('ai-gender');
  if (genderEl && state.gender) genderEl.value = state.gender;
  const ageEl = document.getElementById('ai-age');
  if (ageEl && state.age) ageEl.value = state.age;
  const ageSlider = document.getElementById('slider-age');
  if (ageSlider && state.age) ageSlider.value = state.age;

  const clayName = document.getElementById('clayToneName');
  if (clayName && state.clayName) clayName.textContent = state.clayName;
  document.querySelectorAll('.clay-btn').forEach((b) => {
    const active = (b.dataset.clayHex || '').toLowerCase() === (state.clayColor || '').toLowerCase();
    b.classList.toggle('ring-2', active);
    b.classList.toggle('ring-white', active);
    b.classList.toggle('ring-1', !active);
    b.classList.toggle('ring-slate-600', !active);
  });

  // Синхронизация всех динамических слайдеров (лицо, бюст, скелет)
  document.querySelectorAll('.morph-extra-slider').forEach((input) => {
    const key = input.dataset.morphKey;
    const min = parseFloat(input.min);
    const v = state[key] ?? 0;
    input.value = String(v);
    const lbl = document.getElementById(`val-morph-${key}`);
    if (lbl) lbl.textContent = v > 0 && min < 0 ? `+${v}` : `${v}`;
  });

  updateGenderDependentUI();
  updateFaceActiveBadge();
}

function switchModelPanelTab(panel) {
  const panels = {
    body: document.getElementById('modelPanelBody'),
    face: document.getElementById('modelPanelFace'),
    style: document.getElementById('modelPanelStyle')
  };
  Object.entries(panels).forEach(([k, el]) => {
    if (!el) return;
    el.classList.toggle('hidden', k !== panel);
  });
  document.querySelectorAll('.model-panel-tab').forEach((btn) => {
    const isActive = btn.dataset.panel === panel;
    btn.className = isActive
      ? 'model-panel-tab py-1.5 rounded-md bg-indigo-600 text-white font-semibold transition flex items-center justify-center gap-1'
      : 'model-panel-tab py-1.5 rounded-md text-slate-400 hover:text-white transition flex items-center justify-center gap-1';
  });
  if (panel === 'face') {
    transitionCamera('portrait');
  }
}

function randomizeFaceMorphs() {
  FACE_MORPH_GROUPS.forEach((group) => {
    group.sliders.forEach((s) => {
      // Веки и взгляд оставляем естественными (открытые глаза прямо)
      if (s.key.startsWith('blink_') || s.key.startsWith('look_')) {
        state[s.key] = 0;
      } else {
        state[s.key] = Math.round((Math.random() * 2 - 1) * 58);
      }
    });
  });
  syncSlidersFromState();
  updateMannequinMorphs();
  showToast('Сгенерированы случайные черты лица');
}

function resetFaceMorphs() {
  FACE_MORPH_GROUPS.forEach((group) => {
    group.sliders.forEach((s) => {
      state[s.key] = 0;
    });
  });
  syncSlidersFromState();
  updateMannequinMorphs();
  showToast('Параметры лица сброшены');
}

function renderSavedPresets() {
  const listContainer = document.getElementById('savedPresetsList');
  if (!listContainer) return;
  if (savedPresets.length === 0) {
    listContainer.innerHTML = `<div class="text-xs text-slate-500 italic text-center py-2">Нет сохраненных моделей</div>`;
    return;
  }

  listContainer.innerHTML = savedPresets.map(item => `
    <div class="flex items-center justify-between p-2 rounded-lg bg-studio-800 border border-studio-750 hover:border-studio-600 transition group text-xs">
      <div class="cursor-pointer flex-1" onclick="loadSavedPreset(${item.id})">
        <div class="font-medium text-slate-200 group-hover:text-indigo-400 transition">${item.name}</div>
        <div class="text-[10px] text-slate-500 font-mono">${item.config.height}cm | ${item.config.chest}-${item.config.waist}-${item.config.hips} | ${item.config.shoeSize}EU</div>
      </div>
      <button onclick="deleteSavedPreset(${item.id})" class="text-slate-500 hover:text-rose-400 p-1 transition" title="Удалить">
        <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
      </button>
    </div>
  `).join('');
}

function loadSavedPreset(id) {
  const item = savedPresets.find(p => p.id === id);
  if (item) {
    Object.assign(state, createDefaultMorphExtras(), item.config);
    syncSlidersFromState();
    selectHairColor(state.hairColor, state.hairName);
    selectEyeColor(state.eyeColor, state.eyeName);
    updateMannequinMorphs();
    if (item.config.pose) {
      applyPose(item.config.pose);
    }
    showToast(`Загружен пресет: ${item.name}`);
  }
}

function deleteSavedPreset(id) {
  setSavedPresets(savedPresets.filter(p => p.id !== id));
  renderSavedPresets();
  showToast('Пресет удален');
}

async function refreshLibraryCountBadge() {
  const badge = document.getElementById('modelsLibBadge');
  if (!badge) return;
  try {
    const res = await fetch('/api/library');
    if (!res.ok) return;
    const data = await res.json();
    badge.textContent = String((data.items || []).length);
  } catch {}
}

async function checkLocalServer() {
  const dot = document.getElementById('serverStatusDot');
  const txt = document.getElementById('serverStatusText');
  try {
    const res = await fetch('/api/status');
    if (!res.ok) throw new Error('offline');
    const data = await res.json();

    dot.className = 'w-2 h-2 rounded-full bg-emerald-400 animate-pulse';
    const activeKeys = [];
    if (data.hasHfToken) activeKeys.push('HF');
    if (data.hasFalKey) activeKeys.push('Fal');
    if (data.hasGeminiKey) activeKeys.push('Gemini');
    if (data.hasOpenaiKey) activeKeys.push('GPT');
    if (data.hasCloudflare) activeKeys.push('CF');
    txt.textContent = activeKeys.length ? `Сервер OK (${activeKeys.join(' / ')})` : 'Сервер OK (нет ключей)';

    const opt = document.getElementById('openaiReviveOption');
    if (opt && data.openaiUsage) {
      const modelLabel = data.openaiModel || 'GPT Image 2';
      opt.textContent = data.hasOpenaiKey
        ? `${modelLabel} (тест: ${data.openaiUsage.used}/${data.openaiUsage.limit})`
        : `${modelLabel} (нет ключа в .env)`;
    }

    if (data.hasBaseBodyGlb) {
      loadRealGlbModel(data.baseBodyUrl, 'base_body.glb');
    }
  } catch {
    dot.className = 'w-2 h-2 rounded-full bg-amber-400';
    txt.textContent = 'Превью (без сервера)';
  }
}

function initModelsUI() {
  renderDynamicAppearanceControls();

  document.querySelectorAll('.model-panel-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchModelPanelTab(btn.dataset.panel));
  });

  document.getElementById('randomizeFaceBtn')?.addEventListener('click', randomizeFaceMorphs);
  document.getElementById('resetFaceBtn')?.addEventListener('click', resetFaceMorphs);
  document.getElementById('aiBuildModelBtn')?.addEventListener('click', generateModelFromDescription);
  document.getElementById('aiModelDescInput')?.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      generateModelFromDescription();
    }
  });

  const sliders = ['height', 'chest', 'waist', 'hips', 'shoe', 'muscle', 'proportions'];
  sliders.forEach(key => {
    const inputKey = key === 'shoe' ? 'shoeSize' : key;
    const elem = document.getElementById(`slider-${key}`);
    if (!elem) return;
    elem.addEventListener('input', (e) => {
      state[inputKey] = parseFloat(e.target.value);
      updateMannequinMorphs();
    });
  });

  document.getElementById('slider-genderBlend')?.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    state.genderBlend = val;
    state.gender = val > 50 ? 'male' : 'female';
    const genderEl = document.getElementById('ai-gender');
    if (genderEl) genderEl.value = state.gender;
    updateGenderDependentUI();
    updateMannequinMorphs();
  });

  document.getElementById('slider-weightOffset')?.addEventListener('input', (e) => {
    const val = parseFloat(e.target.value);
    state.weightOffset = val;
    const lbl = document.getElementById('val-weightOffset');
    if (lbl) lbl.textContent = val > 0 ? `+${val}` : `${val}`;
    updateMannequinMorphs();
  });
  document.getElementById('slider-weightOffset')?.addEventListener('dblclick', (e) => {
    state.weightOffset = 0;
    e.target.value = '0';
    const lbl = document.getElementById('val-weightOffset');
    if (lbl) lbl.textContent = '0';
    updateMannequinMorphs();
  });

  document.getElementById('ai-gender')?.addEventListener('change', (e) => {
    state.gender = e.target.value;
    state.genderBlend = e.target.value === 'male' ? 100 : 0;
    const sg = document.getElementById('slider-genderBlend');
    if (sg) sg.value = String(state.genderBlend);
    updateGenderDependentUI();
    updateMannequinMorphs();
  });

  document.getElementById('slider-age')?.addEventListener('input', (e) => {
    const ageVal = Math.max(4, Math.min(70, parseInt(e.target.value, 10) || 26));
    state.age = ageVal;
    const ageEl = document.getElementById('ai-age');
    if (ageEl) ageEl.value = String(ageVal);
    updateGenderDependentUI();
    updateMannequinMorphs();
  });

  document.getElementById('ai-age')?.addEventListener('input', (e) => {
    const ageVal = parseInt(e.target.value, 10);
    if (Number.isFinite(ageVal)) {
      state.age = Math.max(4, Math.min(70, ageVal));
      const ageSlider = document.getElementById('slider-age');
      if (ageSlider) ageSlider.value = String(state.age);
      updateGenderDependentUI();
      updateMannequinMorphs();
    }
  });

  document.querySelectorAll('.preset-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const key = e.currentTarget.dataset.preset;
      if (PRESETS[key]) {
        Object.assign(state, PRESETS[key]);
        syncSlidersFromState();
        selectHairColor(state.hairColor, state.hairName);
        selectEyeColor(state.eyeColor, state.eyeName);
        updateMannequinMorphs();
        showToast('Применен пресет фигуры');
      }
    });
  });

  document.querySelectorAll('.cam-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      transitionCamera(e.currentTarget.dataset.cam);
    });
  });

  document.querySelectorAll('.pose-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.pose-btn').forEach(b => {
        b.className = "pose-btn text-xs py-2 px-2.5 rounded bg-studio-800 border border-studio-700 hover:border-slate-500 text-slate-300 font-medium transition text-center";
      });
      e.currentTarget.className = "pose-btn text-xs py-2 px-2.5 rounded bg-indigo-600 border border-indigo-500 text-white font-medium transition text-center";
      applyPose(e.currentTarget.dataset.pose);
    });
  });

  document.getElementById('toggleGridBtn')?.addEventListener('click', (e) => {
    state.showGrid = !state.showGrid;
    setGridVisible(state.showGrid);
    e.currentTarget.classList.toggle('bg-indigo-600/20', state.showGrid);
    e.currentTarget.classList.toggle('text-indigo-300', state.showGrid);
  });

  document.getElementById('toggleGuidesBtn')?.addEventListener('click', (e) => {
    state.showGuides = !state.showGuides;
    updateLaserGuides();
    e.currentTarget.classList.toggle('bg-indigo-600/20', state.showGuides);
    e.currentTarget.classList.toggle('text-indigo-300', state.showGuides);
  });

  document.getElementById('resetAllBtn')?.addEventListener('click', () => {
    Object.assign(state, createDefaultMorphExtras(), PRESETS.female_m, {
      age: 26,
      clayColor: '#d1d5db',
      clayName: 'Светло-серый'
    });
    syncSlidersFromState();
    selectHairColor(state.hairColor, state.hairName);
    selectEyeColor(state.eyeColor, state.eyeName);
    updateMannequinMorphs();
    applyPose('catalog');
    document.querySelectorAll('.pose-btn').forEach(b => {
      const isCat = b.dataset.pose === 'catalog';
      b.className = isCat
        ? "pose-btn text-xs py-2 px-2.5 rounded bg-indigo-600 border border-indigo-500 text-white font-medium transition text-center"
        : "pose-btn text-xs py-2 px-2.5 rounded bg-studio-800 border border-studio-700 hover:border-slate-500 text-slate-300 font-medium transition text-center";
    });
    transitionCamera('full');
    showToast('Параметры сброшены');
  });

  document.getElementById('savePresetBtn')?.addEventListener('click', () => {
    const autoName = `Модель #${savedPresets.length + 1} (${state.height}см, ${state.chest}-${state.waist}-${state.hips})`;
    const newPreset = {
      id: Date.now(),
      name: autoName,
      config: { ...state }
    };
    setSavedPresets([newPreset, ...savedPresets]);
    renderSavedPresets();
    showToast('Конфигурация сохранена');
  });

  document.getElementById('exportJsonBtn')?.addEventListener('click', () => {
    const dataStr = JSON.stringify(state, null, 2);
    const textArea = document.createElement('textarea');
    textArea.value = dataStr;
    textArea.style.position = 'fixed';
    textArea.style.left = '-9999px';
    document.body.appendChild(textArea);
    textArea.select();
    document.execCommand('copy');
    document.body.removeChild(textArea);
    showToast('JSON конфигурации скопирован в буфер');
  });

  document.getElementById('glbFileInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const blobUrl = URL.createObjectURL(file);
    loadRealGlbModel(blobUrl, file.name);
  });

  document.getElementById('enhancePromptBtn')?.addEventListener('click', enhanceStudioPromptWithAI);

  document.getElementById('reviveModelBtn')?.addEventListener('click', () => {
    reviveModelWithFal(() => refreshLibraryCountBadge());
  });

  document.getElementById('closeReviveModalBtn')?.addEventListener('click', () => {
    const modal = document.getElementById('reviveModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  });

  document.getElementById('openInTryonBtn')?.addEventListener('click', () => {
    if (lastRevivedModel?.filename) {
      window.location.href = `/studio.html?model=${encodeURIComponent(lastRevivedModel.filename)}`;
    } else {
      window.location.href = '/studio.html';
    }
  });
}

window.selectHairColor = selectHairColor;
window.onCustomHairColorChange = onCustomHairColorChange;
window.selectEyeColor = selectEyeColor;
window.onCustomEyeColorChange = onCustomEyeColorChange;
window.transitionCamera = transitionCamera;
window.loadSavedPreset = loadSavedPreset;
window.deleteSavedPreset = deleteSavedPreset;

function startModelsPage() {
  init3D();
  initModelsUI();
  renderSavedPresets();
  checkLocalServer();
  loadStudioLighting();
  refreshLibraryCountBadge();
  animate();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startModelsPage);
} else {
  startModelsPage();
}
