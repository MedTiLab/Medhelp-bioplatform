import { viewers } from '../themes/viewers';
import { editors } from '../themes/editors';
import { analysis } from '../themes/analysis';
import palette from './palette.css?inline';
import './palette.css';

export const preference = 'bioplatform:theme';

export function initialTheme(query: URLSearchParams) {
  let mode = query.get('theme');
  try { mode ??= localStorage.getItem(preference); } catch {}
  // Dark until the user picks light.
  return mode !== 'light';
}

export function applyTheme(id: string, doc: Document, dark: boolean) {
  if (!doc.defaultView || !doc.head || !doc.body || doc.URL === 'about:blank') return;
  const root = doc.documentElement;
  const theme = dark ? 'dark' : 'light';
  if (!doc.getElementById('bp-palette')) {
    root.dataset.bpTool = id;
    const css = doc.createElement('style');
    css.id = 'bp-palette';
    // Screen only. Avoid copying interface rules into print and SVG exports.
    css.textContent = '@media screen {' + palette + `
      /* These open the shared assistant, whose one button is in the bar above every tool. */
      [data-bp-tool=pixelogy] button.ai, [data-bp-tool=flowcyto] .headerAiBtn, [data-bp-tool=sigcurve] .sc-toolbar-assistant-btn,
      [data-bp-tool=bondsmith] .ai-toggle-btn, [data-bp-tool=figsmith] .ai-pill, [data-bp-tool=pstash] button[aria-label="打开助手"] { display:none!important }
    }`;
    doc.head.append(css);
  }
  root.dataset.bpTheme = theme;
  viewers(id,doc,dark);
  editors(id,doc,dark);
  analysis(id,doc,dark);
}
