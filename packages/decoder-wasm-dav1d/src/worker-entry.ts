import type { DecoderWorkerRequest, DecoderWorkerResponse } from '@mx-player-max/decoder-worker'
import { Dav1dAv1WorkerController, type Dav1dAv1WorkerConfig } from './worker-controller'

const scope = globalThis as unknown as DedicatedWorkerGlobalScope
const controller = new Dav1dAv1WorkerController({
  postMessage(message: DecoderWorkerResponse, transfer: Transferable[] = []): void {
    scope.postMessage(message, transfer)
  },
})

scope.onmessage = (event: MessageEvent<DecoderWorkerRequest<Dav1dAv1WorkerConfig>>): void => {
  void controller.handle(event.data)
}

export {}
