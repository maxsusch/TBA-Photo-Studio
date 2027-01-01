import { tryonState } from './state.js';
import { initGalleryUI, loadTryonLibrary, selectTryonModel } from './gallery.js';
import { initTryonUI } from './tryon.js';

export function switchStudioTab(tab) {
  tryonState.activeTab = tab;
  const tryonView = document.getElementById('tryonTabView');
  const galleryView = document.getElementById('galleryTabView');
  const btnTryon = document.getElementById('tabBtnTryon');
  const btnGallery = document.getElementById('tabBtnGallery');

  const activeClass = 'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition bg-indigo-600 text-white shadow shadow-indigo-500/30 flex items-center gap-1.5';
  const inactiveClass = 'px-3.5 py-1.5 rounded-lg text-xs font-semibold transition text-slate-400 hover:text-white hover:bg-studio-800 flex items-center gap-1.5';

  if (tab === 'gallery') {
    tryonView.classList.add('hidden');
    tryonView.classList.remove('flex');
    galleryView.classList.remove('hidden');
    galleryView.classList.add('flex');
    btnGallery.className = activeClass;
    btnTryon.className = inactiveClass;
  } else {
    galleryView.classList.add('hidden');
    galleryView.classList.remove('flex');
    tryonView.classList.remove('hidden');
    tryonView.classList.add('flex');
    btnTryon.className = activeClass;
    btnGallery.className = inactiveClass;
  }
  loadTryonLibrary();
}

async function checkStudioServer() {
  const dot = document.getElementById('serverStatusDot');
  const txt = document.getElementById('serverStatusText');
  if (!dot || !txt) return;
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

    const opt = document.getElementById('openaiTryonOption');
    if (opt && data.openaiUsage) {
      const modelLabel = data.openaiModel || 'GPT Image 2';
      opt.textContent = data.hasOpenaiKey
        ? `${modelLabel} (тест: ${data.openaiUsage.used}/${data.openaiUsage.limit})`
        : `${modelLabel} (нет ключа в .env)`;
    }
  } catch {
    dot.className = 'w-2 h-2 rounded-full bg-amber-400';
    txt.textContent = 'Превью (без сервера)';
  }
}

async function startStudioPage() {
  document.getElementById('tabBtnTryon')?.addEventListener('click', () => switchStudioTab('tryon'));
  document.getElementById('tabBtnGallery')?.addEventListener('click', () => switchStudioTab('gallery'));

  initGalleryUI({ onSwitchTab: switchStudioTab });
  initTryonUI({ onSwitchTab: switchStudioTab });
  checkStudioServer();
  fetch('/api/lighting')
    .then((r) => r.json())
    .then((d) => {
      const badge = document.getElementById('headerLightLockText');
      if (d.ok && d.active && badge) badge.textContent = `LIGHT LOCK ${d.active.kelvin}K`;
    })
    .catch(() => {});

  const params = new URLSearchParams(window.location.search);
  const requestedTab = params.get('tab');
  const requestedModel = params.get('model');

  await loadTryonLibrary();

  if (requestedModel) {
    const found = tryonState.libraryItems.find((i) => i.filename === requestedModel);
    if (found) {
      selectTryonModel(found.url, found.filename);
    }
  }

  if (requestedTab === 'gallery') {
    switchStudioTab('gallery');
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startStudioPage);
} else {
  startStudioPage();
}
