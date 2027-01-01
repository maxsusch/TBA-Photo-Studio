import {
  state,
  tryonState,
  lastRevivedModel,
  showToast,
  readImageFileAsDataUrl
} from './state.js';
import {
  loadTryonLibrary,
  renderTryonLibrary,
  selectTryonModel
} from './gallery.js';

const VALID_TRYON_CATEGORIES = ['upper_body', 'lower_body', 'dresses', 'footwear', 'accessories'];

export function setGarmentCategory(cat) {
  tryonState.category = VALID_TRYON_CATEGORIES.includes(cat) ? cat : 'upper_body';
  document.querySelectorAll('.cat-btn').forEach((b) => {
    const isActive = b.dataset.cat === tryonState.category;
    b.className = isActive
      ? 'cat-btn text-xs py-2 px-3 rounded-lg bg-indigo-600 border border-indigo-500 text-white font-medium text-left flex items-center justify-between transition'
      : 'cat-btn text-xs py-2 px-3 rounded-lg bg-studio-800 border border-studio-700 hover:border-slate-500 text-slate-300 font-medium text-left flex items-center justify-between transition';
  });

  const hint = document.getElementById('categoryProviderHint');
  if (hint) {
    const isNonClothing = tryonState.category === 'footwear' || tryonState.category === 'accessories';
    hint.classList.toggle('hidden', !isNonClothing);
  }
}

export async function analyzeGarmentWithAI() {
  if (!tryonState.garmentDataUrl) {
    showToast('Сначала загрузите фото одежды');
    return;
  }

  const btn = document.getElementById('analyzeGarmentBtn');
  const spinner = document.getElementById('analyzeGarmentSpinner');
  const btnText = document.getElementById('analyzeGarmentBtnText');
  const metaEl = document.getElementById('tryonGarmentVisionMeta');

  try {
    btn.disabled = true;
    spinner.classList.remove('hidden');
    btnText.textContent = 'Анализ...';
    metaEl.textContent = 'Определяем категорию, цвет и ткань по фото...';
    metaEl.className = 'text-[10px] text-cyan-400';

    const resp = await fetch('/api/analyze-garment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ garmentImage: tryonState.garmentDataUrl })
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'Ошибка анализа одежды');
    }

    setGarmentCategory(data.category);
    document.getElementById('tryonGarmentDesc').value = data.description;
    const details = [data.color, data.fabric].filter(Boolean).join(', ');
    metaEl.textContent = `Vision (${data.model})${details ? ' • ' + details : ''}`;
    metaEl.className = 'text-[10px] text-emerald-400';
    showToast('Категория и описание вещи заполнены!');
  } catch (err) {
    console.error('[Analyze Garment]', err);
    metaEl.textContent = `Не удалось проанализировать: ${err.message}`;
    metaEl.className = 'text-[10px] text-rose-400';
    showToast(`Ошибка Vision: ${err.message}`);
  } finally {
    btn.disabled = false;
    spinner.classList.add('hidden');
    btnText.textContent = '✨ Авто-описать';
  }
}

export async function enhanceStudioPromptWithAI() {
  const btn = document.getElementById('enhancePromptBtn');
  const spinner = document.getElementById('enhancePromptSpinner');
  const btnText = document.getElementById('enhancePromptBtnText');
  const notesInput = document.getElementById('ai-notes');

  try {
    btn.disabled = true;
    spinner.classList.remove('hidden');
    btnText.textContent = 'Думаю...';

    const resp = await fetch('/api/enhance-prompt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customNotes: notesInput.value.trim(),
        gender: document.getElementById('ai-gender').value,
        age: document.getElementById('ai-age').value,
        emotion: document.getElementById('ai-emotion').value,
        outfit: document.getElementById('ai-outfit').value,
        hairName: state.hairName,
        eyeName: state.eyeName
      })
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'Ошибка улучшения промпта');
    }

    notesInput.value = data.enhancedNotes;
    showToast(`Промпт улучшен (${data.model})`);
  } catch (err) {
    console.error('[Enhance Prompt]', err);
    showToast(`Ошибка AI: ${err.message}`);
  } finally {
    btn.disabled = false;
    spinner.classList.add('hidden');
    btnText.textContent = '✨ Улучшить (AI)';
  }
}

export function setGarmentImage(dataUrl, name) {
  tryonState.garmentDataUrl = dataUrl;
  tryonState.garmentName = name;

  const preview = document.getElementById('tryonGarmentPreview');
  const empty = document.getElementById('tryonGarmentEmpty');
  const label = document.getElementById('tryonGarmentName');
  const clearBtn = document.getElementById('clearGarmentBtn');
  const metaEl = document.getElementById('tryonGarmentVisionMeta');

  if (dataUrl) {
    preview.src = dataUrl;
    preview.classList.remove('hidden');
    empty.classList.add('hidden');
    label.textContent = name || 'garment.jpg';
    clearBtn.classList.remove('hidden');
    if (document.getElementById('autoAnalyzeGarmentToggle')?.checked) {
      analyzeGarmentWithAI();
    }
  } else {
    preview.src = '';
    preview.classList.add('hidden');
    empty.classList.remove('hidden');
    label.textContent = 'Не загружена';
    clearBtn.classList.add('hidden');
    document.getElementById('garmentFileInput').value = '';
    if (metaEl) {
      metaEl.textContent = 'Помогает IDM-VTON и Gemini точнее передать ткань и крой.';
      metaEl.className = 'text-[10px] text-slate-500';
    }
  }
}

export async function runVirtualTryOn() {
  const errorBox = document.getElementById('tryonErrorBox');
  const errorText = document.getElementById('tryonErrorText');
  errorBox.classList.add('hidden');

  if (!tryonState.selectedModelUrl) {
    showToast('Сначала выберите модель из библиотеки слева');
    return;
  }
  if (!tryonState.garmentDataUrl) {
    showToast('Сначала загрузите фото одежды справа');
    return;
  }

  const btn = document.getElementById('runTryonBtn');
  const spinner = document.getElementById('tryonSpinner');
  const btnText = document.getElementById('tryonBtnText');
  const loading = document.getElementById('tryonResultLoading');
  const empty = document.getElementById('tryonResultEmpty');
  const preview = document.getElementById('tryonResultPreview');
  const meta = document.getElementById('tryonResultMeta');
  const dlBtn = document.getElementById('tryonDownloadBtn');
  const statusPill = document.getElementById('tryonStatusPill');

  const provider = document.getElementById('tryonProvider').value;
  const isNonClothing = tryonState.category === 'footwear' || tryonState.category === 'accessories';
  const effectiveProvider = (isNonClothing && provider !== 'openai') ? 'gemini' : provider;
  const labelMap = {
    auto: 'Авто (failover)',
    hf: 'HF IDM-VTON',
    fal: 'Fal FASHN',
    gemini: 'Gemini',
    openai: 'GPT Image 2'
  };
  const providerLabel = labelMap[effectiveProvider] || effectiveProvider;

  try {
    btn.disabled = true;
    spinner.classList.remove('hidden');
    btnText.textContent = `Примерка в ${providerLabel}...`;
    loading.classList.remove('hidden');
    loading.classList.add('flex');
    empty.classList.add('hidden');
    preview.classList.add('hidden');
    dlBtn.classList.add('hidden');
    statusPill.textContent = `Генерация (${providerLabel})...`;
    statusPill.classList.remove('hidden');
    meta.textContent = providerLabel;

    const resp = await fetch('/api/tryon', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider,
        modelImage: tryonState.selectedModelUrl,
        garmentImage: tryonState.garmentDataUrl,
        category: tryonState.category,
        garmentDescription: document.getElementById('tryonGarmentDesc').value.trim()
      })
    });

    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'Ошибка сервера при выполнении примерки');
    }

    preview.src = data.localUrl;
    preview.classList.remove('hidden');
    dlBtn.href = data.localUrl;
    dlBtn.download = data.filename;
    dlBtn.classList.remove('hidden');
    meta.textContent = data.filename;
    const failedAttempts = (data.fallbackTrace || []).filter((t) => !t.skipped);
    if (failedAttempts.length > 0) {
      const skippedNames = failedAttempts.map((t) => t.provider.toUpperCase()).join(', ');
      statusPill.textContent = `Готово: ${data.model} (failover после ${skippedNames})`;
      showToast(`Примерка готова через ${data.usedProvider.toUpperCase()} (резерв)`);
    } else {
      statusPill.textContent = `Готово (${data.model}) — library/`;
      showToast('Примерка готова и сохранена в library/');
    }
    if (data.openaiUsage) {
      const opt = document.getElementById('openaiTryonOption');
      if (opt) opt.textContent = `GPT Image 2 (тест: ${data.openaiUsage.used}/${data.openaiUsage.limit})`;
    }
    loadTryonLibrary();
  } catch (err) {
    console.error('[Try-On]', err);
    empty.classList.remove('hidden');
    meta.textContent = 'Ошибка';
    statusPill.classList.add('hidden');
    errorText.textContent = `Ошибка примерки: ${err.message}`;
    errorBox.classList.remove('hidden');
    showToast(`Ошибка: ${err.message}`);
  } finally {
    btn.disabled = false;
    spinner.classList.add('hidden');
    btnText.textContent = 'Примерить вещь (VTON)';
    loading.classList.add('hidden');
    loading.classList.remove('flex');
  }
}

export function initTryonUI({ onSwitchTab } = {}) {
  const switchTab = typeof onSwitchTab === 'function' ? onSwitchTab : () => {};

  document.getElementById('openInTryonBtn')?.addEventListener('click', () => {
    const modal = document.getElementById('reviveModal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    switchTab('tryon');
    if (lastRevivedModel) {
      selectTryonModel(lastRevivedModel.url, lastRevivedModel.filename);
    }
  });

  document.querySelectorAll('.lib-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      tryonState.libraryFilter = btn.dataset.filter;
      document.querySelectorAll('.lib-filter-btn').forEach((b) => {
        b.className = 'lib-filter-btn py-1 rounded-md text-slate-400 hover:text-white transition';
      });
      btn.className = 'lib-filter-btn py-1 rounded-md bg-indigo-600 text-white font-medium transition';
      renderTryonLibrary();
    });
  });

  document.getElementById('customModelUpload')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    readImageFileAsDataUrl(file, (dataUrl, name) => selectTryonModel(dataUrl, name));
  });

  document.getElementById('garmentFileInput')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    readImageFileAsDataUrl(file, (dataUrl, name) => setGarmentImage(dataUrl, name));
  });

  document.getElementById('clearGarmentBtn')?.addEventListener('click', () => setGarmentImage(null, null));

  const dropzone = document.getElementById('garmentDropzone');
  if (dropzone) {
    ['dragenter', 'dragover'].forEach((ev) => {
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.add('border-indigo-400', 'bg-indigo-500/10');
      });
    });
    ['dragleave', 'drop'].forEach((ev) => {
      dropzone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropzone.classList.remove('border-indigo-400', 'bg-indigo-500/10');
      });
    });
    dropzone.addEventListener('drop', (e) => {
      const file = e.dataTransfer?.files?.[0];
      readImageFileAsDataUrl(file, (dataUrl, name) => setGarmentImage(dataUrl, name));
    });
  }

  document.querySelectorAll('.cat-btn').forEach((btn) => {
    btn.addEventListener('click', () => setGarmentCategory(btn.dataset.cat));
  });

  document.getElementById('analyzeGarmentBtn')?.addEventListener('click', analyzeGarmentWithAI);
  document.getElementById('enhancePromptBtn')?.addEventListener('click', enhanceStudioPromptWithAI);
  document.getElementById('runTryonBtn')?.addEventListener('click', runVirtualTryOn);
}
