import assert from "node:assert/strict";

const ROOT_URL = new URL("../", import.meta.url);

function stripJsDocBlock(rawBlock) {
  return rawBlock
    .replace(/^\/\*\*/, "")
    .replace(/\*\/$/, "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*\*\s?/, ""))
    .join("\n")
    .trim();
}

function getAttachedJsDoc(source, declStart) {
  const before = source.slice(0, declStart);
  const gapMatch = before.match(/([ \t]*\r?\n[ \t]*)$/);
  if (!gapMatch) return null;
  const endIdx = before.length - gapMatch[0].length;
  if (endIdx < 2 || before.slice(endIdx - 2, endIdx) !== "*/") return null;

  const contentEnd = endIdx - 2;
  const startIdx = before.lastIndexOf("/**", contentEnd);
  if (startIdx === -1) return null;

  const inner = before.slice(startIdx + 3, contentEnd);
  if (inner.includes("*/")) return null;

  return before.slice(startIdx, endIdx);
}

function countTopLevelParams(source, openParenIdx) {
  let depthParen = 1;
  let depthBrace = 0;
  let depthBracket = 0;
  let quote = null;
  let i = openParenIdx + 1;
  let paramsText = "";

  while (i < source.length && depthParen > 0) {
    const ch = source[i];
    if (quote) {
      if (ch === "\\") {
        paramsText += ch + (source[i + 1] ?? "");
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      paramsText += ch;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      paramsText += ch;
      i++;
      continue;
    }
    if (ch === "(") depthParen++;
    else if (ch === ")") {
      depthParen--;
      if (depthParen === 0) break;
    } else if (ch === "{") depthBrace++;
    else if (ch === "}") depthBrace--;
    else if (ch === "[") depthBracket++;
    else if (ch === "]") depthBracket--;

    paramsText += ch;
    i++;
  }

  if (!paramsText.trim()) return 0;

  let count = 0;
  let segment = "";
  depthParen = 0;
  depthBrace = 0;
  depthBracket = 0;
  quote = null;

  for (let j = 0; j < paramsText.length; j++) {
    const ch = paramsText[j];
    if (quote) {
      if (ch === "\\") {
        segment += ch + (paramsText[j + 1] ?? "");
        j++;
        continue;
      }
      if (ch === quote) quote = null;
      segment += ch;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch;
      segment += ch;
      continue;
    }
    if (ch === "(") depthParen++;
    else if (ch === ")") depthParen--;
    else if (ch === "{") depthBrace++;
    else if (ch === "}") depthBrace--;
    else if (ch === "[") depthBracket++;
    else if (ch === "]") depthBracket--;

    if (ch === "," && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
      if (segment.trim()) count++;
      segment = "";
      continue;
    }
    segment += ch;
  }

  if (segment.trim()) count++;
  return count;
}

function extractTypedefNames(source) {
  const names = new Set();
  const blockRe = /\/\*\*[\s\S]*?\*\//g;
  let blockMatch;

  while ((blockMatch = blockRe.exec(source)) !== null) {
    const body = stripJsDocBlock(blockMatch[0]);
    const typedefRe = /@typedef\s*\{/g;
    let tdMatch;
    while ((tdMatch = typedefRe.exec(body)) !== null) {
      let depth = 1;
      let i = tdMatch.index + tdMatch[0].length;
      while (i < body.length && depth > 0) {
        if (body[i] === "{") depth++;
        else if (body[i] === "}") depth--;
        i++;
      }
      if (depth === 0) {
        const nameMatch = body.slice(i).match(/^\s*([A-Za-z_$][\w$]*)/);
        if (nameMatch) names.add(nameMatch[1]);
      }
    }
  }

  return names;
}

function hasAttachedJsDoc(source, functionName) {
  const re = new RegExp(`^(?:async\\s+)?function\\s+${functionName}\\b`, "m");
  const match = re.exec(source);
  if (!match) return false;
  return getAttachedJsDoc(source, match.index) !== null;
}

function auditModuleJsDoc(source) {
  const errors = [];

  if (/@(?:fileoverview|module)\b/.test(source)) {
    errors.push("File must not contain @fileoverview or @module file header tags.");
  }

  const leadTrimmed = source.replace(/^[ \t\r\n]+/, "");
  if (leadTrimmed.startsWith("//")) {
    errors.push("File must not begin with a leading // header comment.");
  } else if (leadTrimmed.startsWith("/*")) {
    const closeIdx = leadTrimmed.indexOf("*/");
    if (closeIdx === -1) {
      errors.push("Unclosed leading block comment.");
    } else {
      const leadBlock = leadTrimmed.slice(0, closeIdx + 2);
      const after = leadTrimmed.slice(closeIdx + 2);
      const attachesToExport = leadBlock.startsWith("/**") &&
        /^[ \t]*\r?\n[ \t]*export\s+(?:async\s+)?(?:function|const|let|var)\s+\w+/.test(after);
      if (!attachesToExport) {
        errors.push("File must not begin with an unattached file header comment.");
      }
    }
  }

  const exportRe = /^export\s+(?:async\s+)?(function|const|let|var)\s+(\w+)/gm;
  let match;
  while ((match = exportRe.exec(source)) !== null) {
    const kind = match[1];
    const name = match[2];
    const rawDoc = getAttachedJsDoc(source, match.index);

    if (!rawDoc) {
      errors.push(`Export "${name}" is missing an attached JSDoc block.`);
      continue;
    }

    const body = stripJsDocBlock(rawDoc);
    if (!body) {
      errors.push(`Export "${name}" has an empty JSDoc block.`);
      continue;
    }

    const lines = body.split(/\r?\n/);
    const firstTagIdx = lines.findIndex((line) => line.trim().startsWith("@"));
    const summaryLines = firstTagIdx === -1 ? lines : lines.slice(0, firstTagIdx);
    const summary = summaryLines.join(" ").trim();
    if (!summary) {
      errors.push(`Export "${name}" JSDoc is missing a summary description.`);
    }

    if (kind === "const" || kind === "let" || kind === "var") {
      if (!/^@type\b/m.test(body)) {
        errors.push(`Exported ${kind} "${name}" JSDoc is missing @type.`);
      }
      continue;
    }

    const afterNameIdx = match.index + match[0].length;
    const openParenMatch = source.slice(afterNameIdx).match(/^\s*\(/);
    if (!openParenMatch) {
      errors.push(`Exported function "${name}" parameter list could not be parsed.`);
      continue;
    }
    const openParenIdx = afterNameIdx + openParenMatch[0].length - 1;
    const expectedParams = countTopLevelParams(source, openParenIdx);
    const paramTagCount = lines.filter((line) => /^@param\b/.test(line.trim())).length;

    if (paramTagCount !== expectedParams) {
      errors.push(
        `Exported function "${name}" has ${expectedParams} parameter(s) but ${paramTagCount} @param tag(s).`,
      );
    }
    if (!/^@returns\b/m.test(body)) {
      errors.push(`Exported function "${name}" JSDoc is missing @returns.`);
    }
  }

  return errors;
}

Deno.test("auditModuleJsDoc accepts valid attached export JSDoc including line-1 exports", () => {
  const source = [
    "/**",
    " * Version string.",
    " * @type {string}",
    " */",
    'export const VERSION = "1.0.0";',
    "",
    "/**",
    " * Formats a greeting.",
    " * @param {{ name: string, formal?: boolean }} options",
    " * @returns {string}",
    " */",
    "export async function greet({",
    "  name,",
    "  formal = false,",
    "}) {",
    "  return formal ? `Hello, ${name}.` : `Hi ${name}`;",
    "}",
  ].join("\n");

  assert.deepEqual(auditModuleJsDoc(source), []);
});

Deno.test("auditModuleJsDoc rejects missing, detached, empty, and tag-only export JSDoc", () => {
  const missing = "export const VALUE = 1;\n";
  assert.match(auditModuleJsDoc(missing).join("\n"), /missing an attached JSDoc/);

  const detached = [
    "/**",
    " * Detached description.",
    " * @type {number}",
    " */",
    "",
    "export const VALUE = 1;",
  ].join("\n");
  assert.match(
    auditModuleJsDoc(detached).join("\n"),
    /unattached file header|missing an attached JSDoc/,
  );

  const empty = "/** */\nexport const VALUE = 1;\n";
  assert.match(auditModuleJsDoc(empty).join("\n"), /empty JSDoc block/);

  const tagOnly = "/**\n * @type {number}\n */\nexport const VALUE = 1;\n";
  assert.match(auditModuleJsDoc(tagOnly).join("\n"), /missing a summary description/);
});

Deno.test("auditModuleJsDoc rejects file header comments and missing @type/@param/@returns tags", () => {
  const withFileOverview = "/** @fileoverview Header */\nexport const A = 1;\n";
  assert.match(auditModuleJsDoc(withFileOverview).join("\n"), /@fileoverview or @module/);

  const withModule = "/** @module demo */\nexport const A = 1;\n";
  assert.match(auditModuleJsDoc(withModule).join("\n"), /@fileoverview or @module/);

  const withLineComment = "// banner\nexport const A = 1;\n";
  assert.match(auditModuleJsDoc(withLineComment).join("\n"), /leading \/\/ header comment/);

  const withImportHeader = '/**\n * Header.\n */\nimport "./x.js";\n';
  assert.match(auditModuleJsDoc(withImportHeader).join("\n"), /unattached file header/);

  const missingType = "/**\n * Value.\n */\nexport const A = 1;\n";
  assert.match(auditModuleJsDoc(missingType).join("\n"), /missing @type/);

  const missingReturns =
    "/**\n * Computes.\n * @param {number} x\n */\nexport function f(x) { return x; }\n";
  assert.match(auditModuleJsDoc(missingReturns).join("\n"), /missing @returns/);

  const missingParam =
    "/**\n * Adds.\n * @param {number} a\n * @returns {number}\n */\nexport function add(a, b) { return a + b; }\n";
  assert.match(auditModuleJsDoc(missingParam).join("\n"), /2 parameter\(s\) but 1 @param tag\(s\)/);
});

const MODULE_SPECS = [
  {
    path: "src/pwa/site-config.js",
    typedefs: [
      "BrowserTarget",
      "StoreListingStatus",
      "StoreListing",
      "SupportedPlatform",
      "AvatarModeSummary",
      "StoreAction",
    ],
    privateHelpers: [],
    exports: {
      SITE_VERSION: "string",
      SUPPORT_URL: "string",
      STORE_LISTINGS: "object",
      SUPPORTED_PLATFORMS: "object",
      AVATAR_MODES: "object",
      detectBrowserTarget: "function",
      resolveStoreAction: "function",
    },
  },
  {
    path: "src/pwa/pwa-register.js",
    typedefs: [
      "PwaState",
      "PwaControllerOptions",
      "PwaInitResult",
      "PwaInstallOutcome",
      "PwaController",
    ],
    privateHelpers: ["detectStandalone"],
    exports: {
      createPwaController: "function",
    },
  },
  {
    path: "src/pwa/site-ui.js",
    typedefs: [
      "NavPageId",
      "MarkActiveNavLinkOptions",
      "RenderInstallCardsOptions",
      "RenderInstallCardsResult",
      "WireSitePwaHeaderOptions",
      "SitePwaHeaderHandle",
    ],
    requiredSubstrings: [
      'import("./site-config.js").BrowserTarget',
      'import("./site-config.js").StoreListing',
      'import("./pwa-register.js").PwaController',
      'import("./pwa-register.js").PwaControllerOptions',
      'import("./pwa-register.js").PwaInitResult',
    ],
    privateHelpers: ["resolveNavPageId", "clearChildren"],
    exports: {
      markActiveNavLink: "function",
      renderInstallCards: "function",
      wireSitePwaHeader: "function",
    },
  },
  {
    path: "src/pwa/docs-search.js",
    typedefs: [
      "DocSectionElement",
      "DocsSearchControllerOptions",
      "DocsSearchController",
    ],
    privateHelpers: ["tokenizeQuery", "getSectionText"],
    exports: {
      matchesDocQuery: "function",
      filterDocSections: "function",
      createDocsSearchController: "function",
    },
  },
  {
    path: "src/shaders/custom-shader-validator.js",
    typedefs: ["CustomGlslValidationResult"],
    privateHelpers: [],
    exports: {
      MAX_CUSTOM_GLSL_BYTES: "number",
      MAX_CUSTOM_PROMPT_LENGTH: "number",
      MAX_CUSTOM_TITLE_LENGTH: "number",
      CUSTOM_SHADER_UNIFORMS: "object",
      extractGlslFromResponse: "function",
      validateCustomGlsl: "function",
    },
  },
  {
    path: "src/llm/shader-prompt.js",
    typedefs: [
      "GenerationPromptMode",
      "RefinementMessageOptions",
      "GenerationMessageOptions",
      "StarterAvatarPrompt",
      "ShaderPromptMessages",
      "RepairMessageParams",
    ],
    privateHelpers: [],
    exports: {
      GENERATION_PROMPT_MODES: "object",
      DEFAULT_GENERATION_PROMPT_MODE: "string",
      STARTER_AVATAR_PROMPTS: "object",
      MAX_REFINED_PROMPT_LENGTH: "number",
      CHARACTER_REFINEMENT_SYSTEM_PROMPT: "string",
      SCENE_REFINEMENT_SYSTEM_PROMPT: "string",
      CHARACTER_SHADER_SYSTEM_PROMPT: "string",
      SCENE_SHADER_SYSTEM_PROMPT: "string",
      sanitizeGenerationPromptMode: "function",
      sanitizePromptDescription: "function",
      sanitizeRefinedPrompt: "function",
      buildRefinementMessages: "function",
      buildGenerationMessages: "function",
      buildRepairMessages: "function",
    },
  },
  {
    path: "src/llm/shader-llm-client.js",
    typedefs: [
      "LlmProviderId",
      "LlmModelTier",
      "LlmModelOption",
      "LlmModelSessionUsage",
      "LlmSessionUsageSnapshot",
      "LlmSessionUsageTracker",
      "LlmRequestPacerOptions",
      "LlmRequestPacer",
      "LlmProviderMeta",
      "SanitizedLlmConfig",
      "ProviderRequestOptions",
      "ShaderRepairContext",
      "RefineShaderPromptParams",
      "RefineShaderPromptResult",
      "GenerateShaderParams",
      "GenerateShaderResult",
      "TestLlmConnectionParams",
      "TestLlmConnectionResult",
    ],
    privateHelpers: ["defaultSleep", "executeLlmRequest"],
    exports: {
      CUSTOM_MODEL_OPTION_VALUE: "string",
      MIN_LLM_REQUEST_PAUSE_MS: "number",
      LLM_PROVIDERS: "object",
      getModelOptionsForEndpoint: "function",
      suggestFallbackModels: "function",
      createLlmSessionUsageTracker: "function",
      getSessionLlmUsage: "function",
      resetSessionLlmUsage: "function",
      createLlmRequestPacer: "function",
      resetLlmRequestPacer: "function",
      sanitizeLlmConfig: "function",
      resolveLlmEndpoint: "function",
      buildProviderRequest: "function",
      extractTextFromProviderResponse: "function",
      refineShaderPrompt: "function",
      generateShader: "function",
      testLlmConnection: "function",
    },
  },
  {
    path: "src/extension/webext-api.js",
    typedefs: [
      "CustomShaderStatus",
      "CustomShaderRecord",
      "StoredLlmConfig",
      "CustomGenStatus",
      "CustomGenState",
      "LlmHostPermissionResult",
      "CallSiteHostPermissionResult",
      "NormalizedCallSiteOriginResult",
      "CallSitePermissionCheckResult",
      "SyncCustomCallSitesResult",
      "EnableCustomCallSiteResult",
      "RemoveCustomCallSiteResult",
      "ActiveTabStatusResult",
    ],
    privateHelpers: [
      "capGlslString",
      "sanitizeUpdatedAt",
      "readLocalOnlyKey",
      "writeLocalOnlyKey",
    ],
    exports: {
      AVATAR_STORAGE_KEY: "string",
      CUSTOM_SHADER_STORAGE_KEY: "string",
      LLM_CONFIG_STORAGE_KEY: "string",
      CUSTOM_GEN_STATE_KEY: "string",
      CUSTOM_CALL_SITES_STORAGE_KEY: "string",
      CUSTOM_MAIN_SCRIPT_ID: "string",
      CUSTOM_ISOLATED_SCRIPT_ID: "string",
      CALL_SITE_ORIGINS: "object",
      DEFAULT_CUSTOM_SHADER_RECORD: "object",
      DEFAULT_LLM_CONFIG: "object",
      DEFAULT_CUSTOM_GEN_STATE: "object",
      selectFreshestStoredSnapshot: "function",
      getWebExtApi: "function",
      loadStoredAvatarSettingsWithMeta: "function",
      loadStoredAvatarSettings: "function",
      saveStoredAvatarSettings: "function",
      subscribeAvatarSettingsChanges: "function",
      updateExtensionBadge: "function",
      openExtensionOptions: "function",
      queryActiveTabStatus: "function",
      sanitizeCustomShaderRecord: "function",
      sanitizeLlmConfig: "function",
      sanitizeCustomGenState: "function",
      loadCustomShaderRecord: "function",
      saveCustomShaderRecord: "function",
      subscribeCustomShaderChanges: "function",
      loadLlmConfig: "function",
      saveLlmConfig: "function",
      clearLlmApiKey: "function",
      loadCustomGenState: "function",
      saveCustomGenState: "function",
      subscribeCustomGenStateChanges: "function",
      normalizeLlmOriginPattern: "function",
      hasLlmHostPermission: "function",
      requestLlmHostPermission: "function",
      requestCallSiteHostPermissions: "function",
      normalizeCallSiteOriginPattern: "function",
      isBuiltInCallSiteOrigin: "function",
      sanitizeCustomCallSites: "function",
      loadCustomCallSites: "function",
      saveCustomCallSites: "function",
      hasCallSiteHostPermission: "function",
      syncCustomCallSiteContentScripts: "function",
      enableCustomCallSite: "function",
      removeCustomCallSite: "function",
    },
  },
  {
    path: "src/custom-shader-panel.js",
    typedefs: [
      "CustomShaderRecordState",
      "CustomGenStateSnapshot",
      "CustomShaderPanelElements",
      "CustomShaderPanelOptions",
      "CustomShaderPanelHandle",
      "LlmConfigFormOptions",
      "LlmConfigFormHandle",
      "DirectLlmRunnerOptions",
      "DirectLlmRunner",
    ],
    privateHelpers: ["formatNetworkError"],
    exports: {
      deriveTitleFromPrompt: "function",
      isLlmConfigured: "function",
      bindLlmConfigForm: "function",
      createDirectLlmRunner: "function",
      createCustomShaderPanel: "function",
    },
  },
];

for (const spec of MODULE_SPECS) {
  Deno.test(`JSDoc contract holds for ${spec.path}`, async () => {
    const fileUrl = new URL(spec.path, ROOT_URL);
    const source = await Deno.readTextFile(fileUrl);

    assert.deepEqual(auditModuleJsDoc(source), [], `JSDoc errors in ${spec.path}`);

    const typedefNames = extractTypedefNames(source);
    for (const td of spec.typedefs) {
      assert.ok(typedefNames.has(td), `Missing @typedef "${td}" in ${spec.path}`);
    }

    for (const needle of spec.requiredSubstrings ?? []) {
      assert.ok(source.includes(needle), `Missing "${needle}" in ${spec.path}`);
    }

    for (const helper of spec.privateHelpers) {
      assert.equal(
        hasAttachedJsDoc(source, helper),
        false,
        `Private helper "${helper}" in ${spec.path} should remain undocumented`,
      );
    }

    const mod = await import(fileUrl.href);
    for (const [exportName, expectedType] of Object.entries(spec.exports)) {
      assert.equal(
        typeof mod[exportName],
        expectedType,
        `Export "${exportName}" in ${spec.path} should be typeof "${expectedType}"`,
      );
    }
  });
}
