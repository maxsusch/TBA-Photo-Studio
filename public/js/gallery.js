import {
  tryonState,
  showToast,
  escapeHtml,
  formatFileSize,
  formatDateShort,
  stripFileExtension,
  getFileExtension
} from './state.js';

let onSwitchTabCallback = () => {};

export function getFilteredGalleryItems() {
  const q = (tryonState.gallerySearch || '').trim().toLowerCase();
  return tryonState.libraryItems.filter((item) => {
    const itemType = item.type || (item.filename.startsWith('tryon_') ? 'tryon' : 'model');
    if (tryonState.galleryFilter !== 'all' && itemType !== tryonState.galleryFilter) return false;
    if (q && !item.filename.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function selectTryonModel(url, name) {
  tryonState.selectedModelUrl = url;
  tryonState.selectedModelName = name;

  const preview = document.getElementById('tryonModelPreview');
  const empty = document.getElementById('tryonModelEmpty');
  const label = document.getElementById('tryonModelName');
  if (url) {
    preview.src = url;
    preview.classList.remove('hidden');
    empty.classList.add('hidden');
    label.textContent = name || 'model';
  } else {
    preview.src = '';
    preview.classList.add('hidden');
    empty.classList.remove('hidden');
    label.textContent = 'Не выбрана';
  }
  renderTryonLibrary();
}

export function renderTryonLibrary() {
  const grid = document.getElementById('tryonLibraryGrid');
  const badge = document.getElementById('libraryCountBadge');
  const galleryBadge = document.getElementById('galleryCountBadge');
  const totalStr = String(tryonState.libraryItems.length);
  if (badge) badge.textContent = totalStr;
  if (galleryBadge) galleryBadge.textContent = totalStr;
  if (!grid) return;

  const filtered = tryonState.libraryItems.filter((item) => {
    if (tryonState.libraryFilter === 'all') return true;
    return (item.type || (item.filename.startsWith('tryon_') ? 'tryon' : 'model')) === tryonState.libraryFilter;
  });

  if (filtered.length === 0) {
    const emptyText = tryonState.libraryFilter === 'tryon'
      ? 'Пока нет сохранённых примерок'
      : 'Нет сохранённых моделей. Создайте модель в «3D-Студия» или загрузите фото ниже.';
    grid.innerHTML = `<div class="col-span-2 text-xs text-slate-500 italic text-center py-8 px-2">${emptyText}</div>`;
    return;
  }

  grid.innerHTML = filtered.map((item) => {
    const isSelected = tryonState.selectedModelUrl === item.url;
    const isTryon = (item.type || (item.filename.startsWith('tryon_') ? 'tryon' : 'model')) === 'tryon';
    const shortName = stripFileExtension(item.filename);
    const escName = escapeHtml(item.filename);
    const escShort = escapeHtml(shortName);
    const escUrl = escapeHtml(item.url);
    return `
      <div data-url="${escUrl}" data-name="${escName}" role="button" tabindex="0"
        class="lib-model-card group relative rounded-xl overflow-hidden bg-studio-900 border-2 ${isSelected ? 'border-cyan-400 ring-2 ring-cyan-500/30' : 'border-studio-700/70 hover:border-indigo-500/70'} transition aspect-[3/4] text-left cursor-pointer">
        <img src="${escUrl}" alt="${escShort}" loading="lazy" class="w-full h-full object-cover" />
        <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-1.5">
          <div class="text-[9px] font-mono text-slate-200 truncate">${escShort}</div>
        </div>
        <span class="absolute top-1.5 left-1.5 text-[9px] px-1.5 py-0.5 rounded ${isTryon ? 'bg-cyan-600/85 text-white' : 'bg-indigo-600/85 text-white'} font-semibold">
          ${isTryon ? 'TRY-ON' : 'МОДЕЛЬ'}
        </span>
        <div class="absolute top-1.5 right-1.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition">
          <button type="button" data-action="view" data-filename="${escName}" title="Открыть крупно" class="p-1 rounded bg-black/75 hover:bg-indigo-600 text-white transition">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"></path></svg>
          </button>
          <button type="button" data-action="rename" data-filename="${escName}" title="Переименовать" class="p-1 rounded bg-black/75 hover:bg-cyan-600 text-white transition">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"></path></svg>
          </button>
          <button type="button" data-action="delete" data-filename="${escName}" title="Удалить" class="p-1 rounded bg-black/75 hover:bg-rose-600 text-white transition">
            <svg class="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
          </button>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('.lib-model-card').forEach((card) => {
    card.addEventListener('click', () => {
      selectTryonModel(card.dataset.url, card.dataset.name);
    });
    card.querySelectorAll('button[data-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const fn = btn.dataset.filename;
        if (btn.dataset.action === 'view') openGalleryLightbox(fn);
        else if (btn.dataset.action === 'rename') openRenameModal(fn);
        else if (btn.dataset.action === 'delete') openDeleteModal(fn);
      });
    });
  });
}

export function renderGalleryGrid() {
  const grid = document.getElementById('galleryMainGrid');
  const summary = document.getElementById('gallerySummaryText');
  if (!grid) return;

  const filtered = getFilteredGalleryItems();
  const total = tryonState.libraryItems.length;
  if (summary) {
    summary.textContent = filtered.length === total
      ? `Файлов в library/: ${total}`
      : `Показано: ${filtered.length} из ${total}`;
  }

  if (filtered.length === 0) {
    const msg = total === 0
      ? 'В папке library/ пока нет сохранённых моделей или примерок. Оживите 3D-модель в «3D-Студии».'
      : 'По текущему фильтру ничего не найдено.';
    grid.innerHTML = `<div class="col-span-full text-xs text-slate-500 italic text-center py-12">${msg}</div>`;
    return;
  }

  grid.innerHTML = filtered.map((item) => {
    const isTryon = (item.type || (item.filename.startsWith('tryon_') ? 'tryon' : 'model')) === 'tryon';
    const shortName = stripFileExtension(item.filename);
    const escName = escapeHtml(item.filename);
    const escShort = escapeHtml(shortName);
    const escUrl = escapeHtml(item.url);
    const meta = `${formatFileSize(item.size)} · ${formatDateShort(item.createdAt)}`;
    return `
      <div class="gallery-card group rounded-2xl overflow-hidden bg-studio-850 border border-studio-700/70 hover:border-cyan-500/60 shadow-lg transition flex flex-col">
        <div data-action="view" data-filename="${escName}" class="relative aspect-[3/4] bg-studio-900 overflow-hidden cursor-pointer">
          <img src="${escUrl}" alt="${escShort}" loading="lazy" class="w-full h-full object-cover group-hover:scale-[1.02] transition duration-300" />
          <span class="absolute top-2 left-2 text-[9px] px-1.5 py-0.5 rounded ${isTryon ? 'bg-cyan-600/90 text-white' : 'bg-indigo-600/90 text-white'} font-semibold">
            ${isTryon ? 'TRY-ON' : 'МОДЕЛЬ'}
          </span>
          <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-2 opacity-0 group-hover:opacity-100 transition flex items-center justify-end gap-1.5">
            <button type="button" data-action="view" data-filename="${escName}" title="Просмотр" class="p-1.5 rounded-lg bg-black/70 hover:bg-indigo-600 text-white transition">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"></path></svg>
            </button>
            <a href="${escUrl}" download="${escName}" title="Скачать" class="p-1.5 rounded-lg bg-black/70 hover:bg-emerald-600 text-white transition" onclick="event.stopPropagation()">
              <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"></path></svg>
            </a>
          </div>
        </div>
        <div class="p-2.5 flex flex-col gap-2">
          <div class="min-w-0">
            <div class="text-[11px] font-mono text-slate-100 truncate" title="${escName}">${escShort}</div>
            <div class="text-[10px] text-slate-500 mt-0.5 truncate">${escapeHtml(meta)}</div>
          </div>
          <div class="grid grid-cols-3 gap-1 text-[10px]">
            <button type="button" data-action="tryon" data-filename="${escName}" class="py-1 px-1.5 rounded-md bg-cyan-600/20 hover:bg-cyan-600/35 border border-cyan-500/30 text-cyan-200 font-medium transition truncate" title="В примерочную">Пример.</button>
            <button type="button" data-action="rename" data-filename="${escName}" class="py-1 px-1.5 rounded-md bg-studio-800 hover:bg-studio-700 border border-studio-600 text-slate-200 font-medium transition truncate" title="Переименовать">Имя</button>
            <button type="button" data-action="delete" data-filename="${escName}" class="py-1 px-1.5 rounded-md bg-rose-600/15 hover:bg-rose-600/35 border border-rose-500/30 text-rose-300 font-medium transition truncate" title="Удалить">Удалить</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('[data-action]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const fn = el.dataset.filename;
      const act = el.dataset.action;
      if (act === 'view') openGalleryLightbox(fn);
      else if (act === 'rename') openRenameModal(fn);
      else if (act === 'delete') openDeleteModal(fn);
      else if (act === 'tryon') {
        const item = tryonState.libraryItems.find((i) => i.filename === fn);
        if (item) {
          onSwitchTabCallback('tryon');
          selectTryonModel(item.url, item.filename);
        }
      }
    });
  });
}

export function openGalleryLightbox(filename) {
  const item = tryonState.libraryItems.find((i) => i.filename === filename);
  if (!item) return;
  tryonState.lightboxFilename = filename;

  const modal = document.getElementById('galleryLightboxModal');
  const img = document.getElementById('lightboxImage');
  const fnEl = document.getElementById('lightboxFilename');
  const metaEl = document.getElementById('lightboxMeta');
  const badgeEl = document.getElementById('lightboxTypeBadge');
  const dlEl = document.getElementById('lightboxDownloadLink');
  const counterEl = document.getElementById('lightboxCounter');
  const prevBtn = document.getElementById('lightboxPrevBtn');
  const nextBtn = document.getElementById('lightboxNextBtn');

  const isTryon = (item.type || (item.filename.startsWith('tryon_') ? 'tryon' : 'model')) === 'tryon';
  img.src = item.url;
  fnEl.textContent = item.filename;
  metaEl.textContent = `${formatFileSize(item.size)} · ${formatDateShort(item.createdAt)}`;
  badgeEl.textContent = isTryon ? 'TRY-ON' : 'МОДЕЛЬ';
  badgeEl.className = `text-[10px] px-2 py-0.5 rounded font-semibold shrink-0 ${isTryon ? 'bg-cyan-600/85 text-white' : 'bg-indigo-600/85 text-white'}`;
  dlEl.href = item.url;
  dlEl.download = item.filename;

  const list = getFilteredGalleryItems();
  const idx = list.findIndex((i) => i.filename === filename);
  const total = list.length;
  if (idx >= 0 && total > 0) {
    counterEl.textContent = `${idx + 1} / ${total}`;
    prevBtn.disabled = total <= 1;
    nextBtn.disabled = total <= 1;
  } else {
    counterEl.textContent = '1 / 1';
    prevBtn.disabled = true;
    nextBtn.disabled = true;
  }

  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

export function closeGalleryLightbox() {
  const modal = document.getElementById('galleryLightboxModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  tryonState.lightboxFilename = null;
}

export function navigateGalleryLightbox(delta) {
  if (!tryonState.lightboxFilename) return;
  const list = getFilteredGalleryItems();
  if (list.length <= 1) return;
  const idx = list.findIndex((i) => i.filename === tryonState.lightboxFilename);
  const nextIdx = ((idx >= 0 ? idx : 0) + delta + list.length) % list.length;
  openGalleryLightbox(list[nextIdx].filename);
}

export function openRenameModal(filename) {
  const item = tryonState.libraryItems.find((i) => i.filename === filename);
  if (!item) return;
  tryonState.renameTargetFilename = filename;

  const modal = document.getElementById('galleryRenameModal');
  const input = document.getElementById('galleryRenameInput');
  const extBadge = document.getElementById('galleryRenameExtBadge');
  const errEl = document.getElementById('galleryRenameError');

  input.value = stripFileExtension(filename);
  extBadge.textContent = getFileExtension(filename);
  errEl.classList.add('hidden');
  errEl.textContent = '';

  modal.classList.remove('hidden');
  modal.classList.add('flex');
  setTimeout(() => {
    input.focus();
    input.select();
  }, 20);
}

export function closeRenameModal() {
  const modal = document.getElementById('galleryRenameModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  tryonState.renameTargetFilename = null;
}

async function submitRenameModal(e) {
  e.preventDefault();
  const oldFilename = tryonState.renameTargetFilename;
  if (!oldFilename) return;

  const input = document.getElementById('galleryRenameInput');
  const errEl = document.getElementById('galleryRenameError');
  const submitBtn = document.getElementById('submitRenameBtn');
  const newName = input.value.trim();

  if (!newName) {
    errEl.textContent = 'Введите новое имя файла';
    errEl.classList.remove('hidden');
    return;
  }

  try {
    submitBtn.disabled = true;
    errEl.classList.add('hidden');
    const resp = await fetch(`/api/library/${encodeURIComponent(oldFilename)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newName })
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'Не удалось переименовать файл');
    }

    tryonState.libraryItems = tryonState.libraryItems.map((item) =>
      item.filename === oldFilename ? {
        filename: data.filename,
        url: data.url,
        type: data.type,
        size: data.size,
        mtimeMs: data.mtimeMs,
        createdAt: data.createdAt
      } : item
    );

    if (tryonState.selectedModelName === oldFilename) {
      selectTryonModel(data.url, data.filename);
    } else {
      renderTryonLibrary();
    }
    renderGalleryGrid();

    if (tryonState.lightboxFilename === oldFilename) {
      openGalleryLightbox(data.filename);
    }

    closeRenameModal();
    showToast(`Переименовано: ${data.filename}`);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    submitBtn.disabled = false;
  }
}

export function openDeleteModal(filename) {
  const item = tryonState.libraryItems.find((i) => i.filename === filename);
  if (!item) return;
  tryonState.deleteTargetFilename = filename;

  document.getElementById('deletePreviewThumb').src = item.url;
  document.getElementById('deleteFilenameText').textContent = item.filename;
  const modal = document.getElementById('galleryDeleteModal');
  modal.classList.remove('hidden');
  modal.classList.add('flex');
}

export function closeDeleteModal() {
  const modal = document.getElementById('galleryDeleteModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  tryonState.deleteTargetFilename = null;
}

async function confirmDeleteFile() {
  const filename = tryonState.deleteTargetFilename;
  if (!filename) return;
  const btn = document.getElementById('confirmDeleteBtn');
  try {
    btn.disabled = true;
    const resp = await fetch(`/api/library/${encodeURIComponent(filename)}`, {
      method: 'DELETE'
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || 'Не удалось удалить файл');
    }

    tryonState.libraryItems = tryonState.libraryItems.filter((i) => i.filename !== filename);
    if (tryonState.lightboxFilename === filename) {
      closeGalleryLightbox();
    }
    if (tryonState.selectedModelName === filename) {
      const next = tryonState.libraryItems.find((i) => i.type !== 'tryon') || tryonState.libraryItems[0];
      if (next) selectTryonModel(next.url, next.filename);
      else selectTryonModel(null, null);
    } else {
      renderTryonLibrary();
    }
    renderGalleryGrid();
    closeDeleteModal();
    showToast(`Удалено: ${filename}`);
  } catch (err) {
    showToast(`Ошибка удаления: ${err.message}`);
  } finally {
    btn.disabled = false;
  }
}

export async function loadTryonLibrary() {
  try {
    const res = await fetch('/api/library');
    if (!res.ok) throw new Error('offline');
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Ошибка загрузки');
    tryonState.libraryItems = data.items || [];

    if (!tryonState.selectedModelUrl && tryonState.libraryItems.length > 0) {
      const firstModel = tryonState.libraryItems.find((i) => i.type !== 'tryon') || tryonState.libraryItems[0];
      selectTryonModel(firstModel.url, firstModel.filename);
    } else {
      renderTryonLibrary();
    }
    renderGalleryGrid();
  } catch {
    const grid = document.getElementById('tryonLibraryGrid');
    if (grid) {
      grid.innerHTML = `<div class="col-span-2 text-xs text-amber-400 text-center py-8 px-2">Запустите локальный сервер (node server.js), чтобы загрузить модели из library/</div>`;
    }
    const gGrid = document.getElementById('galleryMainGrid');
    if (gGrid) {
      gGrid.innerHTML = `<div class="col-span-full text-xs text-amber-400 text-center py-12">Запустите локальный сервер (node server.js), чтобы загрузить library/</div>`;
    }
  }
}

export function initGalleryUI({ onSwitchTab } = {}) {
  if (typeof onSwitchTab === 'function') onSwitchTabCallback = onSwitchTab;

  document.getElementById('refreshLibraryBtn')?.addEventListener('click', loadTryonLibrary);
  document.getElementById('refreshGalleryBtn')?.addEventListener('click', loadTryonLibrary);

  document.querySelectorAll('.gallery-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      tryonState.galleryFilter = btn.dataset.filter;
      document.querySelectorAll('.gallery-filter-btn').forEach((b) => {
        b.className = 'gallery-filter-btn px-2.5 py-1 rounded-md text-slate-400 hover:text-white transition';
      });
      btn.className = 'gallery-filter-btn px-2.5 py-1 rounded-md bg-indigo-600 text-white font-medium transition';
      renderGalleryGrid();
    });
  });

  document.getElementById('gallerySearchInput')?.addEventListener('input', (e) => {
    tryonState.gallerySearch = e.target.value;
    renderGalleryGrid();
  });

  // Lightbox controls
  document.getElementById('closeLightboxBtn')?.addEventListener('click', closeGalleryLightbox);
  document.getElementById('lightboxPrevBtn')?.addEventListener('click', () => navigateGalleryLightbox(-1));
  document.getElementById('lightboxNextBtn')?.addEventListener('click', () => navigateGalleryLightbox(1));
  document.getElementById('lightboxUseInTryonBtn')?.addEventListener('click', () => {
    const fn = tryonState.lightboxFilename;
    const item = tryonState.libraryItems.find((i) => i.filename === fn);
    closeGalleryLightbox();
    if (item) {
      onSwitchTabCallback('tryon');
      selectTryonModel(item.url, item.filename);
    }
  });
  document.getElementById('lightboxRenameBtn')?.addEventListener('click', () => {
    if (tryonState.lightboxFilename) openRenameModal(tryonState.lightboxFilename);
  });
  document.getElementById('lightboxDeleteBtn')?.addEventListener('click', () => {
    if (tryonState.lightboxFilename) openDeleteModal(tryonState.lightboxFilename);
  });
  document.getElementById('galleryLightboxModal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeGalleryLightbox();
  });

  // Rename modal controls
  document.getElementById('closeRenameModalBtn')?.addEventListener('click', closeRenameModal);
  document.getElementById('cancelRenameBtn')?.addEventListener('click', closeRenameModal);
  document.getElementById('galleryRenameForm')?.addEventListener('submit', submitRenameModal);
  document.getElementById('galleryRenameModal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeRenameModal();
  });

  // Delete confirm modal controls
  document.getElementById('closeDeleteModalBtn')?.addEventListener('click', closeDeleteModal);
  document.getElementById('cancelDeleteBtn')?.addEventListener('click', closeDeleteModal);
  document.getElementById('confirmDeleteBtn')?.addEventListener('click', confirmDeleteFile);
  document.getElementById('galleryDeleteModal')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) closeDeleteModal();
  });

  // Keyboard navigation for Gallery modals
  document.addEventListener('keydown', (e) => {
    const renameOpen = !document.getElementById('galleryRenameModal')?.classList.contains('hidden');
    const deleteOpen = !document.getElementById('galleryDeleteModal')?.classList.contains('hidden');
    const lightboxOpen = !document.getElementById('galleryLightboxModal')?.classList.contains('hidden');

    if (e.key === 'Escape') {
      if (renameOpen) closeRenameModal();
      else if (deleteOpen) closeDeleteModal();
      else if (lightboxOpen) closeGalleryLightbox();
    } else if (lightboxOpen && !renameOpen && !deleteOpen) {
      if (e.key === 'ArrowLeft') navigateGalleryLightbox(-1);
      else if (e.key === 'ArrowRight') navigateGalleryLightbox(1);
    }
  });
}
