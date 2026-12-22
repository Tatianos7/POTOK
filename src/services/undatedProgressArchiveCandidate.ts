/** Draft client for the protected undated archive, not enabled by current
 * runtime flags. No local cache, signed URL or date inference. */
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SLOT=/^(main|extra)_[1-3]$/;
const LIMIT=10*1024*1024;
type Session={user:{id:string};access_token:string};
type ArchivePort={
 session:()=>Promise<Session|null>;
 ownerAllowed:(owner:string)=>boolean;
 /** Authenticated no-store POST; only the two exact archive RPC endpoints. */
 request:(rpc:'undated_progress_list_v1'|'undated_progress_read_v1'|'undated_progress_delete_v1',token:string,id?:string)=>Promise<unknown>;
};
export type UndatedProgressPhoto={id:string;slot:string;day:null;label:'Без даты';blob:Blob};
function headerMatches(bytes:Uint8Array,mime:string){
 return mime==='image/png'?bytes.length>=8&&[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v):
 mime==='image/jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:
 mime==='image/webp'?bytes.length>=12&&String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP':false;
}
function mimeAllowed(value:unknown):value is string{return value==='image/jpeg'||value==='image/png'||value==='image/webp';}
function sizeAllowed(value:unknown):value is number{return typeof value==='number'&&Number.isSafeInteger(value)&&value>=4&&value<=LIMIT;}
function object(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw Error('archive_invalid');return value as Record<string,unknown>;}
export async function readUndatedProgressArchive(port:ArchivePort,owner:string):Promise<UndatedProgressPhoto[]>{
 if(!UUID.test(owner)||!port.ownerAllowed(owner))throw Error('archive_unavailable');
 const initial=await port.session();
 if(!initial||initial.user.id!==owner||!initial.access_token)throw Error('archive_unavailable');
 const ensure=async()=>{const s=await port.session();if(!port.ownerAllowed(owner)||s?.user.id!==owner||s.access_token!==initial.access_token)throw Error('archive_session_changed');};
 const response=await port.request('undated_progress_list_v1',initial.access_token);
 await ensure();
 if(!Array.isArray(response)||response.length>6)throw Error('archive_invalid');
 const seen=new Set<string>(),slots=new Set<string>(),result:UndatedProgressPhoto[]=[];
 for(const raw of response){
  const row=object(raw),id=row.id,slot=row.slot,mime=row.mime,size=row.bytes;
  if(typeof id!=='string'||!UUID.test(id)||seen.has(id)||typeof slot!=='string'||!SLOT.test(slot)||slots.has(slot)||!mimeAllowed(mime)||!sizeAllowed(size))throw Error('archive_invalid');
  seen.add(id);slots.add(slot);
  const payload=await port.request('undated_progress_read_v1',initial.access_token,id);
  await ensure();
  if(!Array.isArray(payload)||payload.length!==1)throw Error('archive_unavailable');
  const data=object(payload[0]);
  if(data.mime!==mime||data.bytes!==size||typeof data.original_base64!=='string'||data.original_base64.length>Math.ceil(LIMIT/3)*4+200000)throw Error('archive_invalid');
  const encoded=data.original_base64.replace(/[\r\n]/g,'');
  if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)||encoded.length!==Math.ceil(size/3)*4)throw Error('archive_invalid');
  const rawBytes=atob(encoded),bytes=Uint8Array.from(rawBytes,c=>c.charCodeAt(0));
  if(bytes.length!==size||!headerMatches(bytes,mime))throw Error('archive_invalid');
  result.push({id,slot,day:null,label:'Без даты',blob:new Blob([bytes],{type:mime})});
 }
 await ensure();
 return result;
}

export async function deleteUndatedProgressArchive(port:ArchivePort,owner:string,id:string):Promise<void>{
 if(!UUID.test(owner)||!UUID.test(id)||!port.ownerAllowed(owner))throw Error('archive_unavailable');
 const initial=await port.session();
 if(!initial||initial.user.id!==owner||!initial.access_token)throw Error('archive_unavailable');
 const result=await port.request('undated_progress_delete_v1',initial.access_token,id);
 const after=await port.session();
 if(!port.ownerAllowed(owner)||after?.user.id!==owner||after.access_token!==initial.access_token)throw Error('archive_session_changed');
 if(result!=='deleted'&&result!=='already_deleted')throw Error('archive_delete_unconfirmed');
}
