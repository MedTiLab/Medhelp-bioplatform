import {onlineDemo} from '../shared/edition.ts';
// What a tool page and the shared frame tell each other. Both are served from the same
// address, so the frame hands the tool plain functions instead of passing messages.

export interface Fact { text: string; note?: string; warn?: boolean }
export interface Option { id: string; name: string; value?: string; left?: string; right?: string; current: boolean }
export interface Question { id: string; title: string; why: string; options: Option[]; hint: string }
export interface ToolAction { id: string; label: string; note?: string }
export interface Reply { text: string; choices?: ToolAction[]; details?:Record<string,unknown>; picture?:string }

export interface ToolState {
  open: boolean;
  nativePanelOpen?: boolean;
  dark: boolean;
  /** The tool picked light or dark to suit its data, which says nothing about the other tools. */
  ownLook?: boolean;
  colors: Record<string, string>;
  subject: string;
  facts: Fact[];
  summary: string[];
  question: Question | null;
  canUndo: boolean;
  /** Goes up by one with every change to the data, so an old "undo" can tell it is out of date. */
  revision: number;
  busy: boolean;
}

export interface ToolOperation {
  readOnly?: boolean;
  name: string;
  description: string;
  inputSchema: Record<string,unknown>;
}
// An upstream Copilot run belongs to its own editor. Keep the executable
// callback out of model tool menus, external MCP requests and saved messages.
export interface CopilotRun {
  label:string;
  execute(signal:AbortSignal,access:'confirm'|'direct',sharePage:boolean):Promise<Reply>;
}
export interface NativeCopilot {
  listen(submit:(text:string,run:CopilotRun)=>boolean):()=>void;
}
export interface ToolApi {
  copilot?:NativeCopilot;
  /** Structured operations offered by the current workspace, separate from palette commands. */
  operations?(): ToolOperation[];
  inspect?(): Record<string,unknown>;
  /** Recheck after asynchronous preparation, immediately before changing native data. */
  invoke?(name:string, args:Record<string,unknown>, shouldCancel?:()=>boolean): Promise<Reply>;
  setOpen(open: boolean): void;
  setDark(dark: boolean): void;
  choose(questionId: string, optionId: string): string;
  say(text: string): Promise<Reply> | Reply;
  /** List fresh, page-specific actions. Their ids are opaque, never code or selectors supplied by an agent. */
  actions(): ToolAction[];
  run(choiceId: string): Promise<Reply>;
  undo(): void;
  /** Opens the tool's own panel, so nothing it could already do gets lost. */
  openNative(panel: string): void;
  panels: { id: string; label: string }[];
  /** Opens files another tool made, and answers with what came of it. */
  take?(files: MadeFile[]): Promise<string>;
}
export interface MadeFile { name: string; bytes: Uint8Array }
export interface Host {
  attach(tool: string, api: ToolApi): () => void;
  update(tool: string, state: ToolState): void;
  /** Shows another tool; ready once that tool can take data. */
  open(tool: string): Promise<void>;
  /** Shows another tool and hands it files. */
  give(tool: string, files: MadeFile[]): Promise<string>;
}

export function findHost(): Host | null {
  try { return window.parent !== window ? ((window.parent as unknown as { bioplatform?: Host }).bioplatform ?? null) : null; }
  catch { return null; } // opened inside someone else's page
}

const REMEMBER = 'bioplatform:assistant';
export const wasOpen = () => {
  const preference=localStorage.getItem(REMEMBER);
  return onlineDemo && !preference ? window.innerWidth>=1280 : preference!=='closed';
};
export const rememberOpen = (open: boolean) => localStorage.setItem(REMEMBER, open ? 'open' : 'closed');

const COLORS = ['panel', 'elev', 'ink', 'text', 'mute', 'line', 'edge', 'hover-bg', 'accent', 'inverse', 'amber', 'error', 'font-sans'];
/** The tool's own colours, so the panel beside it looks like part of it. `names` maps ours to the tool's. */
export function readColors(app: Element, names: Record<string, string> = {}): Record<string, string> {
  const css = getComputedStyle(app);
  return Object.fromEntries(COLORS.map((c) => [c, css.getPropertyValue(`--${names[c] ?? c}`).trim()]));
}
