
/** English labels checked against the bottom-panel dictionary. */
export const en: Record<keyof typeof zh, string> = {
  title: 'NodeJS inspector',
  toggle: 'Toggle NodeJS inspector',
  close: 'Collapse',
  resize: 'Resize NodeJS inspector panel',
  frameTitle: 'NodeJS inspector',
  tabsLabel: 'Developer tools views',
  tabError: 'This tab failed to render.',
  panelError: 'This panel failed to render.',
  retry: 'Retry',
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Shared Inspector frontend copy. */
    inspectorPanel: keyof typeof zh
  }
}





/** Russian dictionary, checked against the English keys. */
export const ru = {
  title: 'NodeJS инспектор',
  toggle: 'Переключить инспектор NodeJS',
  close: 'Свернуть',
  resize: 'Изменение размера панели инспектора NodeJS',
  frameTitle: 'NodeJS инспектор',
  tabsLabel: 'Представления инструментов разработчика',
  tabError: 'Не удалось отобразить эту вкладку.',
  panelError: 'Не удалось отобразить эту панель.',
  retry: 'Повторить',
} satisfies Record<keyof typeof en, string>
