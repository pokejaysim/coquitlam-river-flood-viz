// Flow steps are fixed by the pipeline (50..600 every 25 m³/s); see manifest.depth.steps.
export const STEP0 = 50
export const STEP_DQ = 25
export const N_STEPS = 23

/** Fractional texture layer for a flow, so the shader can blend the two nearest precomputed steps. */
export function layerFor(q: number): number {
  return Math.min(Math.max((q - STEP0) / STEP_DQ, 0), N_STEPS - 1)
}
