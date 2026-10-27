// Style-free Canvas primitives. All colors, widths and motion values come from
// the caller's own ART object; this file deliberately owns no visual constants.
import { line } from "../drawing.js";

export function limb(ctx, points, color, width) {
  line(ctx, points, color, width);
}

// Each type passes its own { color, width, bend, rise1, rise2 }.
export function simpleAntennae(ctx, x, spread, length, sway, style) {
  const { color, width, bend, rise1, rise2 } = style;
  for (const side of [-1, 1])
    line(
      ctx,
      [
        [x, side * spread],
        [x - length * bend, side * (spread + rise1) + sway * 0.5],
        [x - length, side * (spread + rise2) + sway],
      ],
      color,
      width,
    );
}

// Each type passes its own leg geometry and gait values.
export function walkingLegs(ctx, time, phase, roots, style) {
  const {
    color, width, rootY, kneeY, footY, stride,
    kneeOffset, footOffset, kneeWave, wave, speed,
  } = style;
  const t = Number.isFinite(time) ? time : 0;
  const p = Number.isFinite(phase) ? phase : 0;
  for (const side of [-1, 1])
    for (let i = 0; i < roots.length; i++) {
      const step = Math.sin(t * speed + p + i * wave + (side < 0 ? Math.PI : 0)) * stride;
      limb(
        ctx,
        [
          [roots[i], side * rootY],
          [roots[i] + kneeOffset + step * kneeWave, side * kneeY],
          [roots[i] + footOffset + step, side * footY],
        ],
        color,
        width,
      );
    }
}
