// Tools show some of their internal names as they are ("points_mean_sd"). They stay the same in
// the data, in files and in exported code; only what is on screen reads in Chinese.
export const termsOf = (words: Record<string, string>) => <T,>(value: T): T | string =>
  typeof value === 'string' ? words[value.replace(/[_-]/g, ' ').toLowerCase()] ?? value : value;
