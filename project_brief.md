# AI Photo Studio — Project Brief & Architecture

Коммерческое веб-приложение для fashion-фотостудии: параметрический 3D-манекен (`Three.js`), настройка единой схемы света (`Light Lock`), «оживление» 3D-каркаса в фотореалистичную студийную модель, виртуальная примерка одежды/обуви/аксессуаров (Virtual Try-On) и галерея библиотеки.

---

## 1. Структура проекта (`/root/ai-photo-studio`)

* `server.js` — Express 5 сервер (порт `3000`). Раздаёт интерфейс, проксирует запросы к AI API, управляет библиотекой и схемой света.
* `AGENTS.md` — постоянные правила и ограничения для всех ИИ-агентов.
* `.agents/agents/` — кастомные субагенты (`studio-director.md`, `ux-fashion-designer.md`, `qa-guardian.md`).
* `public/index.html` — главная страница выбора раздела (3 карточки: 3D-модели, Примерочная/Галерея, Схема света).
* `public/models.html` + `public/js/models-page.js` — библиотека/конструктор 3D-моделей, AI-подбор по описанию, 92 морфа + 53 кости, позы, оживление.
* `public/studio.html` + `public/js/studio-page.js` — основной проект: вкладки «Примерочная» (Virtual Try-On) и «Галерея» (просмотр, lightbox, переименование, удаление).
* `public/lighting.html` + `public/js/lighting-page.js` — настройка схемы света студии (`Light Lock`), 3D-софтбоксы и вид сверху.
* `public/js/` — общие ES-модули: `state.js`, `viewer3d.js`, `gallery.js`, `tryon.js`, `lighting-utils.js`.
* `public/css/styles.css` — студийные стили (скроллбары, range-слайдеры, `.glass-panel`).
* `public/assets/base_body.glb` — анатомическая 3D-модель (MPFB / CharacterCreator: 92 морфа + 53 кости).
* `config/lighting.json` — сохранённая схема света студии (используется и Three.js, и AI-промптами).
* `library/` — локальная папка сгенерированных моделей и примерок (отдаётся по `/library/...`, исключена из Git).
* `scripts/backup.sh` — ежедневный cron-бэкап (`03:00 UTC`): архив `library/` (ротация 14 дней) + автокоммит/push в приватный репозиторий `maxsusch/TBA-Photo-Studio`.
* `.env` — секретные ключи (`PORT`, `HF_TOKEN`, `FAL_KEY`, `GEMINI_API_KEY`, `CLOUDFLARE_*`). **Не перезаписывать и не логировать.**

---

## 2. Критические технические решения (НЕ СЛОМАТЬ!)

1. **HTTP/1.1 транспорт (`server.js`):** `dns.setDefaultResultOrder('ipv4first')` и `httpsRequest()` вместо нативного `fetch` (совместимость с Windows, защита от `ECONNRESET` / `http2ErrorCode: 2`).
2. **Точный маппинг морфов `base_body.glb`:** при загрузке `morphTargetInfluences.fill(0)`, затем `applyExactGlbMorphMap()` (строго точные ключи, без `.includes()`) + авторасчёт 32 корректирующих морфов `corr_A__B = w(A) * w(B)`. Для `< 18` лет и мужских моделей секция/морфы бюста скрыты и обнулены.
3. **Постоянный студийный костюм (`createStudioClayMaterial`):** тёмно-серый матовый костюм наложен постоянно на все 3D-модели любого возраста (без снятия) — защита от блокировки NSFW-фильтрами.
4. **Кроп 3D-кадра строго `768×1024` (3:4, кратно 16):** сетка и лазерные кольца скрываются перед рендером для `/api/revive`.
5. **Ограничение железа:** локальный ноутбук пользователя имеет RTX 3050 Ti (4 ГБ VRAM) — вся тяжёлая генерация идёт только через облачные API.
6. **Актуальные AI-модели:** `callAssistantAI()` использует `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-3.8-flash` (таймаут 15 сек на попытку) + резервный Cloudflare Workers AI.

---

## 3. Текущий статус (Готово)

* **3D-студия (`/models.html`):** вьюпорт Three.js, автозагрузка `base_body.glb`, пресеты (включая `Ребёнок 10 л` и `Подросток 14 л`), 4 реальные скелетные позы (`catalog`, `three_quarter`, `apose`, `step`), 40+ привязанных морфов (тело, 17 морфов лица/взгляда, детали бюста для 18+ Ж, 4 пропорции скелета), подбор модели по тексту (`POST /api/generate-model-params`), AI-оживление (`POST /api/revive`).
* **Виртуальная примерочная (`/studio.html`):** выбор модели из `library/`, загрузка фото вещи (drag & drop), 5 категорий (`upper_body`, `lower_body`, `dresses`, `footwear`, `accessories`), автоописание Vision (`POST /api/analyze-garment`), улучшение промптов (`POST /api/enhance-prompt`), `POST /api/tryon` (HF IDM-VTON / Fal FASHN v1.6 / Gemini Image с автомаршрутизацией обуви и аксессуаров на Gemini).
* **Галерея библиотеки (`/studio.html` → вкладка «Галерея»):** `GET`/`PATCH`/`DELETE /api/library` с защитой от path traversal и поддержкой кириллицы, поиск, фильтры, lightbox (`←`/`→`/`Esc`), модалки переименования и удаления.
* **Схема света (`/lighting.html`):** 5 встроенных пресетов + сохранение своих в `config/lighting.json`, 3D-софтбоксы, ракурс «Схема сверху», динамическая подстановка параметров света в `/api/revive` и `/api/tryon`.
* **Архитектура и бэкап:** главная страница-хаб (`/`), модульные ES-файлы без сборщика, ежедневный GitHub + `library/` бэкап.

---

## 4. План следующих задач (Roadmap)

1. **Failover-роутер для Image / VTON генерации в `server.js`:**
   * Автоматическое переключение провайдеров при `HTTP 429`, таймауте или падении очереди (`HF` ↔ `Fal` ↔ `Gemini`) с сохранением `httpsRequest()` транспорта.
   * Поддержка опциональных бесплатных Vision LLM-шлюзов (`OpenRouter :free`, `Kilo AI Gateway`, `Z.AI GLM-4.6V-Flash`) в `callAssistantAI()` и обновление токена Cloudflare Workers AI.
2. **Улучшение UX Примерочной:**
   * Модалка сравнения «До / После» для результата примерки.
   * Сохранение метаданных генераций рядом с фото (провайдер, промпт, схема света, параметры 3D-модели).
   * Многослойная / пакетная примерка (верх → низ → обувь).
3. **Серверные пресеты 3D-моделей:**
   * Хранить сохранённые профили 3D-моделей не только в `localStorage`, но и в `config/model_presets.json` на сервере.
4. **Мультистудийность и доводка 3D:**
   * Перевод `config/lighting.json` на структуру `studios/<studioId>/lighting.json`.
   * Визуальная полировка лазерных колец (`chestRing`) и силуэта базового костюма (вырез/рукава) в `createStudioClayMaterial`.
