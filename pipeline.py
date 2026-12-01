"""Seven visible stages, derived from saved inputs and actual job events."""
STAGES=[('extract','Trích xuất'),('references','Ảnh nhân vật / sản phẩm'),('scenes','Phân cảnh'),('voice','Lồng tiếng'),('visuals','Dựng hình'),('compose','Ghép video'),('publish','Xuất bản')]
def project_pipeline(p,jobs,muse_jobs,publish_jobs):
    steps={key:{'id':key,'label':label,'status':'pending','detail':'Chưa thực hiện'} for key,label in STAGES}
    def setstep(key,status,detail):steps[key].update(status=status,detail=detail)
    setstep('extract','done' if any(p.get('fields',{}).values()) else 'pending','Nội dung/metadata đã lưu; cần kiểm tra thông tin sản phẩm.')
    refs=[p.get('image_id'),*[s.get('image_id') for s in p.get('scenes',[])]]
    setstep('references','done' if any(refs) else 'skipped','Dùng ảnh đã chọn; chưa sinh ảnh nhân vật nhất quán bằng AI.' if any(refs) else 'Chưa chọn ảnh: dựng thẻ chữ, không tự sinh ảnh nhân vật.')
    if p.get('scenes') and all(s.get('text','').strip() for s in p['scenes']):setstep('scenes','done',f"{len(p['scenes'])} cảnh đã có nội dung; bạn có thể chỉnh từng cảnh.")
    if p.get('voice','none')=='none':setstep('voice','done' if p.get('audio_id') else 'skipped','Dùng bản thu đã chọn.' if p.get('audio_id') else 'Video không có giọng đọc AI.')
    # jobs are newest first. Prefer the latest submitted output across both engines.
    candidates=[(j,'local') for j in jobs if j.get('project_id')==p['id']]+[(j,'muse') for j in muse_jobs if j.get('project_id')==p['id']]
    candidates.sort(key=lambda x:x[0].get('created',''),reverse=True)
    source=None;j=None
    if candidates:
        j,source=candidates[0]
        if source=='local':
            for k,v in j.get('steps',{}).items():
                if k in steps:steps[k].update(v)
            if j['status']=='done':setstep('compose','done','MP4 đã dựng trên máy.');setstep('publish','ready','Đã xuất thành phẩm; chưa xác nhận đăng Facebook.')
        else:
            state=j['status'];setstep('voice','skipped','Âm thanh do Muse xử lý trong clip; không có bước TTS riêng.')
            setstep('visuals','done' if state in {'downloading','done'} else 'running' if state in {'submitting','polling'} else 'failed' if state in {'failed','needs_review'} else 'pending',j.get('message',''))
            setstep('compose','done' if state=='done' else 'running' if state=='downloading' else 'pending','Clip Muse đã tải về; chưa ghép nhiều clip.' if state=='done' else 'Chờ clip Muse và tải về máy.')
            if state=='done':setstep('publish','ready','Video đã tải; chưa xác nhận đăng Facebook.')
        publication=next((x for x in publish_jobs if x['job_id']==j['id'] and x['source']==source and x['status']!='cancelled'),None)
        if publication:
            state=publication['status'];setstep('publish','done' if state=='published' else 'failed' if state in {'failed','needs_review'} else 'ready' if state in {'draft','scheduled'} else 'running',publication['message'])
    return {'project_id':p['id'],'job_id':j['id'] if j else None,'snapshot_notice':'Tiến trình thuộc lần chạy gần nhất; thay đổi bản nháp không sửa video đã dựng.' if j else '', 'steps':list(steps.values())}
