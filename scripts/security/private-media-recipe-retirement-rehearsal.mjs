/** Local synthetic-only worker contract. Provider deletion must be an actual
 * object API operation, not metadata SQL. Unknown responses do not confirm
 * absence; rerun the durable receipt until independent probes agree. */
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][0-9a-f]{3}-[89ab][a-f0-9]{3}-[0-9a-f]{12}$/;
function exactReceipt(r,path){if(!r||r.path!==path||!UUID.test(r.owner)||!UUID.test(r.recipe)||!UUID.test(r.objectId)||typeof r.version!=='string'||!r.version)return false;
 const prefix='user/'+r.owner+'/recipes/'+r.recipe+'/cover';return path===prefix+'.jpg'||(path.startsWith(prefix+'_')&&path.endsWith('.jpg')&&UUID.test(path.slice(prefix.length+1,-4)));
}
export async function rehearseRecipeRetirement(port,path){
 if(port?.syntheticOnly!==true)throw Error('retirement_synthetic_only');
 const r=await port.claim(path);
 if(!exactReceipt(r,path))throw Error('retirement_scope_unverified');
 const verify=async()=>{
  const latest=await port.claim(path);
  if(!exactReceipt(latest,path)||latest.owner!==r.owner||latest.recipe!==r.recipe||latest.objectId!==r.objectId||latest.version!==r.version)throw Error('retirement_receipt_changed');
  const obj=await port.inspect(path);
  if(obj?.state==='absent'&&obj.metadataAbsent===true&&obj.bytesAbsent===true)return 'absent';
  if(obj?.state==='present'&&obj.owner===r.owner&&obj.objectId===r.objectId&&obj.version===r.version)return 'present';
  throw Error('retirement_object_unverified');
 };
 let state=await verify();
 if(r.confirmed===true){if(state!=='absent')throw Error('retirement_confirmed_object_returned');return 'already_confirmed';}
 if(state==='present'){
  await port.removeExact(r); // throws for unknown response; next run checks independent bytes again
  state=await verify();
 }
 if(state!=='absent')throw Error('retirement_bytes_still_present');
 if(await port.confirm(r)!==true)throw Error('retirement_receipt_unconfirmed');
 return 'confirmed';
}
