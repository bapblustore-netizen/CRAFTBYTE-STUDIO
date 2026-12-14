function voiceOptions(selected, silentLabel) {
  const voices = [
    {value:'vi-VN-HoaiMyNeural',name:'Hoài My · Edge'},
    {value:'vi-VN-NamMinhNeural',name:'Nam Minh · Edge'},
    ...(health.voices || []).map(v => ({value:v.value, name:v.name+' · ElevenLabs'}))
  ];
  const omniVoices = [
    {value:'omnivoice:vi', language:'Tiếng Việt'},
    {value:'omnivoice:en', language:'Tiếng Anh'},
    {value:'omnivoice:zh', language:'Tiếng Trung (Quan thoại)'}
  ];
  voices.unshift(...omniVoices
    .filter(({value}) => health.omnivoice || selected === value)
    .map(({value, language}) => ({
      value, name:'OmniVoice · '+language+(health.omnivoice?' · Local':' · Chưa sẵn sàng')
    })));
  if (health.khanhtts || selected === 'omnivoice:khanh') {
    voices.push({value:'omnivoice:khanh', name:health.khanhtts
      ? 'KhanhTTS · Tiếng Việt · Local (thử nghiệm)' : 'KhanhTTS · Chưa sẵn sàng'});
  }
  if (silentLabel) voices.unshift({value:'none',name:silentLabel});
  if (selected?.startsWith('elevenlabs:') && !voices.some(v=>v.value === selected)) {
    voices.push({value:selected,name:'ElevenLabs · '+selected.slice(10)+' (đã lưu)'});
  }
  return voices.map(v=>`<option value="${esc(v.value)}" ${selected === v.value?'selected':''}>${esc(v.name)}</option>`).join('');
}
function voicePicker(label, selected, silentLabel) {
  return `<div class="field full" data-voice-picker><label class="field"><span>${esc(label)}</span>
  <select name="voice" data-silent="${esc(silentLabel||'')}">${voiceOptions(selected,silentLabel)}</select></label>
  <div class="buttons">
  ${button('Nghe mẫu ElevenLabs','voice-sample','small','type="button"')}</div></div>`;
}
actions['sync-voices'] = async () => {
  if (!requireLocal()) return;
  if (!health.elevenlabs) throw new Error('Lưu khóa ElevenLabs trong Cài đặt. Hoài My và Nam Minh dùng được qua Edge.');
  const data = await api('/voices/elevenlabs/sync','POST');
  health.voices = data.voices;
  for (const el of document.querySelectorAll('[data-voice-picker] select')) {
    el.innerHTML = voiceOptions(el.value,el.dataset.silent);
  }
  if($('#voice-count'))$('#voice-count').textContent=data.voices.length+' giọng đã nạp';
  toast('Đã nạp '+data.voices.length+' giọng từ ElevenLabs.');
};
actions['voice-sample'] = () => {
  const id = document.querySelector('[data-voice-picker] select')?.value;
  const sample = health.voices?.find(v=>v.value === id)?.preview;
  if (!id?.startsWith('elevenlabs:')) throw new Error('Nạp và chọn một giọng ElevenLabs để nghe bản mẫu.');
  if (!sample) throw new Error('Giọng này chưa có bản nghe mẫu trong thư viện.');
  modal('Mẫu giọng ElevenLabs',`<audio controls autoplay preload="metadata" src="${esc(sample)}"></audio>`);
};
