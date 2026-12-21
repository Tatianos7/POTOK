export type Retirement = { user_id: string; object_path: string };
export interface RetirementPort {
  batch(limit: number): Promise<Retirement[]>;
  remove(path: string): Promise<boolean>;
  acknowledge(item: Retirement): Promise<boolean>;
}

function validPath(item: Retirement): boolean {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(item.user_id)) return false;
  const prefix = `user/${item.user_id}/measurements/`;
  return item.object_path.startsWith(prefix) &&
    /^\d{4}-\d{2}-\d{2}\/(v2\/(thumb_)?(main|extra)_[1-3]_[0-9a-f-]{36}|(thumb_)?(main|extra)_[1-3])\.jpg$/.test(item.object_path.slice(prefix.length));
}

/** The DB supplies and verifies the queue; never accepts object paths from HTTP input. */
export async function processRetirementBatch(port: RetirementPort) {
  const batch = await port.batch(24);
  let removed = 0, pending = 0;
  for (const item of batch.slice(0,24)) {
    if (!validPath(item)) { pending++; continue; }
    try {
      if (!(await port.remove(item.object_path))) { pending++; continue; }
      if (!(await port.acknowledge(item))) { pending++; continue; }
      removed++;
    } catch { pending++; }
  }
  return { checked: removed + pending, removed, pending };
}

async function equalSecret(a: string, b: string): Promise<boolean> {
  const bytes = new TextEncoder();
  const [x,y] = await Promise.all([a,b].map(s => crypto.subtle.digest('SHA-256',bytes.encode(s))));
  let different=0;
  for (let i=0;i<32;i++) different |= new Uint8Array(x)[i]^new Uint8Array(y)[i];
  return different===0;
}

export function retirementHttpHandler(secret: string | undefined, makePort: () => RetirementPort) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') return new Response(null,{status:405});
    if (!secret || secret.length < 32) return new Response(null,{status:503});
    const supplied=request.headers.get('x-potok-cleanup-secret');
    if (!supplied || supplied.length > 512 || !(await equalSecret(secret,supplied))) return new Response(null,{status:401});
    try {
      const result=await processRetirementBatch(makePort());
      return Response.json(result,{status:200,headers:{'Cache-Control':'no-store'}});
    } catch { return new Response(null,{status:503}); }
  };
}
