// The module an app imports as 'forge'.
export { state, choice, is, not, invalid, unsaved, installStatus, installError, installedVersion } from '../ir/state.ts';
export { next, back, quit, goTo, retryLanguage, useEnglish, finish, openWithoutInstalling, install, uninstall, openWindow, closeWindow, saveSettings, chooseFile, chooseFolder } from '../ir/state.ts';
export { programRows, programFlag, programText, call, when } from '../ir/state.ts';
export type { State, Choice } from '../ir/state.ts';
// gettext-style translation functions: the text is the English source, the language comes at runtime.
export { __, _x, _n, _nx, sprintf, raw } from '../i18n/message.ts';
export type { Message, Raw } from '../i18n/message.ts';
