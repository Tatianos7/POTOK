import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,writeFileSync,existsSync,unlinkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {rehearseRecipeRetirement} from './private-media-recipe-retirement-rehearsal.mjs';
const owner='79ac47de-5380-452e-8e7c-0accc16d25b8',recipe='89ac47de-5380-452e-8e7c-0accc16d25b8',objectId='99ac47de-5380-452e-8e7c-0accc16d25b8';
const path='user/'+owner+'/recipes/'+recipe+'/cover.jpg';
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'potok-recipe-retire-')),file=join(dir,'old.jpg'),neighbor=join(dir,'current.jpg'),dbPath=join(dir,'receipt.db');
 writeFileSync(file,Buffer.from('synthetic old bytes'));writeFileSync(neighbor,Buffer.from('synthetic current bytes'));
 let db=new DatabaseSync(dbPath);db.exec("create table receipt(path text primary key,owner text,recipe text,objectId text,version text,attempted boolean,confirmed boolean);create table current_refs(path text primary key);create table storage_meta(path text primary key,owner text,objectId text,version text);");
 db.prepare('insert into receipt values(?,?,?,?,?,0,0)').run(path,owner,recipe,objectId,'v1');
 db.prepare('insert into storage_meta values(?,?,?,?)').run(path,owner,objectId,'v1');
 const inject={};
 const port={syntheticOnly:true,
  async claim(p){if(db.prepare('select 1 from current_refs where path=?').get(p))return null;db.prepare('update receipt set attempted=1 where path=?').run(p);const row=db.prepare('select * from receipt where path=?').get(p);return row?{...row,confirmed:!!row.confirmed}:null;},
  async inspect(p){const m=db.prepare('select * from storage_meta where path=?').get(p),bytes=existsSync(file);if(!m&&!bytes)return {state:'absent',metadataAbsent:true,bytesAbsent:true};if(m&&bytes)return {state:'present',...m};return {state:'unknown'};},
  async removeExact(r){const m=db.prepare('select * from storage_meta where path=?').get(r.path);if(m?.objectId!==r.objectId||m?.version!==r.version)throw Error('identity');if(inject.failBefore)throw Error('network');unlinkSync(file);db.prepare('delete from storage_meta where path=?').run(r.path);if(inject.failAfter)throw Error('response_lost');},
  async confirm(r){if(inject.failConfirm)return false;if(existsSync(file)||db.prepare('select 1 from storage_meta where path=?').get(r.path)||db.prepare('select 1 from current_refs where path=?').get(r.path))return false;return db.prepare('update receipt set confirmed=1 where path=? and objectId=? and version=? and attempted=1').run(r.path,r.objectId,r.version).changes===1;}
 };
 return {port,inject,file,neighbor,db:()=>db,restart(){db.close();db=new DatabaseSync(dbPath);},close(){db.close();rmSync(dir,{recursive:true,force:true});}};
}
test('real synthetic bytes retired, current unrelated photo retained; replay receipt survives restart',async()=>{
 const x=fixture();try{assert.equal(await rehearseRecipeRetirement(x.port,path),'confirmed');x.restart();assert.equal(await rehearseRecipeRetirement(x.port,path),'already_confirmed');assert.equal(existsSync(x.file),false);assert.equal(existsSync(x.neighbor),true);}finally{x.close();}
});
test('failure before or after physical deletion, or lost receipt, retries safely',async()=>{
 for(const failure of ['failBefore','failAfter','failConfirm']){
  const x=fixture();try{x.inject[failure]=true;await assert.rejects(rehearseRecipeRetirement(x.port,path));x.restart();x.inject[failure]=false;assert.equal(await rehearseRecipeRetirement(x.port,path),'confirmed');assert.equal(existsSync(x.neighbor),true);}finally{x.close();}
 }
});
test('reference, changed object, partial absence or foreign owner never deletes',async()=>{
 for(const type of ['reference','version','foreign','metadataMissing']){
  const x=fixture();try{if(type==='reference')x.db().prepare('insert into current_refs values(?)').run(path);if(type==='version')x.db().exec("update storage_meta set version='v2'");if(type==='foreign')x.db().exec("update storage_meta set owner='foreign'");if(type==='metadataMissing')x.db().exec('delete from storage_meta');await assert.rejects(rehearseRecipeRetirement(x.port,path));assert.equal(existsSync(x.file),true);assert.equal(existsSync(x.neighbor),true);}finally{x.close();}
 }
});
