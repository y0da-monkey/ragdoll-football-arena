import * as THREE from 'three';
import { cloth, merge, piece, stitches } from './geometry.ts';
import { COLORS, TEAMS } from './palette.ts';
import { painted, RULER_FONT } from './textures.ts';

/** Everything that stands around the pitch: lamps, spools, a pincushion and the sewing machine. */
export function buildProps() {
  const group = new THREE.Group();
  for (const [x, z] of [[-27, -17], [27, -17], [-27, 17], [27, 17]] as const) group.add(deskLamp(x, z));
  group.add(spools(), pincushion(38, 24), looseButtons(), yarnBall(-40, 23));
  return group;
}

/** An articulated desk lamp bent over the pitch: these are the stadium lights. */
function deskLamp(x: number, z: number) {
  const lamp = new THREE.Group();
  lamp.position.set(x, 0, z);
  lamp.rotation.y = Math.atan2(-x, -z); // local +z faces the centre spot

  const metal = '#ff7ab8';
  const joint = COLORS.tape;
  const bar = (from: [number, number], to: [number, number], r: number) => {
    const dy = to[0] - from[0];
    const dz = to[1] - from[1];
    return piece(new THREE.CylinderGeometry(r, r, Math.hypot(dy, dz), 8), metal, {
      at: [0, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2],
      rot: [Math.atan2(dz, dy), 0, 0],
    });
  };
  const elbow: [number, number] = [9.5, -3.4];
  const neck: [number, number] = [16.5, 2.2];
  const tilt = 2.35;
  const body = new THREE.Mesh(
    merge([
      piece(new THREE.CylinderGeometry(2, 2.3, 0.8, 20), metal, { at: [0, 0.4, 0] }),
      bar([0.8, 0], elbow, 0.24),
      bar(elbow, neck, 0.22),
      piece(new THREE.SphereGeometry(0.55, 12, 10), joint, { at: [0, ...elbow] }),
      piece(new THREE.SphereGeometry(0.5, 12, 10), joint, { at: [0, ...neck] }),
      piece(new THREE.CylinderGeometry(0.7, 2.3, 2.6, 20, 1, true), metal, { at: [0, 15.6, 3.1], rot: [tilt + Math.PI, 0, 0] }),
      piece(new THREE.CylinderGeometry(0.4, 0.75, 0.9, 16), joint, { at: [0, 16.6, 2.1], rot: [tilt + Math.PI, 0, 0] }),
    ]),
    cloth({ side: THREE.DoubleSide }, 0.35),
  );
  const dir = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt));
  const mouth = new THREE.Vector3(0, 15.6, 3.1).addScaledVector(dir, 1.1);
  const bulb = new THREE.Mesh(new THREE.CircleGeometry(2.05, 24), new THREE.MeshBasicMaterial({ color: '#fff6cf', fog: false }));
  bulb.position.copy(mouth);
  bulb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);

  // The visible beam: an open cone that fades out before it reaches the pitch.
  const length = 17;
  const fade = painted(4, 128, (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,240,190,0.55)');
    g.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1, 6.5, length, 28, 1, true),
    new THREE.MeshBasicMaterial({
      map: fade,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      side: THREE.DoubleSide,
      forceSinglePass: true, // adding up light works in any order
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  beam.position.copy(mouth).addScaledVector(dir, length / 2);
  beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  lamp.add(body, bulb, beam);
  return lamp;
}

/** A skyline of thread spools in rainbow order, all the way round. */
function spools() {
  const group = new THREE.Group();
  const count = 58;
  const wood = merge([
    piece(new THREE.CylinderGeometry(1.25, 1.35, 0.35, 16), COLORS.wood, { at: [0, 0.17, 0] }),
    piece(new THREE.CylinderGeometry(1.35, 1.25, 0.35, 16), COLORS.wood, { at: [0, 3.33, 0] }),
    piece(new THREE.CylinderGeometry(0.4, 0.4, 0.1, 10), COLORS.woodDark, { at: [0, 3.5, 0] }),
  ]);
  const wound = painted(8, 64, (ctx, w, h) => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(30,10,50,0.22)';
    for (let y = 0; y < h; y += 8) ctx.fillRect(0, y, w, 3);
  }, [1, 3]);
  const thread = piece(new THREE.CylinderGeometry(1.08, 1.08, 2.9, 16), '#fff', { at: [0, 1.75, 0] });
  const ends = new THREE.InstancedMesh(wood, cloth({}, 0.2), count);
  const reels = new THREE.InstancedMesh(thread, new THREE.MeshLambertMaterial({ map: wound }), count);
  const m = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const back = i % 2;
    const size = 2.2 + ((i * 7) % 5) * 0.45 + back * 1.3;
    const rx = 50 + back * 9;
    const rz = 42 + back * 9;
    m.makeScale(size, size, size).setPosition(Math.cos(a) * rx, -0.1, Math.sin(a) * rz);
    ends.setMatrixAt(i, m);
    reels.setMatrixAt(i, m);
    reels.setColorAt(i, color.setHSL(i / count, 0.72, back ? 0.5 : 0.6));
  }
  group.add(ends, reels);
  return group;
}

/** The classic tomato pincushion. */
function pincushion(x: number, z: number) {
  const tomato = new THREE.SphereGeometry(6, 40, 20);
  const pos = tomato.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i);
    const pz = pos.getZ(i);
    const ridge = 1 - 0.09 * Math.pow(Math.abs(Math.cos(Math.atan2(pz, px) * 4)), 6);
    pos.setXYZ(i, px * ridge, pos.getY(i) * 0.72, pz * ridge);
  }
  tomato.computeVertexNormals();
  const pins = ['#fff6e6', COLORS.tape, '#7fe0c2', '#8fb0ff', '#ff9bd0', '#fff6e6', COLORS.tape];
  const mesh = new THREE.Mesh(
    merge([
      piece(tomato, '#f0412f', { at: [0, 4.2, 0] }),
      ...Array.from({ length: 5 }, (_, i) =>
        piece(new THREE.ConeGeometry(0.9, 4.2, 4), '#3fa95b', {
          at: [Math.cos(i * 1.257) * 1.7, 8.3, Math.sin(i * 1.257) * 1.7],
          rot: [Math.sin(i * 1.257) * 1.35, 0, -Math.cos(i * 1.257) * 1.35],
          scale: [1, 1, 0.45],
        }),
      ),
      ...pins.flatMap((c, i) => {
        const a = i * 0.9 + 0.4;
        const tilt = 0.45 + (i % 3) * 0.22;
        const dir = new THREE.Vector3(Math.sin(a) * Math.sin(tilt), Math.cos(tilt), Math.cos(a) * Math.sin(tilt));
        const base = new THREE.Vector3(0, 4.2, 0).addScaledVector(dir, 6.2);
        const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
        const top = base.clone().addScaledVector(dir, 1.6);
        return [
          piece(new THREE.CylinderGeometry(0.09, 0.09, 4, 6), '#d9dbe8', { at: base.toArray(), rot: [e.x, e.y, e.z] }),
          piece(new THREE.SphereGeometry(0.55, 12, 10), c, { at: top.toArray() }),
        ];
      }),
    ]),
    cloth({}, 0.5),
  );
  mesh.position.set(x, 0, z);
  return mesh;
}

/** A giant coat button lying flat. Shared with the goal confetti. */
export function buttonGeometry(color: string, sides = 20) {
  const holes = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  return merge([
    piece(new THREE.CylinderGeometry(1, 1, 0.22, sides), color),
    piece(new THREE.TorusGeometry(0.88, 0.14, 6, sides), color, { at: [0, 0.1, 0], rot: [Math.PI / 2, 0, 0] }),
    ...holes.map(([x, z]) => piece(new THREE.CylinderGeometry(0.13, 0.13, 0.03, sides / 2), COLORS.ink, { at: [x * 0.27, 0.125, z * 0.27] })),
  ]);
}

function looseButtons() {
  const group = new THREE.Group();
  const spots: [number, number, number, string, number][] = [
    [-30, 27, 2.2, '#7fe0c2', 0.1], [-33.5, 25, 1.7, '#ff9bd0', 0.25], [31, -26, 2.4, COLORS.tape, 0.08],
    [35, -24.5, 1.6, '#c79bff', 0.3], [-31, -26, 2, '#8fb0ff', 0.15], [30.5, 27.5, 1.8, '#ff9a7f', 0.2],
  ];
  for (const [x, z, size, color, tilt] of spots) {
    const button = new THREE.Mesh(buttonGeometry(color), cloth({}, 0.4));
    button.position.set(x, size * 0.12 + Math.sin(tilt) * size, z);
    button.scale.setScalar(size);
    button.rotation.set(tilt, x, 0);
    group.add(button);
  }
  return group;
}

function yarnBall(x: number, z: number) {
  const wraps = Array.from({ length: 16 }, (_, i) =>
    piece(new THREE.TorusGeometry(4.6, 0.42, 6, 32), i % 3 ? '#ff7ab8' : '#ff93c6', {
      at: [0, 4.7, 0],
      rot: [i * 0.83, i * 1.31, i * 0.4],
    }),
  );
  const needle = (tilt: number) => [
    piece(new THREE.CylinderGeometry(0.22, 0.22, 17, 8), '#7fe0c2', { at: [Math.sin(tilt) * 4, 7.5, 0], rot: [0, 0, -tilt] }),
    piece(new THREE.SphereGeometry(0.6, 10, 8), COLORS.tape, { at: [Math.sin(tilt) * 12.4, 7.5 + Math.cos(tilt) * 8.6, 0] }),
  ];
  const ball = new THREE.Mesh(
    merge([piece(new THREE.SphereGeometry(4.5, 20, 14), '#d9548f', { at: [0, 4.7, 0] }), ...wraps, ...needle(0.5), ...needle(-0.45)]),
    cloth({}, 0.5),
  );
  ball.position.set(x, 0, z);
  return ball;
}

/** The landmark behind the pitch: a vintage sewing machine with the scoreboard hanging from its arm. */
export class SewingMachine {
  readonly group = new THREE.Group();
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private shown = '';

  constructor() {
    const body = new THREE.Shape();
    body.moveTo(-15, 0);
    body.lineTo(17, 0);
    body.quadraticCurveTo(18, 0, 18, 1);
    body.lineTo(18, 2.4);
    body.quadraticCurveTo(18, 3.2, 17, 3.2);
    body.lineTo(15.5, 3.4);
    body.quadraticCurveTo(15, 7, 15.6, 11);
    body.quadraticCurveTo(16.2, 16, 12, 16.6);
    body.quadraticCurveTo(0, 17.6, -9, 15.8);
    body.quadraticCurveTo(-13.4, 15.2, -13.6, 11);
    body.lineTo(-13.6, 7.4);
    body.quadraticCurveTo(-13.6, 6.6, -12.8, 6.6);
    body.lineTo(-10.2, 6.6);
    body.quadraticCurveTo(-9.4, 6.6, -9.3, 7.4);
    body.quadraticCurveTo(-9, 11.4, -5, 11.6);
    body.lineTo(5, 11.8);
    body.quadraticCurveTo(9.6, 11.6, 9.8, 7.6);
    body.lineTo(9.6, 3.2);
    body.lineTo(-15, 3.2);
    body.quadraticCurveTo(-16, 3.2, -16, 2.4);
    body.lineTo(-16, 1);
    body.quadraticCurveTo(-16, 0, -15, 0);
    const enamel = new THREE.MeshStandardMaterial({ color: '#33204a', roughness: 0.32, metalness: 0.15 });
    const shell = new THREE.Mesh(
      new THREE.ExtrudeGeometry(body, { depth: 4, bevelSize: 0.35, bevelThickness: 0.35, bevelSegments: 3, curveSegments: 14 }),
      enamel,
    );
    shell.position.z = -2;

    const v = (x: number, y: number) => new THREE.Vector3(x, y, 2.42);
    const flourish = [
      new THREE.CatmullRomCurve3([v(-12, 14.2), v(-4, 15.7), v(5, 15.8), v(13, 14.6)]),
      new THREE.CatmullRomCurve3([v(-11.5, 13), v(-4, 12.8), v(5, 13), v(12.8, 12)]),
      new THREE.CatmullRomCurve3([v(-14.6, 1.6), v(0, 1.6), v(16.6, 1.6)]),
    ];
    const trim = new THREE.Mesh(
      merge([
        ...flourish.map((c) => stitches(c, 34, COLORS.gold, 0.11, 0.7)),
        piece(new THREE.CylinderGeometry(2.7, 2.7, 0.9, 28), COLORS.gold, { at: [17.2, 13.4, 0], rot: [0, 0, Math.PI / 2] }),
        piece(new THREE.CylinderGeometry(1.1, 1.1, 1.1, 20), '#fff6e6', { at: [17.3, 13.4, 0], rot: [0, 0, Math.PI / 2] }),
        piece(new THREE.CylinderGeometry(0.28, 0.28, 3.2, 10), '#d9dbe8', { at: [-11.5, 5.4, 0] }),
        piece(new THREE.CylinderGeometry(0.1, 0.02, 1.6, 8), '#d9dbe8', { at: [-11.5, 3.9, 0] }),
        // a spool of thread on top, feeding the needle
        piece(new THREE.CylinderGeometry(1, 1, 2, 16), TEAMS[0].color, { at: [8, 17.8, 0] }),
        piece(new THREE.CylinderGeometry(1.25, 1.25, 0.25, 16), COLORS.wood, { at: [8, 18.9, 0] }),
        // threads that hold the scoreboard
        piece(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 5), COLORS.thread, { at: [-5.6, 11.2, 2.3] }),
        piece(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 5), COLORS.thread, { at: [6.2, 11.2, 2.3] }),
      ]),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.2 }),
    );

    this.texture = painted(768, 288, () => {});
    this.ctx = (this.texture.image as HTMLCanvasElement).getContext('2d')!;
    const label = new THREE.Mesh(
      new THREE.BoxGeometry(14.6, 5.5, 0.25),
      [0, 0, 0, 0, 1, 0].map((face) =>
        face ? new THREE.MeshBasicMaterial({ map: this.texture, fog: false }) : new THREE.MeshLambertMaterial({ color: COLORS.thread }),
      ),
    );
    label.position.set(0.3, 7.9, 2.3);

    this.group.add(shell, trim, label);
    this.group.position.set(0, 0, -33);
    this.group.scale.setScalar(1.18);
    this.setScore(0, 0, '3:00');
  }

  setScore(home: number, away: number, clock: string) {
    const key = `${home}|${away}|${clock}`;
    if (key === this.shown) return;
    this.shown = key;
    const { ctx } = this;
    const { width: w, height: h } = ctx.canvas;
    ctx.fillStyle = COLORS.thread;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = TEAMS[0].color;
    ctx.fillRect(0, 0, w * 0.33, h);
    ctx.fillStyle = TEAMS[1].color;
    ctx.fillRect(w * 0.67, 0, w * 0.33, h);
    ctx.strokeStyle = COLORS.tape;
    ctx.lineWidth = 6;
    ctx.setLineDash([20, 13]);
    ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.thread;
    ctx.font = '190px "Bagel Fat One", sans-serif';
    ctx.fillText(String(home), w * 0.165, h * 0.52);
    ctx.fillText(String(away), w * 0.835, h * 0.52);
    ctx.fillStyle = COLORS.ink;
    ctx.font = `700 104px ${RULER_FONT}`;
    ctx.fillText(clock, w / 2, h * 0.52);
    this.texture.needsUpdate = true;
  }
}
