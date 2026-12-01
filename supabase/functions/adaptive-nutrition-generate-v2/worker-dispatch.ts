export interface GenerationEdgeRuntimeV1 {
  continue(requestOperationId:string):Promise<unknown>;
  close():Promise<void>;
}

/** A successful public request supplies only its database-issued UUID. Background
 * work has server-held credentials, a fixed target, and no raw exception output.
 * The database request remains durable if the isolate is later terminated.
 */
export function createGenerationBackgroundDispatcherV1(deps:{
  createRuntime():Promise<GenerationEdgeRuntimeV1>;
  waitUntil(promise:Promise<void>):void;
}) {
  const inFlight=new Set<string>();
  return (requestOperationId:string):void => {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestOperationId))
      throw Error('INVALID_GENERATION_REQUEST_ID');
    if(inFlight.has(requestOperationId))return;
    inFlight.add(requestOperationId);
    let registered=false;
    const task=Promise.resolve().then(async()=>{
      if (!registered) return;
      let runtime:GenerationEdgeRuntimeV1|undefined;
      try {runtime=await deps.createRuntime();await runtime.continue(requestOperationId);}
      catch {/* Status/retry identity are held by the database. No raw details in logs. */}
      finally {if(runtime)await runtime.close().catch(()=>{});inFlight.delete(requestOperationId);}
    });
    try {deps.waitUntil(task);}catch(error){inFlight.delete(requestOperationId);throw error;}
    registered=true;
  };
}
