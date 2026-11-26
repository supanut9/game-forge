/**
 * audio-check: WAV parsing, loudness (ITU-R BS.1770-4), peaks, silence, loop seams and spectrograms.
 * Non-WAV input is converted through ffmpeg when it is on PATH.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createImg, type Img, type RGBA } from "../review/image.ts";
import type { Check } from "../review/types.ts";

export interface Wav {
  sampleRate: number;
  channels: number;
  bitDepth: number;
  format: "pcm" | "float";
  /** one Float32Array per channel, samples in -1..1 */
  samples: Float32Array[];
}

// ---------- WAV parsing ----------

function tag(v: DataView, o: number): string {
  return String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
}

export function isWav(buf: Uint8Array): boolean {
  if (buf.length < 12) return false;
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return tag(v, 0) === "RIFF" && tag(v, 8) === "WAVE";
}

export function parseWav(buf: Uint8Array): Wav {
  if (!isWav(buf)) throw new Error("not a RIFF/WAVE file");
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let off = 12;
  let fmt: { code: number; channels: number; sampleRate: number; blockAlign: number; bits: number } | null = null;
  let dataOff = -1, dataSize = 0;
  while (off + 8 <= buf.length) {
    const id = tag(v, off);
    const size = v.getUint32(off + 4, true);
    const body = off + 8;
    if (id === "fmt ") {
      let code = v.getUint16(body, true);
      const channels = v.getUint16(body + 2, true);
      const sampleRate = v.getUint32(body + 4, true);
      const blockAlign = v.getUint16(body + 12, true);
      const bits = v.getUint16(body + 14, true);
      if (code === 0xfffe && size >= 40) code = v.getUint16(body + 24, true);
      fmt = { code, channels, sampleRate, blockAlign, bits };
    } else if (id === "data") {
      dataOff = body;
      dataSize = Math.min(size, buf.length - body);
      if (fmt) break;
    }
    off = body + size + (size & 1);
  }
  if (!fmt) throw new Error("WAV has no fmt chunk");
  if (dataOff < 0) throw new Error("WAV has no data chunk");
  const { code, channels, sampleRate, bits } = fmt;
  if (channels < 1) throw new Error("WAV has 0 channels");
  if (code !== 1 && code !== 3) throw new Error(`unsupported WAV format code ${code} (only PCM and IEEE float)`);
  const bytes = bits / 8;
  const blockAlign = fmt.blockAlign || bytes * channels;
  const container = blockAlign / channels;
  const frames = Math.floor(dataSize / blockAlign);
  const samples = Array.from({ length: channels }, () => new Float32Array(frames));
  let read: (o: number) => number;
  if (code === 3) {
    if (bits === 32) read = (o) => v.getFloat32(o, true);
    else if (bits === 64) read = (o) => v.getFloat64(o, true);
    else throw new Error(`unsupported float bit depth ${bits}`);
  } else if (bits === 8) read = (o) => (v.getUint8(o) - 128) / 128;
  else if (bits === 16) read = (o) => v.getInt16(o, true) / 32768;
  else if (bits === 24)
    read = (o) => {
      let x = v.getUint8(o) | (v.getUint8(o + 1) << 8) | (v.getUint8(o + 2) << 16);
      if (x & 0x800000) x -= 0x1000000;
      return x / 8388608;
    };
  else if (bits === 32) read = (o) => v.getInt32(o, true) / 2147483648;
  else throw new Error(`unsupported PCM bit depth ${bits}`);
  for (let f = 0; f < frames; f++) {
    const base = dataOff + f * blockAlign;
    for (let c = 0; c < channels; c++) samples[c]![f] = read(base + c * container);
  }
  return { sampleRate, channels, bitDepth: bits, format: code === 3 ? "float" : "pcm", samples };
}

export function loadAudio(path: string): { wav: Wav; convertedFrom?: string } {
  const buf = new Uint8Array(readFileSync(path));
  if (isWav(buf)) return { wav: parseWav(buf) };
  if (!Bun.which("ffmpeg")) {
    throw new Error(`${path} is not a WAV file and ffmpeg is not on PATH; convert it to WAV first`);
  }
  const tmp = join(tmpdir(), `forge-audio-${process.pid}-${Date.now()}-${basename(path)}.wav`);
  try {
    // Bun 1.2.2 sets result.error on any non-zero exit: decide success from status only.
    const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-i", path, "-f", "wav", "-acodec", "pcm_f32le", tmp], { encoding: "utf8" });
    if (r.status === null) throw new Error(`could not start ffmpeg to convert ${path}`);
    if (r.status !== 0) throw new Error(`ffmpeg could not convert ${path}: ${String(r.stderr ?? "").trim() || `exit ${r.status}`}`);
    return { wav: parseWav(new Uint8Array(readFileSync(tmp))), convertedFrom: path };
  } finally {
    rmSync(tmp, { force: true });
  }
}

// ---------- metrics ----------

export interface LoopSeam {
  jump: number;
  typicalStep: number;
  click: boolean;
}

export interface AudioMetrics {
  durationS: number;
  sampleRate: number;
  channels: number;
  bitDepth: number;
  peakDbfs: number;
  truePeakDbfs: number;
  rmsDbfs: number;
  lufs: number;
  leadingSilenceMs: number;
  trailingSilenceMs: number;
  loopSeam?: LoopSeam;
  notes: string[];
}

const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);

interface Biquad {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/** K-weighting pre-filter (shelf) + RLB high-pass, sample-rate generic (libebur128 formulas). */
export function kWeighting(fs: number): [Biquad, Biquad] {
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / fs);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0 = 1 + K / Q + K * K;
  const shelf: Biquad = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0,
  };
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / fs);
  const d = 1 + K / Q + K * K;
  const hp: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / d, a2: (1 - K / Q + K * K) / d };
  return [shelf, hp];
}

function filter(x: ArrayLike<number>, f: Biquad): Float64Array {
  const y = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let n = 0; n < x.length; n++) {
    const xn = x[n]!;
    const yn = f.b0 * xn + f.b1 * x1 + f.b2 * x2 - f.a1 * y1 - f.a2 * y2;
    x2 = x1;
    x1 = xn;
    y2 = y1;
    y1 = yn;
    y[n] = yn;
  }
  return y;
}

const CH_WEIGHT = [1, 1, 1, 1.41, 1.41];

/** Integrated loudness, LUFS. Returns { lufs, note? }. */
export function integratedLoudness(wav: Wav): { lufs: number; note?: string } {
  const fs = wav.sampleRate;
  const [shelf, hp] = kWeighting(fs);
  const n = wav.samples[0]?.length ?? 0;
  if (!n) return { lufs: -Infinity, note: "no samples" };
  const z = wav.samples.map((ch) => {
    const y = filter(filter(ch, shelf), hp);
    for (let i = 0; i < y.length; i++) y[i] = y[i]! * y[i]!;
    return y;
  });
  const weight = (c: number) => CH_WEIGHT[c] ?? 1;
  const loud = (powers: number[]) => {
    let s = 0;
    powers.forEach((p, c) => (s += weight(c) * p));
    return -0.691 + 10 * Math.log10(s);
  };
  const step = Math.round(0.1 * fs);
  const block = 4 * step;
  if (n < block) {
    const powers = z.map((y) => y.reduce((a, b) => a + b, 0) / n);
    return { lufs: loud(powers), note: "shorter than 400 ms: loudness measured over the whole file, ungated" };
  }
  const subs = Math.floor(n / step);
  const sub = z.map((y) => {
    const e = new Float64Array(subs);
    for (let k = 0; k < subs; k++) {
      let s = 0;
      for (let i = k * step; i < (k + 1) * step; i++) s += y[i]!;
      e[k] = s;
    }
    return e;
  });
  const blocks: { l: number; p: number[] }[] = [];
  for (let j = 0; j + 4 <= subs; j++) {
    const p = sub.map((e) => (e[j]! + e[j + 1]! + e[j + 2]! + e[j + 3]!) / block);
    blocks.push({ l: loud(p), p });
  }
  const gate = (bs: typeof blocks) => {
    if (!bs.length) return -Infinity;
    const mean = wav.samples.map((_, c) => bs.reduce((a, b) => a + b.p[c]!, 0) / bs.length);
    return loud(mean);
  };
  const abs = blocks.filter((b) => b.l > -70);
  if (!abs.length) return { lufs: -Infinity, note: "every block is below the -70 LUFS absolute gate" };
  const rel = gate(abs) - 10;
  return { lufs: gate(abs.filter((b) => b.l > rel)) };
}

/** Peak of a 4x oversampled reconstruction (windowed-sinc polyphase, 16 taps per phase). */
export function truePeak(wav: Wav): number {
  const L = 4, taps = 16, N = L * taps + 1, C = (N - 1) / 2;
  const h = new Float64Array(N);
  for (let j = 0; j < N; j++) {
    const t = (j - C) / L;
    const sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / (N - 1));
    h[j] = sinc * w;
  }
  let peak = 0;
  for (const x of wav.samples) {
    const n = x.length;
    for (let t = 0; t < n + taps; t++) {
      for (let p = 0; p < L; p++) {
        let s = 0;
        for (let k = 0, j = p; j < N; k++, j += L) {
          const i = t - k;
          if (i >= 0 && i < n) s += x[i]! * h[j]!;
        }
        const a = Math.abs(s);
        if (a > peak) peak = a;
      }
    }
  }
  return peak;
}

export function analyzeAudio(wav: Wav, opts: { loop?: boolean } = {}): AudioMetrics {
  const notes: string[] = [];
  const n = wav.samples[0]?.length ?? 0;
  const fs = wav.sampleRate;
  let peak = 0, sq = 0;
  for (const ch of wav.samples) {
    for (let i = 0; i < n; i++) {
      const a = Math.abs(ch[i]!);
      if (a > peak) peak = a;
      sq += ch[i]! * ch[i]!;
    }
  }
  const rms = n ? Math.sqrt(sq / (n * wav.channels)) : 0;
  const tp = Math.max(peak, truePeak(wav));
  const loud = integratedLoudness(wav);
  if (loud.note) notes.push(loud.note);

  const thr = Math.pow(10, -60 / 20);
  const loud1 = (i: number) => wav.samples.some((ch) => Math.abs(ch[i]!) > thr);
  let first = 0;
  while (first < n && !loud1(first)) first++;
  let last = n - 1;
  while (last >= 0 && !loud1(last)) last--;
  let leading: number, trailing: number;
  if (first >= n) {
    leading = trailing = (n / fs) * 1000;
    notes.push("file is silent (nothing above -60 dBFS)");
  } else {
    leading = (first / fs) * 1000;
    trailing = ((n - 1 - last) / fs) * 1000;
  }

  let loopSeam: LoopSeam | undefined;
  if (opts.loop && n > 1) {
    let jump = 0;
    for (const ch of wav.samples) jump = Math.max(jump, Math.abs(ch[0]! - ch[n - 1]!));
    const stride = Math.max(1, Math.floor(n / 100000));
    const steps: number[] = [];
    for (const ch of wav.samples) for (let i = 0; i + 1 < n; i += stride) steps.push(Math.abs(ch[i + 1]! - ch[i]!));
    steps.sort((a, b) => a - b);
    const p95 = steps[Math.min(steps.length - 1, Math.floor(steps.length * 0.95))] ?? 0;
    loopSeam = { jump, typicalStep: p95, click: jump > 2 * p95 && jump > 0.01 };
  }
  return {
    durationS: n / fs,
    sampleRate: fs,
    channels: wav.channels,
    bitDepth: wav.bitDepth,
    peakDbfs: db(peak),
    truePeakDbfs: db(tp),
    rmsDbfs: db(rms),
    lufs: loud.lufs,
    leadingSilenceMs: leading,
    trailingSilenceMs: trailing,
    loopSeam,
    notes,
  };
}

// ---------- checks ----------

export interface AudioCheckOptions {
  targetLufs?: number;
  tolLu?: number;
  maxPeakDbfs?: number;
  loop?: boolean;
  maxLeadMs?: number;
  maxTailMs?: number;
  sampleRate?: number;
}

export function fmtDb(x: number, d = 1): string {
  return Number.isFinite(x) ? x.toFixed(d) : "-inf";
}

export function audioChecks(m: AudioMetrics, o: AudioCheckOptions = {}): Check[] {
  const target = o.targetLufs ?? -16, tol = o.tolLu ?? 2, maxPeak = o.maxPeakDbfs ?? -1;
  const maxLead = o.maxLeadMs ?? 50, maxTail = o.maxTailMs ?? 500;
  const checks: Check[] = [];
  const lufsOk = Number.isFinite(m.lufs) && Math.abs(m.lufs - target) <= tol;
  checks.push({
    name: "Loudness",
    detail: `${fmtDb(m.lufs)} LUFS integrated · target ${target} ±${tol} LU`,
    status: lufsOk ? "pass" : "fail",
  });
  checks.push({
    name: "Peak",
    detail: `true peak ${fmtDb(m.truePeakDbfs)} dBTP (4x oversampled) · sample peak ${fmtDb(m.peakDbfs)} dBFS · max ${maxPeak}`,
    status: m.truePeakDbfs <= maxPeak ? "pass" : "fail",
  });
  checks.push({
    name: "Silence trimmed",
    detail: `leading ${Math.round(m.leadingSilenceMs)} ms (max ${maxLead}) · trailing ${Math.round(m.trailingSilenceMs)} ms (max ${maxTail})`,
    status: m.leadingSilenceMs <= maxLead && m.trailingSilenceMs <= maxTail ? "pass" : "fail",
  });
  const rateOk = o.sampleRate === undefined || o.sampleRate === m.sampleRate;
  checks.push({
    name: "Sample rate",
    detail: `${m.sampleRate} Hz · ${m.bitDepth}-bit · ${m.channels} ch` + (o.sampleRate !== undefined ? ` · expected ${o.sampleRate} Hz` : ""),
    status: rateOk ? "pass" : "fail",
  });
  if (o.loop) {
    const s = m.loopSeam;
    checks.push({
      name: "Loop seam",
      detail: s
        ? `last→first jump ${s.jump.toFixed(4)} vs typical step ${s.typicalStep.toFixed(4)}${s.click ? " · audible click likely" : ""}`
        : "too short to loop",
      status: s && !s.click ? "pass" : "fail",
    });
  }
  checks.push({ name: "Length", detail: `${m.durationS.toFixed(3)} s`, status: "pass" });
  return checks;
}

// ---------- spectrogram ----------

function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci, ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

const VIRIDIS: [number, number, number][] = [
  [0x44, 0x01, 0x54],
  [0x41, 0x44, 0x87],
  [0x2a, 0x78, 0x8e],
  [0x22, 0xa8, 0x84],
  [0x7a, 0xd1, 0x51],
  [0xfd, 0xe7, 0x25],
];

export function viridis(t: number): RGBA {
  const x = Math.min(1, Math.max(0, t)) * (VIRIDIS.length - 1);
  const i = Math.min(VIRIDIS.length - 2, Math.floor(x)), f = x - i;
  const a = VIRIDIS[i]!, b = VIRIDIS[i + 1]!;
  return [Math.round(a[0] + (b[0] - a[0]) * f), Math.round(a[1] + (b[1] - a[1]) * f), Math.round(a[2] + (b[2] - a[2]) * f), 255];
}

export function spectrogramPng(wav: Wav): Img {
  const N = 1024, ROWS = 256, MAXW = 1200;
  const n = wav.samples[0]?.length ?? 0;
  const mono = new Float32Array(n);
  for (const ch of wav.samples) for (let i = 0; i < n; i++) mono[i] = mono[i]! + ch[i]! / wav.channels;
  const hop = Math.max(256, Math.ceil(Math.max(0, n - N) / (MAXW - 1)));
  const cols = n <= N ? 1 : Math.floor((n - N) / hop) + 1;
  const img = createImg(cols, ROWS, [0, 0, 0, 255]);
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
  const ref = N / 4; // full-scale sine through a Hann window
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let c = 0; c < cols; c++) {
    const start = c * hop;
    for (let i = 0; i < N; i++) {
      const s = start + i;
      re[i] = s < n ? mono[s]! * win[i]! : 0;
      im[i] = 0;
    }
    fft(re, im);
    for (let r = 0; r < ROWS; r++) {
      let mag = 0;
      for (let k = r * 2; k < r * 2 + 2; k++) mag = Math.max(mag, Math.hypot(re[k]!, im[k]!));
      const d = Math.min(0, Math.max(-100, db(mag / ref)));
      const col = viridis((d + 100) / 100);
      const y = ROWS - 1 - r;
      const o = (y * cols + c) * 4;
      img.data[o] = col[0];
      img.data[o + 1] = col[1];
      img.data[o + 2] = col[2];
      img.data[o + 3] = 255;
    }
  }
  return img;
}
