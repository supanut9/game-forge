import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyzeAudio, audioChecks, loadAudio, parseWav } from "../src/checks/audio-check.ts";
import { run } from "../src/cli/commands/audio-check.ts";
import { readPng } from "../src/review/image.ts";

type Enc = 16 | 24 | "f32";

function encodeWav(channels: Float32Array[], sampleRate: number, enc: Enc): Uint8Array {
  const n = channels[0]!.length, ch = channels.length;
  const bytes = enc === 16 ? 2 : enc === 24 ? 3 : 4;
  const dataSize = n * ch * bytes;
  const buf = new Uint8Array(44 + dataSize);
  const v = new DataView(buf.buffer);
  const s = (o: number, t: string) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, "RIFF");
  v.setUint32(4, 36 + dataSize, true);
  s(8, "WAVE");
  s(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, enc === "f32" ? 3 : 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * ch * bytes, true);
  v.setUint16(32, ch * bytes, true);
  v.setUint16(34, bytes * 8, true);
  s(36, "data");
  v.setUint32(40, dataSize, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const x = Math.max(-1, Math.min(1, channels[c]![i]!));
      if (enc === "f32") v.setFloat32(o, x, true);
      else if (enc === 16) v.setInt16(o, Math.max(-32768, Math.min(32767, Math.round(x * 32767))), true);
      else {
        let q = Math.max(-8388608, Math.min(8388607, Math.round(x * 8388607)));
        if (q < 0) q += 0x1000000;
        v.setUint8(o, q & 0xff);
        v.setUint8(o + 1, (q >> 8) & 0xff);
        v.setUint8(o + 2, (q >> 16) & 0xff);
      }
      o += bytes;
    }
  }
  return buf;
}

function sine(sr: number, seconds: number, amp: number, freq = 1000, lead = 0): Float32Array {
  const n = Math.round(sr * seconds), l = Math.round(sr * lead);
  const x = new Float32Array(l + n);
  for (let i = 0; i < n; i++) x[l + i] = amp * Math.sin((2 * Math.PI * freq * i) / sr);
  return x;
}

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "forge-audio-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("audio-check", () => {
  test("full-scale 1 kHz mono sine at 48 kHz reads about -3.01 LUFS", () => {
    const wav = parseWav(encodeWav([sine(48000, 2, 1)], 48000, "f32"));
    expect(wav.format).toBe("float");
    const m = analyzeAudio(wav);
    expect(Math.abs(m.lufs - -3.01)).toBeLessThan(0.1);
    expect(Math.abs(m.peakDbfs)).toBeLessThan(0.01);
    expect(Math.abs(m.rmsDbfs - -3.01)).toBeLessThan(0.02);
    expect(m.truePeakDbfs).toBeGreaterThan(-0.1);
    const peak = audioChecks(m).find((c) => c.name === "Peak")!;
    expect(peak.status).toBe("fail");
  });

  test("half-scale 16-bit sine at 44.1 kHz reads about -9.03 LUFS and passes peak", () => {
    const wav = parseWav(encodeWav([sine(44100, 2, 0.5)], 44100, 16));
    expect(wav.bitDepth).toBe(16);
    const m = analyzeAudio(wav);
    expect(Math.abs(m.lufs - -9.03)).toBeLessThan(0.15);
    expect(audioChecks(m).find((c) => c.name === "Peak")!.status).toBe("pass");
    expect(audioChecks(m, { targetLufs: -9, tolLu: 1 }).find((c) => c.name === "Loudness")!.status).toBe("pass");
    expect(audioChecks(m, { sampleRate: 48000 }).find((c) => c.name === "Sample rate")!.status).toBe("fail");
  });

  test("stereo identical channels read about 0 LUFS", () => {
    const x = sine(48000, 2, 1);
    const m = analyzeAudio(parseWav(encodeWav([x, x], 48000, "f32")));
    expect(Math.abs(m.lufs - 0)).toBeLessThan(0.1);
  });

  test("24-bit roundtrip", () => {
    const x = sine(48000, 0.1, 0.25, 440);
    const wav = parseWav(encodeWav([x], 48000, 24));
    expect(wav.bitDepth).toBe(24);
    expect(wav.samples[0]!.length).toBe(x.length);
    let maxErr = 0;
    for (let i = 0; i < x.length; i++) maxErr = Math.max(maxErr, Math.abs(wav.samples[0]![i]! - x[i]!));
    expect(maxErr).toBeLessThan(1e-6);
    expect(analyzeAudio(wav).notes.some((n) => n.includes("400 ms"))).toBe(true);
  });

  test("loop seam: integer cycles are clean, a phase jump clicks", () => {
    const clean = analyzeAudio(parseWav(encodeWav([sine(48000, 1, 0.5)], 48000, "f32")), { loop: true });
    expect(clean.loopSeam!.click).toBe(false);
    // 1 s of 1000.25 Hz: ends a quarter cycle off, at a peak, so last→first jumps ~0.5
    const jump = analyzeAudio(parseWav(encodeWav([sine(48000, 1, 0.5, 1000.25)], 48000, "f32")), { loop: true });
    expect(jump.loopSeam!.click).toBe(true);
    expect(audioChecks(jump, { loop: true }).find((c) => c.name === "Loop seam")!.status).toBe("fail");
  });

  test("leading silence of 200 ms is detected", () => {
    const m = analyzeAudio(parseWav(encodeWav([sine(48000, 1, 0.5, 1000, 0.2)], 48000, "f32")));
    expect(Math.abs(m.leadingSilenceMs - 200)).toBeLessThan(1);
    expect(audioChecks(m).find((c) => c.name === "Silence trimmed")!.status).toBe("fail");
  });

  test("run() fails the full-scale file and writes a spectrogram", async () => {
    writeFileSync(join(dir, "loud.wav"), encodeWav([sine(48000, 1, 1)], 48000, "f32"));
    const log = spyOn(console, "log").mockImplementation(() => {});
    try {
      const code = await run(["loud.wav", "--target-lufs", "-16", "--out", "checks.json"], { cwd: dir });
      expect(code).toBe(1);
    } finally {
      log.mockRestore();
    }
    const png = join(dir, "loud.wav.spectrogram.png");
    expect(existsSync(png)).toBe(true);
    const img = readPng(png);
    expect(img.height).toBe(256);
    expect(img.width).toBeGreaterThan(10);
    expect(existsSync(join(dir, "checks.json"))).toBe(true);
  });

  test("non-WAV input without ffmpeg fails with a clear message", () => {
    const f = join(dir, "x.mp3");
    writeFileSync(f, "ID3 not really an mp3");
    if (Bun.which("ffmpeg")) return;
    expect(() => loadAudio(f)).toThrow(/ffmpeg/);
  });
});
