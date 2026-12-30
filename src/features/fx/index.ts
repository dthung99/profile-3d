import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import { CreateRibbon } from '@babylonjs/core/Meshes/Builders/ribbonBuilder';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';
import type { Feature } from '../../engine/index.ts';
import '../../contracts/game.ts';

const SLASH_LIFE = 0.2;
const IMPACT_LIFE = 0.16;
const SPARK_LIFE = 0.35;
const SPARKS = 7;
const FX_SOUNDS = {
  freeze: [
    { wave: 'triangle' as const, from: 1800, to: 2600, dur: 0.2, vol: 0.05 },
    { from: 6000, to: 2500, dur: 0.15, vol: 0.04, noise: true },
  ],
  thaw: [{ from: 4000, to: 900, dur: 0.25, vol: 0.06, noise: true }],
  zap: [{ wave: 'sawtooth' as const, from: 1400, to: 300, dur: 0.12, vol: 0.05 }],
};
const TEXT_LIFE = 0.9;

interface Live {
  mesh: Mesh;
  t: number;
  life: number;
  tick(k: number, dt: number): void;
}

/**
 * Hit feedback anyone can ask for on the bus: 'fx.slash' draws a fading crescent where a swing
 * reaches, 'fx.impact' a flash and sparks where a hit lands.
 */
export const fxFeature: Feature = {
  name: 'fx',
  setup(ctx) {
    const scene = ctx.scene;
    const live: Live[] = [];
    const pools = new Map<string, Mesh[]>();
    const mat = (name: string, hex: string) => {
      const m = new StandardMaterial(`fx-${name}`, scene);
      m.emissiveColor = Color3.FromHexString(hex);
      m.diffuseColor = Color3.Black();
      m.specularColor = Color3.Black();
      m.disableLighting = true;
      m.backFaceCulling = false;
      return m;
    };
    const mats = new Map<string, StandardMaterial>();
    const colored = (hex: string) => {
      let m = mats.get(hex);
      if (!m) mats.set(hex, (m = mat(hex, hex)));
      return m;
    };
    const sources = {
      flash: hidden(CreateSphere('fx-flash', { diameter: 1, segments: 8 }, scene)),
      spark: hidden(CreateBox('fx-spark', { size: 0.09 }, scene)),
    };
    sources.flash.material = mat('flash', '#fff6d5');
    sources.spark.material = mat('spark', '#ffd166');
    const ice = {
      flash: hidden(CreateSphere('fx-ice-flash', { diameter: 1, segments: 6 }, scene)),
      shard: hidden(CreateBox('fx-ice-shard', { width: 0.07, height: 0.2, depth: 0.07 }, scene)),
    };
    ice.flash.material = mat('ice-flash', '#caf0f8');
    ice.shard.material = mat('ice-shard', '#90e0ef');
    const bolt = hidden(CreateBox('fx-bolt', { width: 0.07, height: 0.07, depth: 1 }, scene));
    bolt.material = mat('bolt', '#fff3b0');
    const crescents = new Map<number, Mesh>();
    const crescent = (arc: number) => {
      const key = Math.round(arc * 20) / 20;
      let m = crescents.get(key);
      if (!m) crescents.set(key, (m = hidden(makeCrescent(scene, key))));
      return m;
    };

    /** A pooled clone of `src` (clones share geometry; each has its own visibility). */
    const take = (key: string, src: Mesh): Mesh => {
      const pool = pools.get(key) ?? [];
      pools.set(key, pool);
      const m = pool.pop() ?? (src.clone(`${src.name}-c`, null, true) as Mesh);
      m.setEnabled(true);
      m.isVisible = true;
      m.isPickable = false;
      m.material = src.material;
      return m;
    };
    const give = (key: string, m: Mesh) => {
      m.setEnabled(false);
      pools.get(key)!.push(m);
    };
    const add = (key: string, l: Omit<Live, 't'>) => {
      live.push({ ...l, t: 0 });
      void key;
    };

    ctx.bus.on('fx.slash', ({ x, y, z, yaw, radius, arc, color }) => {
      const src = crescent(arc);
      const key = `slash-${src.name}`;
      const m = take(key, src);
      if (color) m.material = colored(color);
      m.position.set(x, y, z);
      m.rotation.set(0, yaw, 0);
      const sweep = Math.min(arc, Math.PI) * 0.35;
      add(key, {
        mesh: m,
        life: SLASH_LIFE,
        tick: (k) => {
          const s = radius * (0.8 + 0.3 * Math.min(1, k * 2));
          m.scaling.set(s, 1, s);
          m.rotation.y = yaw - sweep / 2 + sweep * Math.min(1, k * 1.6);
          m.visibility = 0.85 * (1 - k * k);
          if (k >= 1) give(key, m);
        },
      });
    });

    // Freeze / thaw: a pale flash and a few ice shards (pooled, like the sparks), plus a crack.
    ctx.bus.on('fx.freeze', ({ x, y, z, thaw }) => {
      ctx.sfx.play(...(thaw ? FX_SOUNDS.thaw : FX_SOUNDS.freeze));
      const f = take('ice-flash', ice.flash);
      f.position.set(x, y, z);
      add('ice-flash', {
        mesh: f,
        life: IMPACT_LIFE,
        tick: (k) => {
          f.scaling.setAll(0.4 + k * (thaw ? 1.2 : 0.8));
          f.visibility = 0.7 * (1 - k);
          if (k >= 1) give('ice-flash', f);
        },
      });
      const n = thaw ? 8 : 5;
      for (let i = 0; i < n; i++) {
        const s = take('ice-shard', ice.shard);
        s.position.set(x, y, z);
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.5;
        const v = new Vector3(Math.cos(a), 0.8 + Math.random(), Math.sin(a)).scaleInPlace(thaw ? 4 : 2.5);
        s.rotation.set(Math.random() * 3, a, Math.random() * 3);
        add('ice-shard', {
          mesh: s,
          life: SPARK_LIFE * 1.4,
          tick: (k, dt) => {
            v.y -= 18 * dt;
            s.position.addInPlace(v.scale(dt));
            s.scaling.setAll(Math.max(0.01, 1 - k * k));
            if (k >= 1) give('ice-shard', s);
          },
        });
      }
    });

    // Thunder charm: a zigzag of 3 thin glowing sticks between two enemies, gone in 0.15 s.
    ctx.bus.on('fx.zap', ({ from, to }) => {
      ctx.sfx.play(...FX_SOUNDS.zap);
      const pts = [new Vector3(from.x, from.y, from.z)];
      for (const k of [1 / 3, 2 / 3]) {
        pts.push(
          new Vector3(
            from.x + (to.x - from.x) * k + (Math.random() - 0.5) * 0.8,
            from.y + (to.y - from.y) * k + (Math.random() - 0.5) * 0.8,
            from.z + (to.z - from.z) * k + (Math.random() - 0.5) * 0.8,
          ),
        );
      }
      pts.push(new Vector3(to.x, to.y, to.z));
      for (let i = 0; i < 3; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const s = take('bolt', bolt);
        Vector3.CenterToRef(a, b, s.position);
        s.scaling.set(1, 1, Vector3.Distance(a, b));
        s.lookAt(b);
        add('bolt', {
          mesh: s,
          life: 0.15,
          tick: (k) => {
            if (k >= 1) give('bolt', s);
          },
        });
      }
    });

    ctx.bus.on('fx.impact', ({ x, y, z, power }) => {
      const p = Math.max(0.5, Math.min(2, power));
      const f = take('flash', sources.flash);
      f.position.set(x, y, z);
      add('flash', {
        mesh: f,
        life: IMPACT_LIFE,
        tick: (k) => {
          f.scaling.setAll((0.25 + k * 0.75) * p);
          f.visibility = 0.9 * (1 - k);
          if (k >= 1) give('flash', f);
        },
      });
      for (let i = 0; i < SPARKS; i++) {
        const s = take('spark', sources.spark);
        s.position.set(x, y, z);
        const a = Math.random() * Math.PI * 2;
        const v = new Vector3(Math.cos(a), 0.6 + Math.random() * 0.9, Math.sin(a)).scaleInPlace(
          (3 + Math.random() * 3) * p,
        );
        s.rotation.set(Math.random() * 3, Math.random() * 3, 0);
        add('spark', {
          mesh: s,
          life: SPARK_LIFE,
          tick: (k, dt) => {
            v.y -= 18 * dt;
            s.position.addInPlace(v.scale(dt));
            s.scaling.setAll(Math.max(0.01, 1 - k) * p);
            if (k >= 1) give('spark', s);
          },
        });
      }
    });

    // Pop-up text (HTML, projected each frame).
    const layer = document.createElement('div');
    layer.className = 'fx-texts';
    document.body.appendChild(layer);
    const texts: { el: HTMLDivElement; pos: Vector3; t: number }[] = [];
    const out = new Vector3();
    ctx.bus.on('fx.text', ({ x, y, z, text, color, big }) => {
      const el = document.createElement('div');
      el.className = big ? 'fx-text big' : 'fx-text';
      el.textContent = text;
      if (color) el.style.color = color;
      layer.appendChild(el);
      texts.push({ el, pos: new Vector3(x + (Math.random() - 0.5) * 0.4, y, z), t: 0 });
    });

    ctx.onFrame((_a, dt) => {
      if (texts.length) {
        const { engine, camera } = ctx;
        const w = engine.getRenderWidth();
        const h = engine.getRenderHeight();
        const vp = camera.camera.viewport.toGlobal(w, h);
        const m = scene.getTransformMatrix();
        const sx = layer.clientWidth / w;
        const sy = layer.clientHeight / h;
        for (let i = texts.length - 1; i >= 0; i--) {
          const p = texts[i]!;
          p.t += dt;
          p.pos.y += dt * 1.2;
          const k = p.t / TEXT_LIFE;
          if (k >= 1) {
            p.el.remove();
            texts.splice(i, 1);
            continue;
          }
          Vector3.ProjectToRef(p.pos, Matrix.IdentityReadOnly, m, vp, out);
          const hidden = out.z < 0 || out.z > 1;
          p.el.style.display = hidden ? 'none' : '';
          const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.5);
          p.el.style.transform = `translate(${out.x * sx}px, ${out.y * sy}px) translate(-50%, -50%) scale(${pop.toFixed(3)})`;
          p.el.style.opacity = String(k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1);
        }
      }
      for (let i = live.length - 1; i >= 0; i--) {
        const l = live[i]!;
        l.t += dt;
        const k = Math.min(1, l.t / l.life);
        l.tick(k, dt);
        if (k >= 1) live.splice(i, 1);
      }
    });
  },
};

function hidden(m: Mesh): Mesh {
  m.isVisible = false;
  m.isPickable = false;
  m.setEnabled(false);
  return m;
}

/** A flat crescent in the xz plane, radius 1 (inner 0.55), centered on +z, spanning `arc` radians. */
function makeCrescent(scene: Scene, arc: number): Mesh {
  const n = Math.max(6, Math.round(arc * 8));
  const inner: Vector3[] = [];
  const outer: Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const a = -arc / 2 + (arc * i) / n;
    // Thick in the middle, thin at the tips: a blade swoosh.
    const w = 0.55 + 0.3 * (1 - Math.sin((i / n) * Math.PI));
    inner.push(new Vector3(Math.sin(a) * w, 0, Math.cos(a) * w));
    outer.push(new Vector3(Math.sin(a), 0, Math.cos(a)));
  }
  const m = CreateRibbon(`fx-crescent-${arc}`, { pathArray: [inner, outer], sideOrientation: 2 }, scene);
  const mat = new StandardMaterial(`fx-crescent-${arc}`, scene);
  mat.emissiveColor = Color3.FromHexString('#ffffff');
  mat.diffuseColor = Color3.Black();
  mat.specularColor = Color3.Black();
  mat.disableLighting = true;
  mat.backFaceCulling = false;
  m.material = mat;
  return m;
}
