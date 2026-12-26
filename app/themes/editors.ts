import bio from './editor-biosketcher.css?inline';

export function editors(id:string, doc:Document, dark:boolean):void {
  if (id!=='biosketcher' || !doc.head) return;
  const current = doc.getElementById('bp-editor-theme');
  if (!dark) {
    current?.remove();
    return;
  }
  if (current) return;
  const style = doc.createElement('style');
  style.id='bp-editor-theme';
  style.media='screen';
  style.textContent=bio;
  doc.head.append(style);
}
