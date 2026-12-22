import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,writeFileSync,readFileSync,copyFileSync,existsSync,mkdirSync,rmSync,constants} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {strictLegacyDay,planPrivateMediaCutover,privateMediaReleaseGate,choosePrivateMediaMode,rehearseMediaMove,rehearseMeasurementPair} from './private-media-production-cutover-candidate.mjs';
const a='79ac47de-5380-452e-8e7c-0accc16d25b8',b='a9ac47de-5380-452e-8e7c-0accc16d25b8',run='99ac47de-5380-452e-8e7c-0accc16d25b8',r='89ac47de-5380-452e-8e7c-0accc16d25b8';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const h=digest(Buffer.from('image A')),j=digest(Buffer.from('image B')),rev=digest(Buffer.from('row data'));
const date='2026-02-24';const obj=(bucket,path,owner=a,sha256=h,extra={})=>({id:randomUUID(),bucket,path,owner,ownerId:owner,version:randomUUID(),sha256,bytes:8,mime:'image/jpeg',...extra});
const legacy=(source,rowId,day,sha256=h,extra={})=>({owner:a,source,rowId,day,slot:'main_1',sha256,mime:'image/jpeg',sourceRevision:rev,sourceValueSha256:rev,...extra});
const plan=opts=>planPrivateMediaCutover({owner:a,run,inventoryComplete:true,...opts});
const recipes=(extra={})=>{const ref={id:r,owner:a,bucket:'recipe-photos',path:'user/'+a+'/recipes/'+r+'/cover.jpg',recipeId:r,...extra};return {ref,o:obj(ref.bucket,ref.path)};};
test('strict historic date parses ISO/Russian with calendar validation, never uses timestamps',()=>{
 assert.equal(strictLegacyDay(null,'24.02.2026'),date);assert.equal(strictLegacyDay(date,'24.02.2026'),date);
 assert.equal(strictLegacyDay(null,null),null);
 for(const d of ['31.02.2026','2026-02-29','2026-2-4','02/24/2026','2026-02-24T00:00:00Z'])assert.throws(()=>strictLegacyDay(null,d));
 assert.throws(()=>strictLegacyDay(date,'25.02.2026'));
});
test('same dated copies and undated identical current row reconcile once, preserving three row receipts',()=>{
 const p=plan({legacy:[legacy('measurement_history','H',null,h,{date:'24.02.2026'}),legacy('measurement_photo_history','P',date),legacy('user_measurements','C',null)]});
 assert.equal(p.readyForRehearsal,true);assert.equal(p.legacyMoves.length,1);assert.equal(p.legacyMoves[0].sources.length,3);assert.equal(p.legacyMoves[0].needsVerifiedThumbnail,true);
});
test('undated current photo, conflicting content, ambiguous history, PNG and deleted day remain untouched',()=>{
 const p=plan({legacy:[legacy('user_measurements','C',null)]});assert.equal(p.readyForRehearsal,true);assert.equal(p.legacyMoves.length,0);assert.equal(p.undatedMoves.length,1);assert.equal(p.undatedMoves[0].day,null);assert.equal(p.undatedMoves[0].label,'Без даты');
 const q=plan({legacy:[legacy('measurement_history','H',date),legacy('measurement_photo_history','P',date,j)]});assert.equal(q.blockers[0].code,'legacy_slot_conflict');
 const z=plan({legacy:[legacy('measurement_history','H',date),legacy('measurement_history','H2','2026-02-25'),legacy('user_measurements','C',null)]});assert(z.blockers.some(x=>x.code==='legacy_date_ambiguous'));
 assert.equal(plan({legacy:[legacy('measurement_history','H',date,h,{mime:'image/png'})]}).blockers[0].code,'legacy_format_requires_lossless_support');
 assert.equal(plan({legacy:[legacy('measurement_history','H',date)],deletions:[{owner:a,day:date}]}).blockers[0].code,'legacy_deleted_slot_preserve_no_resurrection');
});
test('foreign, unlinked or missing storage cannot be detached or assigned silently',()=>{
 const {ref,o}=recipes();const stray=obj('user-exercise-media',a+'/'+r+'/'+run+'.jpg');
 let p=plan({references:[ref],objects:[o,stray]});assert.equal(p.moves.length,1);assert.equal(p.readyForRehearsal,false);assert(p.preserve.includes(stray.bucket+'\0'+stray.path));
 p=plan({references:[ref],objects:[{...o,owner:b,ownerId:b}]});assert.equal(p.readyForRehearsal,false);assert.equal(p.moves.length,0);
 p=plan({references:[ref],objects:[]});assert.equal(p.moves.length,0);assert(p.blockers.some(x=>x.code==='reference_bytes_unverified'));
 const orphan={id:r,owner:a,bucket:'user-exercise-media',path:a+'/'+r+'/'+run+'.jpg',exerciseId:r,workoutEntryId:null,fileType:'image'};
 assert.equal(plan({references:[orphan],objects:[stray]}).moves.length,0);
});
test('old exercise filename need not equal row ID, but owner/entry relationship is mandatory',()=>{
 const ref={id:r,owner:a,bucket:'user-exercise-media',path:a+'/'+run+'/'+b+'.jpg',exerciseId:run,workoutEntryId:b,workoutBindingVerified:true,fileType:'image'};
 const o=obj(ref.bucket,ref.path);
 const p=plan({references:[ref],objects:[o]});assert.equal(p.readyForRehearsal,true);assert.notEqual(p.moves[0].from,p.moves[0].to);assert.equal(p.moves[0].referenceId,r);
 assert.equal(plan({references:[{...ref,workoutBindingVerified:false}],objects:[o]}).readyForRehearsal,false);
});
test('canonical photo pair with conflicting inline bytes blocks, same bytes dedup only after hash proof',()=>{
 const refs=['original','thumb'].map(variant=>({id:r,owner:a,bucket:'measurements-photos',day:date,slot:'main_1',variant,path:'user/'+a+'/measurements/'+date+'/'+(variant==='thumb'?'thumb_':'')+'main_1.jpg'}));
 const objects=refs.map(x=>obj(x.bucket,x.path));const p=plan({references:refs,objects,legacy:[legacy('measurement_history','H',date)]});
 assert.equal(p.readyForRehearsal,true);assert.equal(p.legacyMoves[0].alreadyCanonical,true);assert(p.moves.every(x=>x.to.includes('/v2/')));
 assert.equal(plan({references:refs,objects,legacy:[legacy('measurement_history','H',date,j)]}).readyForRehearsal,false);
 assert.equal(plan({references:[refs[0]],objects:[objects[0]]}).readyForRehearsal,false);
});
test('release gate never treats missing evidence, old client version or unknown server state as eligible',()=>{
 const {ref,o}=recipes();const p=plan({references:[ref],objects:[o]});assert(p.moves[0].requiresVersionedRecipeSupport);
 assert.equal(privateMediaReleaseGate({plan:p,proof:{owner:a,manifestDigest:p.digest},serverState:'eligible'}).eligible,false);
 const fields=['canonicalAccountStateInstalled','allCopiesByteVerified','metadataCASVerified','legacyInlineReconciled','ownerWriteFenceVerified','oldAccessInvalidated','newClientActualDeviceVerified','oldClientUpgradePathVerified','versionedRecipeSupportVerified','productionRecoveryVerified','serverEnrollmentReviewed','recipePhysicalRetirementVerified'];
 const proof={owner:a,manifestDigest:p.digest,...Object.fromEntries(fields.map(x=>[x,true]))};
 assert.deepEqual(privateMediaReleaseGate({plan:p,proof,serverState:'eligible'}),{eligible:true,gaps:[],productionAllowed:false});
 for(const field of fields)assert.equal(privateMediaReleaseGate({plan:p,proof:{...proof,[field]:false},serverState:'eligible'}).eligible,false);
 assert.equal(privateMediaReleaseGate({plan:p,proof:{...proof,manifestDigest:h},serverState:'eligible'}).eligible,false);
 for(const s of ['unknown','revoked','offline',undefined])assert.equal(choosePrivateMediaMode(s),'unavailable');
 assert.equal(choosePrivateMediaMode('legacy'),'legacy');assert.equal(choosePrivateMediaMode('protected'),'protected');
});
// Actual bytes on disk with independent durable SQLite receipts and transactional
// pointer CAS. This is intentionally local only: no remote Storage or user data.
function fixture(){
 const dir=mkdtempSync(join(tmpdir(),'potok-cutover-rehearsal-')),dbPath=join(dir,'journal.db');
 const {ref,o}=recipes();const actual=Buffer.from('synthetic image bytes 1234');o.sha256=digest(actual);o.bytes=actual.length;
 const p=plan({references:[ref],objects:[o]});const m=p.moves[0];let db;
 const dbOpen=()=>{db=new DatabaseSync(dbPath);db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS objects(path TEXT PRIMARY KEY,id TEXT,version TEXT,owner TEXT,mime TEXT); CREATE TABLE IF NOT EXISTS refs(id TEXT PRIMARY KEY,owner TEXT,path TEXT); CREATE TABLE IF NOT EXISTS receipts(digest TEXT,source TEXT,target TEXT,stage TEXT,targetId TEXT,targetVersion TEXT,PRIMARY KEY(digest,source));');};
 dbOpen();const file=path=>join(dir,'bytes',path);mkdirSync(dirname(file(o.path)),{recursive:true});writeFileSync(file(o.path),actual);
 db.prepare('INSERT INTO objects VALUES(?,?,?,?,?)').run(o.path,o.id,o.version,a,o.mime);db.prepare('INSERT INTO refs VALUES(?,?,?)').run(ref.id,a,ref.path);
 const inject={};
 const port={syntheticOnly:true,
  async readSwitchFence(){return inject.noFence?null:{owner:a,digest:p.digest,state:'QUIESCED',oldClientTransitionVerified:true,newReadsPrepared:true,writesFenced:true};},
  async readLink(id){return db.prepare('SELECT owner,path FROM refs WHERE id=?').get(id);},
  async inspect(bucket,path){let v=db.prepare('SELECT * FROM objects WHERE path=?').get(path);if(!v&&!existsSync(file(path)))return null;if(!v||!existsSync(file(path)))throw Error('local_metadata_bytes_disagree');const bytes=readFileSync(file(path));return {...v,sha256:digest(bytes),bytes:bytes.length};},
  async readReceipt(d,m){return db.prepare('SELECT target,stage,targetId,targetVersion FROM receipts WHERE digest=? AND source=?').get(d,m.from);},
  async reserve(d,m){db.prepare('INSERT INTO receipts(digest,source,target,stage) VALUES(?,?,?,?)').run(d,m.from,m.to,'reserved');},
  async copyExclusive(m){mkdirSync(dirname(file(m.to)),{recursive:true});copyFileSync(file(m.from),file(m.to),constants.COPYFILE_EXCL);db.prepare('INSERT INTO objects VALUES(?,?,?,?,?)').run(m.to,randomUUID(),randomUUID(),m.owner,m.mime);if(inject.afterCopy)throw Error('lost_copy_ack');},
  async recordVerifiedCopy(d,m,t){const old=await port.readReceipt(d,m);if(old.targetId&&old.targetId!==t.id)throw Error('target_mismatch');db.prepare("UPDATE receipts SET stage='verified',targetId=?,targetVersion=? WHERE digest=? AND source=? AND target=?").run(t.id,t.version,d,m.from,m.to);},
  async swapCAS(d,m,t){db.exec('BEGIN IMMEDIATE');try{const receipt=await port.readReceipt(d,m);const old=await port.inspect(m.bucket,m.from);if(inject.noFence||receipt.stage!=='verified'||receipt.targetId!==t.id||old.version!==m.version){db.exec('ROLLBACK');return false;}if(inject.concurrentEdit)db.prepare('UPDATE refs SET path=? WHERE id=?').run('changed-by-user',m.referenceId);const n=db.prepare('UPDATE refs SET path=? WHERE id=? AND owner=? AND path=?').run(m.to,m.referenceId,m.owner,m.from).changes;db.exec('COMMIT');if(inject.afterCAS)throw Error('lost_swap_ack');return n===1;}catch(e){try{db.exec('ROLLBACK')}catch{}throw e;}},
  async recordLinked(d,m){db.prepare("UPDATE receipts SET stage='linked' WHERE digest=? AND source=?").run(d,m.from);}
 };
 return {p,m,o,actual,port,inject,db:()=>db,close(){db.close();rmSync(dir,{recursive:true,force:true});},reopen(){db.close();dbOpen();},file};
}
test('real local bytes copied and matched, original retained, durable receipt survives reopen',async()=>{
 const x=fixture();try{assert.equal((await rehearseMediaMove(x.port,x.p,x.m)).oldRetained,true);x.reopen();assert.deepEqual(readFileSync(x.file(x.m.from)),x.actual);assert.deepEqual(readFileSync(x.file(x.m.to)),x.actual);assert.equal((await x.port.readLink(r)).path,x.m.to);assert.equal((await x.port.readReceipt(x.p.digest,x.m)).stage,'linked');await rehearseMediaMove(x.port,x.p,x.m);}finally{x.close();}
});
test('lost copy acknowledgement and lost swap acknowledgement recover without duplicating or deleting',async()=>{
 for(const mode of ['afterCopy','afterCAS']){const x=fixture();try{x.inject[mode]=true;await assert.rejects(rehearseMediaMove(x.port,x.p,x.m));x.reopen();x.inject[mode]=false;await rehearseMediaMove(x.port,x.p,x.m);assert(existsSync(x.file(x.m.from)));assert(existsSync(x.file(x.m.to)));assert.equal((await x.port.readLink(r)).path,x.m.to);}finally{x.close();}}
});
test('source drift, destination collision, user edit and bad bytes fail closed without losing original',async()=>{
 for(const mode of ['source','collision','user','badcopy']){const x=fixture();try{
  if(mode==='source')x.db().prepare('UPDATE objects SET version=? WHERE path=?').run('newversion',x.m.from);
  if(mode==='collision'){mkdirSync(dirname(x.file(x.m.to)),{recursive:true});writeFileSync(x.file(x.m.to),x.actual);x.db().prepare('INSERT INTO objects VALUES(?,?,?,?,?)').run(x.m.to,randomUUID(),randomUUID(),a,x.m.mime);}
  if(mode==='user')x.inject.concurrentEdit=true;
  if(mode==='badcopy'){const copy=x.port.copyExclusive;x.port.copyExclusive=async m=>{await copy(m);writeFileSync(x.file(m.to),'bad');};}
  await assert.rejects(rehearseMediaMove(x.port,x.p,x.m));assert.deepEqual(readFileSync(x.file(x.m.from)),x.actual);assert.notEqual((await x.port.readLink(r)).path,x.m.to);
 }finally{x.close();}}
});
function pairFixture(){
 const dir=mkdtempSync(join(tmpdir(),'potok-cutover-pair-')),dbPath=join(dir,'journal.db');
 const refs=['original','thumb'].map(variant=>({id:r,owner:a,bucket:'measurements-photos',day:date,slot:'main_1',variant,path:'user/'+a+'/measurements/'+date+'/'+(variant==='thumb'?'thumb_':'')+'main_1.jpg'}));
 const bytes=[Buffer.from('synthetic original image bytes'),Buffer.from('synthetic thumbnail bytes')];
 const objects=refs.map((x,i)=>obj(x.bucket,x.path,a,digest(bytes[i]),{bytes:bytes[i].length}));
 const p=plan({references:refs,objects});const moves=p.moves;
 let db;function open(){db=new DatabaseSync(dbPath);db.exec('PRAGMA journal_mode=WAL;CREATE TABLE IF NOT EXISTS objects(path TEXT PRIMARY KEY,id TEXT,version TEXT,owner TEXT,mime TEXT);CREATE TABLE IF NOT EXISTS refs(id TEXT PRIMARY KEY,owner TEXT,storage_path TEXT,thumb_path TEXT,revision INTEGER);CREATE TABLE IF NOT EXISTS receipts(digest TEXT,source TEXT,target TEXT,stage TEXT,targetId TEXT,targetVersion TEXT,PRIMARY KEY(digest,source));');}open();
 const file=path=>join(dir,'bytes',path);
 for(let i=0;i<2;i++){const o=objects[i];mkdirSync(dirname(file(o.path)),{recursive:true});writeFileSync(file(o.path),bytes[i]);db.prepare('INSERT INTO objects VALUES(?,?,?,?,?)').run(o.path,o.id,o.version,a,o.mime);}
 db.prepare('INSERT INTO refs VALUES(?,?,?,?,1)').run(r,a,refs[0].path,refs[1].path);
 const inject={},port={syntheticOnly:true,
  async readSwitchFence(){return inject.noFence?null:{owner:a,digest:p.digest,state:'QUIESCED',oldClientTransitionVerified:true,newReadsPrepared:true,writesFenced:true};},
  async readPair(id){return db.prepare('SELECT * FROM refs WHERE id=?').get(id);},
  async inspect(bucket,path){let v=db.prepare('SELECT * FROM objects WHERE path=?').get(path);if(!v&&!existsSync(file(path)))return null;if(!v||!existsSync(file(path)))throw Error('local_metadata_bytes_disagree');const b=readFileSync(file(path));return {...v,sha256:digest(b),bytes:b.length};},
  async readReceipt(d,m){return db.prepare('SELECT target,stage,targetId,targetVersion FROM receipts WHERE digest=? AND source=?').get(d,m.from);},
  async reserve(d,m){db.prepare('INSERT INTO receipts(digest,source,target,stage) VALUES(?,?,?,?)').run(d,m.from,m.to,'reserved');},
  async copyExclusive(m){mkdirSync(dirname(file(m.to)),{recursive:true});copyFileSync(file(m.from),file(m.to),constants.COPYFILE_EXCL);db.prepare('INSERT INTO objects VALUES(?,?,?,?,?)').run(m.to,randomUUID(),randomUUID(),m.owner,m.mime);if(inject.thumbFailure&&m.pointer==='thumb_path')throw Error('lost_thumb_copy_ack');},
  async recordVerifiedCopy(d,m,t){const old=await port.readReceipt(d,m);if(old.targetId&&old.targetId!==t.id)throw Error('target_mismatch');db.prepare("UPDATE receipts SET stage='verified',targetId=?,targetVersion=? WHERE digest=? AND source=? AND target=?").run(t.id,t.version,d,m.from,m.to);},
  async swapPairCAS(d,pair,targets,revision){
   db.exec('BEGIN IMMEDIATE');try{
    for(let i=0;i<pair.length;i++){const m=pair[i],rc=await port.readReceipt(d,m),old=await port.inspect(m.bucket,m.from);if(inject.noFence||rc.stage!=='verified'||rc.targetId!==targets[i].id||old.version!==m.version){db.exec('ROLLBACK');return false;}}
    if(inject.edit)db.prepare('UPDATE refs SET revision=revision+1 WHERE id=?').run(r);
    const n=db.prepare('UPDATE refs SET storage_path=?,thumb_path=?,revision=revision+1 WHERE id=? AND owner=? AND storage_path=? AND thumb_path=? AND revision=?').run(pair[0].to,pair[1].to,r,a,pair[0].from,pair[1].from,revision).changes;
    db.exec('COMMIT');if(inject.lostCAS)throw Error('lost_pair_ack');return n===1;
   }catch(e){try{db.exec('ROLLBACK')}catch{};throw e;}
  },
  async recordLinked(d,m){db.prepare("UPDATE receipts SET stage='linked' WHERE digest=? AND source=?").run(d,m.from);}
 };
 return {p,moves,refs,bytes,port,inject,close(){db.close();rmSync(dir,{recursive:true,force:true});},reopen(){db.close();open();},file};
}
test('measurement pair relinks original and thumbnail together, both old bytes retained across restart',async()=>{
 const x=pairFixture();try{
  await assert.rejects(rehearseMediaMove(x.port,x.p,x.moves[0]),/pair_required/);
  const out=await rehearseMeasurementPair(x.port,x.p,r);assert(out.oldRetained);x.reopen();
  const row=await x.port.readPair(r);
  for(const m of x.moves){assert.equal(row[m.pointer],m.to);assert.deepEqual(readFileSync(x.file(m.to)),readFileSync(x.file(m.from)));}
  await rehearseMeasurementPair(x.port,x.p,r);
 }finally{x.close();}
});
test('thumbnail copy failure cannot expose half-album; resume from durable receipt after restart',async()=>{
 const x=pairFixture();try{x.inject.thumbFailure=true;await assert.rejects(rehearseMeasurementPair(x.port,x.p,r));const row=await x.port.readPair(r);assert.equal(row.storage_path,x.refs[0].path);assert.equal(row.thumb_path,x.refs[1].path);x.reopen();x.inject.thumbFailure=false;await rehearseMeasurementPair(x.port,x.p,r);for(const m of x.moves)assert(existsSync(x.file(m.from)));}finally{x.close();}
});
test('pair CAS protects concurrent album revision, and lost response reads back same pair',async()=>{
 for(const mode of ['edit','lostCAS']){const x=pairFixture();try{x.inject[mode]=true;await assert.rejects(rehearseMeasurementPair(x.port,x.p,r));x.reopen();let row=await x.port.readPair(r);if(mode==='edit'){assert.equal(row.storage_path,x.refs[0].path);assert.equal(row.thumb_path,x.refs[1].path);}else{x.inject.lostCAS=false;await rehearseMeasurementPair(x.port,x.p,r);row=await x.port.readPair(r);for(const m of x.moves)assert.equal(row[m.pointer],m.to);}for(const m of x.moves)assert(existsSync(x.file(m.from)));}finally{x.close();}}
});
test('copy is harmless before old-client transition; pointer never switches without owner-bound write fence',async()=>{
 const x=fixture();try{x.inject.noFence=true;await assert.rejects(rehearseMediaMove(x.port,x.p,x.m),/switch_fence_missing/);assert.equal((await x.port.readLink(r)).path,x.m.from);assert(existsSync(x.file(x.m.from)));assert(existsSync(x.file(x.m.to)));x.reopen();x.inject.noFence=false;await rehearseMediaMove(x.port,x.p,x.m);assert.equal((await x.port.readLink(r)).path,x.m.to);}finally{x.close();}
 const y=pairFixture();try{y.inject.noFence=true;await assert.rejects(rehearseMeasurementPair(y.port,y.p,r),/switch_fence_missing/);const row=await y.port.readPair(r);assert.equal(row.storage_path,y.refs[0].path);assert.equal(row.thumb_path,y.refs[1].path);}finally{y.close();}
});

test('undated PNG keeps exact MIME and hash, never joins calendar or unrelated account; release needs independent proof',()=>{
 const row=legacy('user_measurements','C',null,h,{mime:'image/png'});
 const p=plan({legacy:[row,{...row,owner:b}]});
 assert.equal(p.undatedMoves.length,1);assert.equal(p.legacyMoves.length,0);
 assert.equal(p.undatedMoves[0].mime,'image/png');assert.equal(p.undatedMoves[0].sha256,h);
 assert.equal(p.undatedMoves[0].day,null);
 assert(privateMediaReleaseGate({plan:p,proof:{owner:a,manifestDigest:p.digest},serverState:'eligible'}).gaps.includes('undatedArchiveLosslessAndVisibleVerified'));
 for(const input of [{legacy:[row,row]},{legacy:[row],deletions:[{owner:a,day:date}]}]){
   const q=plan(input);assert.equal(q.undatedMoves.length,0);assert.equal(q.readyForRehearsal,false);
 }
});
