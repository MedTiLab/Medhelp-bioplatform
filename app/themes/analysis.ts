import lightChrome from './analysis-light.css?inline';

export function analysis(id:string, doc:Document, dark:boolean):void {
  if (id!=='cytoscape' || !doc.head) return;
  const current=doc.getElementById('bp-analysis-theme');
  if (dark) {
    current?.remove();
    return;
  }
  if (current) return;
  const sheet=doc.createElement('style');
  sheet.id='bp-analysis-theme';
  sheet.textContent='@media screen {\n'+lightChrome+'\n}';
  doc.head.append(sheet);
}
