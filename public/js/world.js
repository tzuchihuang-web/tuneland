// The 3D world: meadow, park path with station booths, and the player's coaster.
import * as THREE from '../vendor/three.module.js';
import { BEAT_LEN, BEATS_PER_BAR, PALETTE, pitchStyle } from './config.js';
import { buildTrack, disposeGroup, pointAt, tangentAt, heightAt } from './track.js';
import { buildAvatar, buildGuide, buildCar, stepGuide } from './avatar.js';
import { totalBeats } from './song.js';

const box = new THREE.BoxGeometry(1, 1, 1);
const lambert = c => new THREE.MeshLambertMaterial({ color: c });
export const PATH_Z = 13;

export class World {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.background = skyTexture();
    this.scene.fog = new THREE.Fog(PALETTE.skyHorizon, 70, 170);
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
    this.mode = 'hub'; this.reducedMotion = false; this.song = null; this.beat = 0;
    this.camPos = new THREE.Vector3(0, 8, 30); this.camLook = new THREE.Vector3(0, 2, 0);
    this.lights(); this.ground();
    this.coaster = new THREE.Group(); this.scene.add(this.coaster);
    this.decor = new THREE.Group(); this.scene.add(this.decor);
    this.booths = new THREE.Group(); this.scene.add(this.booths);
    this.car = buildCar(); this.scene.add(this.car);
    this.rider = null; this.walker = null;
    this.guide = buildGuide(); this.scene.add(this.guide);
    this.walkX = -4; this.walkTarget = null;
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.resize();
  }

  lights() {
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8c7fc0, 1.5));
    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.position.set(30, 50, 35); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 40, bottom: -40, near: 1, far: 160 });
    sun.target.position.set(40, 0, 0); this.scene.add(sun, sun.target);
  }

  ground() {
    // Checkered voxel meadow: the stage itself, it never moves.
    const tiles = 70 * 60, inst = new THREE.InstancedMesh(box, lambert(0xffffff), tiles);
    const m4 = new THREE.Matrix4(), c = new THREE.Color(); let i = 0;
    for (let x = -30; x < 110; x += 2) for (let z = -60; z < 60; z += 2) {
      m4.makeScale(2, 1, 2).setPosition(x, -0.5, z); inst.setMatrixAt(i, m4);
      c.set(((x + z) / 2) % 2 ? PALETTE.grass : PALETTE.grassDark); inst.setColorAt(i++, c);
    }
    inst.receiveShadow = true; this.scene.add(inst);
    const path = new THREE.Mesh(box, lambert(PALETTE.path));
    path.scale.set(84, 0.1, 3.2); path.position.set(34, 0.02, PATH_Z); path.receiveShadow = true; this.scene.add(path); this.pathMesh = path;
  }

  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  setLook(look) {
    if (this.rider) this.car.remove(this.rider);
    if (this.walker) this.scene.remove(this.walker);
    this.rider = buildAvatar(look); this.rider.position.set(-0.2, 0.55, 0); this.rider.rotation.y = Math.PI / 2; this.rider.scale.setScalar(0.85);
    this.car.add(this.rider);
    this.walker = buildAvatar(look); this.walker.position.set(this.walkX, 0, PATH_Z); this.scene.add(this.walker);
  }

  // Rebuild everything that depends on the song.
  setSong(song) {
    this.song = song;
    disposeGroup(this.coaster); this.scene.remove(this.coaster);
    this.coaster = buildTrack(song); this.scene.add(this.coaster);
    disposeGroup(this.decor); this.scene.remove(this.decor);
    this.decor = new THREE.Group(); this.scene.add(this.decor);
    this.trees = []; this.flowers = [];
    // One tree per bar (the meter). It sways in time with the beat.
    for (let bar = 0; bar < song.bars; bar++) {
      const t = this.tree(); t.position.set((bar * BEATS_PER_BAR + 2) * BEAT_LEN, 0, bar % 2 ? -6 : 6.5);
      this.decor.add(t); this.trees.push(t);
    }
    // One flower per note: note colour, opens while the note sounds, stays open as long as the note lasts.
    song.melody.forEach((n, i) => {
      const f = this.flower(pitchStyle(n.midi).color); f.scale.setScalar(1.7);
      f.position.set(n.start * BEAT_LEN, 0, i % 2 ? -3.2 : 3.4);
      f.userData.note = n; this.decor.add(f); this.flowers.push(f);
    });
  }

  tree() {
    const g = new THREE.Group(), pivot = new THREE.Group(); g.add(pivot);
    const trunk = new THREE.Mesh(box, lambert(PALETTE.trunk)); trunk.scale.set(0.6, 2.4, 0.6); trunk.position.y = 1.2; trunk.castShadow = true;
    const l1 = new THREE.Mesh(box, lambert(PALETTE.leaf)); l1.scale.set(2.4, 1.6, 2.4); l1.position.y = 3.0; l1.castShadow = true;
    const l2 = new THREE.Mesh(box, lambert(PALETTE.leafLight)); l2.scale.set(1.5, 1.1, 1.5); l2.position.y = 4.2; l2.castShadow = true;
    pivot.add(trunk, l1, l2); g.userData.pivot = pivot; return g;
  }

  flower(color) {
    const g = new THREE.Group();
    const stem = new THREE.Mesh(box, lambert(PALETTE.stem)); stem.scale.set(0.12, 0.9, 0.12); stem.position.y = 0.45;
    const head = new THREE.Group(); head.position.y = 1.0;
    const centre = new THREE.Mesh(box, lambert(0xfff2b0)); centre.scale.setScalar(0.22);
    const petals = [[0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]].map(([x, z]) => {
      const p = new THREE.Mesh(box, lambert(color)); p.scale.set(0.26, 0.12, 0.26); p.position.set(x, 0, z); return p;
    });
    head.add(centre, ...petals); g.add(stem, head); g.userData.head = head; return g;
  }

  setBooths(stations) {
    disposeGroup(this.booths); this.scene.remove(this.booths); this.booths = new THREE.Group(); this.scene.add(this.booths);
    this.boothList = stations.map(st => {
      const g = new THREE.Group(); g.position.set(st.x, 0, PATH_Z - 3.6);
      const base = new THREE.Mesh(box, lambert(0xfffdf6)); base.scale.set(4.4, 0.3, 3.2); base.position.y = 0.15; base.receiveShadow = true;
      const roof = new THREE.Mesh(box, lambert(st.color)); roof.scale.set(4.8, 0.5, 3.6); roof.position.y = 3.2; roof.castShadow = true;
      const p1 = new THREE.Mesh(box, lambert(0xffffff)); p1.scale.set(0.3, 2.9, 0.3); p1.position.set(-2, 1.6, 1.3);
      const p2 = p1.clone(); p2.position.x = 2;
      const sign = this.textSprite(st.short, st.color); sign.position.set(0, 4.4, 0.6);
      g.add(base, roof, p1, p2, sign);
      if (!st.open) { const gate = new THREE.Mesh(box, lambert(0x3a3270)); gate.scale.set(4, 0.25, 0.25); gate.position.set(0, 1.1, 1.5); g.add(gate); }
      if (st.done) { const star = this.textSprite('✓ Done', '#2FA37A', 0.6); star.position.set(0, 2.2, 1.6); g.add(star); }
      this.booths.add(g); return { ...st, group: g };
    });
  }

  textSprite(text, color, scale = 1) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#FFF8EC'; g.strokeStyle = color; g.lineWidth = 10;
    g.beginPath(); g.roundRect(6, 6, 500, 116, 22); g.fill(); g.stroke();
    g.fillStyle = '#1F2A44'; g.font = 'bold 58px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 68);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t })); s.scale.set(4 * scale, 1 * scale, 1); return s;
  }

  // Where the guide's head is on screen, for the speech bubble.
  guideScreen() {
    const r = this.canvas.getBoundingClientRect();
    const toScreen = v => { v.project(this.camera); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, z: v.z }; };
    if (this.guideDock) {
      // In a station the bubble sits just right of the guide's corner box, level with its head.
      const { x, y, size } = this.guideBox;
      return { x: r.left + x + size * 0.82, y: r.top + r.height - y - size * 0.62, visible: true };
    }
    // Use the guide's resting height (not its bob) so the speech bubble stays still and is easy to click.
    const v = toScreen(new THREE.Vector3(this.guide.position.x, 1.9 + 0.8, this.guide.position.z));
    return { x: v.x, y: v.y, visible: v.z < 1 && this.guide.visible };
  }

  // ---- per frame ----
  update(dt, beat, opts = {}) {
    this.beat = beat;
    const song = this.song; if (!song) return;
    const len = totalBeats(song);
    const b = Math.max(0, Math.min(beat, len - 0.001));
    // Car follows the rail: forward = time, up = pitch.
    const p = pointAt(song, b), t = tangentAt(song, b);
    this.car.position.copy(p).add(new THREE.Vector3(0, 0.15, 0));
    this.car.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), t);

    // Trees sway with the beat: one lean per beat, so faster music = faster sway.
    const amp = this.reducedMotion ? 0.03 : 0.09;
    for (const tr of this.trees) tr.userData.pivot.rotation.z = amp * Math.sin(Math.PI * beat);
    // Flowers open while their note sounds.
    for (const f of this.flowers) {
      const n = f.userData.note, on = beat >= n.start && beat < n.start + n.dur;
      const target = on ? 1 : 0.35, h = f.userData.head;
      const k = this.reducedMotion ? 1 : Math.min(1, dt * 14);
      h.scale.setScalar(h.scale.x + (target - h.scale.x) * k);
    }

    // Walker + guide in the park.
    if (this.walker) {
      if (this.walkTarget !== null) {
        const d = this.walkTarget - this.walkX, step = Math.sign(d) * Math.min(Math.abs(d), dt * 7);
        this.walkX += step; if (Math.abs(d) < 0.01) this.walkTarget = null;
        this.walker.rotation.y = d > 0 ? Math.PI / 2 : d < 0 ? -Math.PI / 2 : 0;
        const swing = this.reducedMotion ? 0 : Math.sin(performance.now() / 110) * 0.5 * Math.min(1, Math.abs(d));
        this.walker.userData.armL.rotation.x = swing; this.walker.userData.armR.rotation.x = -swing;
      } else { this.walker.rotation.y = 0; this.walker.userData.armL.rotation.x = 0; this.walker.userData.armR.rotation.x = 0; }
      this.walker.position.x = this.walkX;
    }
    const bob = this.reducedMotion ? 0 : Math.sin(performance.now() / 500) * 0.12;
    this.guide.position.set(this.walkX + 1.6, 1.9 + bob, PATH_Z + 0.6);
    const park = this.mode === 'hub' || this.mode === 'portrait';
    this.guide.visible = this.mode === 'hub' || !!this.guideDock;
    if (this.guideDock) this.guide.visible = true;
    stepGuide(this.guide, dt, this.reducedMotion);
    this.booths.visible = park; if (this.walker) this.walker.visible = park; if (this.pathMesh) this.pathMesh.visible = park;
    if (this.mode === 'portrait' && this.walker && !this.reducedMotion) this.walker.rotation.y = Math.sin(performance.now() / 1400) * 0.5;

    this.updateCamera(dt, b, len, opts);
    this.renderer.render(this.scene, this.camera);
    if (this.guideDock) this.renderDockedGuide();
    else if (this.guide.parent !== this.scene) { this.scene.add(this.guide); this.guide.rotation.set(0, 0, 0); }
  }

  setGuideShape(s) { this.guide.userData.shape = s; }

  // In a station the guide is drawn in its own little scene in the preview's lower-left corner,
  // so a wide preview never stretches it.
  get guideBox() { const size = Math.min(170, (this.canvas.clientHeight || 300) * 0.45); return { x: 16, y: (this.canvas.clientWidth || 1000) <= 760 ? 112 : 64, size }; }
  renderDockedGuide() {
    if (!this.guideScene) {
      this.guideScene = new THREE.Scene();
      this.guideScene.add(new THREE.HemisphereLight(0xffffff, 0x8c7fc0, 1.6));
      const sun = new THREE.DirectionalLight(0xffffff, 1.8); sun.position.set(3, 5, 6); this.guideScene.add(sun);
      this.guideCam = new THREE.PerspectiveCamera(30, 1, 0.1, 50); this.guideCam.position.set(0, 0.45, 4.4); this.guideCam.lookAt(0, 0.15, 0);
    }
    if (this.guide.parent !== this.guideScene) this.guideScene.add(this.guide);
    const bob = this.reducedMotion ? 0 : Math.sin(performance.now() / 500) * 0.06;
    this.guide.position.set(0, bob, 0); this.guide.rotation.set(0, -0.35, 0);
    const { x, y, size } = this.guideBox;
    const r = this.renderer; r.autoClear = false; r.clearDepth();
    r.setScissorTest(true); r.setScissor(x, y, size, size); r.setViewport(x, y, size, size);
    r.render(this.guideScene, this.guideCam);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    r.setScissorTest(false); r.setViewport(0, 0, w, h); r.autoClear = true;
  }

  updateCamera(dt, b, len, opts) {
    const pos = new THREE.Vector3(), look = new THREE.Vector3();
    if (this.mode === 'portrait' && this.walker) {
      pos.set(this.walkX + 0.6, 2.2, PATH_Z + 5.5); look.set(this.walkX + 0.6, 1.1, PATH_Z);
    } else if (this.mode === 'hub') {
      pos.set(this.walkX + 2, 8.5, PATH_Z + 15); look.set(this.walkX + 2, 2.5, PATH_Z - 6);
    } else if (this.mode === 'side') {
      const dist = 42, halfW = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * dist * this.camera.aspect;
      const span = len * BEAT_LEN;
      let x = this.car.position.x;
      // In a station the left part of the view belongs to the guide, so the track shifts right.
      const pad = this.guideDock ? halfW * 0.42 : 0, room = halfW * 2 - pad;
      x = span < room ? span / 2 - pad / 2 : Math.max(halfW - 2 - pad, Math.min(span - halfW + 2, x));
      const yMid = this.song.melody.length ? (Math.max(...this.song.melody.map(n => heightAt(this.song, n.start))) + 2) / 2 + 1 : 4;
      pos.set(x, yMid + 3, dist); look.set(x, yMid, 0);
    } else { // ride: third person, behind and above the car
      // Behind and above the car, measured horizontally so steep climbs never drop the camera under the rail.
      const back = pointAt(this.song, Math.max(0, b - 2.5)), ahead = pointAt(this.song, Math.min(len, b + 2));
      pos.set(this.car.position.x - 7, Math.max(back.y, this.car.position.y) + 4.2, 0);
      look.set(ahead.x, (ahead.y + this.car.position.y) / 2 + 1, 0);
    }
    const k = opts.snap || this.reducedMotion ? 1 : Math.min(1, dt * 4);
    this.camPos.lerp(pos, k); this.camLook.lerp(look, k);
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
  }
}

// Vertical sky gradient, cobalt at the top fading to light sky with a pink haze low down.
function skyTexture() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 256;
  const g = c.getContext('2d'), grad = g.createLinearGradient(0, 0, 0, 256);
  const hex = n => '#' + n.toString(16).padStart(6, '0');
  grad.addColorStop(0, hex(PALETTE.skyTop)); grad.addColorStop(0.55, hex(PALETTE.skyLow)); grad.addColorStop(1, hex(PALETTE.haze));
  g.fillStyle = grad; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
