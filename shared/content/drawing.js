// Pure Canvas helpers. No catalog, registry, DOM or simulation dependencies.
export const TAU = Math.PI * 2,
  INK = "#3e4938",
  BORDER = "#64745a";
export function shape(c, draw, fill, stroke = INK, width = 2) {
  c.save();
  try {
    c.beginPath();
    draw(c);
    if (fill) {
      c.fillStyle = fill;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.lineJoin = "round";
      c.lineCap = "round";
      c.stroke();
    }
  } finally {
    c.restore();
  }
}
export function oval(
  c,
  x,
  y,
  rx,
  ry,
  fill,
  stroke = INK,
  width = 2,
  angle = 0,
) {
  shape(c, (p) => p.ellipse(x, y, rx, ry, angle, 0, TAU), fill, stroke, width);
}
export function line(c, points, color = INK, width = 2) {
  shape(
    c,
    (p) => {
      p.moveTo(...points[0]);
      for (let i = 1; i < points.length; i++) p.lineTo(...points[i]);
    },
    null,
    color,
    width,
  );
}
export function polygon(c, points, fill, stroke = INK, width = 2) {
  shape(
    c,
    (p) => {
      p.moveTo(...points[0]);
      for (let i = 1; i < points.length; i++) p.lineTo(...points[i]);
      p.closePath();
    },
    fill,
    stroke,
    width,
  );
}
export function eyes(c, x, spread, size = 2.2) {
  for (const s of [-1, 1]) {
    oval(c, x, s * spread, size + 0.8, size + 0.4, "#f7eccb", INK, 1);
    oval(c, x - 0.8, s * spread, size * 0.5, size * 0.65, INK, null);
  }
}
export function antennae(c, x, spread, length, sway = 0, color = INK) {
  for (const s of [-1, 1]) {
    line(
      c,
      [
        [x, s * spread],
        [x - length * 0.6, s * (spread + 7)],
        [x - length, s * (spread + 10) + sway],
      ],
      color,
      1.8,
    );
    oval(c, x - length, s * (spread + 10) + sway, 1.7, 1.7, color, null);
  }
}
export function ellipse(c, x, y, rx, ry, fill, stroke = "#365440", lw = 2) {
  c.beginPath();
  c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), 0, 0, TAU);
  c.fillStyle = fill;
  c.fill();
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = lw;
    c.stroke();
  }
}
export function legacyLine(c, points, color = "#3e4f3b", lw = 2) {
  c.beginPath();
  c.moveTo(...points[0]);
  for (const p of points.slice(1)) c.lineTo(...p);
  c.strokeStyle = color;
  c.lineWidth = lw;
  c.lineCap = "round";
  c.lineJoin = "round";
  c.stroke();
}
