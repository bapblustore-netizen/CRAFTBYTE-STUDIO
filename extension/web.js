// Import through the user's open first-party Studio tab. Chrome keeps its session cookies private.
const STUDIO_ORIGIN='https://bapblu-creator-studio.workspace-914891.chatgpt.site';
async function webConnection(){
  const tabs=await chrome.tabs.query({url:STUDIO_ORIGIN+'/*',currentWindow:true});
  const tab=tabs.find(t=>new URL(t.url).pathname==='/web')||tabs[0];
  if(!tab)throw new Error('Mở Studio web, đăng nhập trong cùng cửa sổ Chrome rồi gửi lại.');
  async function call(path,body,mime,expectedUser){
    const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},args:[STUDIO_ORIGIN,path,body,mime,expectedUser],func:async(origin,path,data,type,owner)=>{
      if(location.origin!==origin) return {error:'Tab Studio đã chuyển trang.'};
      try {
        const options={credentials:'same-origin',redirect:'error'};
        if(type){
          options.method='POST';
          options.headers={'Content-Type':type,'X-Craftbyte-Web':'1','X-Studio-User':owner};
          options.body=type==='application/json'?JSON.stringify(data):Uint8Array.from(atob(data),ch=>ch.charCodeAt(0));
        }
        const r=await fetch(path,options);
        if(!r.headers.get('content-type')?.includes('application/json'))return {error:'Hãy đăng nhập lại Studio web.'};
        const answer=await r.json();return r.ok?answer:{error:answer.error||'Gửi web thất bại.'};
      }catch{return {error:'Mở lại Studio web và kiểm tra kết nối.'};}
    }});
    if(result?.result?.error||!result?.result)throw new Error(result?.result?.error||'Không thấy tab Studio.');
    return result.result;
  }
  const me=await call('/web-api/me',null,null,null);
  return {
    async image(blob){
      const bytes=new Uint8Array(await blob.arrayBuffer());let binary='';
      for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
      return (await call('/web-api/images',btoa(binary),blob.type,me.id)).hash;
    },
    async finish(product,images){return call('/web-api/products',{...product,images},'application/json',me.id);}
  };
}
