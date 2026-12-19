import { useEffect, useRef } from 'react';
import { frameLevel } from '~/lib/voice/wav';
import { cn } from '~/lib/utils';

const BAR_WIDTH = 3;
const BAR_GAP = 2;
/** A new bar is pushed this often (ms); older bars scroll left. */
const STEP_MS = 55;

/**
 * Scrolling bar waveform of the live microphone level, newest bar on the right.
 * Bars take `currentColor`; with no `analyser` the last frame stays (frozen) on screen.
 */
export function VoiceWaveform({
  analyser,
  className
}: {
  analyser: AnalyserNode | null;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const levelsRef = useRef<number[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    let raf = 0;
    let lastStep = 0;
    let smoothed = 0;
    const frame = analyser ? new Uint8Array(analyser.fftSize) : null;

    const draw = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      const capacity = Math.max(1, Math.floor((width + BAR_GAP) / (BAR_WIDTH + BAR_GAP)));
      const levels = levelsRef.current;

      if (analyser && frame) {
        analyser.getByteTimeDomainData(frame);
        // Fast attack, slower release reads as a calmer, more "voice-like" envelope.
        const level = frameLevel(frame);
        smoothed = level > smoothed ? level : smoothed * 0.82 + level * 0.18;
        if (now - lastStep >= STEP_MS) {
          lastStep = now;
          levels.push(smoothed);
          if (levels.length > capacity) levels.splice(0, levels.length - capacity);
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = getComputedStyle(canvas).color;
      const mid = height / 2;
      const offset = width - levels.length * (BAR_WIDTH + BAR_GAP) + BAR_GAP;
      for (let i = 0; i < levels.length; i++) {
        // Speech RMS sits around 0.02–0.3: lift it so normal talking fills the height.
        const amplitude = Math.min(1, Math.pow((levels[i] ?? 0) * 4.5, 0.75));
        const barHeight = Math.max(BAR_WIDTH, amplitude * (height - 4));
        const x = offset + i * (BAR_WIDTH + BAR_GAP);
        // Older bars fade toward the left edge.
        ctx.globalAlpha =
          0.25 + 0.75 * Math.min(1, (i + capacity - levels.length) / (capacity * 0.6));
        ctx.beginPath();
        ctx.roundRect(x, mid - barHeight / 2, BAR_WIDTH, barHeight, BAR_WIDTH / 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if (analyser) raf = requestAnimationFrame(draw);
    };

    if (analyser) levelsRef.current = [];
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [analyser]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={cn('block h-10 w-full text-primary', className)}
    />
  );
}
