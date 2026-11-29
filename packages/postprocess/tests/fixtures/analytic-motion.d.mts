export interface AnalyticMotionTruth {
  readonly name: string
  readonly width: number
  readonly height: number
  readonly a: Uint8Array
  readonly b: Uint8Array
  readonly middle: Uint8Array
  readonly motionMask: Uint8Array
  readonly edgeMask: Uint8Array
  readonly cut: boolean
  readonly switchTime: number | null
  readonly reference: string
}
export const truthCases: readonly string[]
export function motionTruth(name: string, width?: number, height?: number): AnalyticMotionTruth
