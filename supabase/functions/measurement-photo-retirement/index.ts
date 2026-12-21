import { createClient } from '@supabase/supabase-js';
import { retirementHttpHandler, type Retirement } from './worker.ts';

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (request: Request) => Promise<Response>): void;
};

function configured(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error('retirement_configuration_missing');
  return value;
}

Deno.serve(retirementHttpHandler(Deno.env.get('MEASUREMENT_PHOTO_CLEANUP_SECRET'), () => {
  const client=createClient(configured('SUPABASE_URL'),configured('SUPABASE_SERVICE_ROLE_KEY'),
    {auth:{persistSession:false,autoRefreshToken:false}});
  return {
    async batch(limit) {
      const {data,error}=await client.rpc('get_measurement_photo_cleanup_batch_v1',{p_limit:limit});
      if(error) throw new Error('retirement_batch_failed');
      return (data ?? []) as Retirement[];
    },
    async remove(path) {
      const {error}=await client.storage.from('measurements-photos').remove([path]);
      return !error;
    },
    async acknowledge(item) {
      const {data,error}=await client.rpc('ack_measurement_photo_cleanup_v1',{p_user_id:item.user_id,p_object_path:item.object_path});
      return !error && data===true;
    },
  };
}));
