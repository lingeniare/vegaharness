# Как работают обновления VEGA Harness Desktop

Документ описывает, откуда приложение берёт обновления, как их проверяет, скачивает и ставит, и что нужно настроить на сервере.

## Два независимых источника

| Что | Где берётся | Настройка |
| --- | --- | --- |
| Файлы обновлений (YAML и установщики) | GitHub Releases репозитория `lingeniare/vegaharness` | `DSH_DESKTOP_UPDATE_PROVIDER=github`, `DSH_DESKTOP_UPDATE_GITHUB_REPO=lingeniare/vegaharness` |
| Политика обязательных обновлений | Сервер `https://getmyai.io` | `DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN=https://getmyai.io` |

Страница `getmyai.io/vega-harness/releases` сама по себе обновления не раздаёт. Приложение её не читает. Для обновлений файлы берутся с GitHub Releases.

Старый вариант (`generic`, файлы на объектном хранилище с доменом из `DOWNLOAD_*_ORIGIN`) оставлен для совместимости.

## Обычное обновление

Код: [update-coordinator.ts](../src/update-coordinator.ts), [update-schedule.ts](../src/update-schedule.ts), [provider.ts](../src/updates/electron-updater/provider.ts).

1. **Проверка (`check`).** Приложение скачивает YAML-файл канала (`stable.yml`, `nightly.yml` или `develop.yml`, для macOS ещё `*-mac.yml`) и сравнивает версию по semver. Новая версия должна быть больше текущей. В запрос добавляются заголовки `x-client-*`: канал, версия, платформа, архитектура и постоянный ID устройства.
2. **Загрузка (`download`).** Только после подтверждения пользователя. Автозагрузка выключена.
3. **Установка (`install`).** Тоже только после подтверждения. Перед перезапуском ждутся активные задачи, и только потом вызывается `quitAndInstall`. Во время установки переключать канал нельзя.

Проверка идёт по таймеру: по умолчанию раз в 10 минут (`DSH_DESKTOP_UPDATE_CHECK_INTERVAL_MS`) со случайным разбросом ±20%. После ошибки интервал растёт, но не больше `DSH_DESKTOP_UPDATE_CHECK_MAX_BACKOFF_MS` (по умолчанию 1 час). Дополнительно проверка запускается при возврате в окно, при resume системы и после смены канала.

Обновления работают только в собранной версии, где есть `app-update.yml`. В режиме разработки проверка завершится ошибкой.

## Обязательные обновления (политика)

Код: [mandatory-update-policy.ts](../src/mandatory-update-policy.ts), [desktop-policy-environment.mjs](../scripts/desktop-policy-environment.mjs).

Приложение делает анонимный запрос:

```
GET https://getmyai.io/api/v0/check_client_update?scenario=<причина>
```

- Куки не передаются. Редиректы запрещены (`redirect: error`): ответ 301 или 302 считается ошибкой.
- Заголовки: `x-client-update-channel`, `x-client-arch`, `x-client-bundled-dsh-version`, `x-client-locale`, `x-client-timezone-offset` и платформенные заголовки.

### Ответы сервера

**Обновление не нужно.** HTTP 2xx и тело строго:

```json
{"code":0,"data":{"biz_code":0,"biz_data":null}}
```

**Обновление обязательно.** Код `40005`:

```json
{
  "code": 40005,
  "data": {
    "show_content": {
      "title": "Нужно обновить VEGA Harness",
      "detail": "Установите версию 1.2.3 или новее, чтобы продолжить работу."
    },
    "desktop_app_link": "https://getmyai.io/vega-harness/releases"
  }
}
```

Ограничения: `title` до 256 символов, `detail` до 16384, `desktop_app_link` до 2048 символов и только HTTPS на разрешённом origin (по умолчанию `https://getmyai.io`).

**Ошибка.** Ошибка сети, не-JSON, неизвестный код или любой другой ответ считаются сбоем проверки. Уже включённая блокировка при этом не снимается, но новая не придёт, пока сервер не заработает.

## Настройка сборки для продакшена

В `.env` для релиза:

```
DSH_DESKTOP_AUTO_UPDATE_ENV=production
DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN=https://getmyai.io
DSH_DESKTOP_MANDATORY_UPDATE_CONFIG=
```

Правила сборки:

- Origin задаётся только как `https://хост`, без пути, параметров и логина.
- В продакшене нельзя задавать `allowedAuthOrigins`, `origin` и `authentication` внутри `DSH_DESKTOP_MANDATORY_UPDATE_CONFIG`. Сборка выдаст ошибку.
- `allowedAuthOrigins` относится только к тестовой сборке (`DSH_DESKTOP_AUTO_UPDATE_ENV=test`).

## Проверка сервера

```powershell
curl.exe -i "https://getmyai.io/api/v0/check_client_update?scenario=manual" -H "x-client-update-channel: stable" -H "x-client-arch: x64" -H "x-client-bundled-dsh-version: 1.0.0"
```

Ожидается статус `200`, `Content-Type: application/json` и тело `{"code":0,"data":{"biz_code":0,"biz_data":null}}`. Для блокирующего сценария проверьте ответ с кодом `40005`, у которого `desktop_app_link` начинается с `https://getmyai.io`.

## Текущее состояние

На момент написания `https://getmyai.io/api/v0/check_client_update` и `https://vega.codes/api/v0/check_client_update` оба отвечают 404. Пока эндпоинта нет, программа не получит решение о блокирующем обновлении.

Порядок действий:

1. Поднять эндпоинт на `getmyai.io` по контракту выше.
2. Проверить его командой из раздела «Проверка сервера».
3. Только после этого выпускать сборку с `DSH_DESKTOP_MANDATORY_UPDATE_PROD_ORIGIN=https://getmyai.io`.

## Открытые вопросы

- Контактная форма по-прежнему указывает на `https://vega.codes/feedback` ([contact-config.ts](../../../packages/client/ui-settings-account/src/contact-config.ts)). Нужно решить, где будет форма обратной связи.
