import { nodeGraphInputs, type GpuConvNode, type GpuNodeGraph, type GpuTransposedConvNode } from './graph'
import type { PackedTexture } from './packed'

export const RIFE_ENCODER_IDS = [
  ['encode0.cnn0', 'encode0.cnn1', 'encode0.cnn2', 'encode.f0'],
  ['encode1.cnn0', 'encode1.cnn1', 'encode1.cnn2', 'encode.f1'],
] as const
export type RifeEncoderSource = 0 | 1

export function rifeEncoderSource(id: string): RifeEncoderSource | null {
  return RIFE_ENCODER_IDS[0].some(value => value === id) ? 0 : RIFE_ENCODER_IDS[1].some(value => value === id) ? 1 : null
}

function sameEncoder(first: GpuConvNode | GpuTransposedConvNode, second: GpuConvNode | GpuTransposedConvNode): boolean {
  if (first.kind !== second.kind || first.channels !== second.channels || first.divisor !== second.divisor
    || first.weight !== second.weight || first.bias !== second.bias || first.inputChannels !== second.inputChannels
    || first.kernel !== second.kernel || first.stride !== second.stride || first.activation !== second.activation || first.leakySlope !== second.leakySlope) return false
  return first.kind === 'conv' ? second.kind === 'conv' && first.residual === undefined && second.residual === undefined
    : second.kind === 'transposed-conv' && first.pad === second.pad
}

/** Reject phase-dependent, branched or unequal custom source encoders. */
export function sharedRifeEncoder(graph: GpuNodeGraph): boolean {
  const byId = new Map(graph.nodes.map(node => [node.id, node]))
  for (const source of [0, 1] as const) {
    const input = byId.get(`img${source}`)
    if (input?.kind !== 'input' || input.source !== source || input.channels !== 3 || input.divisor !== 1) return false
  }
  for (const index of [0, 1, 2, 3] as const) {
    const first = byId.get(RIFE_ENCODER_IDS[0][index]), second = byId.get(RIFE_ENCODER_IDS[1][index])
    if (!first || !second || (first.kind !== 'conv' && first.kind !== 'transposed-conv') || (second.kind !== 'conv' && second.kind !== 'transposed-conv')
      || first.kind !== (index === 3 ? 'transposed-conv' : 'conv') || !sameEncoder(first, second)
      || first.input !== (index === 0 ? 'img0' : RIFE_ENCODER_IDS[0][index - 1])
      || second.input !== (index === 0 ? 'img1' : RIFE_ENCODER_IDS[1][index - 1])) return false
    if (index === 3 && (first.channels !== 4 || first.divisor !== 1)) return false
    if (index < 3) for (const source of [0, 1] as const) {
      const consumers = graph.nodes.filter(node => nodeGraphInputs(node).includes(RIFE_ENCODER_IDS[source][index]))
      if (consumers.length !== 1 || consumers[0]?.id !== RIFE_ENCODER_IDS[source][index + 1]) return false
    }
  }
  return true
}

/** Owns features for at most the two immutable CPU frames in the current pair. */
export class SourceFeatureOwners {
  readonly #entries = new Map<VideoFrame, PackedTexture>()
  #epoch = -1
  #scope = ''
  #generation = 0
  get generation(): number { return this.#generation }

  begin(epoch: number, width: number, height: number): number {
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) throw new Error('Invalid or old RIFE feature epoch')
    const scope = `${epoch}/${width}x${height}`
    if (scope !== this.#scope) { this.clear(); this.#scope = scope; this.#epoch = epoch }
    return this.#generation
  }

  get(frame: VideoFrame): PackedTexture | undefined {
    const texture = this.#entries.get(frame)
    if (!texture) return undefined
    this.#entries.delete(frame); this.#entries.set(frame, texture)
    return texture
  }

  keepPair(frames: readonly [VideoFrame, VideoFrame]): void {
    for (const [frame, texture] of this.#entries) if (frame !== frames[0] && frame !== frames[1]) {
      this.#entries.delete(frame); texture.release()
    }
  }

  publish(frame: VideoFrame, texture: PackedTexture, generation: number): void {
    if (generation !== this.#generation) { texture.release(); return }
    if (this.#entries.has(frame)) { texture.release(); this.get(frame); return }
    if (this.#entries.size === 2) {
      const first = this.#entries.entries().next().value
      if (!first) throw new Error('Invalid RIFE source feature ownership')
      this.#entries.delete(first[0]); first[1].release()
    }
    this.#entries.set(frame, texture)
  }

  invalidate(generation: number): void { if (generation === this.#generation) this.clear() }

  reset(epoch: number): void {
    if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch < this.#epoch) throw new Error('Invalid or old RIFE feature reset epoch')
    this.clear(); this.#epoch = epoch; this.#scope = ''
  }

  clear(): void {
    const owners = [...this.#entries.values()]
    this.#entries.clear(); this.#generation++
    for (const texture of owners) texture.release()
  }
}

/** Graph aliases borrow the lease; only the feature owner returns it to the pool. */
export function borrowFeature(texture: PackedTexture): PackedTexture { return { ...texture, release: () => {} } }
