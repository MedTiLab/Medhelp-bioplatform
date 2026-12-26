import {useEffect, useState} from 'react';
import type {Material} from './medical';

const endpoint='/__bp/library/';
const urlFor=(entry: Material)=>endpoint+'asset/'+entry.id;
interface Results {total:number; pages:number; items:Material[]}
interface Props {
  close:()=>void; back:()=>void; zeroOnly:boolean;
  place:(file:File,entry:Material)=>Promise<string|undefined>;
}

export function MedicalPanel({close,back,zeroOnly,place}:Props) {
  const [query,setQuery]=useState(''), [page,setPage]=useState(0);
  const [zero,setZero]=useState(zeroOnly),[data,setData]=useState<Results>();
  const [selected,setSelected]=useState<Material>(),[error,setError]=useState('');
  const [placing,setPlacing]=useState(false);
  useEffect(()=>{
    const abort=new AbortController();
    setData(undefined);setSelected(undefined);setError('');
    const timer=setTimeout(async()=>{
      try {
        const params = new URLSearchParams({q:query,page:String(page),zero:zero?'1':'0'});
        const response=await fetch(endpoint+'search?'+params,{signal:abort.signal});
        if(!response.ok)throw new Error();
        const results:Results=await response.json();
        if(!abort.signal.aborted){setData(results);setSelected(results.items[0]);}
      } catch {
        if(!abort.signal.aborted)setError('本机素材库不可用。请检查本机发行包和平台预览服务。');
      }
    },200);
    return ()=>{abort.abort();clearTimeout(timer);};
  },[query,page,zero]);
  async function insert(entry:Material) {
    setPlacing(true);setError('');
    try {
      const response=await fetch(urlFor(entry));
      if(!response.ok)throw new Error('读不到原件或校验不符，请检查本机发行包。');
      const blob=await response.blob();
      const file=new File([blob],entry.id+'.'+entry.format,{type:blob.type});
      if(!await place(file,entry))throw new Error('组图无法导入该素材，请查看原工具提示。');
      close();
    }catch(e){setError(e instanceof Error?e.message:'导入失败。');}
    finally{setPlacing(false);}
  }
  return <>
    <div className="lib-header">
      <button className="secondary sm" onClick={back} disabled={placing}>返回内置素材</button>
      <label className="lib-search-field lib-search">
        <input autoFocus type="search" value={query} aria-label="搜索本机医学素材" maxLength={120}
          placeholder="搜索本机医学素材、作者或编号" disabled={placing}
          onChange={e=>{setQuery(e.target.value);setPage(0);}} />
      </label>
      <label><input type="checkbox" checked={zero} disabled={placing} onChange={e=>{setPage(0);setZero(e.target.checked);}}/> 仅 CC0</label>
      <button type="button" className="icon" onClick={close} disabled={placing} aria-label="关闭本机素材库">×</button>
    </div>
    <div className="bp-medical">
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">正在查询本机素材…</p>}
      {data && <div className="bp-materials">
        {data.items.map(item=>
          <button key={item.id} disabled={placing} aria-pressed={selected?.id===item.id}
            onClick={()=>{setSelected(item);setError('');}} title={item.title+' · '+item.id}>
            <img src={urlFor(item)} loading="lazy" alt=""/>
            <span className="truncate">{item.title}</span>
            <small>{item.license}</small>
          </button>
        )}
        {!data.total && <p>没有找到匹配的素材。</p>}
      </div>}
    </div>
    <div className="bp-material-footer">
      {selected && <details key={selected.id}>
        <summary>{selected.title} · {selected.id} · {selected.author} · {selected.provider} · {selected.license}</summary>
        <p>{selected.notice} {selected.mutations.join(' · ')}</p>
      </details>}
      <div>
        <span>本机医学素材库{data?' · '+data.total.toLocaleString()+' 张':''}</span>
        <button className="secondary sm" onClick={()=>setPage(p=>p-1)} disabled={placing||!page}>上一页</button>
        {data && data.pages>0 && <span>{page+1} / {data.pages}</span>}
        <button className="secondary sm" onClick={()=>setPage(p=>p+1)} disabled={placing||!data||page>=data.pages-1}>下一页</button>
        <button className="primary" disabled={!selected||placing} onClick={()=>selected&&insert(selected)}>
          {placing?'正在导入…':'带署名放入画板'}
        </button>
      </div>
    </div>
  </>;
}
