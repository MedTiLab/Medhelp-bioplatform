import { connect, type Connection } from './connect';
import './switcher';
export function native(id:string, options:Omit<Connection,'id'> & {anchor?:string}) {
  const picker=document.createElement('bp-tools');
  picker.setAttribute('current',id);
  picker.setAttribute('compact','');
  function place() {
    if (picker.isConnected && picker.parentNode!==document.body) return;
    const slot=options.anchor && document.querySelector(options.anchor);
    if (slot) {picker.style.cssText='';slot.prepend(picker);}
    else if (!picker.isConnected && !document.querySelector('bp-tools')) {
      picker.style.cssText='position:fixed;left:8px;bottom:8px;z-index:2;';
      document.body.append(picker);
    }
  }
  place();
  if(options.anchor) new MutationObserver(place).observe(document.body,{childList:true,subtree:true});
  const link=connect({id,...options});
  window.addEventListener('change',ev=>{if(ev.target instanceof HTMLInputElement && ev.target.files?.length)link.update();},true);
  window.addEventListener('drop',ev=>{if(ev.dataTransfer?.files.length)link.update();},true);
  return link;
}
