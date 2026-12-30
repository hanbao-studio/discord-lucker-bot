declare module 'sherpa-onnx-node' {
  interface Stream { acceptWaveform(a: { sampleRate: number; samples: Float32Array }): void }
  class KeywordSpotter {
    constructor(config: object);
    createStream(): Stream;
    isReady(s: Stream): boolean;
    decode(s: Stream): void;
    reset(s: Stream): void;
    getResult(s: Stream): { keyword: string };
  }
  const sherpa: { KeywordSpotter: typeof KeywordSpotter };
  export default sherpa;
}
