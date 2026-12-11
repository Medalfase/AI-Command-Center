// Original pixel-art bot sprites, drawn in code (16×16 grid, one <rect> per pixel row run).
// Each agent gets a head variant by registry position and its own colour, so any
// number of agents can be added without new art.
import { memo, type ReactElement } from 'react';

const HEADS = [
  // antenna
  ['.......LL.......', '.......KK.......', '.......KK.......', '.......KK.......'],
  // ears
  ['................', '..KK........KK..', '..KBK......KBK..', '..KBK......KBK..'],
  // cap
  ['................', '....KKKKKKKK....', '...KDDDDDDDDK...', '..KDDDDDDDDDDDK.'],
  // fin
  ['......KKKK......', '.....KLLLLK.....', '......KLLK......', '......KBBK......'],
];

const BODY = [
  '..KKKKKKKKKKKK..',
  '.KBBBBBBBBBBBBK.',
  '.KBVVVVVVVVVVBK.',
  '.KBVEEVVVVEEVBK.',
  '.KBVEEVVVVEEVBK.',
  '.KBVVVVVVVVVVBK.',
  '.KDBBBBBBBBBBDK.',
  '..KKKKKKKKKKKK..',
  '...KDBBBBBBDK...',
  '..KBKBBLLBBKBK..',
  '...KDBBBBBBDK...',
];
const LEGS_A = '....KK....KK....';
const LEGS_B = '.....KK..KK.....';

function shade(hex: string, amount: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const target = amount < 0 ? 0 : 255;
  const t = Math.abs(amount);
  const ch = (v: number) => Math.round(v + (target - v) * t);
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

function runs(rows: string[], y0: number, palette: Record<string, string>, keyPrefix: string, only?: string) {
  const out: ReactElement[] = [];
  rows.forEach((row, ry) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      let w = 1;
      while (x + w < row.length && row[x + w] === c) w++;
      if (c !== '.' && palette[c] && (only ? only.includes(c) : !SEPARATE.includes(c))) out.push(<rect key={`${keyPrefix}${ry}-${x}`} x={x} y={y0 + ry} width={w} height={1} fill={palette[c]} />);
      x += w;
    }
  });
  return out;
}

// Eyes (E) and lights (L) are drawn in their own groups so CSS can blink and pulse them.
const SEPARATE = 'EL';

export const EYE_COLOR: Record<string, string> = {
  idle: '#8fe9ff', planning: '#9db4ff', coding: '#8dffb0', researching: '#ffe08a', designing: '#ffb3e6',
  reviewing: '#d6b8ff', waiting: '#ffd27a', blocked: '#ff5c6c', paused: '#8a90a0', offline: '#4a4f5c', stalled: '#5d6375',
};

export const Sprite = memo(function Sprite({ color, variant, eyes, size = 48 }: { color: string; variant: number; eyes: string; size?: number }) {
  const pal = { K: '#141722', B: color, D: shade(color, -0.35), L: shade(color, 0.45), V: '#0b0e17', E: eyes };
  return (
    <svg className="sprite" width={size} height={size} viewBox="0 0 16 16" shapeRendering="crispEdges" aria-hidden focusable="false">
      {runs(HEADS[variant % HEADS.length], 0, pal, 'h')}
      {runs(BODY, 4, pal, 'b')}
      <g className="sp-light">{runs(HEADS[variant % HEADS.length], 0, pal, 'hl', 'L')}{runs(BODY, 4, pal, 'bl', 'L')}</g>
      <g className="sp-eyes">{runs(BODY, 4, pal, 'e', 'E')}</g>
      <g className="legs-a">{runs([LEGS_A], 15, pal, 'la')}</g>
      <g className="legs-b">{runs([LEGS_B], 15, pal, 'lb')}</g>
    </svg>
  );
});
