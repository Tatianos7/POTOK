/** Draft client for the protected workout media endpoint; not activated.
 * Selection-time loading only: one bounded file, never bulk-prefetch videos.
 * Never creates a signed URL, persists bytes, or falls back to REST.
 */
export const EXERCISE_PRIVATE_MEDIA_CHUNK_BYTES = 4 * 1024 * 1024;
const STAGE_ORIGIN = 'https://ozidryfvhkcbtpnulakq.supabase.co';
const MIME = new Set(['image/jpeg','image/png','image/webp','video/mp4','video/quicktime']);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[a-f0-9]{12}$/;
type Session = { owner: string; sessionId: string; accessToken: string };
type GetSession = () => Promise<Session | null>;
type FileKind = 'image' | 'video';
type Options = { origin: string; publicKey: string; getSession: GetSession; fetchImpl?: typeof fetch; create?: (blob: Blob) => string; revoke?: (url: string) => void; };

export class ExercisePrivateMediaCandidate {
  private generation=0;
  private active?: AbortController;
  private url?: string;
  private readonly fetchImpl: typeof fetch;
  private readonly create: (blob: Blob) => string;
  private readonly revoke: (url: string) => void;
  constructor(private readonly options: Options) {
    if(options.origin!==STAGE_ORIGIN||!options.publicKey) throw Error('private_media_stage_config');
    this.fetchImpl=options.fetchImpl??fetch;
    this.create=options.create??(blob=>URL.createObjectURL(blob));
    this.revoke=options.revoke??(url=>URL.revokeObjectURL(url));
  }
  clear(): void {
    this.generation++;
    this.active?.abort(); this.active=undefined;
    if(this.url) this.revoke(this.url);
    this.url=undefined;
  }
  async open(owner: string, mediaId: string, kind: FileKind): Promise<string> {
    this.clear();
    const generation=this.generation;
    const controller=new AbortController();
    this.active=controller;
    // A canceled old request must not clear the new selection.
    const check=()=>{if(controller.signal.aborted||generation!==this.generation)throw Error('private_media_cancelled')};
    try {
      if(!UUID.test(owner)||!UUID.test(mediaId)||!['image','video'].includes(kind))throw Error('private_media_invalid_selection');
      const session=await this.options.getSession(); check();
      if(!session||session.owner!==owner||!UUID.test(session.sessionId)||!session.accessToken)throw Error('private_media_session');
      const requireSameSession=async()=>{
        const s=await this.options.getSession();check();
        if(!s||s.owner!==owner||s.sessionId!==session.sessionId||!s.accessToken)throw Error('private_media_session');
        return s;
      };
      const chunks: Blob[]=[];
      let offset=0, size:number|null=null, mime:string|null=null, revision:string|null=null;
      const limit=(kind==='video'?50:10)*1024*1024;
      do {
        const s=await requireSameSession();
        const timer=setTimeout(()=>controller.abort(),30000);
        let r:Response, blob:Blob;
        try {
          r=await this.fetchImpl(STAGE_ORIGIN+'/functions/v1/exercise-private-media-v1',{
            method:'POST',credentials:'omit',cache:'no-store',redirect:'error',signal:controller.signal,
            headers:{'Authorization':'Bearer '+s.accessToken,'apikey':this.options.publicKey,'Content-Type':'application/json'},
            body:JSON.stringify({mediaId,offset,revision}),
          });
          check();
          const newRevision=r.headers.get('X-Potok-Media-Revision');
          const newSize=Number(r.headers.get('X-Potok-Media-Size'));
          const newOffset=r.headers.get('X-Potok-Media-Offset');
          const newMime=r.headers.get('Content-Type');
          if(r.status!==200||!r.headers.get('Cache-Control')?.includes('no-store')||!newRevision||!/^[a-f0-9]{64}$/.test(newRevision)||!Number.isSafeInteger(newSize)||newSize<4||newSize>limit||newOffset!==String(offset)||!newMime||!MIME.has(newMime)||!newMime.startsWith(kind+'/')||(size!==null&&(size!==newSize||mime!==newMime||revision!==newRevision))) throw Error('private_media_revision');
          const expected=Math.min(EXERCISE_PRIVATE_MEDIA_CHUNK_BYTES,newSize-offset);
          if(expected<=0||r.headers.get('Content-Length')!==String(expected))throw Error('private_media_size');
          // Do not call arrayBuffer()/blob() on an unbounded transport body.
          const reader=r.body?.getReader();
          if(!reader) throw Error('private_media_body');
          let received=0; const segments:Uint8Array<ArrayBuffer>[]=[];
          try {
            for(;;){
              const value=await reader.read(); check();
              if(value.done)break;
              received+=value.value.byteLength;
              if(received>expected){await reader.cancel();throw Error('private_media_size')}
              segments.push(new Uint8Array(value.value));
            }
          }catch(e){try{await reader.cancel()}catch{};throw e}
          if(received!==expected)throw Error('private_media_size');
          blob=new Blob(segments,{type:newMime});
          size=newSize; mime=newMime; revision=newRevision;
        } finally {clearTimeout(timer)}
        check(); chunks.push(blob);offset+=blob.size;
      }while(size!==null && offset<size);
      if(size===null||offset!==size||mime===null)throw Error('private_media_size');
      await requireSameSession();
      const blob=new Blob(chunks,{type:mime});
      this.url=this.create(blob);
      return this.url;
    } catch (e) {
      if(generation===this.generation)this.clear();
      throw e;
    } finally {if(generation===this.generation)this.active=undefined}
  }
}
