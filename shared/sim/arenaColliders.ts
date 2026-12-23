import { ARENA } from '../tuning.ts';
import { WALLS, wallFrame } from './arenaShape.ts';
import { GROUPS, RAPIER } from './physics.ts';

const { halfLength: L, halfWidth: W, ceiling: H, goalHalfWidth: G, goalHeight: GH, goalDepth: GD } = ARENA;

/** Solid shapes for the floor, walls, net ceiling and goals. */
export function addArenaColliders(world: RAPIER.World) {
  const box = (halfX: number, halfY: number, halfZ: number, x: number, y: number, z: number, angle = 0) => {
    const desc = RAPIER.ColliderDesc.cuboid(halfX, halfY, halfZ)
      .setTranslation(x, y, z)
      .setRotation({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) })
      .setCollisionGroups(GROUPS.static)
      .setFriction(0.8)
      .setRestitution(0.75);
    return world.createCollider(desc);
  };

  // Everything is at least a metre thick, so nothing fast can punch through.
  box(L + 6, 1, W + 6, 0, -1, 0).setRestitution(0.6);
  box(L + 6, 1, W + 6, 0, H + 1, 0).setRestitution(0.3);
  for (const wall of WALLS) {
    const f = wallFrame(wall);
    box(f.length / 2, H / 2, 1, f.midX + f.outX, H / 2, f.midZ + f.outZ, f.angle);
  }

  for (const dir of [-1, 1]) {
    // Wall above the crossbar.
    box(1, (H - GH) / 2, G, dir * (L + 1), (H + GH) / 2, 0);
    // The net kills the ball's speed instead of bouncing it back out.
    const net = [
      box(1, GH, G + 1, dir * (L + GD + 1), GH, 0),
      box(GD / 2, GH, 0.5, dir * (L + GD / 2), GH, G + 0.5),
      box(GD / 2, GH, 0.5, dir * (L + GD / 2), GH, -G - 0.5),
      box(GD / 2, 0.5, G, dir * (L + GD / 2 + 0.5), GH + 0.5, 0),
    ];
    for (const n of net) {
      n.setRestitution(0.05);
      n.setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min);
    }
  }
}
