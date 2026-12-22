import test from 'node:test';
import assert from 'node:assert/strict';
import {readUndatedProgressArchive} from '../undatedProgressArchiveCandidate';
const owner='79ac47de-5380-452e-8e7c-0accc16d25b8',id='89ac47de-5380-452e-8e7c-0accc16d25b8';
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=';
const binary=Buffer.from(png,'base64');
const row={id,slot:'main_1',mime:'image/png',bytes:binary.length};
const fixture=()=>{let token='original';return {change:()=>{token='new';},port:{session:async()=>({user:{id:owner},access_token:token}),ownerAllowed:()=>true,request:async(rpc:string)=>rpc==='undated_progress_list_v1'?[row]:[{mime:'image/png',bytes:binary.length,original_base64:png}]}};};
test('original PNG bytes are unchanged and returned separately without invented date',async()=>{
 const {port}=fixture();const photos=await readUndatedProgressArchive(port,owner);
 assert.equal(photos.length,1);assert.equal(photos[0].day,null);assert.equal(photos[0].label,'Без даты');
 assert.deepEqual(Buffer.from(await photos[0].blob.arrayBuffer()),binary);
});
test('changed token during read cannot return the archived photo',async()=>{
 const f=fixture();const request=f.port.request;f.port.request=async(rpc)=>{const r=await request(rpc);if(rpc==='undated_progress_read_v1')f.change();return r;};
 await assert.rejects(readUndatedProgressArchive(f.port,owner),/archive_session_changed/);
});
test('malformed, duplicate, foreign or inaccessible responses fail closed',async()=>{
 const f=fixture();await assert.rejects(readUndatedProgressArchive({...f.port,ownerAllowed:()=>false},owner));
 await assert.rejects(readUndatedProgressArchive({...f.port,request:async()=>[row,row]},owner));
 await assert.rejects(readUndatedProgressArchive({...f.port,request:async(rpc)=>rpc==='undated_progress_list_v1'?[row]:[]},owner));
 await assert.rejects(readUndatedProgressArchive({...f.port,request:async(rpc)=>rpc==='undated_progress_list_v1'?[row]:[{mime:'image/png',bytes:binary.length,original_base64:Buffer.alloc(binary.length).toString('base64')}]},owner));
});

test('owner deletion requires confirmed receipt and same session; unknown results never report success',async()=>{
 const {deleteUndatedProgressArchive}=await import('../undatedProgressArchiveCandidate');
 const f=fixture();
 for(const result of ['deleted','already_deleted'])await deleteUndatedProgressArchive({...f.port,request:async()=>result},owner,id);
 await assert.rejects(deleteUndatedProgressArchive({...f.port,request:async()=>null},owner,id),/archive_delete_unconfirmed/);
 await assert.rejects(deleteUndatedProgressArchive({...f.port,request:async()=>{f.change();return 'deleted';}},owner,id),/archive_session_changed/);
});
