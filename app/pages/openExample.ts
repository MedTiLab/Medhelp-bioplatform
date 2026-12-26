import examples from './examples.json' with {type:'json'};

// Only the initial, empty workspace gets a sample. Returning to an existing frame
// must never replace a user's edits. SciDigitizer mounts its start screen asynchronously.
export function openExample(id:string,doc:Document){
  const button=examples[id as keyof typeof examples];
  if(!button)return;
  function start(){
    const control=doc.getElementById(button);
    if(!control)return false;
    if(control.getClientRects().length&&!control.matches(':disabled'))control.click();
    return true;
  }
  if(start())return;
  const observer=new MutationObserver(()=>{if(start())stop();});
  const timer=setTimeout(stop,15000);
  function stop(){
    observer.disconnect();
    clearTimeout(timer);
    doc.removeEventListener('pointerdown',stop,true);
    doc.removeEventListener('keydown',stop,true);
  }
  doc.addEventListener('pointerdown',stop,true);
  doc.addEventListener('keydown',stop,true);
  observer.observe(doc.body,{childList:true,subtree:true});
}
