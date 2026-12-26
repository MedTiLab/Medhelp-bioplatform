// FlowCyto's ⌘K list, in the form the assistant looks things up in.
import { useSharedCommands, type Command } from '../shared/commands';
import { useLayoutEffect, useSyncExternalStore } from 'react';

// Stats & Assays owns a marker separate from the canvas axes. Only advertise
// this control while the native table is mounted in the active tab.
type Marker = {channel:string;select:(channel:string)=>void};
let marker:Marker|undefined;
const listeners=new Set<()=>void>();
const subscribe=(fn:()=>void)=>{listeners.add(fn);return ()=>{listeners.delete(fn);};};
const publish=(value?:Marker)=>{marker=value;listeners.forEach(fn=>fn());};
export function useStatsMarker(channel:string,select:Marker['select']){
  useLayoutEffect(()=>{
    publish({channel,select});
    return ()=>publish();
  },[channel,select]);
}
export const useMarker=()=>useSyncExternalStore(subscribe,()=>marker);

const rate = (c: Command, query: string) => {
  const label = c.label.toLowerCase(), q = query.trim().toLowerCase();
  return label === q || label.endsWith(` · ${q}`) ? 100 : label.includes(q) ? 70 : -1;
};
export function usePaletteCommands(actions: { section: string; label: string; run: () => void }[]) {
  useSharedCommands(actions.map((a) => ({ id: `${a.section}|${a.label}`, group: a.section, label: a.label, keywords: '', run: a.run })), rate);
}
