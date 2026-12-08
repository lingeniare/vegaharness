# Журнал изменений VEGA Harness

## 0.3.1 — стабильность VEGA и лимиты моделей (08.12.2026)

### Вход и каталог моделей

- Device flow входа в VEGA повторяет временные сетевые ошибки, ответы 429/5xx
  и истёкшие запросы в пределах общего срока авторизации; deployment-заголовки
  теперь единообразно передаются во все account-запросы.
- Ошибка первой загрузки каталога моделей стала видимой и не блокирует повторную
  попытку: каталог перечитывается после временного сбоя.
- Модель по умолчанию обновлена до `deepseek/deepseek-v4.1-flash-1017`; явно
  сохранённые выборы модели и профильные patch-файлы не перезаписываются.

### OpenRouter-совместимый inference

- `api-vega` использует OpenRouter-диалект запросов: лимит вывода передаётся как
  `max_tokens`, усилие рассуждения — вложенным объектом `reasoning`, а запросы
  получают заголовок `X-OpenRouter-Title: VEGA`.
- `/models` теперь поставляет поддерживаемые усилия рассуждения, серверное
  значение по умолчанию и опубликованный лимит вывода. Если пользователь не
  выбрал усилие, применяется серверное; лимит вывода по умолчанию ограничен
  меньшим лимитом модели из каталога.
- OpenAI и Anthropic-совместимые модели получают соответствующие правила
  developer-role, cache-control и strict tool schemas из метаданных каталога.

### Вспомогательный веб-поиск и fetch

- Search/fetch-запросы всегда материализуют `max_tokens`; fetch передаёт
  `max_content_tokens` серверному инструменту `openrouter:web_fetch` и помечает
  ответ как усечённый при `finish_reason=length`.
- Новая настройка `maxFetchContentTokens` ограничивает объём возвращаемого
  содержимого страницы (по умолчанию 10000 токенов).
- Записи request-событий в Session log включают эти лимиты; изменение additive
  и не требует миграции хранилища.

Подробности миграции: `docs/upgrade-guide/v0.3.0/vega-default-model-1017/` и
`docs/upgrade-guide/v0.3.0/vega-default-output-limit/`.

## 0.3.0 — VEGA-аккаунт и синхронизация с upstream (07.12.2026)

Слит актуальный `deepseek-ai/deepseek-harness` master после `0.2.3-alpha.3`:
1159 upstream-коммитов с React 19, frame forwarding, Computer Use для Windows,
архивацией SQLite Sessions, side conversations, выбором модели сабагента,
улучшениями PTC/office и большим набором исправлений платформы.

### Изменения форка VEGA

- Оболочка пересобрана вокруг входа через VEGA account: брендинг, локали,
  device flow, account route и endpoint `api.vega.chat`.
- Встроенная DeepSeek session/product telemetry удалена; extension-provided
  correlation headers сохранены. Восстановлена независимая публикация stable и
  nightly Desktop-каналов.
- Добавлены Tier-1 возможности: durable always-allow approval grants,
  OS-native уведомления, удаление Sessions, переносимые deliverables,
  surfacing исходов сабагентов, workspace briefing для новых Sessions,
  стоимость каждого turn, read-before-edit guard и pull-диагностика LSP.
- `api-vega` научился non-interactive credentials через `VEGA_API_KEY` /
  `DEEPSEEK_API_KEY`, а цены из `/models` стали попадать в usage cost Sessions.
- Исправлена совместимость strict Anthropic endpoints: thinking budget всегда
  ограничен `max_tokens`, а `null` в usage counters читается как отсутствие
  значения.

## 0.2.5 — синхронизация с upstream (23.11.2026)

Слит `deepseek-ai/deepseek-harness` master (коммит `4b399c39`) — релизы
`0.2.3-alpha.1` и `0.2.3-alpha.2`, vendored Cordis `4.2.0-alpha.1` и все
исправления, вышедшие после релиза. Всего 1753 коммита upstream:
180 новых возможностей, 326 исправлений, 136 рефакторингов, 15 оптимизаций.

### Новое из upstream

**Аккаунт и интеграции**

- OAuth-авторизация: гранты, пассивное обновление токенов, повторная
  авторизация и выход без разрыва соединения.
- Страница «Плагины»: подключение аккаунтов коннекторов, настройки плагинов,
  фирменные иконки, локализация на все поставляемые языки.
- Новые интеграции через общий MCP-менеджер и CLI-киты: Notion, Linear,
  Feishu (lark-cli), WeCom, DingTalk, Tencent Docs, Tencent Meeting.
- MCP-инструменты загружаются по требованию на агента через лоадер на сервер.

**Сессии и рабочая область**

- Плавающая Session-панель: change requests, фоновые задачи и сабагенты
  переехали в неё; сворачивание длинных списков, меню строк, поиск.
- Session workspace roots с привязанным переносом; read-only инструменты
  просмотра workspace и списка сессий.
- Worktree: `enter_worktree` для существующих worktree, именование веток,
  старт от remote-веток, индикация чтения изменений.
- Persistent-in-memory режим выполнения по умолчанию (scoped REPL).
- SQLite-хранилище сессий с импортом legacy JSONL при открытии.
- История промптов по ArrowUp/ArrowDown, слот плейсхолдера в композере.

**Code review**

- Страница код-ревью, компактный список ревью, скелетоны при загрузке,
  цитирование комментариев ревью в чат.
- Чтение, ревью и привязка GitLab merge requests; список своих CR.

**Desktop / Windows**

- «Настройки» в меню приложения.
- Windows x64: скачивание и запуск dws/lark-cli/wecom-cli/tmeet по
  абсолютным путям из runtime-контекста.
- Поддержка Windows pre-login packaging runners и сводка параметров
  упаковки.

**Прочее**

- Переключатель `safetyCheck` — контентная проверка DeepSeek; по умолчанию
  проверка запрашивается всегда.
- Плагинам доступна версия работающего DSH.
- Инспекция результатов инструментов по отрендеренному тексту; полные
  аргументы вызовов на карточках инструментов.
- Office: единый office-скилл (форматные руководства читаются по
  требованию), новый office-pdf, pypdf во встроенном Python.
- Action cards из блоков ответа вместо отдельного инструмента; hover-карточки;
  marquee заголовков панели; перетаскивание секций и сессий.

### Исправления

326 upstream-фиксов. Наиболее затронутые области: web (38), forge (26),
desktop (22), client (20), session (16), computer-use (16), панель (15),
сабагенты (14), Feishu (8), remote-connection (7), PTC (7), задачи (6),
Python SDK (5).

### Изменения форка VEGA

- Сохранены брендинг VEGA, продуктовые локали en/ru и endpoint
  `api.vega.chat` (OpenRouter-совместимый прокси).
- Канал обновлений — только stable; upstream-переключатель nightly/stable
  намеренно не возвращён.
- Версия поднята до `0.2.5`; upstream-манифесты `0.2.3-alpha.2` приведены
  к `0.2.5` (benchmark остаётся `0.1.3-alpha.1`).
- Upstream `deepseek-auth` согласован с реализацией аккаунта форка в
  `packages/credentials` (добавлен `ru_RU` в `PlatformLocale`).
- Исправлены регрессии мёрджа: повреждённые фикстуры и локали, имена
  артефактов сборки, потерянные записи каталога плагинов
  (`tool-working-directory`, `action-cards`), параметр `revision` в
  загрузке обновлений desktop.
