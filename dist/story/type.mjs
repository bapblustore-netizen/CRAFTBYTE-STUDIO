// Use identical embedded glyphs in browser previews and the headless renderer.
import plain from './fonts/StorySansRegular.mjs';
import bold from './fonts/StorySansBold.mjs';
import headline from './fonts/StorySerifBold.mjs';

export const faces = [
  ['StorySans', '400', plain],
  ['StorySans', '700', bold],
  ['StorySerif', '700', headline]
];
export const normalizeText = value => String(value ?? '').normalize('NFC');
let loading;
export function loadStoryFonts() {
  if (!loading) loading = Promise.all(faces.map(async ([family,weight,data]) => {
    const bytes = Uint8Array.from(atob(data), ch=>ch.charCodeAt(0));
    const face = new FontFace(family, bytes, {weight});
    await face.load();
    document.fonts.add(face);
  })).catch(() => {
    loading = null;
    throw Error('Chưa tải được phông tiếng Việt. Hãy tải lại Story Studio.');
  });
  return loading;
}
