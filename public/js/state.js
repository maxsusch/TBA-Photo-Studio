// Декларативный реестр расширенных морфов лица и взгляда (реальные morphTargetDictionary из base_body.glb)
export const FACE_MORPH_GROUPS = [
  {
    id: 'eyes',
    title: 'Глаза и взгляд',
    open: true,
    sliders: [
      { key: 'face_eye_size', label: 'Размер глаз', min: -100, max: 100, left: 'Меньше', right: 'Больше', neg: 'face_eye_size_decr', pos: 'face_eye_size_incr' },
      { key: 'face_eye_spacing', label: 'Расстояние между глазами', min: -100, max: 100, left: 'Ближе', right: 'Шире', neg: 'face_eye_spacing_decr', pos: 'face_eye_spacing_incr' },
      { key: 'face_eye_tilt', label: 'Разрез / наклон глаз', min: -100, max: 100, left: 'Вниз', right: 'Вверх', neg: 'face_eye_tilt_decr', pos: 'face_eye_tilt_incr' },
      { key: 'blink_left', label: 'Веко (левый глаз)', min: 0, max: 100, left: 'Открыт', right: 'Закрыт', pos: 'blink_left' },
      { key: 'blink_right', label: 'Веко (правый глаз)', min: 0, max: 100, left: 'Открыт', right: 'Закрыт', pos: 'blink_right' },
      { key: 'look_x', label: 'Взгляд по горизонтали', min: -100, max: 100, left: 'Влево', right: 'Вправо', neg: 'look_left', pos: 'look_right' },
      { key: 'look_y', label: 'Взгляд по вертикали', min: -100, max: 100, left: 'Вниз', right: 'Вверх', neg: 'look_down', pos: 'look_up' }
    ]
  },
  {
    id: 'nose',
    title: 'Нос',
    open: true,
    sliders: [
      { key: 'face_nose_width', label: 'Ширина носа', min: -100, max: 100, left: 'Узкий', right: 'Широкий', neg: 'face_nose_width_decr', pos: 'face_nose_width_incr' },
      { key: 'face_nose_length', label: 'Длина носа', min: -100, max: 100, left: 'Короткий', right: 'Длинный', neg: 'face_nose_length_decr', pos: 'face_nose_length_incr' },
      { key: 'face_nose_height', label: 'Высота / спинка носа', min: -100, max: 100, left: 'Ниже', right: 'Выше', neg: 'face_nose_height_decr', pos: 'face_nose_height_incr' }
    ]
  },
  {
    id: 'oval',
    title: 'Овал, скулы и лоб',
    open: false,
    sliders: [
      { key: 'face_forehead', label: 'Высота лба', min: -100, max: 100, left: 'Ниже', right: 'Выше', neg: 'face_forehead_decr', pos: 'face_forehead_incr' },
      { key: 'face_cheekbones', label: 'Скулы', min: -100, max: 100, left: 'Мягче', right: 'Выраженнее', neg: 'face_cheekbones_decr', pos: 'face_cheekbones_incr' },
      { key: 'face_jaw_width', label: 'Ширина челюсти', min: -100, max: 100, left: 'Узкая', right: 'Широкая', neg: 'face_jaw_width_decr', pos: 'face_jaw_width_incr' },
      { key: 'face_chin', label: 'Подбородок', min: -100, max: 100, left: 'Меньше', right: 'Массивнее', neg: 'face_chin_decr', pos: 'face_chin_incr' },
      { key: 'face_ear_size', label: 'Размер ушей', min: -100, max: 100, left: 'Меньше', right: 'Больше', neg: 'face_ear_size_decr', pos: 'face_ear_size_incr' }
    ]
  },
  {
    id: 'mouth',
    title: 'Губы и рот',
    open: false,
    sliders: [
      { key: 'face_lips', label: 'Полнота губ', min: -100, max: 100, left: 'Тоньше', right: 'Полнее', neg: 'face_lips_decr', pos: 'face_lips_incr' },
      { key: 'face_mouth_width', label: 'Ширина рта', min: -100, max: 100, left: 'Узкий', right: 'Широкий', neg: 'face_mouth_width_decr', pos: 'face_mouth_width_incr' }
    ]
  }
];

// Детальные морфы бюста (для женского базового тела)
export const BREAST_DETAIL_SLIDERS = [
  { key: 'breast_firm', label: 'Упругость / форма', min: -100, max: 100, left: 'Мягче', right: 'Выше', neg: 'breast_firm_min', pos: 'breast_firm_max' },
  { key: 'bdet_breast_height', label: 'Высота посадки', min: -100, max: 100, left: 'Ниже', right: 'Выше', neg: 'bdet_breast_height_decr', pos: 'bdet_breast_height_incr' },
  { key: 'bdet_breast_dist', label: 'Расстояние', min: -100, max: 100, left: 'Ближе', right: 'Шире', neg: 'bdet_breast_dist_decr', pos: 'bdet_breast_dist_incr' },
  { key: 'bdet_breast_point', label: 'Направление', min: -100, max: 100, left: 'Внутрь', right: 'Наружу', neg: 'bdet_breast_point_decr', pos: 'bdet_breast_point_incr' }
];

// Дополнительные пропорции скелета (применяются к костям GLB)
export const SKELETON_PROPORTION_SLIDERS = [
  { key: 'shoulderWidth', label: 'Ширина плеч', min: -100, max: 100, left: 'Узкие', right: 'Широкие' },
  { key: 'neckLength', label: 'Длина шеи', min: -100, max: 100, left: 'Короче', right: 'Длиннее' },
  { key: 'headSize', label: 'Размер головы', min: -100, max: 100, left: 'Меньше', right: 'Больше' },
  { key: 'legLength', label: 'Длина ног', min: -100, max: 100, left: 'Короче', right: 'Длиннее' }
];

// Палитра тонов студийной глины манекена
export const CLAY_TONES = [
  { hex: '#d1d5db', name: 'Светло-серый' },
  { hex: '#e8e2dc', name: 'Фарфор' },
  { hex: '#c8b39e', name: 'Тёплый беж' },
  { hex: '#9ca3af', name: 'Графит' }
];

export function createDefaultMorphExtras() {
  const obj = {
    weightOffset: 0,
    genderBlend: 0 // 0 = female, 100 = male
  };
  FACE_MORPH_GROUPS.forEach((g) => g.sliders.forEach((s) => { obj[s.key] = 0; }));
  BREAST_DETAIL_SLIDERS.forEach((s) => { obj[s.key] = 0; });
  SKELETON_PROPORTION_SLIDERS.forEach((s) => { obj[s.key] = 0; });
  return obj;
}

// Глобальное состояние параметров модели и студии
export const state = {
  gender: 'female',
  age: 26,
  height: 174,
  chest: 90,
  waist: 68,
  hips: 96,
  shoeSize: 39,
  muscle: 50,
  proportions: 0,
  clayColor: '#d1d5db',
  clayName: 'Светло-серый',
  hairColor: '#4A2C11',
  hairName: 'Каштановый',
  eyeColor: '#4A2C11',
  eyeName: 'Карий',
  pose: 'catalog',
  showGrid: true,
  showGuides: true,
  ...createDefaultMorphExtras()
};

// Пресеты фигур
export const PRESETS = {
  kid_10: { gender: 'female', genderBlend: 0, age: 10, height: 138, chest: 68, waist: 58, hips: 72, shoeSize: 34, muscle: 35, proportions: 0, weightOffset: 0, hairColor: '#9E7B56', hairName: 'Русый', eyeColor: '#2B7A9E', eyeName: 'Голубой' },
  teen_14: { gender: 'female', genderBlend: 0, age: 14, height: 162, chest: 80, waist: 62, hips: 86, shoeSize: 37, muscle: 42, proportions: 0, weightOffset: 0, hairColor: '#4A2C11', hairName: 'Каштановый', eyeColor: '#2E6B3E', eyeName: 'Зеленый' },
  female_s: { gender: 'female', genderBlend: 0, age: 24, height: 170, chest: 84, waist: 62, hips: 90, shoeSize: 37.5, muscle: 42, proportions: 0, weightOffset: 0, hairColor: '#E6C875', hairName: 'Блонд', eyeColor: '#2B7A9E', eyeName: 'Голубой' },
  female_m: { gender: 'female', genderBlend: 0, age: 26, height: 174, chest: 90, waist: 68, hips: 96, shoeSize: 39, muscle: 50, proportions: 0, weightOffset: 0, hairColor: '#4A2C11', hairName: 'Каштановый', eyeColor: '#4A2C11', eyeName: 'Карий' },
  plus_size: { gender: 'female', genderBlend: 0, age: 30, height: 172, chest: 112, waist: 94, hips: 120, shoeSize: 40, muscle: 40, proportions: 0, weightOffset: 0, hairColor: '#C44A26', hairName: 'Рыжий', eyeColor: '#2E6B3E', eyeName: 'Зеленый' },
  male_l: { gender: 'male', genderBlend: 100, age: 28, height: 184, chest: 104, waist: 84, hips: 100, shoeSize: 43, muscle: 65, proportions: 0, weightOffset: 0, hairColor: '#1A1715', hairName: 'Черный', eyeColor: '#708090', eyeName: 'Серый' }
};

// Состояние Примерочной и Галереи
export const tryonState = {
  activeTab: 'studio',
  libraryItems: [],
  libraryFilter: 'model',
  galleryFilter: 'all',
  gallerySearch: '',
  selectedModelUrl: null,
  selectedModelName: null,
  garmentDataUrl: null,
  garmentName: null,
  category: 'upper_body',
  lightboxFilename: null,
  renameTargetFilename: null,
  deleteTargetFilename: null
};

export let lastRevivedModel = null;

export function setLastRevivedModel(modelInfo) {
  lastRevivedModel = modelInfo;
}

export let savedPresets = [];
try {
  savedPresets = JSON.parse(localStorage.getItem('studio_mannequin_presets') || '[]');
} catch {
  savedPresets = [];
}

export function setSavedPresets(nextPresets) {
  savedPresets = nextPresets;
  localStorage.setItem('studio_mannequin_presets', JSON.stringify(savedPresets));
}

// Toast notification display helper
export function showToast(message) {
  const toast = document.getElementById('toast');
  const msgEl = document.getElementById('toastMsg');
  if (!toast || !msgEl) return;
  msgEl.innerText = message;
  toast.classList.remove('translate-y-20', 'opacity-0');
  toast.classList.add('translate-y-0', 'opacity-100');
  setTimeout(() => {
    toast.classList.remove('translate-y-0', 'opacity-100');
    toast.classList.add('translate-y-20', 'opacity-0');
  }, 2500);
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDateShort(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '—';
  }
}

export function stripFileExtension(filename) {
  return String(filename || '').replace(/\.(jpg|jpeg|png|webp)$/i, '');
}

export function getFileExtension(filename) {
  const m = String(filename || '').match(/\.(jpg|jpeg|png|webp)$/i);
  return m ? m[0].toLowerCase() : '.jpg';
}

export function readImageFileAsDataUrl(file, callback) {
  if (!file || !file.type.startsWith('image/')) {
    showToast('Выберите файл изображения (JPG, PNG, WEBP)');
    return;
  }
  const reader = new FileReader();
  reader.onload = (e) => callback(e.target.result, file.name);
  reader.readAsDataURL(file);
}
