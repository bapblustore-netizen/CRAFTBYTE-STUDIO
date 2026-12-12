const aiProviders = [
  {name:'OpenAI', keys:{OPENAI_API_KEY:'Khóa API', OPENAI_TEXT_MODEL:'Model viết và dịch'}, ready:()=>health.openai_text},
  {name:'ElevenLabs', keys:{ELEVENLABS_API_KEY:'Khóa API'}, ready:()=>health.elevenlabs},
  {name:'fal.ai · NHẠC AI', keys:{FAL_KEY:'Khóa API fal.ai'}, ready:()=>Boolean(health.ai_settings?.saved?.FAL_KEY)},
  {name:'Muse', keys:{MUSE_PROVIDER:'Nhà cung cấp', MUSE2API_KEY:'Khóa muse2api', USEAPI_TOKEN:'Token useapi'}, ready:()=>integrationState.muse_configured},
  {name:'Facebook Page', keys:{FACEBOOK_PAGE_ID:'Page ID', FACEBOOK_PAGE_ACCESS_TOKEN:'Page access token có quyền đăng bài'}, ready:()=>integrationState.facebook_configured},
  {name:'YouTube', keys:{YOUTUBE_ACCESS_TOKEN:'OAuth access token có quyền tải video và đọc trạng thái kênh'}, ready:()=>Boolean(health.ai_settings?.saved?.YOUTUBE_ACCESS_TOKEN)},
  {name:'Zalo OA', keys:{ZALO_OA_TOKEN:'OA access token có quyền quản lý bài viết', ZALO_COVER_URL:'URL HTTPS ảnh bìa công khai'}, ready:()=>Boolean(health.ai_settings?.saved?.ZALO_OA_TOKEN && health.ai_settings?.channels?.ZALO_COVER_URL)},
  {name:'TikTok', keys:{TIKTOK_ACCESS_TOKEN:'Access token của tài khoản TikTok (quyền video.upload)'}, ready:()=>Boolean(health.ai_settings?.saved?.TIKTOK_ACCESS_TOKEN)},
  {name:'Gemini', keys:{GEMINI_API_KEY:'Khóa API', GEMINI_TEXT_MODEL:'Model viết và dịch (tùy chọn)', GEMINI_IMAGE_MODEL:'Model tạo ảnh (tùy chọn)'}, ready:()=>health.gemini_text || health.gemini_image},
  {name:'Dịch trên máy chủ', keys:{OLLAMA_MODEL:'Model Ollama', WHISPER_MODEL:'Model Whisper'}}
];

function providerInput(key,label,config) {
  if (key === 'MUSE_PROVIDER') {
    return '<label class="field"><span>Nhà cung cấp</span><select name="MUSE_PROVIDER">' +
      Object.entries({'':'Chọn nhà cung cấp',muse2api:'muse2api',useapi:'useapi.net'}).map(([value,text])=>
        '<option value="'+value+'" '+(value===config.muse_provider?'selected':'')+'>'+text+'</option>').join('')+'</select></label>';
  }
  const secret = Object.hasOwn(config.saved,key);
  const value = secret ? '' : (config.models[key] || config.channels?.[key] || '');
  const hint = secret && config.saved[key] ? 'Đã lưu · để trống để giữ khóa' : label;
  return '<label class="field"><span>'+esc(label)+'</span><input name="'+key+'" type="'+(secret?'password':'text')+
    '" autocomplete="off" spellcheck="false" value="'+esc(value)+'" placeholder="'+esc(hint)+'"></label>';
}

function aiSettingsPanel() {
  const config = health.ai_settings;
  const cards = local && config ? aiProviders.map((provider,index)=>{
    const state = provider.ready ? (provider.ready() ? 'Đã cấu hình' : 'Chưa đủ cấu hình') : 'Model cục bộ';
    const sync = provider.name === 'ElevenLabs' ? '<p id="voice-count">'+(health.voices||[]).length+' giọng đã nạp</p>'+
      button('Nạp giọng ElevenLabs','sync-voices','small','type="button"') : '';
    return '<details class="panel"><summary><strong>'+provider.name+'</strong> · '+state+'</summary>'+
      '<form id="provider-'+index+'" autocomplete="off"><div class="form-grid">'+
      Object.entries(provider.keys).map(([key,label])=>providerInput(key,label,config)).join('')+
      '</div>'+button('Lưu '+provider.name,'save-provider','primary','type="button" data-provider="'+index+'"')+
      '</form>'+sync+(provider.name==='Muse'?museAccountsPanel():'')+'</details>';
  }).join('') : '<p class="notice">Cần kết nối máy chủ Studio để quản lý khóa dùng chung.</p>';
  return directMcpPanel()+'<details class="panel"><summary>API, model và kênh đăng · tùy chọn</summary><section><p>Khóa và model được lưu trên máy chủ cho tất cả studio. Khóa đã nhập được giữ lại khi để trống.</p>'+
    cards+'</section></details>'+otherConnections();
}

actions['save-provider'] = async (buttonEl) => {
  if (!requireLocal()) return;
  const provider = aiProviders[Number(buttonEl.dataset.provider)];
  const fields = new FormData(buttonEl.form);
  const changes = {};
  for(const key of Object.keys(provider.keys)){
    const value = String(fields.get(key)||'').trim();
    const old = key==='MUSE_PROVIDER' ? health.ai_settings.muse_provider : (health.ai_settings.models[key] || health.ai_settings.channels?.[key]);
    if(value && value!==old) changes[key]=value;
  }
  if(!Object.keys(changes).length) {toast('Chưa có thay đổi để lưu.');return;}
  health=await api('/settings/ai','PUT',changes);
  buttonEl.form.reset();
  for(const input of buttonEl.form.querySelectorAll('input[type=password]')) input.value='';
  let message='Đã lưu cấu hình '+provider.name+' cho tất cả studio.';
  if(changes.ELEVENLABS_API_KEY){
    try{
      const result=await api('/voices/elevenlabs/sync','POST');
      health.voices=result.voices;
      message+=' Đã nạp '+result.voices.length+' giọng.';
    }catch(error){message+=' Chưa nạp được giọng. '+error.message;}
  }
  await refreshIntegrations();
  if(current==='settings')await render();
  toast(message);
};
