// Shortcut letters in translatable texts: "&x" marks x (Alt+x on Windows and Linux) and "&&" is one "&". An "&"
// before a space or at the end only joins words. Only messages are read this way: data and raw() texts never are.
// Mirrored in C++ (i18n.hpp) and in the preview (forgePlainText), tested against the "mnemonic" vectors.

const MARK = /&&|&(?=[^\s&])/;

export function hasMnemonics(messages: { text: string; plural?: string }[]): boolean {
  return messages.some((m) => MARK.test(m.text) || MARK.test(m.plural ?? ''));
}

// The text without the marks: "(&N)", how some languages add a Latin letter, goes away whole.
export function plainText(text: string): string {
  return text.replace(/ ?\(&[^\s&]\)|&(&)|&(?=[^\s&])/g, (_, amp: string | undefined) => amp ?? '');
}
