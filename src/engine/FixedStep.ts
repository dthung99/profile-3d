/**
 * Runs `step` at a fixed rate regardless of frame rate.
 * Returns alpha (0..1): how far we are between the last two steps, for smooth rendering.
 */
export class FixedStep {
  private acc = 0;
  private readonly dt: number;

  constructor(dt: number) {
    this.dt = dt;
  }

  update(frameDt: number, step: () => void): number {
    this.acc += Math.min(frameDt, 0.25); // after a tab sleeps, don't run thousands of steps
    while (this.acc >= this.dt) {
      step();
      this.acc -= this.dt;
    }
    return this.acc / this.dt;
  }
}
