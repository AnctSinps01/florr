// Shared flower body/face drawing. The caller supplies positioning and scale;
// this module draws only the body in the same 24-radius local space as the world
// flower, so the HUD avatar and the player entity cannot drift apart visually.
import { PLAYER_ART } from "/ui-config.js";

function oval(c, x, y, rx, ry, fill, stroke, width) {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
}

// `player` is the same snapshot object used by the world flower. Status layers
// such as poison should be added here once, and both the world flower and the
// HUD avatar inherit them without a second implementation.
export function drawFlowerBody(c, { lookX = 0, lookY = 0, dead = false, player = null } = {}) {
  c.save();
  try {
    oval(c, 0, 0, 24, 24, PLAYER_ART.bodyFill, PLAYER_ART.bodyStroke, PLAYER_ART.bodyWidth);
    oval(c, PLAYER_ART.bodyHighlightX, PLAYER_ART.bodyHighlightY,
      PLAYER_ART.bodyHighlightRx, PLAYER_ART.bodyHighlightRy,
      PLAYER_ART.bodyHighlight, null);

    if (dead) {
      const cross = PLAYER_ART.deadEyeCross;
      c.strokeStyle = PLAYER_ART.eyeColor;
      c.lineWidth = 2;
      for (const x of [-7, 7]) {
        c.beginPath();
        c.moveTo(x - cross, -3 - cross);
        c.lineTo(x + cross, -3 + cross);
        c.moveTo(x + cross, -3 - cross);
        c.lineTo(x - cross, -3 + cross);
        c.stroke();
      }
    } else {
      oval(c, -7 + lookX, -3 + lookY, PLAYER_ART.eyeRx, PLAYER_ART.eyeRy,
        PLAYER_ART.eyeColor, null);
      oval(c, 7 + lookX, -3 + lookY, PLAYER_ART.eyeRx, PLAYER_ART.eyeRy,
        PLAYER_ART.eyeColor, null);
      c.beginPath();
      c.arc(lookX, 3 + lookY, PLAYER_ART.mouthRadius, 0.15 * Math.PI, 0.85 * Math.PI);
      c.strokeStyle = PLAYER_ART.mouthColor;
      c.lineWidth = PLAYER_ART.mouthWidth;
      c.stroke();
    }
    oval(c, -PLAYER_ART.cheekX, PLAYER_ART.cheekY,
      PLAYER_ART.cheekRx, PLAYER_ART.cheekRy, PLAYER_ART.cheekColor, null);
    oval(c, PLAYER_ART.cheekX, PLAYER_ART.cheekY,
      PLAYER_ART.cheekRx, PLAYER_ART.cheekRy, PLAYER_ART.cheekColor, null);
  } finally {
    c.restore();
  }
}
