/** `approval` namespace dictionaries. */


/** Approval dictionary key union. */
export type ApprovalKey = keyof typeof zh

/** English dictionary, checked against the Chinese key set. */
export const en = {
  waiting: 'Waiting for approval',
  'detail.aria': 'Approval details',
  escalation: 'Tool {toolName} requests privileged execution',
  reject: 'Reject',
  allow: 'Allow',
  allowOnce: 'Allow once',
  rememberChoice: 'Remember my choice',
  rememberChoiceForApp: 'Remember my choice for this app',
  allowAlways: 'Always allow',
  alwaysScope: 'Always allow applies only to this exact command in this workspace.',
  grantsTitle: 'Approval grants',
  grantsDescription: 'Commands here run without asking again only when the workspace, tool, command, working directory, and sandbox target all match exactly.',
  grantsLoading: 'Loading approval grants',
  grantsEmpty: 'No persistent approval grants.',
  grantsLoadError: 'Approval grants could not be loaded.',
  grantsRevokeError: 'The approval grant could not be revoked.',
  refresh: 'Refresh',
  revoke: 'Revoke',
  revoking: 'Revoking…',
  grantTool: 'Tool',
  grantWorkspace: 'Workspace',
  grantWorkdir: 'Working directory',
  grantSandbox: 'Sandbox',
} satisfies Record<ApprovalKey, string>





/** Russian dictionary, checked against the English keys. */
export const ru = {
  waiting: 'Ожидание одобрения',
  'detail.aria': 'Детали утверждения',
  escalation: 'Инструмент {toolName} запрашивает привилегированное выполнение',
  reject: 'Отклонить',
  allow: 'Разрешить',
  allowOnce: 'Разрешить один раз',
  rememberChoice: 'Запомнить мой выбор',
  rememberChoiceForApp: 'Запомнить мой выбор для этого приложения',
  allowAlways: 'Всегда разрешать',
  alwaysScope: '«Всегда разрешать» применяется только к этой точной команде в этом рабочем каталоге.',
  grantsTitle: 'Разрешения',
  grantsDescription: 'Команды из этого списка выполняются без повторного запроса только при точном совпадении рабочего каталога, инструмента, команды, рабочей папки вызова и целевого режима песочницы.',
  grantsLoading: 'Загрузка разрешений',
  grantsEmpty: 'Постоянных разрешений нет.',
  grantsLoadError: 'Не удалось загрузить разрешения.',
  grantsRevokeError: 'Не удалось отозвать разрешение.',
  refresh: 'Обновить',
  revoke: 'Отозвать',
  revoking: 'Отзывается…',
  grantTool: 'Инструмент',
  grantWorkspace: 'Рабочий каталог',
  grantWorkdir: 'Папка вызова',
  grantSandbox: 'Песочница',
} satisfies Record<keyof typeof en, string>
