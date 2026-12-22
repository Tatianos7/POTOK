import {useEffect,useState} from 'react';
import type {UndatedProgressPhoto} from '../services/undatedProgressArchiveCandidate';

/** Draft section. Parent must mount only after live protected-mode and archive
 * lifecycle verification, with a session-specific key. Never merge with dated
 * PhotoHistory or pass null through calendar formatting. */
export function UndatedProgressArchiveCandidate({owner,load,remove}:{owner:string;load:(owner:string)=>Promise<UndatedProgressPhoto[]>;remove?:(owner:string,id:string)=>Promise<void>}){
 const [state,setState]=useState<{owner:string;phase:'loading'|'ready'|'error';images:{id:string;url:string}[]}>({owner,phase:'loading',images:[]});
 const [retry,setRetry]=useState(0);
 const [confirm,setConfirm]=useState<string|null>(null);
 const [deleting,setDeleting]=useState(false);
 const [deleteError,setDeleteError]=useState(false);
 async function deleteSelected(id:string){
  if(!remove||deleting||state.owner!==owner)return;
  setDeleting(true);setConfirm(null);setDeleteError(false);
  for(const image of state.images)URL.revokeObjectURL(image.url);
  setState({owner,phase:'ready',images:[]});
  try{await remove(owner,id);setRetry(x=>x+1);}
  catch{setDeleteError(true);setState({owner,phase:'error',images:[]});}
  finally{setDeleting(false);}
 }
 useEffect(()=>{
  let active=true;const urls:string[]=[];
  setState({owner,phase:'loading',images:[]});
  void load(owner).then(rows=>{
   if(!active)return;
   const images=rows.map(row=>{
    if(row.day!==null||row.label!=='Без даты')throw Error('archive_date_invalid');
    const url=URL.createObjectURL(row.blob);urls.push(url);return {id:row.id,url};
   });
   if(active)setState({owner,phase:'ready',images});
  }).catch(()=>{for(const url of urls.splice(0))URL.revokeObjectURL(url);if(active)setState({owner,phase:'error',images:[]});});
  return()=>{active=false;for(const url of urls)URL.revokeObjectURL(url);};
 },[owner,load,retry]);
 if(state.owner!==owner||state.phase==='loading'||(state.phase==='ready'&&state.images.length===0&&!deleting))return null;
 return <section aria-label="Без даты" className="mt-4 rounded-xl border border-gray-200 bg-white p-3">
  <h3 className="mb-2 text-sm font-medium text-gray-700">Без даты</h3>
  {deleting?<p role="status" className="text-sm text-gray-500">Удаляем фото…</p>:
  state.phase==='error'?<div className="text-sm text-gray-500">{deleteError?'Не удалось подтвердить удаление.':'Не удалось загрузить фото.'} <button type="button" className="font-semibold" onClick={()=>{setDeleteError(false);setRetry(x=>x+1);}}>Повторить</button></div>:
  <div className="grid grid-cols-3 gap-2">{state.images.map(image=><div key={image.id}>
    <img src={image.url} alt="Фото прогресса без даты" className="aspect-square w-full rounded-md object-cover"/>
    {remove&&(confirm===image.id?<div className="mt-1 flex flex-col gap-1"><button type="button" className="text-xs font-semibold text-red-700" onClick={()=>void deleteSelected(image.id)}>Подтвердить удаление</button><button type="button" className="text-xs text-gray-600" onClick={()=>setConfirm(null)}>Отмена</button></div>:<button type="button" className="mt-1 text-xs text-red-700" onClick={()=>setConfirm(image.id)}>Удалить фото</button>)}
  </div>)}</div>}
 </section>;
}
