import assert from 'node:assert/strict';
import test from 'node:test';
import { GameWorld } from '../server/world.js';
import { freshProfile } from '../server/store.js';

// Regression coverage for defects discovered through observable game behavior.
test('expired loot cannot be picked up on the tick it expires', () => {
  const world = new GameWorld({ random: () => 0.5 });
  world.mobs.clear();
  const player = world.addPlayer('owner', freshProfile());
  world.drops.set('old', { id: 'old', type: 'rose', rarity: 0, x: player.x, y: player.y, owner: player.id, publicAt: 0, expires: 0.01 });
  const before = player.profile.inventory['rose:0'];
  world.update(0.02);
  assert.equal(player.profile.inventory['rose:0'], before);
  assert.equal(world.drops.size, 0);
});
