// Ordinary talk should not trigger, and the word should survive Discord's Opus compression.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import OpusScript from 'opusscript';
import { Detector } from '../src/detector.ts';

mkdirSync('samples', { recursive: true });
function pcm(voice: string, text: string, rate: number, channels: number): Buffer {
  const base = `samples/chat-${voice}-${text.length}-${rate}`;
  execFileSync('say', ['-v', voice, '-o', `${base}.aiff`, text]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', `${base}.aiff`, '-ar', `${rate}`, '-ac', `${channels}`, '-f', 's16le', `${base}.raw`]);
  return readFileSync(`${base}.raw`);
}
const floats = (b: Buffer) => Float32Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(i * 2) / 32768);
const detector = new Detector(process.argv[2]);

const chatter = `Okay who is pushing left, I need some help over here. No wait, he is behind the truck, watch your back.
I am so low on health right now, does anyone have a spare kit? Nice shot, that was actually insane. We should have
won that round, honestly. My internet keeps cutting out, give me a second. Did you guys eat dinner yet? I was thinking
about ordering a pizza later. The new update is huge, it took like an hour to download. Let me look at the map. Pick her
up, she is down by the bridge. That was pure luck, you were lucky. Lock the door or they will come in. I have work early
tomorrow so this is my last game. Quicker, quicker, the timer is almost out. Look, her brother plays on our team too.
The ticker says two minutes. Stop laughing, that was not even funny. Alright, good game everyone, one more?`.replace(/\s+/g, ' ');
let seconds = 0, alarms = 0;
for (const voice of ['Samantha', 'Daniel', 'Karen', 'Tessa']) {
  const audio = floats(pcm(voice, chatter, 16_000, 1));
  seconds += audio.length / 16_000;
  const l = detector.listen();
  for (let i = 0; i < audio.length; i += 320) if (l.push(audio.subarray(i, i + 320))) {
    alarms++;
    console.log(`  false alarm: ${voice} at ${(i / 16_000).toFixed(1)}s`);
  }
  if (l.finish()) alarms++;
}
console.log(`${alarms} false alarms in ${(seconds / 60).toFixed(1)} min of ordinary talk`);

for (const voice of ['Samantha', 'Daniel', 'Karen', 'Tessa']) {
  const raw = pcm(voice, 'what a lucker, he won again', 48_000, 2);
  const enc = new OpusScript(48_000, 2, OpusScript.Application.AUDIO);
  const dec = new OpusScript(16_000, 1, OpusScript.Application.AUDIO);
  const l = detector.listen();
  let hit = false;
  for (let i = 0; i + 3840 <= raw.length; i += 3840) {
    hit = l.push(floats(dec.decode(enc.encode(raw.subarray(i, i + 3840), 960)))) || hit;
  }
  console.log(`through Opus, ${voice}: ${l.finish() || hit ? 'heard' : 'MISSED'}`);
  enc.delete(); dec.delete();
}
