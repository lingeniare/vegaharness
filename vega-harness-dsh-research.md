# VEGA Harness: исследование (адаптация обзора DeepSeek Harness под форк)

**TL;DR.** VEGA Harness — форк открытого агентного рантайма DeepSeek Harness (dsh) под лицензией MIT. Архитектура не менялась: микроядро Cordis, всё является плагином, append-only журнал сессий, профили и бандлы. Форк меняет «обвязку вокруг модели»: вход и модели идут через аккаунт VEGA (`api.vega.chat`), который является полным зеркалом OpenRouter; встроенная телеметрия DeepSeek удалена; добавлены PII-щит, веб-поиск и fetch на серверных инструментах VEGA, русская локаль и набор продуктовых возможностей первого уровня. Проект остаётся в статусе developer preview и не проходил аудит безопасности. Ниже — что из обзора dsh остаётся верным, что устарело и что в форке устроено иначе.

Исходный обзор: [vega-export-wNt41hm2e8y81hep.md](./vega-export-wNt41hm2e8y81hep.md). Факты о форке взяты из репозитория `lingeniare/vegaharness` (версия `0.3.2`, декабрь 2026).

## 1. Что это за проект

| | DeepSeek Harness (upstream) | VEGA Harness (форк) |
|---|---|---|
| Репозиторий | `deepseek-ai/deepseek-harness` | `lingeniare/vegaharness` |
| Лицензия | MIT | MIT |
| Статус | developer preview, без аудита безопасности | тот же статус ([SAFETY.md](./SAFETY.md)) |
| Версия | `0.2.3-alpha.*` | `0.3.2` (9 декабря 2026) |
| Модели | DeepSeek API, pi-ai | VEGA (`api.vega.chat`, зеркало OpenRouter), DeepSeek и pi-ai остаются подключаемыми |
| Языки интерфейса | en, ru и другие | en, ru (собственный выгружаемый словарь) |

Формула «Agent = Model + Harness» и смысл слова «harness» не изменились. Различать два значения по-прежнему нужно: агентный рантайм (этот проект) и старые скрипты оценки моделей в репозиториях DeepSeek-V3 и DeepSeek-R1.

В git настроены два удалённых репозитория: `origin` — форк, `upstream` — оригинал. Форк периодически сливает upstream master; крупные синхронизации описаны в [CHANGELOG.md](./CHANGELOG.md).

## 2. Архитектура: что сохранилось

Архитектура форка совпадает с upstream и описана в [docs/architecture.md](./docs/architecture.md):

- Микроядро Cordis. Каждая часть продукта — плагин: адаптер модели, реестр инструментов, журнал сессий, сам agent loop. Привилегированного ядра нет, регистрации являются эффектами и откатываются при выгрузке плагина.
- Профили и бандлы. Шаблоны профилей: `web`, `headless`, `sdk`, `sdk-minimal`, `acp`. Общий первый слой — `dsh-base` ([packages/bundle/base](./packages/bundle/base/README.md)).
- Append-only журнал сессий: сообщения, вызовы инструментов, метрики токенов, диспетчеризация субагентов. Журнал позволяет воспроизводить сессию и изолировать ошибки.
- Запуск: `dsh --profile <name>` или `dsh <name>`, управление плагинами — `dsh plugin`.
- Пакетная структура: 55 групп, 424 пакета с `package.json` в `packages/*/*`.

Схема потока для форка (добавлен аккаунт VEGA):

```mermaid
flowchart TD
    A["Точки входа: CLI, Web, Desktop, SDK, ACP"] --> B["Профиль: web, headless, sdk, sdk-minimal, acp"]
    B --> C["Микроядро Cordis"]
    C --> D["Agent loop"]
    D --> E["Маршруты моделей: api-vega, deepseek, pi-ai"]
    E --> F["api.vega.chat: device flow, /models, OpenRouter"]
    D --> G["Инструменты: файлы, shell, веб, MCP"]
    G --> H["Веб через VEGA: openrouter:web_search, openrouter:web_fetch"]
    D --> I["Субагенты, план, todo, команды"]
    D --> J["Session log: append-only журнал"]
    D --> K["Guard: песочница и одобрения"]
```

## 3. Что форк изменил

### 3.1. Аккаунт и вход

- [packages/credentials/vega-account](./packages/credentials/vega-account/README.md) монтируется под старым идентификатором `deepseek-account` и реализует тот же сервис `ctx.deepseekAccount`. Потребители не меняются.
- Вход идёт через device flow на `https://api.vega.chat` с `clientId: vegaharness`. Приложение получает управляемый ключ `sk-apivega-...`, ключ хранится только в приложении и не показывается пользователю. Выход отзывает ключ на сервере.
- Баланс и профиль приходят из аккаунта VEGA. Встроенных страниц биллинга нет: использование и пополнение открываются во внешнем браузере.
- Для headless и CI есть неинтерактивный режим: ключ берётся из `VEGA_API_KEY`, затем из `DEEPSEEK_API_KEY`. Без них запрос отклоняется с подсказкой про вход, а не падает на другой маршрут.

### 3.2. Маршрут моделей `api-vega`

- [packages/llm/llm-vega-account](./packages/llm/llm-vega-account/README.md) идёт в `api.vega.chat/api/v1` через OpenRouter-совместимый транспорт pi-ai. Маршрут стоит первым в каталоге моделей и не имеет кнопок редактирования и удаления.
- Каталог моделей — это белый список аккаунта из `GET /models`. Оттуда же берутся цены для расчёта стоимости сессии, поддерживаемые уровни рассуждения, серверное значение по умолчанию и лимит вывода.
- Диалект запроса — OpenRouter: лимит вывода уходит как `max_tokens`, усилие рассуждения — вложенным объектом `reasoning`, заголовок `X-OpenRouter-Title: VEGA`. Для моделей OpenAI и Anthropic сохраняются их правила developer-role и cache-control.
- Модель по умолчанию в профилях на базе `dsh-base`: `api-vega` / `deepseek/deepseek-v4.1-flash-1017`.
- Маршруты DeepSeek остаются в дереве: строка `llm-deepseek` монтирует вариант с API-ключом, `deepseek-auth` и `deepseek-llm-api-extensions` на месте. То есть форк не «выпилил» DeepSeek, а сменил маршрут по умолчанию.

### 3.3. PII-щит

- Обезличивание выполняется на стороне VEGA: с заголовком `X-Vega-Anonymize: true` и стабильным `X-Vega-Session` шлюз заменяет персональные данные плейсхолдерами и восстанавливает их в ответе.
- Флаг по умолчанию выключен, пользователь включает его сам. В интерфейсе за это отвечает [packages/client/ui-pii-shield](./packages/client/ui-pii-shield/README.md): значок слева от выбора модели. Тот же флаг применяется к вспомогательным запросам веб-поиска и fetch.

### 3.4. Веб-поиск и чтение страниц

- [packages/web/web-vega](./packages/web/web-vega/README.md) заменяет обращение к поисковику на один вспомогательный запрос `chat/completions` с серверными инструментами `openrouter:web_search` и `openrouter:web_fetch`.
- В базовом бандле `searchProvider` и `fetchProvider` закреплены за `api-vega`. Провайдеры DeepSeek и обычный HTTP-fetch остаются подключёнными, но не выбраны.
- Глубина поиска задаётся параметром `depth`: `fast` (exa, instant, 3 результата), `balanced` (exa, auto, 5), `deep` (exa, deep, 10). Объём страницы ограничен настройкой `maxFetchContentTokens` (по умолчанию 10000 токенов).
- Каждый такой запрос записывается в журнал сессии как событие `web/vega-search-llm-request` или `web/vega-fetch-llm-request` без секретов.

### 3.5. Телеметрия

- Встроенная телеметрия DeepSeek удалена. В `dsh-base` отключены строки `session-log-deepseek`, `plugin-package-inventory-deepseek` и `session-telemetry-otel`; продуктовая аналитика Desktop тоже не монтируется.
- Запросы к DeepSeek больше не несут заголовки `x-deepseek-harness-user-id`, `x-deepseek-harness-session-id`, `x-deepseek-harness-compact`, и для них не создаётся файл `.anonymous-user-id`.
- Общий транспорт OTel и локальная обратная связь остались. Подробности и порядок возврата: [docs/upgrade-guide/v0.2.5/deepseek-telemetry-removal/guide.md](./docs/upgrade-guide/v0.2.5/deepseek-telemetry-removal/guide.md).

### 3.6. Продуктовые возможности первого уровня

Добавлены в версии `0.3.0`:

- постоянные разрешения «всегда разрешать» (durable approval grants);
- системные уведомления;
- удаление сессий;
- переносимые результаты работы (deliverables);
- показ итогов работы субагентов;
- краткая сводка рабочей папки для новой сессии (workspace briefing);
- стоимость каждого хода;
- защита «сначала прочитай, потом редактируй»;
- диагностика LSP по запросу.

### 3.7. Интерфейс, языки, каналы

- Брендинг VEGA, обложка и тексты в [README.md](./README.md) и [README.en.md](./README.en.md).
- Продуктовые локали — en и ru. Русские словари выгружаются в [i18n/ru.json](./i18n/ru.json) и возвращаются в исходники скриптами `extract-ru-locale.mjs` и `apply-ru-locale.mjs`; это упрощает повторную синхронизацию с upstream.
- Desktop публикуется через [apps/desktop-publisher](./apps/desktop-publisher/README.md) с ручными workflow и одобрениями. В `0.3.0` восстановлена независимая публикация каналов stable и nightly.

## 4. Что в обзоре dsh нужно поправить

| Утверждение обзора | Как в форке |
|---|---|
| «Адаптер `llm-deepseek` регистрируется на `ctx.llm`» | Так было в upstream. В форке маршрут по умолчанию — `api-vega` ([llm-vega-account](./packages/llm/llm-vega-account/README.md)); `llm-deepseek` остаётся как маршрут с API-ключом. |
| «Базовый профиль включает подключение к DeepSeek» | Базовый профиль включает подключение к VEGA. |
| `deepseek-flash` как модель по умолчанию | `deepseek/deepseek-v4.1-flash-1017` на маршруте `api-vega`; старый `deepseek-v4.1-flash` больше не в белом списке VEGA. |
| «Веб-поиск и чтение URL через DeepSeek» | Через серверные инструменты VEGA; в базовом бандле выбраны `api-vega`. |
| «Вокруг dsh сложилась экосистема оценки» | Инструменты сообщества (`dsh-eval`, `dsh-eval-harness`, `dsh-solar-bench` и другие) ориентированы на upstream CLI. Для форка их нужно проверять на совместимость с версией `0.3.2` и с маршрутом `api-vega`. |
| «Релизы `0.2.3-alpha.*`» | Форк ведёт собственную нумерацию: `0.2.5` → `0.3.0` → `0.3.1` → `0.3.2`. |
| SAFETY.md говорит «DeepSeek Harness» | Документ в форке не переписан и по-прежнему называет проект DeepSeek Harness. Смысл предупреждений тот же. |

## 5. Интеграция с API

### 5.1. VEGA (`api.vega.chat`)

`api.vega.chat` — полное зеркало OpenRouter: применимы все возможности `openrouter.ai`, отличается только домен. Схема подключения приложения описана в [connect-app.md](./connect-app.md):

1. `POST /api/auth/device/code` с `client_id=vegaharness`, пользователь подтверждает код на `https://api.vega.chat/device`.
2. Приложение забирает session-token и выпускает именной ключ `POST /api/v1/keys/vegaharness`.
3. Все запросы идут с `Bearer sk-apivega-...`, плюс `X-Vega-Session` и, по выбору, `X-Vega-Anonymize`.
4. `GET /models` отдаёт только список моделей приложения; шлюз обезличивает, передаёт в OpenRouter и восстанавливает ответ.
5. Выход: `POST /api/v1/keys/vegaharness/revoke`.

Тот же контур уже работает для `officevega`, `vegacode`, `vegacli`, `vegaide`, `vegamedia`, `pion`, `molocode`.

### 5.2. DeepSeek API

Совместимость форматов DeepSeek не изменилась: базовый URL `https://api.deepseek.com` (OpenAI-совместимый режим) и `https://api.deepseek.com/anthropic`, интерфейсы Chat Completions, Anthropic Messages и Responses API, `tools` / `tool_calls`, требование возвращать `reasoning_content` в режиме thinking. Форк добавил исправление совместимости: бюджет рассуждения всегда ограничен `max_tokens`, а `null` в счётчиках usage читается как отсутствие значения.

### 5.3. Фреймворки

LangChain (`ChatDeepSeek`), Pydantic AI, AG2 и Vercel AI SDK работают с DeepSeek API и к форку отношения не имеют. Для VEGA-маршрута достаточно OpenAI-совместимого клиента, потому что запросы идут в OpenRouter-диалекте.

## 6. Примеры использования

- **Кодинг-агент.** Веб-интерфейс или Desktop: вход в аккаунт VEGA, выбор модели из каталога аккаунта, рабочая папка. Это основной сценарий в [README.md](./README.md).
- **Headless-автоматизация.** `dsh --profile headless "задача"` с `VEGA_API_KEY` в окружении. Подходит для CI, но телеметрия сессий при этом не отправляется.
- **Вспомогательный поиск.** Поиск и чтение страниц идут через VEGA и не раздувают контекст сессии: в разговор попадает только извлечённый ответ со ссылками.
- **Оценка.** Для связки «модель плюс harness» нужны инструменты уровня `dsh-eval`; классические eval-фреймворки агентное поведение не измеряют. Оценки из обзора (Alibaba AgentLoop, The New Stack) относятся к upstream dsh, а не к форку.

## 7. Хронология форка

```mermaid
timeline
    title Хронология VEGA Harness
    23.11.2026 : 0.2.5 — слияние с upstream (0.2.3-alpha.1 и alpha.2), брендинг VEGA, локали en/ru
    07.12.2026 : 0.3.0 — аккаунт VEGA, удаление телеметрии DeepSeek, Tier-1 возможности
    08.12.2026 : 0.3.1 — повторы device flow, метаданные /models, лимиты веб-инструментов
    09.12.2026 : 0.3.2 — текущая версия
```

Подробности по версиям — в [CHANGELOG.md](./CHANGELOG.md). Руководства по переходам лежат в [docs/upgrade-guide](./docs/upgrade-guide): для `0.3.0` это смена модели по умолчанию и лимит вывода, для `0.2.5` — модель по умолчанию, удаление телеметрии, постоянные разрешения и бренд в боковой панели.

## 8. Безопасность и ограничения

- [SAFETY.md](./SAFETY.md) прямо называет проект экспериментальным developer preview без аудита безопасности. Он исполняет сгенерированный моделью код, загружает сторонние плагины и имеет доступ к сети, процессам, учётным данным и файлам.
- Песочница, одобрения и ограничения прав снижают риск, но не гарантируют изоляцию.
- Удаление телеметрии уменьшает объём данных, уходящих из процесса, но не делает проект безопасным: запросы к модели и веб-инструментам по-прежнему уходят на `api.vega.chat`.
- PII-щит по умолчанию выключен. Пока пользователь его не включил, персональные данные уходят в запросе как есть.
- Управляемый ключ не показывается пользователю, но хранится в приложении; при компрометации машины он попадает в руки атакующего вместе с доступом к кошельку.
- Рекомендации те же: минимальные права, одноразовая виртуальная машина или контейнер, резервные копии, проверка плагинов и команд перед запуском.

## 9. Вывод и рекомендации

VEGA Harness сохраняет сильные стороны dsh: модульную архитектуру плагинов, журнал сессий, headless-режим и воспроизводимость. Отличие форка — в продуктовой обвязке: единый аккаунт, каталог моделей из белого списка, PII-щит, веб-инструменты на стороне VEGA, русская локаль и отсутствие встроенной телеметрии.

- **Если нужен агент для разработки:** начните с `pnpm dsh web`, войдите в аккаунт VEGA и проверьте поведение на своих задачах в изолированном окружении.
- **Если нужна интеграция:** используйте `api.vega.chat` как OpenRouter-совместимый шлюз; для неинтерактивных сценариев задайте `VEGA_API_KEY`.
- **Если нужно измерять качество:** сравнивайте конфигурации целиком, а не модели по отдельности. Инструменты сообщества сначала проверьте на совместимость с форком.
- **Если важна стабильность:** следите за [CHANGELOG.md](./CHANGELOG.md) и учитывайте, что проект остаётся developer preview.

## 10. Источники

Внутренние:

- [README.md](./README.md), [README.en.md](./README.en.md), [CHANGELOG.md](./CHANGELOG.md), [SAFETY.md](./SAFETY.md), [connect-app.md](./connect-app.md)
- [docs/architecture.md](./docs/architecture.md), [docs/upgrade-guide](./docs/upgrade-guide), [i18n/README.md](./i18n/README.md)
- [packages/bundle/base/cordis.patch.yml](./packages/bundle/base/cordis.patch.yml)
- [packages/credentials/vega-account](./packages/credentials/vega-account/README.md), [packages/llm/llm-vega-account](./packages/llm/llm-vega-account/README.md), [packages/web/web-vega](./packages/web/web-vega/README.md), [packages/client/ui-pii-shield](./packages/client/ui-pii-shield/README.md)

Внешние (из исходного обзора dsh):

- [GitHub - deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness)
- [DeepSeek Harness Architecture](https://deepseek-harness.github.io/deepseek-harness/en/reference)
- [The Open-Sourcing of DeepSeek Harness Opens the Door to Modular, Unbundled AI Agent Infrastructure - InfoQ](https://www.infoq.com/news/2026/08/deep-seek-harness)
- [DeepSeek Harness Evaluation Practice Based on Alibaba Cloud AgentLoop](https://www.alibabacloud.com/blog/deepseek-harness-evaluation-practice-based-on-alibaba-cloud-agentloop_603790)
- [DeepSeek Harness: plugins, core and capability seams | noze](https://www.noze.it/en/insights/deepseek-harness-plugins-and-core)
- [Change Log | DeepSeek API Docs](https://api-docs.deepseek.com/updates/)
- [Using the Responses API | DeepSeek API Docs](https://api-docs.deepseek.com/guides/responses_api)
- [DeepSeek's coding agent is too tidy for its own good - The New Stack](https://thenewstack.io/deepseek-harness-cleanup-benchmark)
- [GitHub - hccccc01333/dsh-eval](https://github.com/hccccc01333/dsh-eval), [GitHub - BiBoyang/dsh-eval-harness](https://github.com/BiBoyang/dsh-eval-harness), [GitHub - chenmzh/deepseek-harness-benchmark](https://github.com/chenmzh/deepseek-harness-benchmark)
