import type { View } from './camera'
import { VIEWS } from './camera'

export interface Preset {
  q: number
  chip: string
  title: string
  detail: string
  view: View
}

export const PRESETS: Preset[] = [
  {
    q: 140,
    chip: 'Flood alert',
    title: 'BC Hydro downstream flood alert',
    detail: 'BC Hydro’s threshold for downstream flood alerts. Low riverside ground starts to get wet.',
    view: VIEWS.lower,
  },
  {
    q: 152,
    chip: 'Dec 2025',
    title: 'Dec 16, 2025 flood warning',
    detail: '152 m³/s at the gauge while the dam released only ~52 m³/s. Most of the water came from creeks below the dam.',
    view: VIEWS.gauge,
  },
  {
    q: 200,
    chip: 'Nov 2021',
    title: 'Nov 2021 atmospheric river (≈200 m³/s)',
    detail: 'The atmospheric river that cut off highways across southern BC.',
    view: VIEWS.lower,
  },
  {
    q: 228,
    chip: 'Record 2024',
    title: 'Oct 19, 2024: record peak at 08MH002',
    detail: 'Highest flow on record at the Port Coquitlam gauge (WSC lists 227 m³/s, estimated).',
    view: VIEWS.colony,
  },
  {
    q: 400,
    chip: 'Dike capacity',
    title: 'Estimated present-day dike capacity (≈400 m³/s)',
    detail: 'Port Coquitlam’s 2022 estimate: sediment build-up has cut capacity from the 573 m³/s design flow to under ~400 m³/s.',
    view: VIEWS.colony,
  },
  {
    q: 573,
    chip: 'Design flow',
    title: 'Original dike design flow (573 m³/s)',
    detail: 'The flow the lower Coquitlam River dikes were designed for, plus 0.6 m freeboard.',
    view: VIEWS.wide,
  },
]
