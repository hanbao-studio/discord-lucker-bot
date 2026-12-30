// Speaks test phrases with macOS voices and checks what the detector hears.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { Detector } from '../src/detector.ts';

// Usage: npm run test:detect -- [keywords file] [comma-separated voices]
const voices = (process.argv[3] ?? 'Samantha,Daniel,Karen,Moira,Rishi,Fred').split(',');
const yes = ['lucker', 'you are such a lucker', 'what a lucker, he won again', 'lucker lucker', 'bro that lucker got the last kill',
  'lucka', 'you are such a lucka', 'what a lucka, he won again', 'bro that lucka got the last kill'];
const no = ['looker', 'she is a real looker', 'put it in the locker', 'you sucker', 'good luck with that', 'he got lucky again',
  'look her up online', 'the trucker drove home', 'I like her a lot', 'we should play another round tonight',
  'good luck at work', 'look at that', 'I have no luck at all', 'it was a lucky shot'];

mkdirSync('samples', { recursive: true });
function speak(voice: string, text: string): Float32Array {
  const base = `samples/${voice}-${text.replace(/\W+/g, '_')}`;
  if (!existsSync(`${base}.raw`)) {
    execFileSync('say', ['-v', voice, '-o', `${base}.aiff`, text]);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', `${base}.aiff`, '-ar', '16000', '-ac', '1', '-f', 's16le', `${base}.raw`]);
  }
  const b = readFileSync(`${base}.raw`);
  return Float32Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(i * 2) / 32768);
}

const detector = new Detector(process.argv[2]);
function hears(audio: Float32Array): boolean {
  const l = detector.listen();
  let hit = false;
  for (let i = 0; i < audio.length; i += 320) hit = l.push(audio.subarray(i, i + 320)) || hit; // 20 ms, like Discord
  return l.finish() || hit;
}

for (const [label, phrases, want] of [['should trigger', yes, true], ['should NOT trigger', no, false]] as const) {
  let right = 0;
  console.log(`\n${label}`);
  for (const p of phrases) {
    const wrong = voices.filter((v) => hears(speak(v, p)) !== want);
    right += voices.length - wrong.length;
    console.log(`  ${wrong.length ? '✗' : '✓'} ${p}${wrong.length ? `  (wrong: ${wrong.join(', ')})` : ''}`);
  }
  console.log(`  ${right}/${phrases.length * voices.length} correct`);
}
