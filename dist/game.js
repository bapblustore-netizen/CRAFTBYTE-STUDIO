const gameStageHints = [
  'Ghi mục tiêu người chơi, thao tác chính, luật thắng thua và nền tảng đích.',
  'Liệt kê nhân vật, bối cảnh, nhạc và hiệu ứng. Ghi tên tệp hoặc link để nhóm dễ tìm.',
  'Ghi engine, đường dẫn dự án và cách mở bản chơi thử.',
  'Ghi lỗi, cách tái hiện và các mục cần sửa trước khi phát hành.',
  'Ghi phiên bản, link người chơi, hoặc tên tệp ZIP đã xuất từ OhMyGame.',
];

function gamePage(studio) {
  const [name, ...stages] = studio.fields;
  const steps = stages.map((stage, index) => `
    <div class="full">
      ${field(stage, draft.fields[stage] || '', 'f' + (index + 1), 'textarea', true)}
      <p class="muted">${gameStageHints[index]}</p>
    </div>`).join('');
  return `
    ${heading('DỰ ÁN GAME', studio.headline, studio.description)}
    <div class="editor-layout">
      <form id="studio-form" data-studio="game" data-project="${draft.id}" class="panel">
        <div class="form-grid">${field(name, draft.fields[name] || '', 'f0', 'text', true)}${steps}</div>
        <div class="buttons">
          ${button('Lưu dự án', 'save', 'primary', 'type="button"')}
          ${button('Xuất brief Markdown', 'export-game-brief', 'small', 'type="button"')}
          ${button('Xuất JSON dự án', 'export-current', 'small', 'type="button"')}
        </div>
      </form>
      <aside class="panel">
        <h3>Dựng và chơi thử</h3>
        <p class="muted">Dùng brief làm đầu vào trong OhMyGame hoặc engine bạn chọn. Sau khi chơi thử, cập nhật lỗi và link bản phát hành ở đây.</p>
        <div class="buttons">
          <a class="btn" href="https://ohmygame.ai" target="_blank" rel="noopener">Mở OhMyGame</a>
          ${button('Tải tài nguyên', 'upload', 'small')}
        </div>
        <h3>Trailer gameplay</h3>
        <p class="muted">Tải clip gameplay lên Thư viện rồi mở Cắt video để chọn đoạn dùng cho trailer.</p>
        <button class="btn" data-action="game-trailer">Mở Cắt video</button>
      </aside>
    </div>`;
}

actions['export-game-brief'] = () => {
  syncDraft();
  const [name, ...stages] = catalog.find(studio => studio.id === 'game').fields;
  if (!draft.fields[name] || !draft.fields[stages[0]]) {
    throw new Error('Nhập tên game và ý tưởng trước khi xuất brief.');
  }
  const title = draft.fields[name].replace(/[\r\n]+/g, ' ');
  const sections = stages.map(stage => '## ' + stage + '\n\n' + (draft.fields[stage] || 'Cần bổ sung.'));
  download('craftbyte-game-brief.md', ['# ' + title, ...sections].join('\n\n') + '\n', 'text/markdown;charset=utf-8');
};
