import { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, getFirstEncodableVideoCodec } from 'mediabunny';

const FPS = 25, HOLD = 4, FADE = 0.7; // seconds each shot stays, and the overlap between two shots
export type Move = 'in' | 'out' | 'left' | 'right' | 'pan' | 'pull';

/** Films still pictures with camera movement and crossfades, inside the browser. */
export async function film(pictures: { image: ImageBitmap; move: Move }[], tall: boolean, progress: (part: number) => void): Promise<Blob> {
  const [w, h] = tall ? [720, 1280] : [1280, 720];
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width: w, height: h });
  if (!codec) throw new Error('This browser cannot make videos. Use a recent Chrome or Edge.');
  const canvas = new OffscreenCanvas(w, h);
  const pen = canvas.getContext('2d', { alpha: false })!;
  pen.imageSmoothingQuality = 'high';
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const source = new CanvasSource(canvas, { codec, bitrate: QUALITY_HIGH });
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();

  const step = HOLD - FADE, total = step * pictures.length + FADE, frames = Math.round(total * FPS);
  const draw = (i: number, time: number, alpha: number) => {
    const { image, move } = pictures[i];
    const p = Math.min(1, Math.max(0, time / HOLD)), ease = p + (Math.sin(p * Math.PI * 2) / (Math.PI * 2)) * -0.35;
    const zoom = move === 'in' ? 1.02 + 0.13 * ease : move === 'out' ? 1.15 - 0.13 * ease : move === 'pan' ? 1.5 : move === 'pull' ? 1.65 - 0.6 * ease : 1.12;
    const fit = Math.max(w / image.width, h / image.height) * zoom;
    const iw = image.width * fit, ih = image.height * fit;
    const x = move === 'left' ? ease : move === 'right' ? 1 - ease : move === 'pan' ? 0.15 + 0.7 * ease : 0.5;
    pen.globalAlpha = alpha;
    pen.drawImage(image, (w - iw) * (1 - x), (h - ih) / 2, iw, ih);
  };
  for (let f = 0; f < frames; f++) {
    const t = f / FPS, i = Math.min(pictures.length - 1, Math.floor(t / step));
    pen.globalAlpha = 1; pen.fillStyle = '#000'; pen.fillRect(0, 0, w, h);
    if (i > 0 && t - i * step < FADE) { draw(i - 1, t - (i - 1) * step, 1); draw(i, t - i * step, (t - i * step) / FADE); } else draw(i, t - i * step, 1);
    const edge = Math.min(1, (total - t) / 0.6);
    if (edge < 1) { pen.globalAlpha = 1 - Math.max(0, edge); pen.fillStyle = '#000'; pen.fillRect(0, 0, w, h); }
    await source.add(t, 1 / FPS);
    if (f % 10 === 0) progress(f / frames);
  }
  await output.finalize();
  return new Blob([output.target.buffer!], { type: 'video/mp4' });
}
