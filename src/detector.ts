import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sherpa from 'sherpa-onnx-node';

export const SAMPLE_RATE = 16_000;
const TARGET = 'LUCKER';

const root = fileURLToPath(new URL('..', import.meta.url));
const model = `${root}models/sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20`;
const part = (name: string) => `${model}/${name}-epoch-13-avg-2-chunk-16-left-64.onnx`;

/** Loads the model once; every speaker gets a separate, cheap Listener. */
export class Detector {
  readonly spotter: InstanceType<typeof sherpa.KeywordSpotter>;

  constructor(keywordsFile = `${root}keywords.txt`) {
    if (!existsSync(`${model}/tokens.txt`)) {
      throw new Error('Speech model missing. Run: npm run setup');
    }
    this.spotter = new sherpa.KeywordSpotter({
      featConfig: { sampleRate: SAMPLE_RATE, featureDim: 80 },
      modelConfig: {
        transducer: { encoder: part('encoder'), decoder: part('decoder'), joiner: part('joiner') },
        tokens: `${model}/tokens.txt`,
        numThreads: 1,
        provider: 'cpu',
      },
      keywordsFile,
      maxActivePaths: 12, // the default of 4 misses more real ones
    });
  }

  listen(): Listener {
    return new Listener(this.spotter);
  }
}

/** Detects the word in one person's audio. */
export class Listener {
  private readonly stream;

  constructor(private readonly spotter: Detector['spotter']) {
    this.stream = spotter.createStream();
    this.push(new Float32Array(SAMPLE_RATE * 0.3)); // the model needs a little lead-in
  }

  /** Feed 16 kHz mono audio. Returns true if the word was just heard. */
  push(samples: Float32Array): boolean {
    this.stream.acceptWaveform({ sampleRate: SAMPLE_RATE, samples });
    let heard = false;
    while (this.spotter.isReady(this.stream)) {
      this.spotter.decode(this.stream);
      const { keyword } = this.spotter.getResult(this.stream);
      if (keyword) {
        // Other names in keywords.txt are decoys: sound-alikes that should not count.
        if (keyword === TARGET) heard = true;
        this.spotter.reset(this.stream);
      }
    }
    return heard;
  }

  /** Call when the person stops talking, to flush the last word. */
  finish(): boolean {
    return this.push(new Float32Array(SAMPLE_RATE * 0.8));
  }
}
