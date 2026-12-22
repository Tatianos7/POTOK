import {canAccessPrivateDeviceCache} from './privateDeviceCache';
import {deleteUndatedProgressArchive,readUndatedProgressArchive} from './undatedProgressArchiveCandidate';
import {getPrivateMediaReleaseSession,getPrivateMediaReleaseMode,releaseCandidateRpc} from './privateMediaReleaseRuntime';
const port={session:getPrivateMediaReleaseSession,ownerAllowed:canAccessPrivateDeviceCache,request:releaseCandidateRpc};
export async function loadUndatedArchive(owner:string){
 if(await getPrivateMediaReleaseMode(owner)!=='protected')throw Error('archive_unavailable');
 const rows=await readUndatedProgressArchive(port,owner);
 if(await getPrivateMediaReleaseMode(owner)!=='protected')throw Error('archive_unavailable');
 return rows;
}
export async function removeUndatedArchive(owner:string,id:string){
 if(await getPrivateMediaReleaseMode(owner)!=='protected')throw Error('archive_unavailable');
 await deleteUndatedProgressArchive(port,owner,id);
 if(await getPrivateMediaReleaseMode(owner)!=='protected')throw Error('archive_unavailable');
}
