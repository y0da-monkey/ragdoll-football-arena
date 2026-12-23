import RAPIER from '@dimforge/rapier3d-compat';

export { RAPIER };

let loading: Promise<void> | undefined;

/** Rapier is WebAssembly, so it has to be loaded once before any Match is created. */
export const loadPhysics = () => (loading ??= RAPIER.init());

/** Who can touch what. Each ragdoll has its own bit so that its limbs ignore each other but hit other dolls. */
const STATIC = 1 << 0;
const BALL = 1 << 1;
const PLAYER = 1 << 2;
const ragdoll = (id: number) => 1 << (3 + id);
const ALL_RAGDOLLS = [0, 1, 2, 3, 4, 5].reduce((bits, id) => bits | ragdoll(id), 0);

const groups = (is: number, touches: number) => ((is << 16) | touches) >>> 0;

export const GROUPS = {
  static: groups(STATIC, 0xffff),
  ball: groups(BALL, 0xffff),
  player: groups(PLAYER, STATIC | BALL | PLAYER),
  ragdoll: (id: number) => groups(ragdoll(id), STATIC | BALL | (ALL_RAGDOLLS & ~ragdoll(id))),
  /** For the ray that looks for ground under a player's feet. */
  groundRay: groups(PLAYER, STATIC | PLAYER),
};
