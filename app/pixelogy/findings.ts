// Pixelogy's image check is compiled code with fixed English sentences, so they are put into
// Chinese when they are shown. A sentence that is not listed here stays in English.
type Say = (...parts: string[]) => string;
const CHECKS: [RegExp, Say][] = [
  [/^Panel '.*?' contains (\d+) saturated detector pixels(?: \(effective (\d+)-bit ceiling (\S+), plateau=(\d+)\))?\.$/, (n, bits, top, run) => `有 ${n} 个像素过曝${bits ? `（按 ${bits} 位相机算，上限 ${top}，最长连续 ${run} 个）` : ''}。`],
  [/^Panel '.*?' channel '(.*?)' uses non-linear gamma = (\S+)\.$/, (name, gamma) => `通道“${name}”用了非线性的 gamma = ${gamma}。`],
  [/^Panel '.*?' has mismatched lane_source_assets length \((\d+)\) vs included_lanes length \((\d+)\)\.$/, (a, b) => `泳道来源有 ${a} 个，显示的泳道有 ${b} 条，数量不一致。`],
  [/^Panel '.*?' juxtaposes non-adjacent or cross-gel lanes without complete splice dividers and legend disclosure\.$/, () => '把不相邻或不同胶上的泳道拼在一起，但没有完整的分隔线，图注里也没有说明。'],
  [/^Panel '.*?' blot crop margin \((\S+) band widths\) is critically tight \(< 2\.5 BW\)\.$/, (n) => `印迹裁得太紧：上下只留了 ${n} 个条带宽（低于 2.5）。`],
  [/^Panel '.*?' blot crop margin \((\S+) band widths\) is below Nature\/JBC best practice \(5\.0 BW\)\.$/, (n) => `印迹上下留了 ${n} 个条带宽，低于 Nature/JBC 建议的 5 个。`],
  [/^Blot\/gel panel '.*?' is missing calibrated MW ladder markers\.$/, () => '印迹/凝胶缺少标定过的分子量标尺。'],
  [/^Panel '.*?' uses Housekeeping Protein \(HKP\) normalization without validated invariance.*$/, () => '用内参蛋白（HKP）归一化，但没有验证它在各组之间稳定（JBC 更推荐总蛋白归一化）。'],
  [/^Panel '.*?' lacks a verified cryptographic SHA-256 link to immutable raw source data\.$/, () => '没有与原始数据对应的 SHA-256 校验。'],
  [/^Panel '.*?' is missing a calibrated physical scale bar\.$/, () => '缺少标定过的比例尺。'],
  [/^Panel '.*?' scale bar check failed \(present=(\w+), unit='(.*?)', aspect_distorted=(\w+)\)\.$/, (has, unit, bent) => `比例尺检查没有通过：${has === 'true' ? '有比例尺' : '没有比例尺'}，单位 ${unit}${bent === 'true' ? '，长宽比被拉伸' : ''}。`],
  [/^Panel '.*?' channel '(.*?)' uses perceptually non-uniform '(.*?)' LUT\.$/, (name, lut) => `通道“${name}”的 ${lut} 配色亮度变化不均匀。`],
  [/^Panel '.*?' channels '(.*?)' & '(.*?)' fail CVD separability \(red_green=(\w+), dE2000_prot=(\S+), dE2000_deut=(\S+), dE2000_trit=(\S+)\)\.$/, (a, b, rg, p, d, t) => `色盲读者很难分清通道“${a}”和“${b}”${rg === 'true' ? '（红绿搭配）' : ''}：色差 ΔE2000 红色盲 ${p}、绿色盲 ${d}、蓝色盲 ${t}。`],
  [/^Panel '.*?' zero-clamps negative background residuals before statistical aggregation\.$/, () => '统计之前把扣背景后的负值都改成了零。'],
  [/^Panel '.*?' channel '(.*?)' display_min \((\S+)\) exceeds bg_median \+ 3\*MAD \((\S+)\), risking forensic background washout\.$/, (name, a, b) => `通道“${name}”的显示下限（${a}）高于背景中位数 + 3×MAD（${b}），背景可能被抹掉。`],
  [/^Potential accidental duplication between '(.*?)' and '(.*?)': NCC = (\S+) \(transform=(\S+), dHash_hamming=(\d+)\)\.$/, (a, b, ncc) => `“${a}”和“${b}”可能重复：NCC = ${ncc}。`],
  ...Object.entries({
    'Inspect HiLo overlay and select a shorter unsaturated exposure frame.': '打开过曝标记查看位置，换一张曝光更短、没有过曝的图。',
    'Reset gamma to 1.000 for quantitative/blot panels, or explicitly disclose qualitative gamma in legend.': '定量图和印迹请把 gamma 改回 1.000；只做定性展示时，要在图注里写明。',
    'Provide one source asset ID per displayed lane (or leave lane_source_assets empty for single-gel panels) so cross-gel splices can be audited.': '请给每条泳道写明来源；如果都来自同一块胶，可以留空。',
    'Insert mandatory vertical splice dividers between non-adjacent lanes and disclose splicing in the figure legend.': '在不相邻的泳道之间加竖直分隔线，并在图注里写明拼接。',
    'Expand vertical blot crop symmetrically to >= 5.0 band widths above and below target bands.': '把裁剪范围上下对称放宽到至少 5 个条带宽。',
    'Expand vertical crop to >= 5.0 band widths to reveal potential non-specific bands/isoforms.': '把裁剪范围放宽到至少 5 个条带宽，露出可能的非特异条带或异构体。',
    'Attach and calibrate at least one molecular-weight marker ladder on the same gel.': '请加上同一块胶的分子量标尺，并完成标定。',
    'Switch to Total Protein Normalization (TPN) or verify HKP invariance across experimental groups.': '改用总蛋白归一化（TPN），或验证内参蛋白在各组之间稳定。',
    'Re-link the original unmodified raw imager file and verify its SHA-256 digest.': '重新打开没有改动过的原始文件，并核对 SHA-256。',
    'Insert a calibrated vector scale bar derived from OME physical pixel size metadata.': '按文件里的像素大小加上比例尺。',
    'Calibrate physical pixel size (nm/um/mm), lock 1:1 aspect ratio, and display an embedded scale bar.': '标定像素大小（nm/µm/mm），保持长宽比 1:1，并在图上显示比例尺。',
    'Replace Jet/Rainbow with Viridis, Cividis, Magma, or Grayscale.': '把 Jet/Rainbow 换成 Viridis、Cividis、Magma 或灰度。',
    'Remap channels to Cyan (#00FFFF) + Magenta (#FF00FF) or Magenta + Green, and include grayscale split panels.': '改用青色加洋红，或洋红加绿色，并附上每个通道的灰度图。',
    'Disable pre-averaging negative clamping to preserve unbiased noise expectation.': '不要在取平均之前把负值改成零，否则噪声会有偏差。',
    'Lower display_min below the natural membrane/camera noise floor (<= bg_median - 1*MAD).': '把显示下限降到背景噪声以下（不高于背景中位数 − 1×MAD）。',
    'Inspect both panels side-by-side and verify independent raw source images prior to journal screening.': '把两张图并排核对，确认它们来自不同的原始图像。',
  }).map(([en, zh]): [RegExp, Say] => [new RegExp(`^${en.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`), () => zh]),
];

export function finding(text: string) {
  for (const [check, say] of CHECKS) { const hit = check.exec(text); if (hit) return say(...hit.slice(1)); }
  return text;
}
