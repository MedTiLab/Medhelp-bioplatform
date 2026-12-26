import { createElement } from 'react';
import './switcher';

export function ToolSwitcher({ current }: { current: string }) {
  return createElement('bp-tools', { current });
}
