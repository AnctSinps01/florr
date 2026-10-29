/**
 * Canvas presentation effects. Local `now` is performance.now() milliseconds;
 * snapshot.time, hurtAt, born and worldNow are world seconds. Import needs no DOM.
 *
 * Integration after other client/UI edits finish:
 *   const effects = new GameEffects();
 *   // welcome/new world: effects.reset();
 *   // state handler, using interpolation's exact received timestamp:
 *   effects.syncSnapshot(snapshot, received);
 *   // events:
 *   effects.hit(event, performance.now());       // hit
 *   effects.dropSpawn(event, performance.now()); // dropSpawn
 *   effects.pickupDrop(event, prefs);           // pickup
 *   // frame: do NOT interpolate drop positions or add idle bob/rotation:
 *   const worldNow = effects.worldNow(now);
 *   for (const drop of effects.getDrops(now)) {
 *     const pose = effects.dropPose(drop, worldNow, prefs);
 *     ctx.save();
 *     ctx.translate(pose.x, pose.y);
 *     ctx.rotate(pose.angle);
 *     ctx.scale(pose.scale, pose.scale);
 *     drawDropCard(ctx, RARITIES[drop.rarity].color,
 *       (c) => drawPetal(c, drop.type, drop.rarity, 0));
 *     ctx.restore();
 *   }
 *   // flower(): after translating to a petal, outside its rarity glow:
 *   effects.drawFlashed(c, `petal:${petal.type}`,
 *     (body) => drawPetal(body, petal.type, petal.rarity, t * .8),
 *     effects.flashStrength("petal", player.id, petal.slot ?? slot, now),
 *     { x: -17, y: -17, width: 34, height: 34 });
 *   // Flashing preserves the model's original colors and blends white at FLASH_OPACITY.
 *   // Wrap only body after current rotate/scale. Callback must use its `body`
 *   // argument, not a captured outer context. Bounds covering all current models:
 *   // { x: -48, y: -40, width: 96, height: 80 }, cache key `mob:${mob.type}`.
 *   // effects.flashStrength("mob", mob.id, undefined, now)
 */

import { EFFECTS } from "./ui-config.js";

export const DROP_DURATION = EFFECTS.dropDuration;
export const FLASH_DURATION = EFFECTS.flashDuration;
export const FLASH_OPACITY = EFFECTS.flashOpacity;
const TAU = Math.PI * 2;
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const finite = (n) => typeof n === "number" && Number.isFinite(n);
const localNow = () => globalThis.performance?.now() ?? Date.now();

/** A petal's identity is owner + ring key, never type or world position. */
export function effectIdentity(kind, id, slot) {
  if (!["mob", "petal", "player"].includes(kind) || id == null) return null;
  if (kind === "petal" && !((typeof slot === "string" && slot.length > 0) || (Number.isInteger(slot) && slot >= 0))) return null;
  return JSON.stringify(kind === "petal" ? [kind, id, String(slot)] : [kind, id]);
}

/** Original model colors blended with translucent white; age is seconds. */
export function flashEnvelope(age) {
  if (!finite(age) || age < -EFFECTS.flashAgeTolerance || age >= FLASH_DURATION) return 0;
  if (age <= EFFECTS.flashRiseSeconds) return 1;
  const p = (age - EFFECTS.flashRiseSeconds) / (FLASH_DURATION - EFFECTS.flashRiseSeconds);
  return 1 - p * p * (3 - 2 * p);
}

function dropDuration(drop) {
  const duration = finite(drop.duration)
    ? drop.duration
    : finite(drop.availableAt) && finite(drop.born)
      ? drop.availableAt - drop.born
      : DROP_DURATION;
  return duration > 0 ? clamp(duration, EFFECTS.dropMinDuration, EFFECTS.dropMaxDuration) : DROP_DURATION;
}

// Drop and pickup have precomputed motion presets; pickup adds a cached fade curve.
const DROP_FRAME_COUNT = EFFECTS.dropFrameCount;
const DROP_FRAMES = Array.from({ length: DROP_FRAME_COUNT + 1 }, (_, index) => {
  const progress = index / DROP_FRAME_COUNT, eased = 1 - (1 - progress) ** 3;
  const wave = Math.sin(Math.PI * progress);
  return { eased, wave, spin: TAU * EFFECTS.dropSpinTurns * eased,
    scale: EFFECTS.dropScaleBase + EFFECTS.dropScaleGain * eased + EFFECTS.dropScaleWave * wave, alpha: 1 };
});
const PICKUP_FRAMES = DROP_FRAMES.map((frame, index) => ({
  ...frame, alpha: 1 - index / DROP_FRAME_COUNT,
}));
const spinDirections = new Map();
function spinDirection(id) {
  const key = String(id ?? "");
  if (spinDirections.has(key)) return spinDirections.get(key);
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  const direction = hash & 1 ? -1 : 1;
  if (spinDirections.size >= 1024) spinDirections.delete(spinDirections.keys().next().value);
  spinDirections.set(key, direction);
  return direction;
}
function dropMotion(progress, pickup = false) {
  const at = progress * DROP_FRAME_COUNT, index = Math.min(DROP_FRAME_COUNT - 1, Math.floor(at));
  const frames = pickup ? PICKUP_FRAMES : DROP_FRAMES;
  const a = frames[index], b = frames[index + 1], fraction = at - index;
  return {
    eased: a.eased + (b.eased - a.eased) * fraction,
    wave: a.wave + (b.wave - a.wave) * fraction,
    spin: a.spin + (b.spin - a.spin) * fraction,
    scale: a.scale + (b.scale - a.scale) * fraction,
    alpha: a.alpha + (b.alpha - a.alpha) * fraction,
  };
}

/**
 * Stateless, frame-rate-independent launch pose. Late-join drops are stationary
 * after born + duration. prefs.motion is the existing reduce-motion checkbox.
 */
export function dropPose(drop, worldNow, prefs = {}) {
  const duration = dropDuration(drop);
  const age =
    finite(drop.born) && finite(worldNow)
      ? Math.max(0, worldNow - drop.born)
      : duration;
  const progress = age >= duration - 1e-9 ? 1 : clamp(age / duration, 0, 1);
  const active = progress < 1;
  const motion = dropMotion(progress, drop.motion === "pickup"), eased = motion.eased;
  const fromX = finite(drop.fromX) ? drop.fromX : drop.x;
  const fromY = finite(drop.fromY) ? drop.fromY : drop.y;
  const reduced = Boolean(prefs?.motion || prefs?.reducedMotion);
  const arc =
    reduced || !active
      ? 0
      : motion.wave *
        Math.min(EFFECTS.arcMax, Math.hypot(drop.x - fromX, drop.y - fromY) * EFFECTS.arcRatio);
  return {
    x: active ? fromX + (drop.x - fromX) * eased : drop.x,
    y: active ? fromY + (drop.y - fromY) * eased - arc : drop.y,
    // Two fast turns; angular velocity decays quadratically to zero. At the
    // endpoint 4π equals zero, leaving the original icon upright and readable.
    angle: reduced || !active ? 0 : spinDirection(drop.id) * motion.spin,
    scale:
      reduced || !active
        ? 1
        : motion.scale,
    alpha: motion.alpha,
    age,
    progress,
    duration,
    active,
  };
}

/** Draw at a pose-transformed origin; the WHOLE square has the rarity color. */
export function drawDropCard(ctx, color, drawIcon, options = {}) {
  const size = options.size ?? EFFECTS.dropCardSize;
  ctx.save();
  try {
    ctx.fillStyle = color;
    ctx.strokeStyle = options.borderColor ?? EFFECTS.dropCardBorderColor;
    ctx.lineWidth = options.lineWidth ?? EFFECTS.dropCardLineWidth;
    ctx.beginPath();
    ctx.roundRect(-size / 2, -size / 2, size, size, options.radius ?? EFFECTS.dropCardRadius);
    ctx.fill();
    ctx.stroke();
    drawIcon?.(ctx);
  } finally {
    ctx.restore();
  }
}

function defaultCanvasFactory(width, height) {
  if (typeof globalThis.OffscreenCanvas === "function")
    return new globalThis.OffscreenCanvas(width, height);
  if (globalThis.document?.createElement) {
    const canvas = globalThis.document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return null;
}

export class GameEffects {
  constructor({
    now = localNow,
    canvasFactory = defaultCanvasFactory,
    maxLayers = EFFECTS.maxLayers,
  } = {}) {
    this.now = now;
    this.canvasFactory = canvasFactory;
    this.maxLayers = Math.max(1, Math.floor(maxLayers) || EFFECTS.maxLayers);
    // Scratch buffers are shared by type/size, not by entity or animation frame.
    this.layers = new Map();
    this.cardTextures = new Map();
    this.reset();
  }

  /** Reset on welcome/world replacement; drawing surfaces remain reusable. */
  reset() {
    this.anchorWorld = null;
    this.anchorLocal = 0;
    this.lastWorld = 0;
    this.snapshotTime = -Infinity;
    this.dropClocks = new Map();
    this.flashes = new Map();
    this.snapshotDrops = new Map();
    this.pendingDrops = new Map();
    this.removedDrops = new Map();
    this.pickupFlights = new Map();
  }

  worldNow(now = this.now()) {
    if (this.anchorWorld === null) return 0;
    const projected =
      this.anchorWorld + Math.max(0, now - this.anchorLocal) / 1000;
    this.lastWorld = Math.max(this.lastWorld, projected);
    return this.lastWorld;
  }

  anchor(worldTime, now) {
    if (!finite(worldTime)) return;
    // Packet jitter must not rewind an already visible spin or repeat a flash.
    const projected =
      this.anchorWorld === null ? worldTime : this.worldNow(now);
    this.anchorWorld = Math.max(worldTime, projected);
    this.anchorLocal = now;
    this.lastWorld = this.anchorWorld;
  }

  hit(event, now = this.now()) {
    const key = effectIdentity(
      event.kind,
      event.kind === "petal" ? event.owner : event.id,
      event.unitKey ?? event.slot,
    );
    if (!key) return false;
    const record = this.flashes.get(key) ?? {
      hurtAt: -Infinity,
      eventAt: -Infinity,
    };
    record.eventAt = now;
    this.flashes.set(key, record);
    return true;
  }

  rememberHurt(kind, id, slot, hurtAt) {
    if (!finite(hurtAt) || hurtAt <= 0) return;
    const key = effectIdentity(kind, id, slot);
    if (!key) return;
    const record = this.flashes.get(key) ?? {
      hurtAt: -Infinity,
      eventAt: -Infinity,
    };
    record.hurtAt = Math.max(record.hurtAt, hurtAt);
    this.flashes.set(key, record);
  }

  syncSnapshot(snapshot, receivedNow = this.now()) {
    const time = snapshot.time;
    if (!finite(time) || time < this.snapshotTime) return false;
    this.anchor(time, receivedNow);
    this.snapshotTime = time;
    for (const mob of snapshot.mobs ?? [])
      this.rememberHurt("mob", mob.id, undefined, mob.hurtAt);
    for (const player of snapshot.players ?? []) {
      this.rememberHurt("player", player.id, undefined, player.hurtAt);
      for (const [slot, petal] of (player.ring ?? []).entries()) {
        if (petal)
          this.rememberHurt(
            "petal",
            player.id,
            petal.key ?? String(petal.slot ?? slot),
            petal.hurtAt,
          );
      }
    }
    const current = new Map();
    for (const drop of snapshot.drops ?? []) {
      if (drop.id == null || this.removedDrops.has(drop.id)) continue;
      const pending = this.pendingDrops.get(drop.id);
      const merged = { ...this.snapshotDrops.get(drop.id), ...pending?.drop, ...drop };
      this.rememberDropClock(merged, time, receivedNow);
      current.set(drop.id, merged);
      this.pendingDrops.delete(drop.id);
    }
    this.snapshotDrops = current;
    // A state generated BEFORE born cannot confirm/refute a new event. Once it
    // reaches born, omission means pickup, expiry, visibility change or removal.
    for (const [id, pending] of this.pendingDrops)
      if (time >= pending.drop.born) this.pendingDrops.delete(id);
    for (const id of this.dropClocks.keys())
      if (!current.has(id) && !this.pendingDrops.has(id)) this.dropClocks.delete(id);
    const worldNow = this.worldNow(receivedNow);
    for (const [key, record] of this.flashes) {
      if (
        receivedNow - record.eventAt >= FLASH_DURATION * 1000 &&
        worldNow - record.hurtAt >= FLASH_DURATION
      )
        this.flashes.delete(key);
    }
    this.prune(receivedNow);
    return true;
  }

  flashStrength(kind, id, slot, now = this.now()) {
    const record = this.flashes.get(effectIdentity(kind, id, slot));
    if (!record) return 0;
    const worldAge =
      this.anchorWorld === null ? Infinity : this.worldNow(now) - record.hurtAt;
    return Math.max(
      flashEnvelope((now - record.eventAt) / 1000),
      flashEnvelope(worldAge),
    );
  }

  // The global flash clock never rewinds. A server pause can leave it ahead of
  // fresh born timestamps, so each drop maps that clock from its own observed
  // server time instead of interpreting a new card as an already finished flight.
  rememberDropClock(drop, serverTime, now) {
    if (!finite(drop.born) || !finite(serverTime)) return;
    const world = this.worldNow(now), clock = this.dropClocks.get(drop.id);
    if (!clock || serverTime > clock.server + Math.max(0, world - clock.world))
      this.dropClocks.set(drop.id, { world, server: serverTime });
  }

  dropSpawn(event, now = this.now()) {
    if (
      event.id == null ||
      !finite(event.born) ||
      !finite(event.x) ||
      !finite(event.y)
    )
      return false;
    if (
      this.removedDrops.has(event.id) ||
      this.snapshotDrops.has(event.id) ||
      this.pendingDrops.has(event.id)
    )
      return false;
    // Spawn ticks can anchor the shared clock before the first state; the
    // drop's own launch clock below does not inherit any shared-clock lead.
    this.anchor(event.born, now);
    // Authoritative state at/after born omitting this ID wins over a late event.
    if (this.snapshotTime >= event.born) return false;
    const { type: _eventType, ...drop } = event;
    // Event envelopes reserve type:"dropSpawn". Use petal/dropType for the icon,
    // or pass the extracted {id,type:<petal>,...} drop payload directly.
    drop.type =
      event.type === "dropSpawn" ? (event.petal ?? event.dropType) : event.type;
    // The guard above proves the last authoritative state predates this birth.
    // Local elapsed time cannot distinguish transport latency from a server/tab
    // pause, so only an explicit event server time may advance its initial age.
    const observedTime = finite(event.time) ? event.time : event.born;
    this.rememberDropClock(drop, Math.max(event.born, observedTime), now);
    this.pendingDrops.set(event.id, { drop, received: now });
    return true;
  }

  pickupDrop(event, prefs = {}, now = this.now()) {
    const id = event.dropId;
    if (id == null || this.removedDrops.has(id)) return false;
    const source = this.snapshotDrops.get(id) || this.pendingDrops.get(id)?.drop || {
      id, x: event.x, y: event.y, type: event.petal, rarity: event.rarity,
    };
    const pose = this.dropPose(source, this.worldNow(now), prefs),
      bodyCount = source.bodyCount ?? source.eggCount ?? event.bodyCount ?? event.eggCount;
    if (!finite(pose.x) || !finite(pose.y)) { this.removeDrop(id, now); return false; }
    this.pickupFlights.set(id, {
      id, type: source.type || event.petal, rarity: source.rarity ?? event.rarity ?? 0,
      ...(bodyCount == null ? {} : { bodyCount }),
      fromX: pose.x, fromY: pose.y, born: now, duration: DROP_DURATION,
    });
    this.removeDrop(id, now);
    return true;
  }

  getPickupFlights(target, now = this.now(), prefs = {}) {
    const flights = [];
    for (const [id, flight] of this.pickupFlights) {
      const age = Math.max(0, (now - flight.born) / 1000);
      if (age >= flight.duration) { this.pickupFlights.delete(id); continue; }
      if (!finite(target?.x) || !finite(target?.y)) continue;
      const pose = dropPose({
        id, fromX: flight.fromX, fromY: flight.fromY,
        x: target.x, y: target.y, born: 0, duration: flight.duration, motion: "pickup",
      }, age, prefs);
      flights.push({ ...flight, ...pose });
    }
    return flights;
  }

  // The two flight directions share one cached card surface per type/rarity.
  // Expensive vector painting happens once, never once per flying card/frame.
  drawCard(ctx, key, color, drawIcon) {
    const cacheKey = JSON.stringify([key, color]);
    let texture = this.cardTextures.get(cacheKey);
    const size = EFFECTS.cardTextureSize, resolution = EFFECTS.cardTextureResolution;
    if (!texture) {
      const canvas = this.canvasFactory(size * resolution, size * resolution);
      const body = canvas?.getContext("2d");
      if (!body) { drawDropCard(ctx, color, drawIcon); return; }
      body.setTransform(resolution, 0, 0, resolution, size * resolution / 2, size * resolution / 2);
      drawDropCard(body, color, drawIcon);
      texture = { canvas };
      this.cardTextures.set(cacheKey, texture);
      if (this.cardTextures.size > EFFECTS.cardTextureCacheMax)
        this.cardTextures.delete(this.cardTextures.keys().next().value);
    } else {
      this.cardTextures.delete(cacheKey);
      this.cardTextures.set(cacheKey, texture);
    }
    ctx.drawImage(texture.canvas, -size / 2, -size / 2, size, size);
  }

  removeDrop(id, now = this.now()) {
    if (id == null) return;
    this.pendingDrops.delete(id);
    this.snapshotDrops.delete(id);
    this.dropClocks.delete(id);
    this.removedDrops.set(id, now);
  }

  prune(now) {
    for (const [id, flight] of this.pickupFlights)
      if (now - flight.born >= flight.duration * 1000) this.pickupFlights.delete(id);
    for (const [id, pending] of this.pendingDrops)
      if (now - pending.received >= EFFECTS.pendingDropTtlMs) {
        this.pendingDrops.delete(id);
        this.dropClocks.delete(id);
      }
    for (const [id, removedAt] of this.removedDrops)
      if (now - removedAt >= EFFECTS.removedDropTtlMs) this.removedDrops.delete(id);
  }

  /** Authoritative drops plus short-lived event previews awaiting a state. */
  getDrops(now = this.now()) {
    this.prune(now);
    return [
      ...this.snapshotDrops.values(),
      ...Array.from(this.pendingDrops.values(), (pending) => pending.drop),
    ];
  }

  dropPose(drop, worldNow, prefs) {
    const clock = this.dropClocks.get(drop.id);
    const time = clock && finite(worldNow)
      ? clock.server + Math.max(0, worldNow - clock.world)
      : worldNow;
    return dropPose(drop, time, prefs);
  }

  /**
   * Entity LOCAL coordinates; outer ctx may be translated/rotated/scaled.
   * drawFn must use its argument and balance save/restore. Bounds include
   * strokes/legs, exclude shadows/labels/bars. Only this scratch canvas receives
   * source-atop, so terrain/world pixels can never get the white overlay.
   */
  drawFlashed(ctx, key, drawFn, amount, bounds, entityIdentity = null) {
    this.lastDraw = { modelKey: key, entityIdentity, amount };
    amount = finite(amount) ? clamp(amount, 0, 1) : 0;
    if (!amount) {
      drawFn(ctx);
      return;
    }
    const { x, y, width, height } = bounds;
    if (![x, y, width, height].every(finite) || width <= 0 || height <= 0)
      throw new RangeError("drawFlashed requires finite positive local bounds");
    const transform = ctx.getTransform();
    // Quantize so changing camera scales do not allocate new buffers each frame.
    // Large mobs need more than a tiny 4x scratch texture; keep full screen
    // resolution where practical, then cap at a safe texture dimension.
    const screenScale = Math.ceil(Math.max(
      Math.hypot(transform.a, transform.b),
      Math.hypot(transform.c, transform.d),
    ));
    const maxDimension = Math.max(1, EFFECTS.flashMaxDimension / Math.max(width, height)),
      scale = Math.max(1, Math.min(screenScale, EFFECTS.flashMaxScale, maxDimension));
    const pixelWidth = Math.ceil(width * scale);
    const pixelHeight = Math.ceil(height * scale);
    const layerKey = JSON.stringify([key, pixelWidth, pixelHeight]);
    let layer = this.layers.get(layerKey);
    if (!layer) {
      const canvas = this.canvasFactory(pixelWidth, pixelHeight);
      const context = canvas?.getContext("2d");
      if (!context) {
        drawFn(ctx);
        return;
      }
      layer = { canvas, context };
      this.layers.set(layerKey, layer);
      if (this.layers.size > this.maxLayers)
        this.layers.delete(this.layers.keys().next().value);
    } else {
      this.layers.delete(layerKey);
      this.layers.set(layerKey, layer);
    }
    const body = layer.context;
    const oldIdentity = body.canvas.__florrFlashIdentity, oldModel = body.canvas.__florrFlashModel;
    body.save();
    try {
      body.setTransform(1, 0, 0, 1, 0, 0);
      body.clearRect(0, 0, pixelWidth, pixelHeight);
      body.globalAlpha = 1;
      body.globalCompositeOperation = "source-over";
      body.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
      for (const property of [
        "fillStyle",
        "strokeStyle",
        "lineWidth",
        "lineCap",
        "lineJoin",
        "miterLimit",
        "font",
        "textAlign",
        "textBaseline",
        "direction",
        "imageSmoothingEnabled",
      ])
        body[property] = ctx[property];
      drawFn(body);
      // A callback's local transforms cannot offset the overlay mask.
      body.setTransform(1, 0, 0, 1, 0, 0);
      body.globalCompositeOperation = "source-atop";
      body.globalAlpha = amount * FLASH_OPACITY;
      body.fillStyle = EFFECTS.flashWhite;
      body.canvas.__florrFlashIdentity = entityIdentity;
      body.canvas.__florrFlashModel = key;
      body.fillRect(0, 0, pixelWidth, pixelHeight);
    } finally {
      body.canvas.__florrFlashIdentity = oldIdentity;
      body.canvas.__florrFlashModel = oldModel;
      body.restore();
    }
    layer.canvas.__florrEffect = { modelKey: key, entityIdentity, amount };
    ctx.drawImage(
      layer.canvas,
      0,
      0,
      pixelWidth,
      pixelHeight,
      x,
      y,
      width,
      height,
    );
  }
}
