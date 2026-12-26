// Pixelogy's ⌘K list, in the form the assistant looks things up in.
import { useSharedCommands, type Command } from '../shared/commands';

const rate = (c: Command, query: string) => {
  const label = c.label.toLowerCase(), q = query.trim().toLowerCase();
  return label === q || label.startsWith(`${q} · `) ? 100 : label.includes(q) ? 70 : -1;
};
export function usePaletteCommands(actions: [string, string, () => void][]) {
  useSharedCommands(actions.map(([label, group, run]) => ({ id: `${group}|${label}`, group, label, keywords: '', run })), rate);
}
