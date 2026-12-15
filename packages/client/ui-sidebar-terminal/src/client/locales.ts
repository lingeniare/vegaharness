/** Copy owned by the sidebar terminal feature. */
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    sidebarTerminal: keyof typeof zh
  }
}


/** English terminal copy. */
export const en = {
  'shortcut.noSession': 'Select a session first',
  recoveryFailed: 'Terminal recovery failed: {message}', retryRecovery: 'Retry terminal recovery',
  shell: 'Choose shell', shellLoading: 'Loading shells…', shellEmpty: 'No shells available', description: 'Run commands in the Session workspace',
  title: 'Terminal', new: 'New terminal', loading: 'Reading terminal environment…', creating: 'Starting…',
  connecting: 'Connecting…', disconnected: 'Disconnected.', reconnect: 'Reconnect',
  readonly: 'This view is read-only.', control: 'Take control',
  closed: 'Terminal closed.', exited: 'Process exited ({code})', failed: 'Terminal error: {message}',
  rename: 'Terminal name', unavailable: 'Unavailable', retry: 'Retry',
  cleanupFailed: 'Terminal “{title}” could not be ended: {message}',
  missingTerminal: 'This terminal no longer exists. Open a new terminal.',
  inputFull: 'The input buffer is full. Reconnect and try again.',
  attachmentEnded: 'The terminal connection ended. Reconnect to continue.',
  invalidOutput: 'The terminal screen could not be received. Reconnect to recover it.',
  terminalLimit: 'The terminal limit has been reached. Close unused terminals and try again. Exited terminals also count toward the limit.',
  'badge.agent': 'Agent', 'badge.agentHint': 'Opened by the agent. Typing here takes over; the agent can then only read it until you hand it back.',
  'badge.sandbox': 'Sandbox',
  'badge.readOnlyHint': "Commands run in the agent's read-only sandbox, including commands you type here.",
  'badge.workspaceWriteHint': "Commands run in the agent's workspace sandbox, including commands you type here.",
  'handBack.action': 'Hand back to agent', 'handBack.hint': 'The agent can type into this terminal again; typing here takes over once more.',
  'handBack.confirmTitle': 'Hand this terminal back to the agent?',
  'handBack.confirmBody': "A program may be running in this terminal. After you hand it back, the agent's input goes straight to that program.",
  'handBack.cancel': 'Cancel', 'handBack.close': 'Close',
} satisfies Record<keyof typeof zh, string>





/** Russian dictionary, checked against the English keys. */
export const ru = {
  'shortcut.noSession': 'Сначала выберите сеанс',
  recoveryFailed: 'Восстановление терминала не удалось: {message}', retryRecovery: 'Повторить попытку восстановления терминала',
  shell: 'Выбрать оболочку', shellLoading: 'Загрузка снарядов…', shellEmpty: 'Нет доступных ракушек', description: 'Запуск команд в рабочей области сеанса',
  title: 'Терминал', new: 'Новый терминал', loading: 'Чтение среды терминала…', creating: 'Начало…',
  connecting: 'Подключение…', disconnected: 'Отключено.', reconnect: 'Восстановить соединение',
  readonly: 'Это представление доступно только для чтения.', control: 'Возьмите под свой контроль',
  closed: 'Терминал закрыт.', exited: 'Процесс завершен ({code})', failed: 'Ошибка терминала: {message}',
  rename: 'Имя терминала', unavailable: 'Недоступно', retry: 'Повторить',
  cleanupFailed: 'Терминал «{title}» не удалось завершить: {message}',
  missingTerminal: 'Этого терминала больше не существует. Откройте новый терминал.',
  inputFull: 'Входной буфер заполнен. Подключитесь и повторите попытку.',
  attachmentEnded: 'Терминальное соединение завершилось. Подключитесь повторно, чтобы продолжить.',
  invalidOutput: 'Не удалось получить экран терминала. Повторно подключитесь, чтобы восстановить его.',
  terminalLimit: 'Достигнут лимит терминала. Закройте неиспользуемые терминалы и повторите попытку. Вышедшие терминалы также учитываются в лимите.',
  'badge.agent': 'Агент', 'badge.agentHint': 'Открыт агентом. Если вы начнёте вводить здесь, управление перейдёт к вам; пока вы не вернёте терминал, агент сможет только читать его.',
  'badge.sandbox': 'Песочница',
  'badge.readOnlyHint': 'Команды выполняются в песочнице агента только для чтения, включая команды, которые вы вводите здесь.',
  'badge.workspaceWriteHint': 'Команды выполняются в песочнице рабочей области агента, включая команды, которые вы вводите здесь.',
  'handBack.action': 'Вернуть агенту', 'handBack.hint': 'Агент снова сможет вводить команды в этот терминал; если вы начнёте вводить здесь, управление опять перейдёт к вам.',
  'handBack.confirmTitle': 'Вернуть этот терминал агенту?',
  'handBack.confirmBody': 'Возможно, в этом терминале выполняется программа. После возврата ввод агента будет поступать прямо в неё.',
  'handBack.cancel': 'Отмена', 'handBack.close': 'Закрыть',
} satisfies Record<keyof typeof en, string>
