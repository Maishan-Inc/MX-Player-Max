import type { DecoderWorkerRequest, DecoderWorkerResponse } from '@mx-player-max/decoder-worker'
import {
  Dav1dAv1WorkerBackend,
  Dav1dAv1WorkerController,
  type Dav1dAv1WorkerConfig,
} from '@mx-player-max/decoder-wasm-dav1d'

const scope = globalThis as unknown as DedicatedWorkerGlobalScope
const controller = new Dav1dAv1WorkerController({
  postMessage(message: DecoderWorkerResponse, transfer: Transferable[] = []): void {
    scope.postMessage(message, transfer)
  },
}, {
  // Only this local acceptance Worker can bypass the restricted review gate. The regular Worker
  // entry and Core keep their default approval requirement.
  createBackend: (callbacks) => new Dav1dAv1WorkerBackend(callbacks, { requireApprovedReview: false }),
})

scope.onmessage = (event: MessageEvent<DecoderWorkerRequest<Dav1dAv1WorkerConfig>>): void => {
  void controller.handle(event.data)
}

export {}
