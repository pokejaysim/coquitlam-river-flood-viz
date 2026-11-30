import { create } from 'zustand'

export const Q_MIN = 50
export const Q_MAX = 600

export type LayerKey = 'dikes' | 'buildings' | 'labels'

interface State {
  /** flow the user asked for (slider) */
  targetQ: number
  /** flow currently rendered (eases toward targetQ so the water visibly rises) */
  displayQ: number
  exaggeration: 1 | 2 | 4
  remView: boolean
  layers: Record<LayerKey, boolean>
  setTargetQ: (q: number) => void
  setDisplayQ: (q: number) => void
  setExaggeration: (e: 1 | 2 | 4) => void
  setRemView: (v: boolean) => void
  toggleLayer: (k: LayerKey) => void
}

// deep links: ?q=228&ex=4 opens at that flow / exaggeration
const params = new URLSearchParams(typeof location !== 'undefined' ? location.search : '')
const qParam = Number(params.get('q'))
const exParam = Number(params.get('ex'))

export const useStore = create<State>((set) => ({
  targetQ: qParam >= Q_MIN && qParam <= Q_MAX ? qParam : 140,
  displayQ: 50,
  exaggeration: exParam === 1 || exParam === 4 ? exParam : 2,
  remView: false,
  layers: { dikes: true, buildings: true, labels: true },
  setTargetQ: (q) => set({ targetQ: Math.min(Q_MAX, Math.max(Q_MIN, q)) }),
  setDisplayQ: (q) => set({ displayQ: q }),
  setExaggeration: (exaggeration) => set({ exaggeration }),
  setRemView: (remView) => set({ remView }),
  toggleLayer: (k) => set((s) => ({ layers: { ...s.layers, [k]: !s.layers[k] } })),
}))
