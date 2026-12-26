// The same native FigSmith drawing for the chat and stdio tests.
function panel(key, x, heading, icon, from, to, ink, fill) {
  const left = key + '-left', right = key + '-right';
  const box = { type:'rect', in:key, y:46, w:31, h:12, corner:2, size:9, bold:true, fill, color:ink, stroke:'none' };
  return [
    { type:'panel', key, letter:key, x, y:6, w:80, h:60 },
    { type:'text', in:key, x:8, y:1, text:heading, size:13, bold:true, color:ink },
    { type:'rect', in:key, x:1, y:8, w:78, h:0.6, fill, stroke:'none' },
    { type:'icon', in:key, icon, x:24, y:11, w:32 },
    { ...box, key:left, x:1, text:from },
    { ...box, key:right, x:48, text:to },
    { type:'arrow', from:left, to:right, stroke:ink, strokeWidth:1.2 },
  ];
}

export const figureDrawing = {
  new:{ title:'Imaging workflow', preset:'nature-2col', width:183, height:70 },
  add:[
    ...panel('a', 6, 'Image acquisition', 'fs_studio_confocal_microscope', 'Scan field', 'Save image', '#224D87', '#E2EFFD'),
    ...panel('b', 97, 'Image analysis', 'fs_studio_significance_bar_chart', 'Select region', 'Plot signal', '#734716', '#FFE4AC'),
  ],
};
