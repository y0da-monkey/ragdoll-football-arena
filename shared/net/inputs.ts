import { clamp, wrapAngle } from '../sim/math.ts';
import type { PlayerInput } from '../sim/types.ts';

/**
 * Inputs on the wire. A client sends what its player is doing, never where its player is, so the
 * worst a cheater can do is press buttons.
 *
 * Packet: type (1 byte), number of the first input (4 bytes), then 7 bytes per input.
 */
export const INPUT_PACKET = 1;
const HEADER = 5;
const SIZE = 7;
const MAX_INPUTS = 10;
const TURN = 32767 / Math.PI;
const BUTTONS = ['sprint', 'jump', 'shoot', 'pass', 'tackle'] as const;

export function encodeInputs(firstSeq: number, inputs: PlayerInput[]) {
  const bytes = new Uint8Array(HEADER + inputs.length * SIZE);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, INPUT_PACKET);
  view.setUint32(1, firstSeq);
  inputs.forEach((input, i) => {
    const at = HEADER + i * SIZE;
    view.setInt8(at, clamp(input.moveX, -1, 1) * 127);
    view.setInt8(at + 1, clamp(input.moveZ, -1, 1) * 127);
    view.setInt16(at + 2, wrapAngle(input.yaw) * TURN);
    view.setInt16(at + 4, wrapAngle(input.pitch) * TURN);
    view.setUint8(at + 6, BUTTONS.reduce((bits, name, bit) => bits | (Number(input[name]) << bit), 0));
  });
  return bytes;
}

/** Returns null for anything that is not a well-formed input packet. */
export function decodeInputs(bytes: Uint8Array): { firstSeq: number; inputs: PlayerInput[] } | null {
  const count = (bytes.byteLength - HEADER) / SIZE;
  if (bytes[0] !== INPUT_PACKET || !Number.isInteger(count) || count < 1 || count > MAX_INPUTS) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const inputs = Array.from({ length: count }, (_, i) => {
    const at = HEADER + i * SIZE;
    let moveX = view.getInt8(at) / 127;
    let moveZ = view.getInt8(at + 1) / 127;
    const length = Math.hypot(moveX, moveZ);
    if (length > 1) {
      moveX /= length;
      moveZ /= length;
    }
    const bits = view.getUint8(at + 6);
    const [sprint, jump, shoot, pass, tackle] = BUTTONS.map((_, bit) => Boolean(bits & (1 << bit)));
    return { moveX, moveZ, yaw: view.getInt16(at + 2) / TURN, pitch: view.getInt16(at + 4) / TURN, sprint, jump, shoot, pass, tackle };
  });
  return { firstSeq: view.getUint32(1), inputs };
}

/** Round an input the way the network does, so the client predicts with exactly what the server will see. */
export const quantizeInput = (input: PlayerInput) => decodeInputs(encodeInputs(0, [input]))!.inputs[0];
