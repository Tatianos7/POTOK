/** Android Debug WebView fixture only; no real media or account access. */
export function installPrivateMediaPreviewFixture(host, owner='0bdf0804-0bdf-4080-a0bf-08040bdf0804') {
  const prior=window.fetch.bind(window);
  const day=new Date().toISOString().slice(0,10);
  const asset='c621d193-9adb-4b1f-a99d-123456789012';
  const state={allow:sessionStorage.getItem('potok-ci-media-denied')!=='1',calls:0,legacyCalls:0,checks:0};
  window.__potokMediaPreviewFixture=state;
  const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;
  const context=canvas.getContext('2d');context.fillStyle='#336699';context.fillRect(0,0,2,2);
  const bytes=Uint8Array.from(atob(canvas.toDataURL('image/jpeg').split(',')[1]),x=>x.charCodeAt(0));
  const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
  window.fetch=async(input,init)=>{
    const req=new Request(input,init),url=new URL(req.url);
    if(url.hostname!==host)return prior(input,init);
    if(url.pathname==='/rest/v1/rpc/private_media_stage_preview_allowed_v1'){state.checks++;return json(state.allow);}
    if(url.pathname==='/rest/v1/measurement_photo_assets'&&req.method==='GET'){
      return json([{id:asset,user_id:owner,day,slot:'main_1',storage_path:'user/'+owner+'/measurements/'+day+'/main_1.jpg',thumb_path:'user/'+owner+'/measurements/'+day+'/thumb_main_1.jpg',updated_at:day+'T00:00:00Z'}]);
    }
    if(url.pathname==='/functions/v1/measurement-private-media-v1'){
      state.calls++;
      const body=await req.json();
      if(!state.allow||body.assetId!==asset||body.variant!=='thumbnail'||req.cache!=='no-store')return new Response(null,{status:403});
      return new Response(bytes,{headers:{'Content-Type':'image/jpeg','Content-Length':String(bytes.length),'Cache-Control':'private, no-store'}});
    }
    if(url.pathname.startsWith('/storage/v1/')){state.legacyCalls++;return json({message:'Old route denied'},403);}
    return prior(input,init);
  };
}
export async function verifyPrivateMediaPreview({evaluate,waitFor,go,reload}){
  await go('/progress/measurements');
  const img="document.querySelector('img[alt=\"Фото 1\"]')";
  await waitFor('protected old-format thumbnail decoded in Android WebView',async()=>{
    return evaluate(`(()=>{const img=${img};if(!img)return false;img.loading='eager';img.scrollIntoView();return img.complete&&img.naturalWidth===2&&img.src.startsWith('blob:')})()`);
  },45000);
  const before=await evaluate('({...window.__potokMediaPreviewFixture})');
  if(before.calls<1||before.checks<1||before.legacyCalls!==0)throw Error('Protected media did not use only authorized route');
  await evaluate("sessionStorage.setItem('potok-ci-media-denied','1')");
  await reload();
  await waitFor('denied preview does not show old photo',async()=>{
    if(await evaluate("location.pathname!=='/progress/measurements'"))await go('/progress/measurements');
    return await evaluate("document.body.innerText.includes('Фото временно недоступны') && !document.querySelector('img[alt=\"Фото 1\"]')");
  },45000);
  const after=await evaluate('({...window.__potokMediaPreviewFixture})');
  if(after.checks<1||after.calls!==0||after.legacyCalls!==0)throw Error('Unenrolled preview attempted private or legacy media read');
  console.log('PASS: isolated media preview Android old-format thumbnail and denied enrollment; no legacy storage request');
}
