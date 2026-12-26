import words from '../i18n/pixelogy.terms.zh.json';
import { termsOf } from '../shared/terms';

const term = termsOf(words);
// Regions are called "Lane 3" or "Wand (120 px)" until someone names them.
export const zhTerm = <T,>(value: T): T | string => {
  const numbered = typeof value === 'string' && /^([A-Z][a-z]+) (\d+|\(\d+ px\))$/.exec(value);
  return numbered ? `${term(numbered[1])} ${numbered[2]}` : term(value);
};
