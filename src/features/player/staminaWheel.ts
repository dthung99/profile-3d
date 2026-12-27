import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { GameContext } from '../../engine/index.ts';

const R = 15;
const CIRCLE = 2 * Math.PI * R;

/**
 * The wings' energy as a little round meter floating beside the character (Zelda-style):
 * shows while flying, fades out when full, so the HUD never shifts.
 */
export class StaminaWheel {
  private readonly ctx: GameContext;
  private readonly target: TransformNode;
  private readonly el: HTMLDivElement;
  private readonly arc: SVGCircleElement;
  private readonly at = new Vector3();
  private readonly out = new Vector3();
  private value: number | null = null;

  constructor(ctx: GameContext, target: TransformNode) {
    this.ctx = ctx;
    this.target = target;
    this.el = document.createElement('div');
    this.el.className = 'stamina-wheel';
    this.el.innerHTML = `<svg viewBox="0 0 40 40" aria-hidden="true">
      <circle class="sw-back" cx="20" cy="20" r="${R}"/>
      <circle class="sw-arc" cx="20" cy="20" r="${R}" stroke-dasharray="${CIRCLE}" transform="rotate(-90 20 20)"/>
    </svg>`;
    this.arc = this.el.querySelector('.sw-arc')!;
    document.body.appendChild(this.el);
  }

  /** 0..1 while flying, null when full or no wings. */
  set(v: number | null): void {
    this.value = v;
    this.el.classList.toggle('on', v !== null);
    if (v === null) return;
    this.arc.style.strokeDashoffset = String(CIRCLE * (1 - v));
    this.el.classList.toggle('low', v < 0.25);
  }

  /** Every frame: stay beside the character's head (right side of the screen). */
  update(): void {
    if (this.value === null && !this.el.classList.contains('on')) return;
    const { engine, scene, camera } = this.ctx;
    const w = engine.getRenderWidth();
    const h = engine.getRenderHeight();
    const p = this.target.getAbsolutePosition();
    this.at.set(p.x, p.y + 1.3, p.z);
    Vector3.ProjectToRef(
      this.at,
      Matrix.IdentityReadOnly,
      scene.getTransformMatrix(),
      camera.camera.viewport.toGlobal(w, h),
      this.out,
    );
    const sx = window.innerWidth / w;
    const sy = window.innerHeight / h;
    this.el.style.transform = `translate(${this.out.x * sx + 46}px, ${this.out.y * sy}px)`;
  }
}
