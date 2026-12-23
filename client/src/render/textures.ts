import * as THREE from 'three';
import { COLORS } from './palette.ts';

export const RULER_FONT = '"Barlow Semi Condensed", sans-serif';

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

/** Paint a texture with code. The game ships no image files at all. */
export function painted(w: number, h: number, draw: Draw, repeat?: [number, number]) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!, w, h);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(...repeat);
  }
  return texture;
}

/** The pitch and its surroundings: a self-healing cutting mat with a 1 m grid and printed numbers. */
export function cuttingMat(widthM: number, depthM: number, pitchHalfL: number, pitchHalfW: number) {
  const px = 40; // pixels per metre
  return painted(widthM * px, depthM * px, (ctx, w, h) => {
    ctx.fillStyle = COLORS.mat;
    ctx.fillRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;

    // Mown stripes across the pitch, so speed is easy to read while running.
    ctx.fillStyle = 'rgba(255,255,255,0.055)';
    const stripe = (pitchHalfL * 2 * px) / 10;
    for (let i = 0; i < 10; i += 2) {
      ctx.fillRect(cx - pitchHalfL * px + i * stripe, cy - pitchHalfW * px, stripe, pitchHalfW * 2 * px);
    }

    const line = (alpha: number, width: number, every: number) => {
      ctx.strokeStyle = COLORS.matLine;
      ctx.globalAlpha = alpha;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let m = -Math.floor(widthM / 2 / every) * every; m <= widthM / 2; m += every) {
        ctx.moveTo(cx + m * px, 0);
        ctx.lineTo(cx + m * px, h);
      }
      for (let m = -Math.floor(depthM / 2 / every) * every; m <= depthM / 2; m += every) {
        ctx.moveTo(0, cy + m * px);
        ctx.lineTo(w, cy + m * px);
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    line(0.35, 2, 1);
    line(0.7, 3, 5);

    // Numbers along the printed border, outside the walls.
    ctx.fillStyle = COLORS.thread;
    ctx.globalAlpha = 0.75;
    ctx.font = `600 ${px * 0.9}px ${RULER_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let m = -20; m <= 20; m += 5) {
      ctx.fillText(String(m + 20), cx + m * px, cy + (pitchHalfW + 2.1) * px);
      ctx.fillText(String(m + 20), cx + m * px, cy - (pitchHalfW + 2.1) * px);
    }
    ctx.globalAlpha = 1;
  });
}

/** A wooden ruler, one metre per printed unit. */
export function ruler(lengthM: number) {
  return painted(Math.round(lengthM * 96), 128, (ctx, w, h) => {
    ctx.fillStyle = COLORS.wood;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(120,60,10,0.09)';
    for (let y = 4; y < h; y += 9) ctx.fillRect(0, y, w, 2 + (y % 3));
    ctx.fillStyle = COLORS.ink;
    ctx.font = `700 46px ${RULER_FONT}`;
    ctx.textAlign = 'center';
    const unit = 96;
    for (let i = 0; i * unit * 0.1 <= w; i++) {
      const x = i * unit * 0.1;
      const tall = i % 10 === 0 ? 46 : i % 5 === 0 ? 32 : 18;
      ctx.fillRect(x - 1.5, 0, 3, tall);
      if (i % 10 === 0 && i > 0 && x < w - 20) ctx.fillText(String(i / 10), x, 98);
    }
  });
}

/** Yellow measuring tape, tiled once per metre. */
export function measuringTape(lengthM: number) {
  return painted(
    128,
    32,
    (ctx, w, h) => {
      ctx.fillStyle = COLORS.tape;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = COLORS.ink;
      for (let i = 0; i < 10; i++) ctx.fillRect((i * w) / 10, 0, 3, i === 0 ? h : i === 5 ? 20 : 12);
    },
    [lengthM, 1],
  );
}

/** See-through tulle for the fence above the walls. */
export function tulle(repeatX: number, repeatY: number) {
  return painted(
    64,
    64,
    (ctx, w) => {
      ctx.strokeStyle = 'rgba(255,246,230,0.9)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(w / 2, 0);
      ctx.lineTo(w, w / 2);
      ctx.lineTo(w / 2, w);
      ctx.lineTo(0, w / 2);
      ctx.closePath();
      ctx.stroke();
    },
    [repeatX, repeatY],
  );
}

/** Chunky crochet for the goal nets. */
export function crochet(color: string, repeatX: number, repeatY: number) {
  return painted(
    96,
    96,
    (ctx, w) => {
      ctx.strokeStyle = color;
      ctx.lineCap = 'round';
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w, 0);
      ctx.moveTo(0, 0);
      ctx.lineTo(0, w);
      ctx.moveTo(0, w);
      ctx.lineTo(w, w);
      ctx.moveTo(w, 0);
      ctx.lineTo(w, w);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 3;
      ctx.setLineDash([7, 9]);
      ctx.stroke();
    },
    [repeatX, repeatY],
  );
}

/** Faint woven threads. Multiplied over a colour to turn it into cloth. */
export function weave(repeat: [number, number]) {
  return painted(
    64,
    64,
    (ctx, w, h) => {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      for (let y = 0; y < h; y += 8) {
        for (let x = 0; x < w; x += 8) {
          ctx.fillStyle = (x + y) % 16 ? 'rgba(40,20,60,0.10)' : 'rgba(40,20,60,0.03)';
          ctx.fillRect(x, y, 8, 8);
          ctx.fillStyle = 'rgba(40,20,60,0.08)';
          if ((x + y) % 16) ctx.fillRect(x, y + 6, 8, 2);
          else ctx.fillRect(x + 6, y, 2, 8);
        }
      }
    },
    repeat,
  );
}

/** Printed cottons for the folded-fabric stands. */
export function printedCotton(kind: 'dots' | 'stripes' | 'gingham' | 'plain', base: string, accent: string, repeat: [number, number]) {
  return painted(
    128,
    128,
    (ctx, w, h) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = accent;
      if (kind === 'dots') {
        for (const [x, y] of [[32, 32], [96, 96]]) {
          ctx.beginPath();
          ctx.arc(x, y, 14, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (kind === 'stripes') {
        ctx.fillRect(0, 0, w / 4, h);
        ctx.fillRect(w / 2, 0, w / 4, h);
      } else if (kind === 'gingham') {
        ctx.globalAlpha = 0.5;
        ctx.fillRect(0, 0, w / 2, h);
        ctx.fillRect(0, 0, w, h / 2);
      }
    },
    repeat,
  );
}

/** Wooden tabletop. */
export function planks() {
  return painted(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = COLORS.table;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = i % 2 ? 'rgba(255,190,120,0.07)' : 'rgba(40,10,20,0.08)';
        ctx.fillRect(0, (i * h) / 4, w, h / 4);
        ctx.fillStyle = 'rgba(40,10,20,0.45)';
        ctx.fillRect(0, (i * h) / 4, w, 3);
        ctx.strokeStyle = 'rgba(40,10,20,0.13)';
        ctx.lineWidth = 3;
        for (let k = 1; k < 5; k++) {
          const y = (i * h) / 4 + k * 24;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.bezierCurveTo(w * 0.3, y + 14 * Math.sin(i + k), w * 0.6, y - 12 * Math.cos(i * k), w, y);
          ctx.stroke();
        }
      }
    },
    [9, 9],
  );
}
