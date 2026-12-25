import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);
const WORKFLOW_URL = new URL(".github/workflows/pr-checks.yml", ROOT_URL);

function extractSection(yaml, header) {
  const start = yaml.indexOf(header);
  assert.ok(start !== -1, `Missing section "${header}"`);
  return yaml.slice(start);
}

Deno.test("pr-checks.yml exists as a workflow file", async () => {
  const stat = await Deno.stat(WORKFLOW_URL);
  assert.equal(stat.isFile, true);
});

Deno.test("pr-checks.yml triggers only on pull requests to main with least-privilege permissions and concurrency", async () => {
  const yaml = await Deno.readTextFile(WORKFLOW_URL);
  const jobsIdx = yaml.indexOf("\njobs:");
  assert.ok(jobsIdx !== -1, "Missing jobs section");
  const headerBlock = yaml.slice(0, jobsIdx);

  assert.match(
    headerBlock,
    /pull_request:\s*\n\s*branches:\s*\[\s*["']?main["']?\s*\]/,
    "Must trigger on pull_request to main",
  );
  assert.equal(/\bpush:/.test(headerBlock), false, "Must not trigger on push");
  assert.match(
    headerBlock,
    /permissions:\s*\n\s*contents:\s*read/,
    "Top-level permissions must be contents: read",
  );

  for (
    const forbidden of [
      /write-all/,
      /contents:\s*write/,
      /pages:\s*write/,
      /id-token:\s*write/,
    ]
  ) {
    assert.equal(forbidden.test(yaml), false, `Workflow must not grant ${forbidden}`);
  }

  assert.match(headerBlock, /concurrency:/, "Must define concurrency group");
  assert.match(
    headerBlock,
    /cancel-in-progress:\s*true/,
    "Must cancel stale in-progress PR checks",
  );
});

Deno.test("pr-checks.yml build-and-test job runs full macOS build before type-checking and running all tests", async () => {
  const yaml = await Deno.readTextFile(WORKFLOW_URL);
  const jobBlock = extractSection(yaml, "\n  build-and-test:");

  assert.match(
    jobBlock,
    /runs-on:\s*macos-latest/,
    "Must run on macos-latest for Safari Xcode conversion",
  );
  assert.equal(/ubuntu-latest/.test(jobBlock), false, "Must not run on ubuntu-latest");
  assert.match(jobBlock, /timeout-minutes:\s*\d+/, "Must guard job with timeout-minutes");

  assert.match(jobBlock, /uses:\s*actions\/checkout@v4/);
  assert.match(jobBlock, /uses:\s*denoland\/setup-deno@v2/);
  assert.match(jobBlock, /deno-version:\s*v2\.x/);

  const setupDenoIdx = jobBlock.indexOf("uses: denoland/setup-deno@v2");
  const fmtIdx = jobBlock.indexOf("run: deno fmt --check");
  const lintIdx = jobBlock.indexOf("run: deno lint");
  const buildIdx = jobBlock.indexOf("run: ./build.sh");
  const checkIdx = jobBlock.indexOf("run: deno check");
  const testIdx = jobBlock.indexOf("run: deno test --allow-read");

  assert.ok(fmtIdx !== -1, "Must run deno fmt --check");
  assert.ok(lintIdx !== -1, "Must run deno lint");
  assert.ok(buildIdx !== -1, "Must run ./build.sh");
  assert.ok(checkIdx !== -1, "Must run deno check");
  assert.ok(testIdx !== -1, "Must run deno test --allow-read");

  assert.ok(setupDenoIdx < fmtIdx, "deno fmt --check must run after setup-deno");
  assert.ok(fmtIdx < lintIdx, "deno fmt --check must run before deno lint");
  assert.ok(lintIdx < buildIdx, "deno lint must run before ./build.sh");
  assert.equal(/--no-xcode/.test(jobBlock), false, "Must not pass --no-xcode to ./build.sh");
  assert.ok(buildIdx < testIdx, "./build.sh must run before deno test --allow-read");

  assert.match(
    jobBlock,
    /run:\s*deno check src\/\*\.js src\/pwa\/\*\.js src\/shaders\/\*\.js src\/llm\/\*\.js src\/extension\/\*\.js scripts\/\*\.js/,
    "Must type-check src/ and scripts/ modules",
  );
  assert.match(
    jobBlock,
    /run:\s*deno test --allow-read\s*$/m,
    "Must run the full test suite without restricting to a subset of files",
  );
});
