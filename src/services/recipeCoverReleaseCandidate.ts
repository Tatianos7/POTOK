const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
type Session={user:{id:string};access_token:string};
type Port={
 session:()=>Promise<Session|null>;
 protectedOwner:(owner:string)=>Promise<boolean>;
 readPointer:(owner:string,recipe:string)=>Promise<string|null>;
 reserve:(token:string,op:string,recipe:string,expected:string|null)=>Promise<unknown>;
 upload:(path:string,blob:Blob)=>Promise<void>;
 link:(token:string,op:string,recipe:string,expected:string|null,next:string|null)=>Promise<unknown>;
 makeId:()=>string;
};
export function ownedRecipeCoverPath(owner:string,recipe:string,path:string){
 if(!UUID.test(owner)||!UUID.test(recipe))return false;
 const prefix='user/'+owner+'/recipes/'+recipe+'/cover';
 return path===prefix+'.jpg'||(path.startsWith(prefix+'_')&&path.endsWith('.jpg')&&UUID.test(path.slice(prefix.length+1,-4)));
}
/** Never erase prior bytes, never fall back to local after an ambiguous upload.
 * The server reservation/retirement worker owns cleanup. Check real current
 * pointer after the link receipt, not just HTTP success. */
export async function changeRecipeCover(port:Port,owner:string,recipe:string,blob:Blob|null):Promise<string|null>{
 if(!UUID.test(owner)||!UUID.test(recipe)||!await port.protectedOwner(owner))throw Error('recipe_cover_unavailable');
 const session=await port.session();
 if(session?.user.id!==owner||!session.access_token)throw Error('recipe_cover_unavailable');
 const ensure=async()=>{const current=await port.session();if(current?.user.id!==owner||current.access_token!==session.access_token||!await port.protectedOwner(owner))throw Error('recipe_cover_session_changed');};
 const previous=await port.readPointer(owner,recipe);await ensure();
 if(previous&&!ownedRecipeCoverPath(owner,recipe,previous))throw Error('recipe_cover_previous_unknown');
 if(!blob&&!previous)return null;
 const op=port.makeId();if(!UUID.test(op))throw Error('recipe_cover_operation_invalid');
 let next:string|null=null;
 if(blob){
  if(!['image/jpeg','image/png','image/webp'].includes(blob.type)||blob.size<4||blob.size>5*1024*1024)throw Error('recipe_cover_file_invalid');
  next='user/'+owner+'/recipes/'+recipe+'/cover_'+op+'.jpg';
  if(await port.reserve(session.access_token,op,recipe,previous)!==next)throw Error('recipe_cover_reservation_unconfirmed');
  await ensure();
  await port.upload(next,blob);
  await ensure();
 }
 const result=await port.link(session.access_token,op,recipe,previous,next);
 if(result!=='linked'&&result!=='already_linked')throw Error('recipe_cover_link_unconfirmed');
 await ensure();
 if(await port.readPointer(owner,recipe)!==next)throw Error('recipe_cover_link_unconfirmed');
 await ensure();
 return next;
}
