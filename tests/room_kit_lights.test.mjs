import test from 'node:test';
import assert from 'node:assert/strict';
import { DOWNLIGHTS, downlightSpots } from '../docs/inferred-interiors/renderer.mjs';

const rect = (w, d) => ({ coordinates: [[[0, 0], [w, 0], [w, d], [0, d], [0, 0]]] });

test('a fitting for each 5.4 m of a room, along its long side', () => {
  assert.equal(DOWNLIGHTS.spacing_m, 5.4);
  assert.deepEqual(downlightSpots(rect(3, 3)), [[1.5, 1.5]]);
  assert.deepEqual(downlightSpots(rect(12, 3)), [[2, 1.5], [6, 1.5], [10, 1.5]]);
  assert.deepEqual(downlightSpots(rect(3, 8)), [[1.5, 2], [1.5, 6]]);
});

test('fittings stay inside an L-shaped room', () => {
  const L = { coordinates: [[[0, 0], [10, 0], [10, 2], [2, 2], [2, 9], [0, 9], [0, 0]]] };
  const spots = downlightSpots(L);
  assert.ok(spots.length >= 1);
  for (const [x, z] of spots) assert.ok((z <= 2 && x <= 10) || (x <= 2 && z <= 9));
});

test('rooms for tasks are lit cooler and brighter than rooms to sit in', () => {
  for (const kind of ['kitchen', 'office', 'full_bathroom', 'toilet', 'utility']) assert.ok(DOWNLIGHTS.task.includes(kind));
  for (const kind of ['living', 'bedroom', 'dining']) assert.ok(!DOWNLIGHTS.task.includes(kind));
  assert.ok(DOWNLIGHTS.cool.gain > DOWNLIGHTS.warm.gain);
});
