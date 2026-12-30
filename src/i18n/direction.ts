// Which way a language is written. Mirrored in C++ (rtl_tag, i18n.cpp) and in the preview (forgeIsRtl), all three
// tested against the "direction" vectors of test/fixtures/i18n/vectors.json.
import { normalizeTag } from './locale.ts';

const RTL_SCRIPTS = ['Arab', 'Hebr', 'Thaa', 'Nkoo', 'Syrc', 'Adlm', 'Rohg'];
const RTL_LANGUAGES = ['ar', 'arc', 'ckb', 'dv', 'fa', 'he', 'iw', 'ji', 'ks', 'lrc', 'mzn', 'ps', 'sd', 'syr', 'ug', 'ur', 'yi'];

// A script subtag decides; without one, the language does.
export function isRtl(tag: string): boolean {
  const normalized = normalizeTag(tag);
  if (normalized === undefined) return false;
  const [language, ...rest] = normalized.split('-');
  const script = rest.find((part) => part.length === 4);
  return script === undefined ? RTL_LANGUAGES.includes(language) : RTL_SCRIPTS.includes(script);
}
