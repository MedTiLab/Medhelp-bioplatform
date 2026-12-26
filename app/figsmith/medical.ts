import type { Credit, License } from '@figsmith/web/scene/types';

export interface Material {
  id: string; title: string; author: string; provider: string; source_url: string;
  license: License; format: string; sha256: string; notice: string; mutations: string[];
}

export function medicalCredit(entry: Material, normalized: string, size: [number,number]): Credit {
  const vector = entry.format === 'svg';
  return {
    id:'medical_'+entry.id,title:entry.title,source:entry.provider,author:entry.author,
    source_url:entry.source_url,spdx:entry.license,zero_attribution_eligible:entry.license==='CC0-1.0',
    normalization_tier:'PreserveVerbatimSanitized',sha256_raw:entry.sha256,sha256_verbatim:entry.sha256,
    sha256_norm:normalized,notice:entry.notice,tags:[entry.id],viewBox:size,ports:[],
    modifications_history:[...entry.mutations,vector?'Sanitized and imported into FigSmith':
      entry.format==='png'?'Imported into FigSmith':'Converted to PNG and imported into FigSmith'],
  };
}
