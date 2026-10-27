import { fitLink } from "../mob-bodies.js";

const TAU = Math.PI * 2;
const finite = Number.isFinite;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const sameLink = (lead, body) => lead && body && lead.chainId === body.chainId &&
  body.chainIndex === lead.chainIndex + 1;
const deltaAngle = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a));

function fitCircleToLink(lead, angle, length, radius, bounds) {
  return fitLink(lead, { x: lead.x + Math.cos(angle) * length, y: lead.y + Math.sin(angle) * length }, length, radius, bounds);
}

/** Restore connected circular geometry on render clones only, after pose sampling. */
export function reconcileCircleChains({ entities, previous, next, t, bounds }) {
  const groups = new Map();
  for (const entity of entities) {
    if (entity.chainId == null || !Number.isInteger(entity.chainIndex) ||
        !finite(entity.radius) || entity.radius <= 0) continue;
    if (!groups.has(entity.chainId)) groups.set(entity.chainId, []);
    groups.get(entity.chainId).push(entity);
  }
  for (const chain of groups.values()) {
    chain.sort((a, b) => a.chainIndex - b.chainIndex);
    const links = [];
    for (let index = 1; index < chain.length; index++) {
      const lead = chain[index - 1], body = chain[index];
      // A missing visible circle is a gap, never an invitation to join its neighbors.
      if (!sameLink(lead, body)) continue;
      const aLead = previous?.get(lead.id), aBody = previous?.get(body.id);
      const bLead = next?.get(lead.id), bBody = next?.get(body.id);
      let angle = Math.atan2(body.y - lead.y, body.x - lead.x);
      const stable = sameLink(aLead, aBody) && sameLink(bLead, bBody) &&
        aLead.chainId === lead.chainId && bLead.chainId === lead.chainId &&
        Math.hypot(aLead.x - bLead.x, aLead.y - bLead.y) <= 500 &&
        Math.hypot(aBody.x - bBody.x, aBody.y - bBody.y) <= 500;
      if (stable) {
        const leftAngle = Math.atan2(aBody.y - aLead.y, aBody.x - aLead.x);
        const rightAngle = Math.atan2(bBody.y - bLead.y, bBody.x - bLead.x);
        angle = leftAngle + deltaAngle(leftAngle, rightAngle) * clamp(t, 0, 1);
      }
      const length = lead.radius + body.radius;
      Object.assign(body, fitCircleToLink(lead, angle, length, body.radius, bounds));
      links.push({ lead, body, length });
    }
    if (!links.length) continue;
    const followers = new Set(links.map(link => link.body));
    const move = (circle, dx, dy) => {
      circle.x += dx; circle.y += dy;
      if (finite(bounds?.width)) circle.x = clamp(circle.x, circle.radius, bounds.width - circle.radius);
      if (finite(bounds?.height)) circle.y = clamp(circle.y, circle.radius, bounds.height - circle.radius);
    };
    const solveLink = ({ lead, body, length }) => {
      const dx = body.x - lead.x, dy = body.y - lead.y;
      const distance = Math.hypot(dx, dy), error = distance - length;
      const angle = distance > 1e-8 ? Math.atan2(dy, dx) : (lead.angle || 0) + Math.PI;
      const share = followers.has(lead) ? 0.5 : 0;
      move(lead, Math.cos(angle) * error * share, Math.sin(angle) * error * share);
      move(body, -Math.cos(angle) * error * (1 - share), -Math.sin(angle) * error * (1 - share));
      return Math.abs(error);
    };
    // Nonadjacent circles can intersect during a tight turn even when each link is valid.
    for (let iteration = 0; iteration < 160; iteration++) {
      let error = 0;
      for (const link of links) error = Math.max(error, solveLink(link));
      for (let index = links.length - 1; index >= 0; index--)
        error = Math.max(error, solveLink(links[index]));
      for (let i = 0; i < chain.length; i++) for (let j = i + 1; j < chain.length; j++) {
        const a = chain[i], b = chain[j], dx = b.x - a.x, dy = b.y - a.y;
        const distance = Math.hypot(dx, dy), overlap = a.radius + b.radius - distance;
        if (overlap <= 1e-6) continue;
        const movableA = followers.has(a), movableB = followers.has(b);
        if (!movableA && !movableB) continue;
        let angle = distance > 1e-8 ? Math.atan2(dy, dx) : ((a.angle || 0) + TAU / 4);
        const shareA = movableA ? (movableB ? 0.5 : 1) : 0;
        const shareB = movableB ? (movableA ? 0.5 : 1) : 0;
        move(a, -Math.cos(angle) * overlap * shareA, -Math.sin(angle) * overlap * shareA);
        move(b, Math.cos(angle) * overlap * shareB, Math.sin(angle) * overlap * shareB);
        error = Math.max(error, overlap);
      }
      if (error < 1e-4) break;
    }
    for (const { lead, body } of links) body.angle = Math.atan2(lead.y - body.y, lead.x - body.x);
  }
}
