"""Project stages derived from saved inputs, actual output types and remote confirmations."""

STAGES = [('extract', 'Trích xuất'), ('references', 'Ảnh nhân vật / sản phẩm'),
          ('scenes', 'Phân cảnh'), ('voice', 'Lồng tiếng'), ('visuals', 'Dựng hình'),
          ('compose', 'Ghép video'), ('publish', 'Xuất bản')]
CHANNELS = {'facebook': 'Facebook', 'youtube': 'YouTube', 'tiktok': 'TikTok',
            'zalo': 'Zalo OA', 'zalo_creator': 'Zalo Video', 'drive': 'Google Drive'}
STATE_LABELS = {'waiting': 'Chờ gửi', 'sending': 'Đang gửi', 'uploaded': 'Đã tải lên; chờ xử lý',
                'accepted': 'Đã tiếp nhận; chờ xác nhận', 'processing': 'Đang xử lý',
                'inbox': 'Cần hoàn tất trong hộp thư', 'manual': 'Cần đăng thủ công',
                'published': 'Đã xác nhận đăng', 'confirmed': 'Bạn đã xác nhận kênh nhận',
                'ready': 'Đã xử lý xong', 'draft': 'Chưa duyệt', 'scheduled': 'Chờ giờ đăng',
                'failed': 'Thất bại', 'review': 'Cần đối chiếu', 'needs_review': 'Cần đối chiếu',
                'cancelled': 'Đã hủy', 'zalo_paused': 'Cần kiểm tra lại'}


def _complete(channel, state):
    return state in {'published', 'confirmed'} or (channel == 'drive' and state == 'uploaded') or (channel == 'youtube' and state == 'ready')


def _publication_state(aliases, publish_jobs, campaigns):
    events = []
    for run in campaigns:
        if (run.get('source'), run.get('job_id')) not in aliases:
            continue
        if not run.get('output') and run.get('status') in {'queued', 'preparing', 'rendering', 'failed'}:
            continue
        for channel, result in run.get('results', {}).items():
            if channel == 'facebook' and result.get('status') == 'facebook_queue':
                result = next((post for post in publish_jobs if post.get('id') == run['id']), result)
            events.append((run.get('updated') or run.get('created', ''), channel, result))
    for post in publish_jobs:
        if (post.get('source'), post.get('job_id')) in aliases and post.get('status') != 'cancelled':
            events.append((post.get('updated') or post.get('created') or post.get('at', ''), 'facebook', post))
    events.sort(key=lambda event: event[0], reverse=True)
    latest = {}
    for _, channel, result in events:
        latest.setdefault(channel, result)
    if not latest:
        return None
    completed = [_complete(channel, result.get('status')) for channel, result in latest.items()]
    states = {result.get('status') for result in latest.values()}
    failed = {'failed', 'review', 'needs_review', 'cancelled'}
    if all(completed):
        state = 'done'
    elif states <= failed:
        state = 'failed'
    elif any(completed) or states & (failed | {'manual', 'inbox', 'zalo_paused'}):
        state = 'partial'
    elif states <= {'draft', 'scheduled'}:
        state = 'ready'
    else:
        state = 'running'
    details = []
    for channel, result in latest.items():
        message = result.get('message') or STATE_LABELS.get(result.get('status'), 'Đang chờ xác nhận')
        details.append(CHANNELS.get(channel, channel) + ': ' + message[:300])
    return state, ' · '.join(details)


def project_pipeline(p, jobs, muse_jobs, publish_jobs, campaigns=(), assets=()):
    candidates = [(job, 'local') for job in jobs if job.get('project_id') == p['id']]
    candidates += [(job, 'muse') for job in muse_jobs if job.get('project_id') == p['id']]
    known_jobs = {job['id'] for job, _ in candidates}
    for asset in assets:
        if asset.get('project_id') != p['id'] or asset.get('kind') != 'video' or not asset.get('url') or asset.get('output_job') in known_jobs:
            continue
        # Imported clips are outputs too; linked copies of a job are aliases.
        created = asset.get('created') or asset.get('updated') or max(
            (run.get('created', '') for run in campaigns if run.get('source') == 'asset' and run.get('job_id') == asset['id']), default='')
        candidates.append(({**asset, 'status': 'done', 'output': asset['url'], 'created': created}, 'asset'))
    candidates.sort(key=lambda item: item[0].get('created', ''), reverse=True)
    job, source = candidates[0] if candidates else (None, None)
    inputs = (job.get('snapshot') or p) if job else p
    steps = {key: {'id': key, 'label': label, 'status': 'pending', 'detail': 'Chưa thực hiện'} for key, label in STAGES}

    def setstep(key, status, detail):
        steps[key].update(status=status, detail=detail)

    setstep('extract', 'done' if any(inputs.get('fields', {}).values()) else 'pending', 'Nội dung/metadata đã lưu; cần kiểm tra thông tin sản phẩm.')
    refs = [inputs.get('image_id'), *[scene.get('image_id') for scene in inputs.get('scenes', [])]]
    setstep('references', 'done' if any(refs) else 'skipped', 'Dùng ảnh đã chọn.' if any(refs) else 'Chưa chọn ảnh tham chiếu.')
    scenes = inputs.get('scenes', [])
    if scenes and all(scene.get('text', '').strip() and scene['text'].strip() != 'Điền nội dung đã kiểm chứng cho ảnh sản phẩm này.' for scene in scenes):
        setstep('scenes', 'done', f'{len(scenes)} cảnh đã có nội dung.')
    if inputs.get('voice', 'none') == 'none':
        setstep('voice', 'done' if inputs.get('audio_id') else 'skipped', 'Dùng bản thu đã chọn.' if inputs.get('audio_id') else 'Không chọn giọng đọc AI.')
    if job:
        state = job['status']
        if source == 'local':
            for key, value in job.get('steps', {}).items():
                if key in steps and key != 'publish':
                    steps[key].update(value)
            if state == 'done':
                kind = job.get('kind')
                if kind == 'video':
                    setstep('compose', 'done', 'Video đã dựng và xuất thành tệp.')
                    setstep('publish', 'ready', 'Video đã sẵn sàng; chưa có xác nhận từ kênh nhận.')
                elif kind in {'image', 'audio'}:
                    setstep('visuals' if kind == 'image' else 'voice', 'done', 'Ảnh đã xuất thành tệp.' if kind == 'image' else 'Âm thanh đã xuất thành tệp.')
                    setstep('compose', 'skipped', 'Thành phẩm là ảnh; không có bước ghép video.' if kind == 'image' else 'Thành phẩm là âm thanh; không có bước ghép video.')
                    setstep('publish', 'skipped', 'Chưa có quy trình đăng đa kênh cho loại tệp này.')
                else:
                    setstep('compose', 'pending', 'Tác vụ đã hoàn tất nhưng chưa có thông tin loại thành phẩm.')
        elif source == 'muse':
            setstep('voice', 'pending', 'Cần kiểm tra âm thanh trong clip Muse; chưa có bước TTS riêng.')
            setstep('visuals', 'done' if state in {'downloading', 'done'} else 'running' if state in {'submitting', 'polling'} else 'failed' if state in {'failed', 'needs_review'} else 'pending', job.get('message', ''))
            setstep('compose', 'done' if state == 'done' else 'running' if state == 'downloading' else 'pending', 'Clip Muse đã tải về; chưa ghép nhiều clip.' if state == 'done' else 'Chờ clip Muse được tải về.')
            if state == 'done':
                setstep('publish', 'ready', 'Video đã sẵn sàng; chưa có xác nhận từ kênh nhận.')
        else:
            if job.get('has_audio') is True:
                setstep('voice', 'ready', 'Tệp có luồng âm thanh. Nghe lại để kiểm tra lời thoại, tiếng nền và âm lượng.')
            elif job.get('has_audio') is False:
                setstep('voice', 'pending', 'Tệp chưa có luồng âm thanh. Có thể thêm bản thu ở Lồng tiếng video.')
            else:
                setstep('voice', 'pending', 'Chưa kiểm tra luồng âm thanh của tệp đã nhập.')
            setstep('visuals', 'done', 'Video đã được nhập vào Studio.')
            setstep('compose', 'done', 'Tệp video đã sẵn sàng trong Studio.')
            setstep('publish', 'ready', 'Video đã sẵn sàng; chưa có xác nhận từ kênh nhận.')
        aliases = {(source, job['id'])}
        aliases.update(('asset', asset['id']) for asset in assets if asset.get('output_job') == job['id'])
        publication = _publication_state(aliases, publish_jobs, campaigns)
        if publication:
            setstep('publish', *publication)
    return {'project_id': p['id'], 'job_id': job['id'] if job else None,
            'snapshot_notice': 'Tiến trình thuộc thành phẩm gần nhất; thay đổi bản nháp không sửa tệp đã tạo.' if job else '',
            'steps': list(steps.values())}
