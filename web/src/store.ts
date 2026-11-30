import { create } from 'zustand'

export const Q_MIN = 50
export const Q_MAX = 600

interface State {
  /** flow the user asked for (slider) */
  targetQ: number
  /** flow currently rendered (eases toward targetQ so the water visibly rises) */
  displayQ: number
  exaggeration: 1 | 2 | 4
  remView: boolean
  setTargetQ: (q: number) => void
  setDisplayQ: (q: number) => void
  setExaggeration: (e: 1 | 2 | 4) => void
  setRemView: (v: boolean) => void
}

export const useStore = create<State>((set) => ({
  targetQ: 140,
  displayQ: 50,
  exaggeration: 2,
  remView: false,
  setTargetQ: (q) => set({ targetQ: Math.min(Q_MAX, Math.max(Q_MIN, q)) }),
  setDisplayQ: (q) => set({ displayQ: q }),
  setExaggeration: (exaggeration) => set({ exaggeration }),
  setRemView: (remView) => set({ remView }),
}))
