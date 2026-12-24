import * as THREE from 'three';
import { COLORS } from './palette.ts';
import { painted } from './textures.ts';

export type Quality = 'low' | 'medium' | 'high';

const QUALITY: Record<Quality, { maxPixelRatio: number; shadowMap: number }> = {
  low: { maxPixelRatio: 0.85, shadowMap: 0 },
  medium: { maxPixelRatio: 1.25, shadowMap: 1024 },
  high: { maxPixelRatio: 2, shadowMap: 2048 },
};

/** The renderer, the lights and the sewing-room backdrop. Everything else gets added to `scene`. */
export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(62, 1, 0.1, 260);
  readonly renderer: THREE.WebGLRenderer;
  private readonly sun = new THREE.DirectionalLight('#fff0d2', 2.7);

  constructor(canvas: HTMLCanvasElement, quality: Quality) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene.fog = new THREE.Fog(COLORS.dusk, 55, 150);
    this.scene.add(sewingRoom());
    this.scene.add(new THREE.HemisphereLight('#dcc6ff', '#a86a4a', 1.75));

    this.sun.position.set(-14, 30, 17);
    this.sun.castShadow = true;
    const box = this.sun.shadow.camera;
    box.left = -27;
    box.right = 27;
    box.top = 21;
    box.bottom = -21;
    box.near = 5;
    box.far = 70;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

    this.setQuality(quality);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  setQuality(quality: Quality) {
    const { maxPixelRatio, shadowMap } = QUALITY[quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPixelRatio));
    const shadows = shadowMap > 0;
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      // Materials compile differently with and without shadows.
      this.scene.traverse((o) => {
        if (o instanceof THREE.Mesh) for (const m of [o.material].flat()) (m as THREE.Material).needsUpdate = true;
      });
    }
    if (shadows && this.sun.shadow.mapSize.x !== shadowMap) {
      this.sun.shadow.mapSize.set(shadowMap, shadowMap);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  resize() {
    const { innerWidth: w, innerHeight: h } = window;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Draw everything once, also what is hidden or out of view. A graphics card needs a moment to get ready for each
   * new thing, and that moment must not come in the middle of a match.
   */
  prepare() {
    const before: [THREE.Object3D, boolean, boolean][] = [];
    this.scene.traverse((o) => {
      before.push([o, o.visible, o.frustumCulled]);
      o.visible = true;
      o.frustumCulled = false;
    });
    this.render();
    for (const [o, visible, culled] of before) {
      o.visible = visible;
      o.frustumCulled = culled;
    }
  }
}

/** A dusky room far out of focus: a gradient with soft round lights in it. */
function sewingRoom() {
  const texture = painted(1024, 512, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, COLORS.ink);
    sky.addColorStop(0.32, COLORS.dusk);
    sky.addColorStop(0.5, COLORS.duskGlow);
    sky.addColorStop(0.54, COLORS.dusk);
    sky.addColorStop(1, COLORS.ink);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    const hues = [COLORS.tape, '#ff9a7f', '#8fb0ff', COLORS.thread];
    for (let i = 0; i < 70; i++) {
      // A fixed pattern, not Math.random, so every visit shows the same room.
      const x = (i * 377) % w;
      const y = h * 0.2 + ((i * 97) % 100) * h * 0.0027;
      const r = 5 + ((i * 53) % 17);
      const glow = ctx.createRadialGradient(x, y, r * 0.55, x, y, r);
      glow.addColorStop(0, hues[i % hues.length]);
      glow.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.1 + ((i * 31) % 10) * 0.022;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(170, 32, 20),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  dome.renderOrder = -1;
  return dome;
}
