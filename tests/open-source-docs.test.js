import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);
const REPO_URL = "https://github.com/lukemainmailbox-commits/GravatarV2";
const ADVISORY_URL = `${REPO_URL}/security/advisories/new`;
const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`;

const OSS_FILES = [
  "LICENSE",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
  "SECURITY.md",
  ".github/ISSUE_TEMPLATE/config.yml",
  ".github/ISSUE_TEMPLATE/bug_report.yml",
  ".github/ISSUE_TEMPLATE/feature_request.yml",
  ".github/PULL_REQUEST_TEMPLATE.md",
];

const FORBIDDEN_PATTERNS = [
  /luke\.main\.mailbox@gmail\.com/i,
  /code-monkey@luke-morgan\.com/i,
  /\[INSERT/i,
  /\bTODO\b/,
  /<your-email>/i,
  /example@example\.com/i,
];

async function readText(relPath) {
  return await Deno.readTextFile(new URL(relPath, ROOT_URL));
}

Deno.test("LICENSE contains standard MIT License text for 2026 Shader Avatar Contributors", async () => {
  const license = await readText("LICENSE");
  assert.ok(license.startsWith("MIT License\n"), "LICENSE must begin with 'MIT License'");
  assert.ok(
    license.includes("Copyright (c) 2026 Shader Avatar Contributors"),
    "LICENSE must state 2026 Shader Avatar Contributors copyright",
  );
  assert.ok(
    license.includes(
      "Permission is hereby granted, free of charge, to any person obtaining a copy",
    ),
    "LICENSE must include standard MIT permission grant",
  );
  assert.ok(
    license.includes(
      "The above copyright notice and this permission notice shall be included in all",
    ),
    "LICENSE must include standard MIT notice preservation condition",
  );
  assert.ok(
    license.includes('THE SOFTWARE IS PROVIDED "AS IS"'),
    "LICENSE must include standard MIT warranty disclaimer",
  );
});

Deno.test("root open-source community docs exist and reference required repo links and checks", async () => {
  const contributing = await readText("CONTRIBUTING.md");
  for (
    const token of [
      "./CODE_OF_CONDUCT.md",
      "./SECURITY.md",
      "./LICENSE",
      `${REPO_URL}.git`,
      `${REPO_URL}/issues`,
      "deno fmt --check",
      "deno lint",
      "./build.sh",
      "deno check",
      "deno test --allow-read",
    ]
  ) {
    assert.ok(contributing.includes(token), `CONTRIBUTING.md missing "${token}"`);
  }

  const coc = await readText("CODE_OF_CONDUCT.md");
  assert.ok(
    coc.includes("Contributor Covenant"),
    "CODE_OF_CONDUCT.md must reference Contributor Covenant",
  );
  assert.ok(coc.includes(ADVISORY_URL), "CODE_OF_CONDUCT.md must link to GitHub private reporting");
  assert.ok(coc.includes(REPO_URL), "CODE_OF_CONDUCT.md must link to the repository");
  assert.equal(
    /\bpermanent\s+permanent\b/i.test(coc),
    false,
    "CODE_OF_CONDUCT.md has duplicate word",
  );

  const security = await readText("SECURITY.md");
  assert.ok(security.includes("1.0.x"), "SECURITY.md must list supported version 1.0.x");
  assert.ok(security.includes(ADVISORY_URL), "SECURITY.md must link to GitHub Security Advisories");
  assert.ok(security.includes("script-src 'self'"), "SECURITY.md must describe MV3 CSP");
});

Deno.test("GitHub issue forms and pull request template have required structure and links", async () => {
  const config = await readText(".github/ISSUE_TEMPLATE/config.yml");
  assert.ok(config.includes("blank_issues_enabled: false"));
  assert.ok(config.includes("contact_links:"));
  assert.ok(config.includes(ADVISORY_URL));
  assert.ok(config.includes(`${REPO_URL}/blob/main/README.md`));

  for (
    const form of [
      { path: ".github/ISSUE_TEMPLATE/bug_report.yml", label: "bug" },
      { path: ".github/ISSUE_TEMPLATE/feature_request.yml", label: "enhancement" },
    ]
  ) {
    const content = await readText(form.path);
    for (const key of ["name:", "description:", "labels:", "body:"]) {
      assert.ok(content.includes(key), `${form.path} missing "${key}"`);
    }
    assert.ok(content.includes(form.label), `${form.path} missing label "${form.label}"`);
  }

  const prTemplate = await readText(".github/PULL_REQUEST_TEMPLATE.md");
  for (
    const token of [
      "## Summary",
      "## Checklist",
      "Used pre-push githooks",
      ".githooks/pre-push",
      "deno fmt --check",
      "deno lint",
      "./build.sh",
      "deno check",
      "deno test --allow-read",
      LICENSE_URL,
    ]
  ) {
    assert.ok(prTemplate.includes(token), `PULL_REQUEST_TEMPLATE.md missing "${token}"`);
  }
});

Deno.test("README, PUBLISHING, and site pages link to the MIT License and community docs", async () => {
  const readme = await readText("README.md");
  assert.ok(
    readme.includes(
      "[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)",
    ),
    "README.md must include MIT License badge",
  );
  for (const doc of ["./CONTRIBUTING.md", "./CODE_OF_CONDUCT.md", "./SECURITY.md", "./LICENSE"]) {
    assert.ok(readme.includes(doc), `README.md missing link to ${doc}`);
  }

  const publishing = await readText("PUBLISHING.md");
  assert.ok(publishing.includes("MIT License"), "PUBLISHING.md must specify MIT License");

  for (const page of ["src/pwa/index.html", "src/pwa/docs.html", "src/pwa/privacy.html"]) {
    const html = await readText(page);
    const footerMatch = html.match(/<footer\b[\s\S]*?<\/footer>/);
    assert.ok(footerMatch, `${page} missing footer`);
    assert.ok(
      footerMatch[0].includes(
        `<a href="${LICENSE_URL}" target="_blank" rel="noopener noreferrer">MIT License</a>`,
      ),
      `${page} footer must link to MIT License with rel="noopener noreferrer"`,
    );
  }
});

Deno.test("new open-source docs and GitHub templates exclude personal emails and unresolved placeholders", async () => {
  for (const relPath of OSS_FILES) {
    const content = await readText(relPath);
    for (const pattern of FORBIDDEN_PATTERNS) {
      assert.equal(
        pattern.test(content),
        false,
        `${relPath} must not contain forbidden pattern ${pattern}`,
      );
    }
  }
});

Deno.test("CONTRIBUTING.md and INSTALL.md tell contributors that generated files are not committed", async () => {
  for (const file of ["CONTRIBUTING.md", "INSTALL.md"]) {
    const text = await readText(file);
    assert.match(
      text,
      /not (?:committed|version[- ]controlled)/i,
      `${file} must say build outputs are not committed`,
    );
    assert.match(text, /build-extension\.sh|build\.sh/, `${file} must tell users how to build`);
  }
});
