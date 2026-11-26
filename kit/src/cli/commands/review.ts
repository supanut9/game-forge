import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { bool, parseArgs } from "../../review/args.ts";
import { prepareReview } from "../../review/prepare.ts";
import { applyFeedback } from "../../review/apply.ts";

const USAGE = `forge review prepare <assetDir> [--json]
    review/review.yaml (review/v1) + review/**/checks.json + readback.md → review/post.json;
    prints the files to upload to the desk and the desk doc id <asset>-v<version>.
forge review apply <assetDir> [--json]
    review/feedback.json (markup/v1, from the desk doc) → review/fixes.md;
    prints "approved" or the number of fixes.`;

export async function run(args: string[], ctx: { cwd: string }): Promise<number> {
  const [sub, ...rest] = args;
  if (!sub || sub === "--help" || sub === "help") {
    console.log(USAGE);
    return sub ? 0 : 1;
  }
  let p;
  try {
    p = parseArgs(rest, { json: "boolean" });
  } catch (e) {
    console.error(`forge review: ${(e as Error).message}`);
    return 1;
  }
  const dir = p.positional[0];
  if (!dir) {
    console.error(USAGE);
    return 1;
  }
  const assetDir = resolve(ctx.cwd, dir);
  if (!existsSync(assetDir)) {
    console.error(`forge review: ${assetDir} does not exist`);
    return 1;
  }
  const show = (p2: string) => relative(ctx.cwd, p2) || p2;
  try {
    if (sub === "prepare") {
      const r = prepareReview(assetDir);
      if (r.errors.length) {
        console.error(`forge review prepare: review.yaml has ${r.errors.length} problem(s):`);
        for (const e of r.errors) console.error(`  - ${e}`);
        return 1;
      }
      if (bool(p, "json")) {
        console.log(JSON.stringify({ docId: r.docId, collection: "reviews", postFile: r.postFile, uploads: r.uploads }, null, 2));
        return 0;
      }
      const fails = r.post.checks.filter((c) => c.status === "fail").length;
      console.log(`wrote ${show(r.postFile)} · desk doc id: ${r.docId} (collection "reviews")`);
      if (r.post.previousVersion) console.log(`previous version: ${r.post.previousVersion}`);
      console.log(`${r.post.checks.length} checks (${fails} failing)${fails ? " — fix failures before posting unless the note explains them" : ""}`);
      console.log(`upload these ${r.uploads.length} file(s) to the desk, then replace each "file" with the asset id:`);
      for (const u of r.uploads) console.log(`  ${u.at}\t${show(u.path)}\t${u.contentType}`);
      return 0;
    }
    if (sub === "apply") {
      const r = applyFeedback(assetDir);
      if (r.errors.length) {
        console.error(`forge review apply: feedback.json is not valid markup/v1:`);
        for (const e of r.errors) console.error(`  - ${e}`);
        return 1;
      }
      if (bool(p, "json")) {
        console.log(JSON.stringify({ decision: r.feedback.decision, fixes: r.feedback.marks.length, fixesFile: r.fixesFile }, null, 2));
        return 0;
      }
      const n = r.feedback.marks.length;
      if (r.feedback.decision === "approve") console.log(n ? `approved (with ${n} note${n === 1 ? "" : "s"})` : "approved");
      else console.log(`changes requested: ${n} fix${n === 1 ? "" : "es"}`);
      console.log(`wrote ${show(r.fixesFile)}`);
      return 0;
    }
  } catch (e) {
    console.error(`forge review ${sub}: ${(e as Error).message}`);
    return 1;
  }
  console.error(`forge review: unknown subcommand "${sub}"\n\n${USAGE}`);
  return 1;
}
