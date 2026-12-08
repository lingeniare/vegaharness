# VEGA Harness — команды запуска, сборки и тестирования

## Требования

```sh
pnpm install    # требуется node ^24.22.3 || >=26.13.1
```

### Если pnpm не найден (Windows)

Node.js поставляется с corepack, который сам скачает и подставит нужную версию pnpm —
в проекте она закреплена в `package.json` (`packageManager: pnpm@11.28.5`).

```sh
# Вариант 1: префикс `corepack` перед каждой командой — прав администратора не нужно
corepack pnpm install
corepack pnpm run dev:desktop

# Вариант 2: один раз включить shim-ы — дальше работает обычный pnpm.
# Нужен терминал с правами администратора, т.к. node установлен в Program Files:
corepack enable
```

При первом запуске corepack может спросить подтверждение скачивания — ответьте `y`
или задайте `COREPACK_ENABLE_DOWNLOAD_PROMPT=0`.

## Запуск приложений

```sh
pnpm run dev:web          # собрать артефакты, запустить Web и пересобирать клиентские бандлы при правках
pnpm run start:web        # запустить Web без пересборки (из уже собранных артефактов)
pnpm run dev:desktop      # собрать артефакты и запустить Desktop
pnpm run start:desktop    # запустить Desktop без пересборки

# То же самое через make
make dev-web
make web
make dev-desktop
make desktop
make build
# передача опций: ARGS='--no-open' (Web принимает флаги dsh web)

# Запуск агента из исходников (нужен DEEPSEEK_API_KEY)
pnpm dsh --profile headless "task"
pnpm run demo:ptc -- "task"              # headless-запуск в режиме PTC
pnpm run demo:inspector                  # запуск Web с патчем inspector
pnpm run mock:llm                        # mock LLM-сервер для тестов

# Для браузерной автоматизации — запуск с in-page directory picker:
pnpm dsh web --patch apps/web/tests/pin-browse-picker.overlay.yml
```

## Сборка

```sh
pnpm run build              # build:artifacts + build:check параллельно
pnpm run build:artifacts    # только артефакты: tsc (lib/types), tsdown-бандлы, Web
pnpm run build:check        # typecheck тестов/скриптов против текущих артефактов
pnpm run build:official     # сборка с профилем official
pnpm run build:lib          # сборка библиотек (host + client)
pnpm run build:lib:host     # только host-часть
pnpm run build:lib:client   # только client-часть
pnpm run build:web          # сборка Web-фронтенда
pnpm run build:desktop      # сборка Desktop-приложения
pnpm run build:bench        # сборка бенчмарков
pnpm run build:native-system  # сборка нативного аддона
pnpm run clean              # удалить артефакты сборки и остатки удалённых пакетов
```

### Упаковка Desktop

```sh
pnpm run package:desktop
pnpm run package:desktop:dir
pnpm run package:desktop:mac:arm64          # (+ :unsigned / :dir варианты)
pnpm run package:desktop:mac:x64            # (+ :unsigned / :dir варианты)
pnpm run package:desktop:win:x64            # (+ :unsigned / :dir варианты)
```

## Тесты

```sh
pnpm run test                 # юнит-тесты (vitest)
pnpm run test:coverage        # CI-гейт покрытия: 100% по файлам packages/*/*/src
pnpm run test:coverage:partitioned   # покрытие по шардам
pnpm run test:e2e             # real-API тесты; пропускаются без DEEPSEEK_API_KEY
pnpm run test:expected        # owner-local ожидания процессов
pnpm run test:expected:refresh  # обновить expected-фикстуры

# Снапшоты записанных сессий (без ключа)
pnpm run test:snapshot                          # реплей; фильтр: -t <name>
pnpm run test:snapshot:record                   # перезапись (нужен ключ)
pnpm run test:snapshot:refresh                  # обновление без полной перезаписи

# Web
pnpm run test:web             # build + web-снапшоты
pnpm run test:web:built       # web-снапшоты без пересборки
pnpm run test:web:refresh     # обновить web-снапшоты
pnpm run test:web:ci          # прогон web-снапшотов как в CI
pnpm run test:web:perf        # web-перф тесты
pnpm run test:web:stress      # стресс-тесты web

# Прочее
pnpm run test:gui             # тесты packages/client и packages/host
pnpm run test:bench           # бенчмарки (build + прогон)
pnpm run test:bench:memory    # memory-pressure бенчмарк
pnpm run test:approval-policy   # тесты github-политик
pnpm run test:issue-management
pnpm run test:stale-pull-requests
```

## Проверки качества

```sh
pnpm run typecheck            # typecheck всех пакетов
pnpm run lint                 # oxlint по репозиторию
pnpm run lint:fix             # линт с автофиксом
pnpm run duplication          # jscpd — поиск дублированного кода
pnpm run hygiene              # publint + проверки workspace/пакетов/зависимостей + NodeNext
pnpm run publint              # publint по всем пакетам
pnpm run check:i18n           # проверки интернационализации
pnpm run constraints          # проверка workspace-ограничений
```

### Документация

```sh
pnpm run doc-sync             # гейты документации
pnpm run test:docs            # быстрые проверки документов (без сборки)
pnpm run doc-typecheck        # typecheck примеров в документации
pnpm run verify-md-wrap       # проверка переносов в Markdown
pnpm run verify-md-links      # проверка ссылок в Markdown
pnpm run docs:dev             # dev-сервер документации (VitePress)
pnpm run docs:build           # сборка сайта документации (он же website:build)
pnpm run docs:preview         # превью собранного сайта
pnpm run docs:check           # тесты сайта документации + сборка
pnpm run website:build        # сборка VitePress (проверяет мёртвые ссылки)
```

### CI-гейты (агрегаты)

```sh
pnpm run check:all
pnpm run check:ci
pnpm run check:ci:static
pnpm run check:ci:unit
pnpm run check:ci:coverage
pnpm run check:ci:snapshot
pnpm run check:ci:build
pnpm run check:ci:artifacts
pnpm run check:ci:consumers
pnpm run check:ci:bench
pnpm run check:ci:windows-blocking    # Windows-гейты
pnpm run check:ci:windows-complete
pnpm run check:windows-wine           # ТОЛЬКО для диагностики известного Windows-фейла (нужен wine)
pnpm run check:node-compat
```

## Генераторы и верификаторы (gen-* / verify-*)

Каждый генератор `gen-X` имеет проверку `verify-X` (запуск с `--check`):

```sh
pnpm run gen-cordis-catalog / verify-cordis-catalog
pnpm run gen-cordis-api / verify-cordis-api
pnpm run gen-client-catalog / verify-client-catalog
pnpm run gen-tool-catalog / verify-tool-catalog
pnpm run gen-config-catalog / verify-config-catalog
pnpm run gen-plugin-packages / verify-plugin-packages
pnpm run gen-dependency-catalog / verify-dependency-catalog
pnpm run gen-doc-graphs / verify-doc-graphs
pnpm run gen-module-graph / verify-module-graph
pnpm run gen-tsconfig-paths / verify-tsconfig-paths
pnpm run gen-cli-help / verify-cli-help
pnpm run gen-third-party-notices / verify-third-party-notices
pnpm run gen-persistence-catalog / verify-persistence-catalog
pnpm run gen-session-format-catalog / verify-session-format-catalog
pnpm run gen-workflow-guest / verify-workflow-guest
pnpm run gen-provider-data / verify-provider-data
pnpm run gen-official-bundle-catalog / verify-official-bundle-catalog
```

Отдельные верификаторы: `verify-cordis-config`, `verify-package-dependencies`,
`verify-package-meta`, `verify-export-jsdoc`, `verify-client-ui-i18n`,
`verify-empty-catch`, `verify-no-unknown-casts`, `verify-upgrade-guides` и др.
(полный список — в `scripts` секции package.json).

## Релизы и публикация

```sh
pnpm run release:dsh                     # бамп версии семейства dsh
pnpm run release:vendor                  # бамп версии vendor
pnpm run release:verify                  # проверка релиза
pnpm run release:pack                    # упаковка релизных тарболлов
pnpm run release:verify-packed-install   # проверка установки из тарболлов
pnpm run release:publish                 # публикация
pnpm run publish:npm-baseline            # baseline для npm
pnpm run rescope-vendor:check            # проверка рескопа вендора
```

## Миграции и утилиты

```sh
pnpm run migrate:packed-session-fixtures  # миграция packed-фикстур сессий
pnpm run migrate:sessions-to-v4           # миграция сессий в формат v4
pnpm run persistence-changes              # изменения persistence-типов
pnpm run persistence-review
pnpm run change-scope                     # анализ области изменений
pnpm run dev:bundle-registry              # dev-режим bundle registry
```

## Переменные окружения

- `DEEPSEEK_API_KEY` — нужен для real-API тестов и демо (читается из корневого `.env`)
- `DEEPSEEK_BASE_URL` — опционально, базовый URL API
- Без ключа CI e2e-тесты пропускаются автоматически

## Перед пушем

Следуйте `.agents/skills/dsh-pre-push-checks/SKILL.md`: запускайте только те проверки,
которые покрывают ваш дифф. Не запускайте полный прогон без необходимости — исчерпывающее
покрытие и платформенная матрица принадлежат CI.
