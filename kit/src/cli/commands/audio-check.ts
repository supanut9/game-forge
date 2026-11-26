/**
 * forge audio-check <files...> [--target-lufs -16] [--tol 2] [--max-peak -1] [--loop] [--rate 48000]
 *                               [--max-lead-ms 50] [--max-tail-ms 500] [--no-spectrogram] [--out checks.json] [--json]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { analyzeAudio, audioChecks, fmtDb, loadAudio, spectrogramPng, type AudioMetrics } from "../../checks/audio-check.ts";
import { bool, num, parseArgs, str } from "../../review/args.ts";
import { writePng } from "../../review/image.ts";
import { printChecks, type Check } from "../../review/types.ts";

const USAGE = `usage: forge audio-check <files...> [--target-lufs -16] [--tol 2] [--max-peak -1] [--loop] [--rate 48000]
       [--max-lead-ms 50] [--max-tail-ms 500] [--no-spectrogram] [--out checks.json] [--json]`;

export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  let p;
  try {
    p = parseArgs(args, {
      "target-lufs": "number",
      tol: "number",
      "max-peak": "number",
      loop: "boolean",
      rate: "number",
      "max-lead-ms": "number",
      "max-tail-ms": "number",
      "no-spectrogram": "boolean",
      out: "string",
      json: "boolean",
      help: "boolean",
    });
  } catch (e) {
    console.error(`forge audio-check: ${(e as Error).message}\n${USAGE}`);
    return 1;
  }
  if (bool(p, "help")) {
    console.log(USAGE);
    return 0;
  }
  if (!p.positional.length) {
    console.error(USAGE);
    return 1;
  }
  const json = bool(p, "json");
  const loop = bool(p, "loop");
  const opts = {
    targetLufs: num(p, "target-lufs"),
    tolLu: num(p, "tol"),
    maxPeakDbfs: num(p, "max-peak"),
    loop,
    maxLeadMs: num(p, "max-lead-ms"),
    maxTailMs: num(p, "max-tail-ms"),
    sampleRate: num(p, "rate"),
  };
  const multi = p.positional.length > 1;
  const merged: Check[] = [];
  const results: { file: string; metrics?: AudioMetrics; checks: Check[]; spectrogram?: string; error?: string }[] = [];
  let failed = false;
  for (const f of p.positional) {
    const path = resolve(ctx.cwd, f);
    try {
      const { wav, convertedFrom } = loadAudio(path);
      const metrics = analyzeAudio(wav, { loop });
      if (convertedFrom) metrics.notes.push("converted to WAV with ffmpeg for analysis");
      let checks = audioChecks(metrics, opts);
      if (multi) checks = checks.map((c) => ({ ...c, name: `${basename(f)}: ${c.name}` }));
      let spectrogram: string | undefined;
      if (!bool(p, "no-spectrogram")) {
        spectrogram = `${path}.spectrogram.png`;
        writePng(spectrogram, spectrogramPng(wav));
      }
      if (checks.some((c) => c.status === "fail")) failed = true;
      merged.push(...checks);
      results.push({ file: f, metrics, checks, spectrogram });
      if (!json) {
        console.log(`${f}`);
        console.log(
          `  ${metrics.durationS.toFixed(3)} s · ${metrics.sampleRate} Hz · ${metrics.channels} ch · ` +
            `${fmtDb(metrics.lufs)} LUFS · peak ${fmtDb(metrics.peakDbfs)} dBFS · true peak ${fmtDb(metrics.truePeakDbfs)} dBTP · RMS ${fmtDb(metrics.rmsDbfs)} dBFS`,
        );
        for (const n of metrics.notes) console.log(`  note: ${n}`);
        printChecks(checks);
        if (spectrogram) console.log(`  spectrogram: ${spectrogram}`);
      }
    } catch (e) {
      failed = true;
      const msg = (e as Error).message;
      console.error(`forge audio-check: ${f}: ${msg}`);
      results.push({ file: f, checks: [], error: msg });
    }
  }
  const out = str(p, "out");
  if (out) {
    const outPath = resolve(ctx.cwd, out);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, JSON.stringify(merged, null, 2) + "\n");
    if (!json) console.log(`checks: ${outPath}`);
  }
  if (json) console.log(JSON.stringify({ files: results }, null, 2));
  return failed ? 1 : 0;
}
