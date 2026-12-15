# DeepSeek Harness: исследование

**TL;DR.** DeepSeek Harness (dsh) это открытый агентный рантайм DeepSeek под лицензией MIT. Он вышел в статусе developer preview в августе 2026 года, и его задача состоит в том, чтобы превратить языковую модель в агента, который работает с файлами, командной строкой, сетью и инструментами. Его архитектура построена на принципе «всё является плагином» поверх микроядра Cordis. Вокруг него уже сложилась экосистема инструментов оценки. Проект экспериментальный и не проходил аудит безопасности, поэтому в production его использовать пока не стоит. Ниже разобраны архитектура, интеграция с API, экосистема, сравнение с аналогами и текущие новости.

## 1. Что понимается под термином

DeepSeek Harness описан как открытая агентная обвязка, то есть среда выполнения для автономных AI-агентов, выпущенная в developer preview в августе 2026 года [The Open-Sourcing of DeepSeek Harness Opens the Door to Modular, Unbundled AI Agent Infrastructure - InfoQ](https://www.infoq.com/news/2026/08/deep-seek-harness) [DeepSeek Harness | Explore the limits of intelligence](https://www.deepseek.com/en/harness).

В основе лежит формула «Agent = Model + Harness». Модель задаёт верхнюю границу возможностей, а harness определяет, как эти возможности реализуются на практике. Он связывает рассуждения модели с файловой системой, shell, сетью, субагентами и инструментами, записывает поведение, ограничивает права и решает, что делать при ошибках: повторить, отменить или сжать контекст [DeepSeek Harness Evaluation Practice Based on Alibaba Cloud AgentLoop - Alibaba Cloud Community](https://www.alibabacloud.com/blog/deepseek-harness-evaluation-practice-based-on-alibaba-cloud-agentloop_603790) [基于阿里云 AgentLoop 的 DeepSeek Harness 评测实践-阿里云开发者社区](http://developer.aliyun.com/article/1758156). Без такой обвязки модель остаётся просто языковой моделью, а с ней становится агентом, способным выполнять задачи в реальной среде [基于阿里云 AgentLoop 的 DeepSeek Harness 评测实践-阿里云开发者社区](http://developer.aliyun.com/article/1758156).

Важно различать два значения слова «harness» в экосистеме DeepSeek:

- **Агентный рантайм DeepSeek Harness (dsh)**, о котором идёт речь в основном материале. Официальный репозиторий находится по адресу [GitHub - deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness?_cb=1792378591652).
- **Старые скрипты оценки моделей (eval harness)** в репозиториях DeepSeek-V3 и DeepSeek-R1. Они выпускались вместе с моделями и служили для воспроизведения бенчмарков [DeepSeek's Harness Framework: The Engineering Behind Frontier Model Evaluation | martinuke0's Blog](https://martinuke0.github.io/posts/2026-09-05-deepseek) [GitHub - deepseek-ai/DeepSeek-V3](https://github.com/DeepSeek-AI/DeepSeek-V3).

## 2. Архитектура и компоненты

### Принцип «всё является плагином»

Ключевое архитектурное решение: микроядро Cordis, на которое навешиваются плагины. Плагины добавляют сервисы, типизированные события и обратимые эффекты в общий контекст. Каждая часть продукта, включая адаптер модели, реестр инструментов, журнал сессий и сам agent loop, является плагином и заменяется через конфигурацию. Привилегированного ядра нет, поэтому расширение означает подключение плагина рядом с остальными [DeepSeek Harness Architecture | DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/reference) [deepseek-harness/docs/architecture.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/architecture.md?format=md). Теоретическая основа описана в статье «A Programming Paradigm for Spatiotemporal Composability» [GitHub - deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness?_cb=1792378591652).

Схема взаимодействия компонентов:

```mermaid
flowchart TD
    A["Точки входа: CLI, Web, SDK, ACP"] --> B["Профиль: base, headless, sdk, acp"]
    B --> C["Микроядро Cordis"]
    C --> D["Agent loop"]
    D --> E["LLM-адаптер llm-deepseek"]
    D --> F["Инструменты: файлы, shell, веб, MCP"]
    D --> G["Субагенты, план, todo"]
    D --> H["Session log: append-only журнал"]
    D --> I["Guard: песочница и одобрения"]
```

Схема описывает логическую структуру на основе описанных в документации компонентов. Точные имена пакетов могут отличаться от внутренней реализации.

### Профили и бандлы

Запущенный dsh представляет собой дерево плагинов, которое собирается при загрузке из упорядоченных слоёв. **Профиль** это именованная композиция, для которой доступны шаблоны web, headless, sdk, sdk-minimal и acp. **Бандл** это формат дистрибуции строк конфигурации Cordis и кода [DeepSeek Harness Architecture | DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/reference). Слой dsh-base содержит общие компоненты: модельные адаптеры, инструменты, персистентность, политику песочницы и одобрений, настройки, учётные данные и телеметрию. Поверх него бандлы добавляют веб-приложение, одноразовый headless-runner, JSON-RPC-сервер для SDK и ACP-сервер автоматизации [DeepSeek Harness Architecture | DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/reference) [deepseek-harness/packages/bundle/base/README.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/base/README.md).

### Пакеты

Пакетная структура включает группы core (сессии, промпты, инструменты, агентные сервисы и сам loop), llm (сервис LLM и адаптеры провайдеров), fs, lsp, skill, connector, compaction, context, subagent, todo, plan, guard, mcp, session, telemetry и другие. MCP-серверы подключаются как нативные инструменты [deepseek-harness/packages/README.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/README.md).

### Session log и воспроизводимость

Журнал сессий работает в режиме append-only. В единую траекторию исполнения записываются сообщения пользователя, вызовы инструментов, промежуточные состояния рассуждений, метрики токенов и диспетчеризация субагентов. Это позволяет инспектировать активность, воспроизводить сессию (replay), изолировать ошибки и бенчмаркить поведение модели [The Open-Sourcing of DeepSeek Harness Opens the Door to Modular, Unbundled AI Agent Infrastructure - InfoQ](https://www.infoq.com/news/2026/08/deep-seek-harness) [DeepSeek Harness Architecture | DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/reference).

### Запуск через CLI

Основные команды: `dsh --profile <name>` или `dsh <name>`. Команда `dsh --profile headless "job"` запускает одну сессию и печатает финальный ответ. Также доступны `dsh web`, `dsh --profile sdk`, `dsh --profile acp` и `dsh plugin` для управления плагинами через pnpm [DeepSeek Harness Architecture | DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/reference) [deepseek-harness/apps/cli/README.md at master - GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/README.md).

Базовый профиль включает подключение к DeepSeek, полный набор инструментов (редактирование файлов, shell, веб-поиск, HTTP(S)-fetch, субагенты, задачи и цели), долговечные сессии и политику разрешений по умолчанию. По умолчанию запись файлов ограничена рабочим пространством, а рискованные действия требуют подтверждения [deepseek-harness/packages/bundle/base/README.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/base/README.md).

Точки расширения задокументированы явно. Файл docs/capability-seams.md описывает 56 сервисных строк, из них 26 являются точками расширения («seam») и 29 относятся к core [DeepSeek Harness: plugins, core and capability seams | noze](https://www.noze.it/en/insights/deepseek-harness-plugins-and-core).

## 3. Экосистема репозиториев и инструментов

### Официальные ресурсы

- Репозиторий `deepseek-ai/deepseek-harness` распространяется под MIT и находится в статусе developer preview. В его структуре есть каталоги apps, benchmarks, docs, native, packages, python и website [GitHub - deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness?_cb=1792378591652).
- Документация доступна на сайте deepseek-harness.github.io [GitHub - deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness?_cb=1792378591652).
- Официальные дополнения включают dsh-libreoffice-kit и chat-demo. Их описание приведено в трекере новостей сообщества [GitHub - awesome-deepseekharness/deepseek-official-tracker](https://github.com/awesome-deepseekharness/deepseek-official-tracker). Этот трекер не является официальным ресурсом DeepSeek, а собирает новости из разных источников с пометкой об их достоверности.

### Инструменты оценки (сообщество)

Вокруг dsh сформировался набор инструментов для оценки агентов. Их стоит рассматривать как проекты сообщества, а не как продукты DeepSeek:

- **dsh-eval** — платформа агентной оценки. Она использует benchmark.yaml, headless-оркестрацию, trace-метрики, LLM-судью, парное A/B-сравнение и replay [GitHub - hccccc01333/dsh-eval](https://github.com/hccccc01333/dsh-eval).
- **dsh-eval-harness (BiBoyang)** — регрессионный гейт для плагинов и skills. Он запускает YAML-кейсы на реальном агенте, разбирает session-трейсы и выдаёт вердикт PASS, WARN или FAIL для CI [GitHub - BiBoyang/dsh-eval-harness](https://github.com/BiBoyang/dsh-eval-harness).
- **dsh-eval-harness (LeoGoat2004)** — диагностический плагин. Он относит каждый сбой к одному из слоёв: модели, harness, бенчмарку или окружению, и формирует отдельный HTML-отчёт [GitHub - LeoGoat2004/dsh-eval-harness](https://github.com/LeoGoat2004/dsh-eval-harness).
- **dsh-solar-bench** — прогоны публичных бенчмарков (GSM8K, HumanEval, MMLU-Pro) с фиксированной моделью. Он сравнивает baseline и плагин и имеет лимит расходов [GitHub - lisihao/dsh-solar-bench](https://github.com/lisihao/dsh-solar-bench).
- **deepseek-harness-flow** — визуальный конструктор workflow и мультимодельная лаборатория оценки. Поддерживаются DeepSeek, OpenAI, Anthropic, Google и OpenAI-совместимые маршруты [GitHub - alison-xx/deepseek-harness-flow](https://github.com/alison-xx/deepseek-harness-flow).
- **deepseek-harness-benchmark** — детерминированные бенчмарки на уровне репозитория, которые оценивают всю связку «модель плюс harness», а не модель по её имени [GitHub - chenmzh/deepseek-harness-benchmark](https://github.com/chenmzh/deepseek-harness-benchmark).

### Альтернативные реализации

- **deepseek-harness-rs** — независимая реализация на Rust. За поведенческий референс принята зафиксированная версия DeepSeek Harness [GitHub - xizheyin/deepseek-harness-rs](https://github.com/xizheyin/deepseek-harness-rs).
- **deepseek-harness-rust** от BitFun — Rust-реализация с append-only session log, циклом turn/step и стриминговым адаптером DeepSeek SSE [GitHub - bobleer/deepseek-harness-rust](https://github.com/bobleer/deepseek-harness-rust).

### Интеграция в другие платформы

AMD-AGI/AgentKernelArena запускает upstream CLI dsh в одноразовом headless-профиле командой `dsh --profile headless --patch <patch> --json` с промптом через stdin [AgentKernelArena/agents/deepseek_harness/README.md at main · AMD-AGI/AgentKernelArena · GitHub](https://github.com/AMD-AGI/AgentKernelArena/blob/main/agents/deepseek_harness/README.md).

## 4. Интеграция с API DeepSeek

### Совместимость форматов

API DeepSeek совместим с форматами OpenAI и Anthropic. Базовый URL для OpenAI-совместимого режима: `https://api.deepseek.com`, для Anthropic: `https://api.deepseek.com/anthropic`. Актуальные модели: `deepseek-flash` и `deepseek-v4-pro` [Your First API Call | DeepSeek API Docs](https://api-docs.deepseek.com/quick_start/agent_integrations) [Your First API Call | DeepSeek API Docs](https://api-docs.deepseek.com/).

Доступны три интерфейса: Chat Completions, Anthropic Messages API и, с августа 2026 года, нативная поддержка OpenAI Responses API. Последняя адаптирована под Codex и работает с одной конфигурацией для Codex CLI, десктопного ChatGPT и IDE-расширений [Change Log | DeepSeek API Docs](https://api-docs.deepseek.com/updates/) [Integrate with Codex | DeepSeek API Docs](https://api-docs.deepseek.com/quick_start/agent_integrations/codex) [Using the Responses API | DeepSeek API Docs](https://api-docs.deepseek.com/guides/responses_api?format=md).

### Вызов инструментов

Модель может вызывать внешние функции через параметры `tools` и `tool_calls` [Tool Calls | DeepSeek API Docs](https://api-docs.deepseek.com/guides/tool_calls). В режиме thinking с поддержкой tool use необходимо полностью возвращать `reasoning_content` в последующих запросах, иначе API вернёт ошибку 400 [Thinking Mode | DeepSeek API Docs](https://api-docs.deepseek.com/guides/thinking_mode?full=1). В Chat Completions доступен strict-режим в бета-версии, который гарантирует соответствие JSON-схеме [Chat Completions API | DeepSeek API Docs](https://api-docs.deepseek.com/api/create-chat-completion?nc=1794763500).

В Responses API поддерживаются function-инструменты, `apply_patch` как custom tool, `web_search` для deepseek-v4-pro и client-executed `tool_search` для deepseek-flash. Есть также серверные инструменты `deepseek_web_search` и `deepseek_read_url` [Using the Responses API | DeepSeek API Docs](https://api-docs.deepseek.com/guides/responses_api). В Anthropic-совместимом API доступен `defer_loading` для отложенной загрузки инструментов [Messages API | DeepSeek API Docs](https://api-docs.deepseek.com/api/create-message) [Using the Anthropic API | DeepSeek API Docs](https://api-docs.deepseek.com/guides/anthropic_api?format=md).

### Веб-инструменты

Доступны веб-поиск, «deep thinking search» (поиск в процессе рассуждения) и чтение URL [Web Tools | DeepSeek API Docs](https://api-docs.deepseek.com/guides/web_tools). По данным журнала изменений, 13 ноября 2026 года открыт полный набор application API: веб-поиск, файлы, чтение URL, ASR, TTS и безопасность [Change Log | DeepSeek API Docs](https://api-docs.deepseek.com/updates/).

### Адаптер внутри Harness

Адаптер llm-deepseek регистрируется на сервисе ctx.llm. Он работает с официальным API DeepSeek или с Messages-совместимым шлюзом через baseURL, используя пути /v1/messages и /v1/files. Альтернативный адаптер dsh-llm-pi-ai направляет запросы к другим провайдерам через каталоги pi-ai, и оба адаптера можно подключить одновременно [DeepSeek Harness: plugins, core and capability seams | noze](https://www.noze.it/en/insights/deepseek-harness-plugins-and-core) [deepseek-harness/packages/llm/llm-deepseek/README.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/llm/llm-deepseek/README.md).

### Фреймворки

Для работы с DeepSeek существуют готовые SDK. В LangChain есть ChatDeepSeek с методом bind_tools [ChatDeepSeek | langchain_deepseek](https://reference.langchain.com/python/langchain-deepseek/chat_models/ChatDeepSeek) [ChatDeepSeek integration - Docs by LangChain](https://docs.langchain.com/oss/python/integrations/chat/deepseek). Документация LangChain указывает, что `deepseek-reasoner` (R1) не поддерживает tool calling и structured output, в отличие от `deepseek-chat`. Pydantic AI работает через Chat Completions и Responses API [Querying This Documentation](https://pydantic.dev/docs/ai/models/deepseek), AG2 поддерживает параллельные вызовы инструментов [DeepSeek API Guide | Multi-Agent Framework - AG2](https://docs.ag2.ai/latest/docs/user-guide/models/deepseek-v3), а Vercel AI SDK предоставляет пакет @ai-sdk/deepseek со strict-режимом для tool calls [DeepSeek](https://ai-sdk.dev/providers/ai-sdk-providers/deepseek).

## 5. Примеры использования

- **Кодинг-агент.** Повседневные задачи с кодом выполняются через десктопное приложение или веб-интерфейс [DeepSeek Harness | Explore the limits of intelligence](https://www.deepseek.com/en/harness).
- **Headless-автоматизация.** Одноразовые сессии с сохранением логов подходят для CI и бенчмарков. Так работает AMD AgentKernelArena [deepseek-harness/apps/cli/README.md at master - GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/README.md) [AgentKernelArena/agents/deepseek_harness/README.md at main · AMD-AGI/AgentKernelArena · GitHub](https://github.com/AMD-AGI/AgentKernelArena/blob/main/agents/deepseek_harness/README.md).
- **Оценка плагинов.** dsh-solar-bench сравнивает baseline и плагин на публичных бенчмарках [GitHub - lisihao/dsh-solar-bench](https://github.com/lisihao/dsh-solar-bench). dsh-eval измеряет task success, точность выбора инструментов, токены, задержку, стоимость, pass@1 и pass^k, а также проводит парную статистику [GitHub - hccccc01333/dsh-eval](https://github.com/hccccc01333/dsh-eval).
- **Оценка самого harness.** Практика Alibaba Cloud AgentLoop проводилась на подмножестве из 10 задач terminal-bench 2.1. Задачи выполнялись в самодостаточных контейнерах, а вердикт выносился по финальному состоянию контейнера через программный верификатор с тремя детерминированными оценщиками: outcome, compliance и process. Для связки DeepSeek Harness с Qwen3.7-Plus средний балл составил 0.85, при этом process 0.83, compliance 0.98 и outcome 0.74 [DeepSeek Harness Evaluation Practice Based on Alibaba Cloud AgentLoop - Alibaba Cloud Community](https://www.alibabacloud.com/blog/deepseek-harness-evaluation-practice-based-on-alibaba-cloud-agentloop_603790) [基于阿里云 AgentLoop 的 DeepSeek Harness 评测实践-阿里云开发者社区](http://developer.aliyun.com/article/1758156).
- **Наблюдаемость.** LoongSuite Pilot в Alibaba Cloud AgentLoop собирает трейсы и логи DeepSeek Harness [DeepSeek Harness Evaluation Practice Based on Alibaba Cloud AgentLoop - Alibaba Cloud Community](https://www.alibabacloud.com/blog/deepseek-harness-evaluation-practice-based-on-alibaba-cloud-agentloop_603790).

## 6. Сравнение с аналогичными инструментами

Главное различие заключается в том, что измеряется. Классические eval-фреймворки оценивают модель, а agent harness оценивает работу модели в среде.

### OpenAI Evals

Это фреймворк и открытый реестр evals для LLM и LLM-систем. Eval задаётся реестром: данные в JSONL и YAML-декларация класса eval. Доступны шаблоны match, includes, fuzzy и json_match, а также model-graded оценка по rubric. Для агентных сценариев есть Completion Function Protocol. Запуск выполняется через CLI `oaieval` и `oaievalset` [GitHub - openai/evals](https://github.com/openai/evals) [evals/docs/eval-templates.md at main · openai/evals - GitHub](https://github.com/openai/evals/blob/main/docs/eval-templates.md) [evals/docs/run-evals.md at main · openai/evals · GitHub](https://github.com/openai/evals/blob/main/docs/run-evals.md). По данным источников, hosted Evals API и dashboard перешли в режим только для чтения 31 октября 2026 года и будут закрыты 30 ноября 2026 года [Working with evals | OpenAI API](https://developers.openai.com/api/docs/guides/evals?api-mode=responses) [LLM Evaluation Harness: What It Is, How to Plan One](https://kissmyskills.com/blogs/news/llm-evaluation-harness-guide). Перед планированием миграции стоит проверить эту информацию в официальной документации OpenAI.

### EleutherAI lm-evaluation-harness

Это унифицированный фреймворк few-shot-оценки языковых моделей. В нём есть более 60 академических бенчмарков с сотнями подзадач. Поддерживаются бэкенды transformers, vLLM, GPT-NeoX, Megatron-DeepSpeed и SGLang, а также коммерческие API и GGUF/llama.cpp [GitHub - EleutherAI/lm-evaluation-harness](https://github.com/EleutherAI/lm-evaluation-harness) [lm-evaluation-harness/docs/interface.md at main · EleutherAI/lm-evaluation-harness · GitHub](https://github.com/EleutherAI/lm-evaluation-harness/blob/main/docs/interface.md). Запуск выполняется командой `lm-eval run --model hf --tasks hellaswag` [Quickstart - LM Evaluation Harness](https://lm-evaluation-harness.readthedocs.io/getting_started/quickstart).

### Разница по сути

lm-evaluation-harness и OpenAI Evals работают с документами фиксированного датасета. В них нет трейсов, вызовов инструментов и сессий, поэтому агентное поведение они не измеряют [LLM Evaluation Harness: What It Is, How to Plan One](https://kissmyskills.com/blogs/news/llm-evaluation-harness-guide) [lm-evaluation-harness: A Practical Guide to EleutherAI's LLM Eval Tool](https://futureagi.com/blog/lm-evaluation-harness-guide/). DeepSeek Harness, напротив, является agent harness: средой, в которой модель получает инструкции, инструменты, память, guardrails и сессии и выполняет задачу до результата [Eval Harness, Explained: How Skill Evals Actually Run · Brain](https://trybrain.com/blog/eval-harness-explained). Инструменты dsh-eval, dsh-eval-harness и deepseek-harness-benchmark занимают промежуточное место: они оценивают связку «модель плюс harness», которую классические eval-фреймворки не охватывают [GitHub - hccccc01333/dsh-eval](https://github.com/hccccc01333/dsh-eval) [LLM Evaluation Frameworks Compared: Task Fit and CI Gates](https://evalsml.com/posts/llm-evaluation-frameworks-comparison).

### Старый eval harness DeepSeek-V3

В репозитории DeepSeek-V3 есть скрипты оценки, выпущенные вместе с V2 и V3. Их архитектура включает четыре слоя: задания со скорингом, inference-сервис на vLLM, скрипты и LLM-as-judge для открытых бенчмарков. Это инфраструктура публикации результатов DeepSeek, а не агентный рантайм [DeepSeek's Harness Framework: The Engineering Behind Frontier Model Evaluation | martinuke0's Blog](https://martinuke0.github.io/posts/2026-09-05-deepseek).

## 7. Хронология и новости

```mermaid
timeline
    title Хронология DeepSeek API и Harness
    Октябрь 2025 : DeepSeek-V3.1-Terminus, улучшены агентные возможности
    Декабрь 2025 : DeepSeek-V3.2, chat это non-thinking, reasoner это thinking
    Апрель 2026 : DeepSeek-V4-Pro и V4-Flash через Chat Completions и Anthropic API
    Июль 2026 : старые имена deepseek-chat и deepseek-reasoner отключены 24 июля
    Август 2026 : Responses API для Codex, открытие DeepSeek Harness под MIT
    13 ноября 2026 : полный набор application API
    22 ноября 2026 : релизы v0.2.3-alpha.1 и alpha.2
    28 ноября 2026 : v0.2.3-alpha.3, Computer Use, MCP-коннекторы
    5 декабря 2026 : v0.2.3-alpha.4, возобновление прерванных сессий
```

Хронология основана на журнале изменений DeepSeek и страницах релизов. Обратите внимание, что в некоторых источниках даты пересекаются со сторонними публикациями.

- Журнал изменений DeepSeek фиксирует переход на V4-Pro и V4-Flash в апреле 2026 года, а также отключение старых имён моделей 24 июля 2026 года [Change Log | DeepSeek API Docs](https://api-docs.deepseek.com/updates/).
- Модель `deepseek-flash` сейчас обслуживается DeepSeek-V4.1-Flash-1017. Legacy-имена deepseek-v4-flash и deepseek-v4-vision-exp принимаются, но модели выведены из эксплуатации [Your First API Call | DeepSeek API Docs](https://api-docs.deepseek.com/) [Change Log | DeepSeek API Docs](https://api-docs.deepseek.com/updates/).
- Релиз v0.2.3-alpha.3 от 28 ноября 2026 года добавил голосовой ввод и чтение через облако DeepSeek, предпросмотр Office, IM-плагин, Computer Use, MCP-коннекторы, pi-ai model routes и cordis_inspect в SDK [Release v0.2.3-alpha.3 · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.3).
- Релиз v0.2.3-alpha.4 от 5 декабря 2026 года принёс экспериментальный плагин возобновления прерванных сессий, функцию архивирования всех сессий, ускорение загрузки интерфейса, переработку распространения событий Cordis ctx.emit и dsh-upgrade-plugin [Release v0.2.3-alpha.4 · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.4).
- Полный список релизов доступен на странице [Releases · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/releases).

### Независимая оценка

Статья The New Stack описывает результаты harness в coding-agent leaderboard, где участвовали 10 harness с одними и теми же моделями. По пяти оценкам DeepSeek Harness занял статистически первое место. На Terminal-Bench, однако, он оказался шестым. Причина: встроенная привычка агента завершать фоновые процессы после задачи ломает три задачи, которым эти процессы должны работать. Из 36 попыток с DeepSeek-V4.1-Flash и GLM-5.3-Flash успешными оказались 2, тогда как у OpenCode, Pi и Hermes Agent результат составил 36 из 36 [DeepSeek’s coding agent is too tidy for its own good — and benchmarks are punishing it - The New Stack](https://thenewstack.io/deepseek-harness-cleanup-benchmark). Это важный сигнал: harness, который аккуратно убирает за собой, может проигрывать задачам, где фоновые процессы нужны.

### Сторонние бенчмарки моделей

Для контекста ниже приведены сторонние оценки моделей DeepSeek, которые проводились до появления Harness:

- В Aider-бенчмарке конфигурация «R1 architect + V3 editor» показала pass_rate_2 59.1% при стоимости 6.33 USD на 225 кейсов [Added DeepSeek R1 + DeepSeek V3 benchmark by serialx · Pull Request #2998 · Aider-AI/aider · GitHub](https://github.com/Aider-AI/aider/pull/2998).
- Систематическая оценка function calling у DeepSeek V3 дала 81.5% против 96.5% у Qwen Plus [DeepSeek V3 Function Calling Agent Performance · Issue #1108 · deepseek-ai/DeepSeek-V3 · GitHub](https://github.com/deepseek-ai/DeepSeek-V3/issues/1108). Это пользовательская оценка, и её методику стоит проверить самостоятельно.
- METR отмечал, что R1 «немногим лучше V3» на автономных задачах. Модель с 50-процентной вероятностью успеха справлялась с задачами, которые эксперту занимают около 35 минут [Details about METR's preliminary evaluation of DeepSeek-R1](https://evaluations.metr.org/deepseek-r1-report).

### Специфика R1 для агентных обвязок

Для агентных обвязок с R1 рекомендуется отделять канал `<think>` от исполняемых tool calls. Также рекомендуются детерминированные циклы с обратной связью, например temperature 0.6 и max tokens не менее 8192 [DeepSeek-R1 & Eval Harness Best Practices: Chain-of-Thought with Agent Tool Scaffolding - Deepseek Harness](https://deepseekharness.dev/blog/deepseek-r1-eval-harness). Для self-hosted развёртывания в SGLang используется reasoning-parser deepseek-r1 и tool-call-parser deepseekv3 [DeepSeek-R1 - SGLang Documentation](https://docs.sglang.io/cookbook/autoregressive/DeepSeek/DeepSeek-R1). Сайт deepseekharness.dev не является официальным ресурсом DeepSeek, поэтому его рекомендации стоит сверять с документацией API.

## 8. Безопасность и ограничения

Официальный документ SAFETY.md прямо указывает, что проект находится в статусе экспериментального developer preview. Он не проходил аудит безопасности и не должен считаться production-ready. Harness может исполнять код, сгенерированный моделью, загружать сторонние плагины и иметь доступ к сети, процессам, учётным данным и файлам. Рекомендуется минимальный набор привилегий, одноразовая виртуальная машина или контейнер и резервное копирование [deepseek-harness/SAFETY.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/SAFETY.md).

На практике это означает следующее:

- Запускайте dsh в изолированном окружении, а не на рабочей машине с доступом к продовым ключам.
- Проверяйте сторонние плагины перед установкой, так как они получают доступ к той же среде.
- Для CI используйте headless-профиль с ограниченными правами и фиксированной версией.
- Учитывайте, что многие сторонние репозитории и статьи о dsh появились недавно и не проверены независимо.

## 9. Вывод и рекомендации

DeepSeek Harness представляет собой модульный агентный рантайм с хорошо продуманной архитектурой плагинов, журналом сессий и поддержкой headless-режима. API DeepSeek при этом стал заметно ближе к экосистеме агентов: появились Responses API, Anthropic-совместимость, веб-инструменты и функции для вызова инструментов. Вокруг проекта быстро выросла экосистема оценки, что важно, потому что агентные конфигурации нужно сравнивать как целое.

Для разных задач я бы рекомендовала следующее:

- **Если нужен агент для разработки:** начните с официального CLI в изолированном окружении и проверьте поведение на своих задачах.
- **Если нужна интеграция:** используйте OpenAI-совместимый или Anthropic-совместимый API, а также Responses API для Codex.
- **Если нужно измерять качество:** комбинируйте lm-evaluation-harness для модели и dsh-eval или deepseek-harness-benchmark для агентной связки.
- **Если важна стабильность:** следите за статусом developer preview и релизами, а также учитывайте результаты независимых бенчмарков.

Если хотите, я могу подготовить пошаговый план установки dsh в изолированном окружении, пример headless-запуска или шаблон теста для вашей задачи.

## References

- [The Open-Sourcing of DeepSeek Harness Opens the Door to Modular, Unbundled AI Agent Infrastructure - InfoQ](https://www.infoq.com/news/2026/08/deep-seek-harness)
- [DeepSeek Harness | Explore the limits of intelligence](https://www.deepseek.com/en/harness)
- [DeepSeek Harness Evaluation Practice Based on Alibaba Cloud AgentLoop - Alibaba Cloud Community](https://www.alibabacloud.com/blog/deepseek-harness-evaluation-practice-based-on-alibaba-cloud-agentloop_603790)
- [基于阿里云 AgentLoop 的 DeepSeek Harness 评测实践-阿里云开发者社区](http://developer.aliyun.com/article/1758156)
- [GitHub - deepseek-ai/deepseek-harness](https://github.com/deepseek-ai/deepseek-harness?_cb=1792378591652)
- [DeepSeek's Harness Framework: The Engineering Behind Frontier Model Evaluation | martinuke0's Blog](https://martinuke0.github.io/posts/2026-09-05-deepseek)
- [GitHub - deepseek-ai/DeepSeek-V3](https://github.com/DeepSeek-AI/DeepSeek-V3)
- [DeepSeek Harness Architecture | DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/en/reference)
- [deepseek-harness/docs/architecture.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/architecture.md?format=md)
- [deepseek-harness/packages/bundle/base/README.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/base/README.md)
- [deepseek-harness/packages/README.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/README.md)
- [deepseek-harness/apps/cli/README.md at master - GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/README.md)
- [DeepSeek Harness: plugins, core and capability seams | noze](https://www.noze.it/en/insights/deepseek-harness-plugins-and-core)
- [GitHub - awesome-deepseekharness/deepseek-official-tracker](https://github.com/awesome-deepseekharness/deepseek-official-tracker)
- [GitHub - hccccc01333/dsh-eval](https://github.com/hccccc01333/dsh-eval)
- [GitHub - BiBoyang/dsh-eval-harness](https://github.com/BiBoyang/dsh-eval-harness)
- [GitHub - LeoGoat2004/dsh-eval-harness](https://github.com/LeoGoat2004/dsh-eval-harness)
- [GitHub - lisihao/dsh-solar-bench](https://github.com/lisihao/dsh-solar-bench)
- [GitHub - alison-xx/deepseek-harness-flow](https://github.com/alison-xx/deepseek-harness-flow)
- [GitHub - chenmzh/deepseek-harness-benchmark](https://github.com/chenmzh/deepseek-harness-benchmark)
- [GitHub - xizheyin/deepseek-harness-rs](https://github.com/xizheyin/deepseek-harness-rs)
- [GitHub - bobleer/deepseek-harness-rust](https://github.com/bobleer/deepseek-harness-rust)
- [AgentKernelArena/agents/deepseek_harness/README.md at main · AMD-AGI/AgentKernelArena · GitHub](https://github.com/AMD-AGI/AgentKernelArena/blob/main/agents/deepseek_harness/README.md)
- [Your First API Call | DeepSeek API Docs](https://api-docs.deepseek.com/quick_start/agent_integrations)
- [Your First API Call | DeepSeek API Docs](https://api-docs.deepseek.com/)
- [Change Log | DeepSeek API Docs](https://api-docs.deepseek.com/updates/)
- [Integrate with Codex | DeepSeek API Docs](https://api-docs.deepseek.com/quick_start/agent_integrations/codex)
- [Using the Responses API | DeepSeek API Docs](https://api-docs.deepseek.com/guides/responses_api?format=md)
- [Tool Calls | DeepSeek API Docs](https://api-docs.deepseek.com/guides/tool_calls)
- [Thinking Mode | DeepSeek API Docs](https://api-docs.deepseek.com/guides/thinking_mode?full=1)
- [Chat Completions API | DeepSeek API Docs](https://api-docs.deepseek.com/api/create-chat-completion?nc=1794763500)
- [Using the Responses API | DeepSeek API Docs](https://api-docs.deepseek.com/guides/responses_api)
- [Messages API | DeepSeek API Docs](https://api-docs.deepseek.com/api/create-message)
- [Using the Anthropic API | DeepSeek API Docs](https://api-docs.deepseek.com/guides/anthropic_api?format=md)
- [Web Tools | DeepSeek API Docs](https://api-docs.deepseek.com/guides/web_tools)
- [deepseek-harness/packages/llm/llm-deepseek/README.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/llm/llm-deepseek/README.md)
- [ChatDeepSeek | langchain_deepseek](https://reference.langchain.com/python/langchain-deepseek/chat_models/ChatDeepSeek)
- [ChatDeepSeek integration - Docs by LangChain](https://docs.langchain.com/oss/python/integrations/chat/deepseek)
- [Querying This Documentation](https://pydantic.dev/docs/ai/models/deepseek)
- [DeepSeek API Guide | Multi-Agent Framework - AG2](https://docs.ag2.ai/latest/docs/user-guide/models/deepseek-v3)
- [DeepSeek](https://ai-sdk.dev/providers/ai-sdk-providers/deepseek)
- [GitHub - openai/evals](https://github.com/openai/evals)
- [evals/docs/eval-templates.md at main · openai/evals - GitHub](https://github.com/openai/evals/blob/main/docs/eval-templates.md)
- [evals/docs/run-evals.md at main · openai/evals · GitHub](https://github.com/openai/evals/blob/main/docs/run-evals.md)
- [Working with evals | OpenAI API](https://developers.openai.com/api/docs/guides/evals?api-mode=responses)
- [LLM Evaluation Harness: What It Is, How to Plan One](https://kissmyskills.com/blogs/news/llm-evaluation-harness-guide)
- [GitHub - EleutherAI/lm-evaluation-harness](https://github.com/EleutherAI/lm-evaluation-harness)
- [lm-evaluation-harness/docs/interface.md at main · EleutherAI/lm-evaluation-harness · GitHub](https://github.com/EleutherAI/lm-evaluation-harness/blob/main/docs/interface.md)
- [Quickstart - LM Evaluation Harness](https://lm-evaluation-harness.readthedocs.io/getting_started/quickstart)
- [lm-evaluation-harness: A Practical Guide to EleutherAI's LLM Eval Tool](https://futureagi.com/blog/lm-evaluation-harness-guide/)
- [Eval Harness, Explained: How Skill Evals Actually Run · Brain](https://trybrain.com/blog/eval-harness-explained)
- [LLM Evaluation Frameworks Compared: Task Fit and CI Gates](https://evalsml.com/posts/llm-evaluation-frameworks-comparison)
- [Release v0.2.3-alpha.3 · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.3)
- [Release v0.2.3-alpha.4 · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.2.3-alpha.4)
- [Releases · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/releases)
- [DeepSeek’s coding agent is too tidy for its own good — and benchmarks are punishing it - The New Stack](https://thenewstack.io/deepseek-harness-cleanup-benchmark)
- [Added DeepSeek R1 + DeepSeek V3 benchmark by serialx · Pull Request #2998 · Aider-AI/aider · GitHub](https://github.com/Aider-AI/aider/pull/2998)
- [DeepSeek V3 Function Calling Agent Performance · Issue #1108 · deepseek-ai/DeepSeek-V3 · GitHub](https://github.com/deepseek-ai/DeepSeek-V3/issues/1108)
- [Details about METR's preliminary evaluation of DeepSeek-R1](https://evaluations.metr.org/deepseek-r1-report)
- [DeepSeek-R1 & Eval Harness Best Practices: Chain-of-Thought with Agent Tool Scaffolding - Deepseek Harness](https://deepseekharness.dev/blog/deepseek-r1-eval-harness)
- [DeepSeek-R1 - SGLang Documentation](https://docs.sglang.io/cookbook/autoregressive/DeepSeek/DeepSeek-R1)
- [deepseek-harness/SAFETY.md at master · deepseek-ai/deepseek-harness · GitHub](https://github.com/deepseek-ai/deepseek-harness/blob/master/SAFETY.md)