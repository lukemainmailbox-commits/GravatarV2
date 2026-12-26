import assert from "node:assert/strict";
import {
  buildProviderRequest,
  createLlmRequestPacer,
  createLlmSessionUsageTracker,
  CUSTOM_MODEL_OPTION_VALUE,
  extractTextFromProviderResponse,
  generateShader,
  getModelOptionsForEndpoint,
  getSessionLlmUsage,
  LLM_PROVIDERS,
  MIN_LLM_REQUEST_PAUSE_MS,
  refineShaderPrompt,
  resetLlmRequestPacer,
  resetSessionLlmUsage,
  sanitizeLlmConfig,
  suggestFallbackModels,
  testLlmConnection,
} from "../src/llm/shader-llm-client.js";
import {
  CHARACTER_REFINEMENT_SYSTEM_PROMPT,
  CHARACTER_SHADER_SYSTEM_PROMPT,
  SCENE_REFINEMENT_SYSTEM_PROMPT,
  SCENE_SHADER_SYSTEM_PROMPT,
} from "../src/llm/shader-prompt.js";

const NO_PAUSE_PACER = createLlmRequestPacer({ minPauseMs: 0 });

const VALID_SHADER = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform float u_time;
out vec4 fragColor;
void main() {
  fragColor = vec4(0.2, 0.7, 0.9 + 0.1 * sin(u_time), 1.0);
}
`;

Deno.test("LLM_PROVIDERS exposes updated defaults and BYOK setup metadata", () => {
  assert.equal(
    LLM_PROVIDERS.gemini.defaultEndpoint,
    "https://generativelanguage.googleapis.com/v1beta",
  );
  assert.equal(LLM_PROVIDERS.gemini.defaultModel, "gemini-3.5-flash-lite");
  assert.match(LLM_PROVIDERS.gemini.label, /Recommended/);
  assert.match(LLM_PROVIDERS.gemini.label, /Free Tier/);
  assert.equal(LLM_PROVIDERS.gemini.keyUrl, "https://aistudio.google.com/app/apikey");
  assert.equal(LLM_PROVIDERS.gemini.hintUrl, "https://aistudio.google.com/rate-limit");
  assert.ok(LLM_PROVIDERS.gemini.keyLinkLabel.length > 0);
  assert.ok(LLM_PROVIDERS.gemini.hintLinkLabel && LLM_PROVIDERS.gemini.hintLinkLabel.length > 0);
  assert.ok(LLM_PROVIDERS.gemini.setupSteps.length >= 3);
  assert.ok(LLM_PROVIDERS.gemini.hint.length > 0);
  assert.match(LLM_PROVIDERS.gemini.hint, /gemini-3\.8-flash/);
  assert.match(LLM_PROVIDERS.gemini.hint, /gemini-4-hydrogen/);

  assert.equal(LLM_PROVIDERS.openai.defaultEndpoint, "https://api.openai.com/v1");
  assert.equal(LLM_PROVIDERS.openai.defaultModel, "gpt-6-luna");
  assert.equal(LLM_PROVIDERS.openai.keyUrl, "https://platform.openai.com/api-keys");

  assert.equal(LLM_PROVIDERS.anthropic.defaultEndpoint, "https://api.anthropic.com/v1/messages");
  assert.equal(LLM_PROVIDERS.anthropic.defaultModel, "claude-haiku-5-5");
  assert.equal(LLM_PROVIDERS.anthropic.keyUrl, "https://console.anthropic.com/settings/keys");

  assert.equal(LLM_PROVIDERS.custom.defaultEndpoint, "http://localhost:11434/v1");
  assert.equal(LLM_PROVIDERS.custom.defaultModel, "qwen2.5-coder");
  assert.equal(LLM_PROVIDERS.custom.keyUrl, "https://ollama.com/library/qwen2.5-coder");
});

Deno.test("sanitizeLlmConfig migrates retired models while preserving active and custom choices", () => {
  for (
    const retired of [
      "gemini-2.5-flash",
      "gemini-2.0-flash",
      "gemini-1.5-flash",
      "gemini-1.5-pro",
      "models/gemini-2.5-flash",
    ]
  ) {
    assert.equal(
      sanitizeLlmConfig({ provider: "gemini", model: retired }).model,
      "gemini-3.5-flash-lite",
    );
  }
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: "gemini-4-hydrogen" }).model,
    "gemini-4-hydrogen",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: "gemini-3.5-flash-lite" }).model,
    "gemini-3.5-flash-lite",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: "gemini-3.8-flash" }).model,
    "gemini-3.8-flash",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: "models/gemini-4-hydrogen" }).model,
    "gemini-4-hydrogen",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: "models/" }).model,
    "gemini-3.5-flash-lite",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: "" }).model,
    "gemini-3.5-flash-lite",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "gemini", model: 123 }).model,
    "gemini-3.5-flash-lite",
  );

  assert.equal(sanitizeLlmConfig({ provider: "openai", model: "gpt-4o-mini" }).model, "gpt-6-luna");
  assert.equal(
    sanitizeLlmConfig({ provider: "openai", model: "gpt-4.1-mini" }).model,
    "gpt-4.1-mini",
  );

  for (
    const retired of [
      "claude-3-5-sonnet-latest",
      "claude-3-5-sonnet-20241022",
      "claude-3-5-sonnet-20240620",
    ]
  ) {
    assert.equal(
      sanitizeLlmConfig({ provider: "anthropic", model: retired }).model,
      "claude-haiku-5-5",
    );
  }
  assert.equal(
    sanitizeLlmConfig({ provider: "anthropic", model: "claude-sonnet-5-6" }).model,
    "claude-sonnet-5-6",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "anthropic", model: "claude-opus-5-6" }).model,
    "claude-opus-5-6",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "anthropic", model: "" }).model,
    "claude-haiku-5-5",
  );
  assert.equal(
    sanitizeLlmConfig({ provider: "anthropic", model: 123 }).model,
    "claude-haiku-5-5",
  );

  assert.equal(sanitizeLlmConfig({ provider: "custom", model: "llama3.1" }).model, "llama3.1");
  assert.equal(sanitizeLlmConfig({ provider: "custom", model: "mistral" }).model, "mistral");
  assert.equal(
    sanitizeLlmConfig({ provider: "custom", model: "my-fine-tune" }).model,
    "my-fine-tune",
  );
  assert.equal(sanitizeLlmConfig({ provider: "custom", model: "   " }).model, "qwen2.5-coder");
});

Deno.test("buildProviderRequest constructs requests for Gemini, OpenAI, Anthropic, and custom/Ollama endpoints", () => {
  const msgs = { system: "sys", user: "usr" };

  const gem = buildProviderRequest(
    { provider: "gemini", apiKey: "gem-key", model: "" },
    msgs,
  );
  assert.match(
    gem.url,
    /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/,
  );
  assert.equal(/** @type {any} */ (gem.init.headers)["x-goog-api-key"], "gem-key");

  const gemPrefixed = buildProviderRequest(
    { provider: "gemini", apiKey: "gem-key", model: "models/gemini-3.5-flash-lite" },
    msgs,
  );
  assert.match(
    gemPrefixed.url,
    /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/,
  );
  assert.equal(gemPrefixed.url.includes("models%2F"), false);

  const gemMigrated = buildProviderRequest(
    { provider: "gemini", apiKey: "gem-key", model: "gemini-2.5-flash" },
    msgs,
  );
  assert.match(
    gemMigrated.url,
    /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/,
  );

  const oai = buildProviderRequest(
    { provider: "openai", apiKey: "oai-key", model: "gpt-6-luna" },
    msgs,
  );
  assert.equal(oai.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(/** @type {any} */ (oai.init.headers).Authorization, "Bearer oai-key");

  const ant = buildProviderRequest(
    { provider: "anthropic", apiKey: "ant-key", model: "claude-haiku-5-5" },
    msgs,
  );
  assert.equal(ant.url, "https://api.anthropic.com/v1/messages");
  assert.equal(/** @type {any} */ (ant.init.headers)["x-api-key"], "ant-key");

  const ollama = buildProviderRequest(
    {
      provider: "custom",
      endpointUrl: "http://localhost:11434/v1",
      model: "qwen2.5-coder",
      apiKey: "",
    },
    msgs,
  );
  assert.equal(ollama.url, "http://localhost:11434/v1/chat/completions");
  assert.equal(/** @type {any} */ (ollama.init.headers).Authorization, undefined);
});

Deno.test("buildProviderRequest gates Gemini thinkingConfig, omits reasoning temperature on OpenAI, and uses neutral missing-key copy", () => {
  const msgs = { system: "sys", user: "usr" };

  for (
    const model of [
      "gemini-3.5-flash-lite",
      "gemini-4-hydrogen",
      "gemini-3.8-flash",
      "gemini-helium",
    ]
  ) {
    const req = buildProviderRequest(
      { provider: "gemini", apiKey: "k", model },
      msgs,
      { maxTokens: 2048, thinkingLevel: "LOW" },
    );
    const body = JSON.parse(String(req.init.body));
    assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: "LOW" });
    assert.equal(body.generationConfig.maxOutputTokens, 2048);
  }

  for (const model of ["gemma-3-27b-it", "gemini-2.9-exp"]) {
    const req = buildProviderRequest(
      { provider: "gemini", apiKey: "k", model },
      msgs,
      { maxTokens: 2048, thinkingLevel: "LOW" },
    );
    const body = JSON.parse(String(req.init.body));
    assert.equal(body.generationConfig.thinkingConfig, undefined);
  }

  for (const model of ["gpt-6-luna", "gpt-5-mini", "o1", "o3-mini", "o4-mini"]) {
    const req = buildProviderRequest(
      { provider: "openai", apiKey: "k", model },
      msgs,
      { maxTokens: 1024, temperature: 0.65 },
    );
    const body = JSON.parse(String(req.init.body));
    assert.equal(body.max_completion_tokens, 1024);
    assert.equal("max_tokens" in body, false);
    assert.equal("temperature" in body, false);
  }

  for (const model of ["gpt-4.1-mini", "gpt-4o"]) {
    const req = buildProviderRequest(
      { provider: "openai", apiKey: "k", model },
      msgs,
      { maxTokens: 1024, temperature: 0.65 },
    );
    const body = JSON.parse(String(req.init.body));
    assert.equal(body.max_completion_tokens, 1024);
    assert.equal("max_tokens" in body, false);
    assert.equal(body.temperature, 0.65);
  }

  const customReq = buildProviderRequest(
    { provider: "custom", endpointUrl: "http://localhost:11434/v1", model: "qwen2.5-coder" },
    msgs,
    { maxTokens: 1024, temperature: 0.65 },
  );
  const customBody = JSON.parse(String(customReq.init.body));
  assert.equal(customBody.max_tokens, 1024);
  assert.equal("max_completion_tokens" in customBody, false);
  assert.equal(customBody.temperature, 0.65);

  assert.throws(
    () => buildProviderRequest({ provider: "gemini", apiKey: "" }, msgs),
    (err) => {
      assert.equal(/** @type {any} */ (err).code, "CONFIG_ERROR");
      assert.match(String(err), /Add one in LLM Setup\./);
      assert.equal(String(err).includes("Setup & Privacy"), false);
      return true;
    },
  );
});

Deno.test("Gemini thought filtering, MAX_TOKENS error, and token budgets behave as expected", async () => {
  assert.equal(
    extractTextFromProviderResponse("gemini", {
      candidates: [{
        content: {
          parts: [
            { thought: true, text: "internal reasoning" },
            { text: "Visible output" },
          ],
        },
      }],
    }),
    "Visible output",
  );
  assert.equal(
    extractTextFromProviderResponse("gemini", {
      candidates: [{
        content: {
          parts: [{ thought: true, text: "only thoughts" }],
        },
      }],
    }),
    "",
  );

  let testBody = null;
  const connRes = await testLlmConnection({
    config: { provider: "gemini", apiKey: "gem-key" },
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async (_url, init) => {
      testBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "OK" }] } }] }),
        { status: 200 },
      );
    },
  });
  assert.equal(connRes.ok, true);
  assert.equal(testBody.generationConfig.maxOutputTokens, 256);
  assert.deepEqual(testBody.generationConfig.thinkingConfig, { thinkingLevel: "LOW" });

  const genBodies = [];
  const genRes = await generateShader({
    config: { provider: "gemini", apiKey: "gem-key" },
    prompt: "Crystal orb",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async (_url, init) => {
      genBodies.push(JSON.parse(String(init?.body ?? "{}")));
      const text = genBodies.length === 1 ? "Glowing crystal orb." : VALID_SHADER;
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] }),
        { status: 200 },
      );
    },
  });
  assert.equal(genRes.ok, true);
  assert.equal(genBodies[0].generationConfig.maxOutputTokens, 2048);
  assert.deepEqual(genBodies[0].generationConfig.thinkingConfig, { thinkingLevel: "LOW" });
  assert.equal(genBodies[1].generationConfig.maxOutputTokens, 8192);
  assert.deepEqual(genBodies[1].generationConfig.thinkingConfig, { thinkingLevel: "MEDIUM" });

  let repairBody = null;
  const repairRes = await generateShader({
    config: { provider: "gemini", apiKey: "gem-key" },
    prompt: "Crystal orb",
    requestPacer: NO_PAUSE_PACER,
    repairContext: {
      brokenGlsl: "#version 300 es\nvoid main(){}",
      compilerError: "syntax error",
      attempt: 1,
    },
    fetchFn: async (_url, init) => {
      repairBody = JSON.parse(String(init?.body ?? "{}"));
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: VALID_SHADER }] } }] }),
        { status: 200 },
      );
    },
  });
  assert.equal(repairRes.ok, true);
  assert.equal(repairBody.generationConfig.maxOutputTokens, 8192);
  assert.deepEqual(repairBody.generationConfig.thinkingConfig, { thinkingLevel: "MEDIUM" });

  const thoughtOnlyRes = await testLlmConnection({
    config: { provider: "gemini", apiKey: "gem-key" },
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          candidates: [{
            content: { parts: [{ thought: true, text: "thinking..." }] },
          }],
        }),
        { status: 200 },
      ),
  });
  assert.equal(thoughtOnlyRes.ok, false);
  if (!thoughtOnlyRes.ok) assert.equal(thoughtOnlyRes.code, "EMPTY_RESPONSE");

  const maxTokensRes = await testLlmConnection({
    config: { provider: "gemini", apiKey: "gem-key" },
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          candidates: [{
            finishReason: "MAX_TOKENS",
            content: { parts: [] },
          }],
        }),
        { status: 200 },
      ),
  });
  assert.equal(maxTokensRes.ok, false);
  if (!maxTokensRes.ok) {
    assert.equal(maxTokensRes.code, "EMPTY_RESPONSE");
    assert.match(maxTokensRes.error, /output\/thinking token limit/i);
  }
});

Deno.test("buildProviderRequest rejects missing API keys for cloud providers and insecure non-localhost HTTP", () => {
  assert.throws(
    () => buildProviderRequest({ provider: "gemini", apiKey: "" }, { system: "s", user: "u" }),
    /API key/i,
  );
  assert.throws(
    () =>
      buildProviderRequest({ provider: "custom", endpointUrl: "http://example.com/v1" }, {
        system: "s",
        user: "u",
      }),
    /https:\/\//i,
  );
});

Deno.test("generateShader handles happy path for all providers and strips markdown fences", async () => {
  const responses = [
    {
      provider: "gemini",
      apiKey: "k1",
      body: {
        candidates: [{ content: { parts: [{ text: "```glsl\n" + VALID_SHADER + "\n```" }] } }],
      },
    },
    {
      provider: "openai",
      apiKey: "k2",
      body: { choices: [{ message: { content: VALID_SHADER } }] },
    },
    {
      provider: "anthropic",
      apiKey: "k3",
      body: { content: [{ type: "text", text: "```glsl\n" + VALID_SHADER + "\n```" }] },
    },
    {
      provider: "custom",
      endpointUrl: "http://127.0.0.1:11434/v1",
      apiKey: "",
      body: { message: { content: VALID_SHADER } },
    },
  ];

  for (const spec of responses) {
    const res = await generateShader({
      config: spec,
      prompt: "Glowing crystal orb",
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async () =>
        new Response(JSON.stringify(spec.body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.match(res.glsl, /^#version 300 es/);
    }
  }
});

Deno.test("generateShader normalizes 401/429/500, network, malformed JSON, empty output, invalid GLSL, and abort/timeout", async () => {
  const baseCfg = { provider: "openai", apiKey: "test-key" };

  const authRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: "Bad key" } }), { status: 401 }),
  });
  assert.equal(authRes.ok, false);
  if (!authRes.ok) assert.equal(authRes.code, "AUTH");

  const rateRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: "Slow down" } }), { status: 429 }),
  });
  assert.equal(rateRes.ok, false);
  if (!rateRes.ok) assert.equal(rateRes.code, "RATE_LIMIT");

  const errRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: "Server down" } }), { status: 500 }),
  });
  assert.equal(errRes.ok, false);
  if (!errRes.ok) assert.equal(errRes.code, "HTTP_ERROR");

  const netRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () => {
      throw new Error("ECONNREFUSED");
    },
  });
  assert.equal(netRes.ok, false);
  if (!netRes.ok) assert.equal(netRes.code, "NETWORK");

  const badJsonRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () => new Response("{not-json", { status: 200 }),
  });
  assert.equal(badJsonRes.ok, false);
  if (!badJsonRes.ok) assert.equal(badJsonRes.code, "INVALID_RESPONSE");

  const emptyRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), { status: 200 }),
  });
  assert.equal(emptyRes.ok, false);
  if (!emptyRes.ok) assert.equal(emptyRes.code, "EMPTY_RESPONSE");

  const badGlslRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "void main() {}" } }] }), {
        status: 200,
      }),
  });
  assert.equal(badGlslRes.ok, false);
  if (!badGlslRes.ok) {
    assert.equal(badGlslRes.code, "INVALID_GLSL");
    assert.equal(badGlslRes.rawGlsl, "void main() {}");
  }

  const ac = new AbortController();
  ac.abort();
  const abortRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    signal: ac.signal,
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () => new Response("{}", { status: 200 }),
  });
  assert.equal(abortRes.ok, false);
  if (!abortRes.ok) assert.equal(abortRes.code, "ABORTED");

  const connOk = await testLlmConnection({
    config: baseCfg,
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), { status: 200 }),
  });
  assert.equal(connOk.ok, true);
});

Deno.test("refineShaderPrompt builds Stage 1 requests across providers and normalizes sad paths", async () => {
  const brief = "Geometric cyan fox emblem with calm breathing rim glow and clear camera center.";
  const providerSpecs = [
    {
      config: { provider: "gemini", apiKey: "k1" },
      body: { candidates: [{ content: { parts: [{ text: brief }] } }] },
      check(payload) {
        assert.equal(payload.systemInstruction.parts[0].text, CHARACTER_REFINEMENT_SYSTEM_PROMPT);
        assert.equal(payload.generationConfig.maxOutputTokens, 2048);
        assert.deepEqual(payload.generationConfig.thinkingConfig, { thinkingLevel: "LOW" });
        assert.equal(payload.generationConfig.temperature, 0.65);
      },
    },
    {
      config: { provider: "openai", apiKey: "k2" },
      body: { choices: [{ message: { content: brief } }] },
      check(payload) {
        assert.equal(payload.messages[0].content, CHARACTER_REFINEMENT_SYSTEM_PROMPT);
        assert.equal(payload.max_completion_tokens, 1024);
        assert.equal("max_tokens" in payload, false);
        assert.equal("temperature" in payload, false);
      },
    },
    {
      config: { provider: "anthropic", apiKey: "k3" },
      body: { content: [{ type: "text", text: brief }] },
      check(payload) {
        assert.equal(payload.system, CHARACTER_REFINEMENT_SYSTEM_PROMPT);
        assert.equal(payload.max_tokens, 1024);
        assert.equal(payload.temperature, 0.65);
      },
    },
    {
      config: { provider: "custom", endpointUrl: "http://127.0.0.1:11434/v1", apiKey: "" },
      body: { message: { content: brief } },
      check(payload) {
        assert.equal(payload.messages[0].content, CHARACTER_REFINEMENT_SYSTEM_PROMPT);
        assert.equal(payload.max_tokens, 1024);
        assert.equal(payload.temperature, 0.65);
      },
    },
  ];

  for (const spec of providerSpecs) {
    let capturedBody = null;
    const res = await refineShaderPrompt({
      config: spec.config,
      prompt: "Neon fox",
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async (_url, init) => {
        capturedBody = JSON.parse(String(init?.body ?? "{}"));
        return new Response(JSON.stringify(spec.body), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.refinedPrompt, brief);
      assert.equal(res.rawText, brief);
    }
    spec.check(capturedBody);
  }

  // Empty/whitespace prompt fails without calling fetchFn
  let emptyFetchCalls = 0;
  const emptyPromptRes = await refineShaderPrompt({
    config: { provider: "openai", apiKey: "k" },
    prompt: "   ",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () => {
      emptyFetchCalls++;
      return new Response("{}", { status: 200 });
    },
  });
  assert.equal(emptyPromptRes.ok, false);
  if (!emptyPromptRes.ok) assert.equal(emptyPromptRes.code, "CONFIG_ERROR");
  assert.equal(emptyFetchCalls, 0);

  const baseCfg = { provider: "openai", apiKey: "test-key" };

  const emptyResp = await refineShaderPrompt({
    config: baseCfg,
    prompt: "Fox",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), { status: 200 }),
  });
  assert.equal(emptyResp.ok, false);
  if (!emptyResp.ok) assert.equal(emptyResp.code, "EMPTY_RESPONSE");

  const glslResp = await refineShaderPrompt({
    config: baseCfg,
    prompt: "Fox",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: VALID_SHADER } }] }), {
        status: 200,
      }),
  });
  assert.equal(glslResp.ok, false);
  if (!glslResp.ok) assert.equal(glslResp.code, "INVALID_REFINED_PROMPT");

  for (const [status, expectedCode] of [[401, "AUTH"], [429, "RATE_LIMIT"], [500, "HTTP_ERROR"]]) {
    const res = await refineShaderPrompt({
      config: baseCfg,
      prompt: "Fox",
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async () => new Response(JSON.stringify({ error: { message: "err" } }), { status }),
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, expectedCode);
  }

  const netRes = await refineShaderPrompt({
    config: baseCfg,
    prompt: "Fox",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () => {
      throw new Error("Offline");
    },
  });
  assert.equal(netRes.ok, false);
  if (!netRes.ok) assert.equal(netRes.code, "NETWORK");

  const badJsonRes = await refineShaderPrompt({
    config: baseCfg,
    prompt: "Fox",
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () => new Response("{bad", { status: 200 }),
  });
  assert.equal(badJsonRes.ok, false);
  if (!badJsonRes.ok) assert.equal(badJsonRes.code, "INVALID_RESPONSE");

  const timeoutRes = await refineShaderPrompt({
    config: baseCfg,
    prompt: "Fox",
    timeoutMs: 1000,
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () => {
      const err = new Error("Aborted");
      err.name = "AbortError";
      throw err;
    },
  });
  assert.equal(timeoutRes.ok, false);
  if (!timeoutRes.ok) assert.equal(timeoutRes.code, "TIMEOUT");

  const ac = new AbortController();
  ac.abort();
  const abortRes = await refineShaderPrompt({
    config: baseCfg,
    prompt: "Fox",
    signal: ac.signal,
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () => new Response("{}", { status: 200 }),
  });
  assert.equal(abortRes.ok, false);
  if (!abortRes.ok) assert.equal(abortRes.code, "ABORTED");
});

Deno.test("generateShader runs two-stage refinement, graceful fallback, abort guard, repair bypass, and skipRefinement", async () => {
  const baseCfg = { provider: "openai", apiKey: "test-key" };
  const brief = "Bold cybernetic fox mask with smooth cyan breathing rim glow.";

  // 1. Happy path: 2 sequential calls, stage transitions, dual tags, refinedPrompt returned
  {
    const bodies = [];
    const stages = [];
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      onStageChange: (stage) => stages.push(stage),
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        bodies.push(body);
        const text = bodies.length === 1 ? brief : VALID_SHADER;
        return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.deepEqual(stages, ["refining", "generating"]);
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0].messages[0].content, CHARACTER_REFINEMENT_SYSTEM_PROMPT);
    assert.equal(bodies[0].max_completion_tokens, 1024);
    assert.equal("temperature" in bodies[0], false);
    assert.equal(bodies[1].messages[0].content, CHARACTER_SHADER_SYSTEM_PROMPT);
    assert.equal(bodies[1].max_completion_tokens, 8192);
    assert.equal("temperature" in bodies[1], false);
    assert.match(
      bodies[1].messages[1].content,
      /<avatar_description>\nNeon fox\n<\/avatar_description>/,
    );
    assert.match(bodies[1].messages[1].content, /<refined_prompt>\nBold cybernetic fox mask/);
    if (res.ok) assert.equal(res.refinedPrompt, brief);
  }

  // 2. Stage 2 INVALID_GLSL preserves refinedPrompt for repair
  {
    let calls = 0;
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async () => {
        calls++;
        const text = calls === 1 ? brief : "void main() {}";
        return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.code, "INVALID_GLSL");
      assert.equal(res.refinedPrompt, brief);
    }
  }

  // 3. Soft Stage 1 failures fall back gracefully without <refined_prompt>
  for (const badStage1 of ["", VALID_SHADER]) {
    const bodies = [];
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        bodies.push(body);
        const text = bodies.length === 1 ? badStage1 : VALID_SHADER;
        return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(bodies.length, 2);
    assert.equal(bodies[1].messages[1].content.includes("<refined_prompt>"), false);
    if (res.ok) assert.equal(res.refinedPrompt, "");
  }

  // 4. Fatal Stage 1 errors stop immediately after 1 call (0 for missing API key / CONFIG_ERROR)
  const fatalCases = [
    {
      config: { provider: "openai", apiKey: "" },
      expectedCode: "CONFIG_ERROR",
      expectedCalls: 0,
      fn: async () => new Response("{}", { status: 200 }),
    },
    {
      config: baseCfg,
      expectedCode: "AUTH",
      expectedCalls: 1,
      fn: async () => new Response(JSON.stringify({ error: { message: "bad" } }), { status: 401 }),
    },
    {
      config: baseCfg,
      expectedCode: "RATE_LIMIT",
      expectedCalls: 1,
      fn: async () => new Response(JSON.stringify({ error: { message: "slow" } }), { status: 429 }),
    },
    {
      config: baseCfg,
      expectedCode: "HTTP_ERROR",
      expectedCalls: 1,
      fn: async () => new Response(JSON.stringify({ error: { message: "err" } }), { status: 500 }),
    },
    {
      config: baseCfg,
      expectedCode: "INVALID_RESPONSE",
      expectedCalls: 1,
      fn: async () => new Response("{bad", { status: 200 }),
    },
    {
      config: baseCfg,
      expectedCode: "NETWORK",
      expectedCalls: 1,
      fn: async () => {
        throw new Error("boom");
      },
    },
    {
      config: baseCfg,
      expectedCode: "TIMEOUT",
      expectedCalls: 1,
      fn: async () => {
        const err = new Error("Aborted");
        err.name = "AbortError";
        throw err;
      },
    },
  ];
  for (const tc of fatalCases) {
    let calls = 0;
    const res = await generateShader({
      config: tc.config,
      prompt: "Neon fox",
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async () => {
        calls++;
        return await tc.fn();
      },
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, tc.expectedCode);
    assert.equal(calls, tc.expectedCalls);
  }

  // 5. Abort during Stage 1 stops before Stage 2
  {
    const ac = new AbortController();
    let calls = 0;
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      signal: ac.signal,
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async () => {
        calls++;
        ac.abort();
        return new Response(JSON.stringify({ choices: [{ message: { content: brief } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "ABORTED");
    assert.equal(calls, 1);
  }

  // 6. repairContext bypasses Stage 1 and forwards refinedPrompt
  {
    const bodies = [];
    const stages = [];
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      refinedPrompt: brief,
      onStageChange: (stage) => stages.push(stage),
      requestPacer: NO_PAUSE_PACER,
      repairContext: {
        brokenGlsl: "#version 300 es\nvoid main() {}",
        compilerError: "syntax error",
        attempt: 1,
      },
      fetchFn: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify({ choices: [{ message: { content: VALID_SHADER } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(bodies.length, 1);
    assert.equal(bodies[0].max_completion_tokens, 8192);
    assert.equal("temperature" in bodies[0], false);
    assert.deepEqual(stages, ["repairing"]);
    assert.match(bodies[0].messages[1].content, /<refined_prompt>\nBold cybernetic fox mask/);
  }

  // 7. skipRefinement bypasses Stage 1 while still running Stage 2
  {
    const bodies = [];
    const stages = [];
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      skipRefinement: true,
      onStageChange: (stage) => stages.push(stage),
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify({ choices: [{ message: { content: VALID_SHADER } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(bodies.length, 1);
    assert.equal(bodies[0].max_completion_tokens, 8192);
    assert.equal("temperature" in bodies[0], false);
    assert.deepEqual(stages, ["generating"]);
    assert.equal(bodies[0].messages[0].content, CHARACTER_SHADER_SYSTEM_PROMPT);
  }

  // 8. Non-reasoning OpenAI model preserves temperature for both stages
  {
    const bodies = [];
    const res = await generateShader({
      config: { provider: "openai", apiKey: "test-key", model: "gpt-4.1-mini" },
      prompt: "Neon fox",
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        bodies.push(body);
        const text = bodies.length === 1 ? brief : VALID_SHADER;
        return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(bodies[0].max_completion_tokens, 1024);
    assert.equal(bodies[0].temperature, 0.65);
    assert.equal(bodies[1].max_completion_tokens, 8192);
    assert.equal(bodies[1].temperature, 0.35);
  }
});

Deno.test("LLM_PROVIDERS.models, CUSTOM_MODEL_OPTION_VALUE, and getModelOptionsForEndpoint expose curated tiered presets", () => {
  assert.equal(CUSTOM_MODEL_OPTION_VALUE, "__custom__");

  const expectedByProvider = {
    gemini: [
      ["gemini-3.5-flash-lite", "free"],
      ["gemini-3.8-flash", "free"],
      ["gemini-4-hydrogen", "free"],
      ["gemini-4-neon", "balanced"],
      ["gemini-4-carbon", "flagship"],
    ],
    openai: [
      ["gpt-6-luna", "low-cost"],
      ["gpt-5-nano", "low-cost"],
      ["gpt-5-mini", "low-cost"],
      ["gpt-6-sol", "balanced"],
      ["gpt-6-astra", "flagship"],
    ],
    anthropic: [
      ["claude-haiku-5-5", "low-cost"],
      ["claude-sonnet-5-6", "balanced"],
      ["claude-opus-5-6", "flagship"],
    ],
    custom: [
      ["qwen2.5-coder", "local"],
      ["qwen2.5-coder:14b", "local"],
      ["qwen3-coder:30b", "local"],
      ["deepseek-r1:8b", "local"],
      ["llama3.1", "local"],
    ],
  };

  for (const [providerId, expected] of Object.entries(expectedByProvider)) {
    const meta = LLM_PROVIDERS[providerId];
    assert.equal(meta.models[0].id, meta.defaultModel);
    assert.deepEqual(
      meta.models.map((m) => [m.id, m.tier]),
      expected,
    );
    const resolved = getModelOptionsForEndpoint(providerId, meta.defaultEndpoint);
    assert.deepEqual(
      resolved.map((m) => [m.id, m.tier]),
      expected,
    );
    assert.equal(resolved.some((m) => m.id === CUSTOM_MODEL_OPTION_VALUE), false);
  }

  for (const m of LLM_PROVIDERS.gemini.models) {
    assert.match(m.id, /^gemini-(?:3|4|helium)/i);
  }
  for (const m of LLM_PROVIDERS.openai.models) {
    assert.match(m.id, /^(?:o[134]|gpt-5|gpt-6)/i);
  }

  const expectedOpenRouter = [
    ["google/gemini-3.5-flash-lite", "low-cost"],
    ["openai/gpt-6-luna", "low-cost"],
    ["anthropic/claude-haiku-5-5", "low-cost"],
    ["qwen/qwen3-coder", "low-cost"],
    ["google/gemini-4-hydrogen", "balanced"],
    ["anthropic/claude-sonnet-5-6", "balanced"],
    ["openai/gpt-6-sol", "balanced"],
  ];
  for (const url of ["https://openrouter.ai/api/v1", "https://api.openrouter.ai/v1"]) {
    const opts = getModelOptionsForEndpoint("custom", url);
    assert.deepEqual(
      opts.map((m) => [m.id, m.tier]),
      expectedOpenRouter,
    );
    assert.equal(opts.some((m) => m.id === CUSTOM_MODEL_OPTION_VALUE), false);
  }

  // Malformed/empty/null endpointUrl and unknown provider fall back cleanly
  assert.deepEqual(
    getModelOptionsForEndpoint("custom", "not a url").map((m) => m.id),
    LLM_PROVIDERS.custom.models.map((m) => m.id),
  );
  assert.deepEqual(
    getModelOptionsForEndpoint("custom", "").map((m) => m.id),
    LLM_PROVIDERS.custom.models.map((m) => m.id),
  );
  assert.deepEqual(
    getModelOptionsForEndpoint("custom", /** @type {any} */ (null)).map((m) => m.id),
    LLM_PROVIDERS.custom.models.map((m) => m.id),
  );
  assert.deepEqual(
    getModelOptionsForEndpoint("unknown-provider", "https://example.com").map((m) => m.id),
    LLM_PROVIDERS.gemini.models.map((m) => m.id),
  );
});

Deno.test("suggestFallbackModels excludes current model, ranks by tier, and deprioritizes rate-limited models", () => {
  const geminiSuggestions = suggestFallbackModels(
    "gemini",
    "gemini-3.5-flash-lite",
    "",
    null,
  );
  assert.equal(geminiSuggestions.some((m) => m.id === "gemini-3.5-flash-lite"), false);
  assert.deepEqual(
    geminiSuggestions.map((m) => m.id),
    ["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-4-neon", "gemini-4-carbon"],
  );

  // Leading models/ prefix is normalized
  const prefixed = suggestFallbackModels("gemini", "models/gemini-3.5-flash-lite");
  assert.equal(prefixed.some((m) => m.id === "gemini-3.5-flash-lite"), false);

  assert.equal(suggestFallbackModels("gemini", "gemini-4-hydrogen")[0].id, "gemini-3.5-flash-lite");

  // Anthropic puts balanced sonnet ahead of flagship opus when low-cost haiku is current
  const anthSuggestions = suggestFallbackModels("anthropic", "claude-haiku-5-5");
  assert.equal(anthSuggestions.some((m) => m.id === "claude-haiku-5-5"), false);
  assert.deepEqual(
    anthSuggestions.map((m) => m.id),
    ["claude-sonnet-5-6", "claude-opus-5-6"],
  );

  // Deprioritize models that already hit rate limits in the current session
  const withLimits = suggestFallbackModels("gemini", "gemini-3.5-flash-lite", "", {
    totalRequests: 5,
    byModel: [
      {
        provider: "gemini",
        model: "gemini-3.8-flash",
        requests: 2,
        succeeded: 0,
        rateLimited: 2,
        lastStatus: "rate_limited",
        lastLimitReason: "Rate limit exceeded (429)",
        retryAfterSeconds: 30,
        lastRequestAt: 1,
      },
    ],
    lastRateLimited: null,
  });
  assert.equal(withLimits[0].id, "gemini-4-hydrogen");
  assert.equal(withLimits.at(-1)?.id, "gemini-3.8-flash");
});

Deno.test("createLlmSessionUsageTracker, getSessionLlmUsage, and resetSessionLlmUsage track attempts strictly in memory", async () => {
  resetSessionLlmUsage();
  assert.equal(getSessionLlmUsage().totalRequests, 0);
  assert.deepEqual(getSessionLlmUsage().byModel, []);
  assert.equal(getSessionLlmUsage().lastRateLimited, null);

  // Default module tracker records testLlmConnection
  const defaultOk = await testLlmConnection({
    config: { provider: "openai", apiKey: "k", model: "gpt-6-luna" },
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), { status: 200 }),
  });
  assert.equal(defaultOk.ok, true);
  assert.equal(getSessionLlmUsage().totalRequests, 1);
  assert.equal(getSessionLlmUsage().byModel[0].model, "gpt-6-luna");
  assert.equal(getSessionLlmUsage().byModel[0].succeeded, 1);
  resetSessionLlmUsage();
  assert.equal(getSessionLlmUsage().totalRequests, 0);

  // Injectable tracker isolates state from default module tracker
  const tracker = createLlmSessionUsageTracker();
  for (let i = 0; i < 12; i++) {
    const res = await testLlmConnection({
      config: { provider: "gemini", apiKey: "k", model: "gemini-4-hydrogen" },
      usageTracker: tracker,
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async () =>
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: "OK" }] } }] }),
          { status: 200 },
        ),
    });
    assert.equal(res.ok, true);
  }
  const highSnap = tracker.getSnapshot();
  assert.equal(highSnap.totalRequests, 12);
  assert.equal(highSnap.byModel[0].requests, 12);
  assert.equal(highSnap.byModel[0].succeeded, 12);
  assert.equal(highSnap.byModel[0].rateLimited, 0);
  assert.equal(highSnap.byModel[0].lastStatus, "ok");
  assert.equal(highSnap.lastRateLimited, null);
  assert.equal(getSessionLlmUsage().totalRequests, 0);

  // Regular 401/500 errors increment requests with lastStatus "error" and rateLimited 0
  await testLlmConnection({
    config: { provider: "openai", apiKey: "k", model: "gpt-5-nano" },
    usageTracker: tracker,
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 }),
  });
  await testLlmConnection({
    config: { provider: "openai", apiKey: "k", model: "gpt-5-nano" },
    usageTracker: tracker,
    requestPacer: NO_PAUSE_PACER,
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 }),
  });
  const errEntry = tracker.getSnapshot().byModel.find((e) => e.model === "gpt-5-nano");
  assert.ok(errEntry);
  assert.equal(errEntry.requests, 2);
  assert.equal(errEntry.succeeded, 0);
  assert.equal(errEntry.rateLimited, 0);
  assert.equal(errEntry.lastStatus, "error");
  assert.equal(tracker.getSnapshot().lastRateLimited, null);

  tracker.reset();
  assert.equal(tracker.getSnapshot().totalRequests, 0);
});

Deno.test("executeLlmRequest detects canonical 429/529/402 and structured rate-limit payloads and parses Retry-After safely", async () => {
  // HTTP 429 with numeric Retry-After
  {
    const tracker = createLlmSessionUsageTracker();
    const res = await generateShader({
      config: { provider: "gemini", apiKey: "k", model: "gemini-4-hydrogen" },
      prompt: "Neon fox",
      usageTracker: tracker,
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async () =>
        new Response(JSON.stringify({ error: { message: "Quota hit" } }), {
          status: 429,
          headers: { "Retry-After": "30" },
        }),
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.code, "RATE_LIMIT");
      assert.equal(res.limitReached, true);
      assert.equal(res.retryAfterSeconds, 30);
      assert.equal(res.provider, "gemini");
      assert.equal(res.model, "gemini-4-hydrogen");
    }
    const snap = tracker.getSnapshot();
    assert.equal(snap.lastRateLimited?.provider, "gemini");
    assert.equal(snap.lastRateLimited?.model, "gemini-4-hydrogen");
    assert.equal(snap.lastRateLimited?.retryAfterSeconds, 30);
    assert.equal(snap.byModel[0].rateLimited, 1);
    assert.equal(snap.byModel[0].lastStatus, "rate_limited");
  }

  const canonicalCases = [
    {
      label: "HTTP 529 Anthropic overloaded",
      config: { provider: "anthropic", apiKey: "k", model: "claude-sonnet-5-6" },
      status: 529,
      body: { error: { message: "Overloaded" } },
      retryAfter: "15",
      expectedRetry: 15,
    },
    {
      label: "HTTP 402 OpenRouter credit limit",
      config: {
        provider: "custom",
        endpointUrl: "https://openrouter.ai/api/v1",
        apiKey: "k",
        model: "qwen/qwen3-coder",
      },
      status: 402,
      body: { error: { message: "Insufficient credits" } },
      retryAfter: null,
      expectedRetry: null,
    },
    {
      label: "Gemini RESOURCE_EXHAUSTED on non-429",
      config: { provider: "gemini", apiKey: "k", model: "gemini-4-hydrogen" },
      status: 403,
      body: { error: { status: "RESOURCE_EXHAUSTED", message: "Quota exhausted" } },
      retryAfter: "not-a-number",
      expectedRetry: null,
    },
    {
      label: "OpenAI rate_limit_exceeded code on non-429",
      config: { provider: "openai", apiKey: "k", model: "gpt-6-luna" },
      status: 500,
      body: { error: { code: "rate_limit_exceeded", message: "Too fast" } },
      retryAfter: "-5",
      expectedRetry: null,
    },
    {
      label: "OpenAI insufficient_quota code",
      config: { provider: "openai", apiKey: "k", model: "gpt-6-luna" },
      status: 400,
      body: { error: { code: "insufficient_quota", message: "Quota exceeded" } },
      retryAfter: "Wed, 21 Oct 2026 07:28:00 GMT",
      expectedRetry: null,
    },
    {
      label: "OpenAI insufficient_quota type",
      config: { provider: "openai", apiKey: "k", model: "gpt-6-luna" },
      status: 400,
      body: { error: { type: "insufficient_quota", message: "Quota exceeded" } },
      retryAfter: null,
      expectedRetry: null,
    },
    {
      label: "Anthropic rate_limit_error type",
      config: { provider: "anthropic", apiKey: "k", model: "claude-sonnet-5-6" },
      status: 400,
      body: { error: { type: "rate_limit_error", message: "Rate limited" } },
      retryAfter: null,
      expectedRetry: null,
    },
    {
      label: "Anthropic overloaded_error type",
      config: { provider: "anthropic", apiKey: "k", model: "claude-sonnet-5-6" },
      status: 503,
      body: { error: { type: "overloaded_error", message: "Overloaded" } },
      retryAfter: null,
      expectedRetry: null,
    },
  ];

  for (const tc of canonicalCases) {
    const tracker = createLlmSessionUsageTracker();
    const headers = tc.retryAfter ? { "Retry-After": tc.retryAfter } : undefined;
    const res = await testLlmConnection({
      config: tc.config,
      usageTracker: tracker,
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async () => new Response(JSON.stringify(tc.body), { status: tc.status, headers }),
    });
    assert.equal(res.ok, false, tc.label);
    if (!res.ok) {
      assert.equal(res.code, "RATE_LIMIT", tc.label);
      assert.equal(res.limitReached, true, tc.label);
      assert.equal(res.retryAfterSeconds, tc.expectedRetry, tc.label);
      assert.equal(res.provider, tc.config.provider, tc.label);
      assert.equal(res.model, tc.config.model, tc.label);
    }
    assert.equal(tracker.getSnapshot().byModel[0].rateLimited, 1, tc.label);
  }
});

Deno.test("createLlmRequestPacer enforces minimum cooldown, handles boundaries, abort, clock jumps, and config sanitization", async () => {
  assert.equal(MIN_LLM_REQUEST_PAUSE_MS, 1500);

  let now = 1000;
  /** @type {number[]} */
  const sleeps = [];
  const pacer = createLlmRequestPacer({
    nowFn: () => now,
    sleepFn: async (ms) => {
      sleeps.push(ms);
      now += ms;
    },
  });

  // First request does not pause
  assert.equal(await pacer.waitBeforeRequest(), true);
  assert.deepEqual(sleeps, []);

  // Immediate next request after response waits full 1500ms
  pacer.markResponseReceived();
  assert.equal(await pacer.waitBeforeRequest(), true);
  assert.deepEqual(sleeps, [1500]);
  assert.equal(now, 2500);

  // Partial elapsed time (600ms) pauses only remaining 900ms
  pacer.markResponseReceived();
  now += 600;
  assert.equal(await pacer.waitBeforeRequest(), true);
  assert.deepEqual(sleeps, [1500, 900]);
  assert.equal(now, 4000);

  // Elapsed time at/above boundary does not pause
  pacer.markResponseReceived();
  now += 1500;
  assert.equal(await pacer.waitBeforeRequest(), true);
  pacer.markResponseReceived();
  now += 2500;
  assert.equal(await pacer.waitBeforeRequest(), true);
  assert.deepEqual(sleeps, [1500, 900]);

  // Backwards clock jump clamps elapsed to 0 and pauses at most minPauseMs
  pacer.markResponseReceived();
  now -= 500;
  assert.equal(await pacer.waitBeforeRequest(), true);
  assert.deepEqual(sleeps, [1500, 900, 1500]);
  assert.equal(await pacer.waitBeforeRequest(), true);
  assert.deepEqual(sleeps, [1500, 900, 1500]);

  // Large backwards clock jump exceeding minPauseMs pauses only once
  {
    let clock = 20000;
    /** @type {number[]} */
    const jumpSleeps = [];
    const jumpPacer = createLlmRequestPacer({
      nowFn: () => clock,
      sleepFn: async (ms) => {
        jumpSleeps.push(ms);
        clock += ms;
      },
    });
    jumpPacer.markResponseReceived();
    clock -= 10000;
    assert.equal(await jumpPacer.waitBeforeRequest(), true);
    assert.deepEqual(jumpSleeps, [1500]);
  }

  // reset() clears cooldown
  pacer.markResponseReceived();
  pacer.reset();
  assert.equal(await pacer.waitBeforeRequest(), true);
  assert.deepEqual(sleeps, [1500, 900, 1500]);

  // Already-aborted signal returns false without sleeping
  pacer.markResponseReceived();
  const preAborted = new AbortController();
  preAborted.abort();
  assert.equal(await pacer.waitBeforeRequest(preAborted.signal), false);
  assert.deepEqual(sleeps, [1500, 900, 1500]);

  // Negative minPauseMs clamps to 0; NaN and undefined fall back to 1500
  const clampedSleeps = [];
  const negativePacer = createLlmRequestPacer({
    minPauseMs: -250,
    nowFn: () => now,
    sleepFn: async (ms) => {
      clampedSleeps.push(ms);
    },
  });
  negativePacer.markResponseReceived();
  assert.equal(await negativePacer.waitBeforeRequest(), true);
  assert.deepEqual(clampedSleeps, []);

  for (const rawPause of [Number.NaN, undefined]) {
    let clock = 0;
    const fallbackSleeps = [];
    const fallbackPacer = createLlmRequestPacer({
      minPauseMs: rawPause,
      nowFn: () => clock,
      sleepFn: async (ms) => {
        fallbackSleeps.push(ms);
        clock += ms;
      },
    });
    fallbackPacer.markResponseReceived();
    assert.equal(await fallbackPacer.waitBeforeRequest(), true);
    assert.deepEqual(fallbackSleeps, [1500]);
  }

  // Aborting during real defaultSleep resolves promptly and clears timer
  const realPacer = createLlmRequestPacer({ minPauseMs: 60000 });
  realPacer.markResponseReceived();
  const ac = new AbortController();
  const waitPromise = realPacer.waitBeforeRequest(ac.signal);
  queueMicrotask(() => ac.abort());
  assert.equal(await waitPromise, false);
});

Deno.test("generateShader enforces 1.5s pauses across refine, generate, repairs, soft fallback, CONFIG_ERROR, abort, and reset", async () => {
  const baseCfg = { provider: "openai", apiKey: "test-key" };
  const brief = "Geometric cyan fox emblem with smooth breathing rim glow.";

  // Full chain: refine -> generate -> repair #1 -> repair #2
  {
    let now = 0;
    /** @type {number[]} */
    const sleeps = [];
    /** @type {number[]} */
    const requestStarts = [];
    const responseDurations = [400, 800, 800, 300];
    const responseTexts = [brief, VALID_SHADER, VALID_SHADER, VALID_SHADER];
    let callIdx = 0;
    const pacer = createLlmRequestPacer({
      nowFn: () => now,
      sleepFn: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });
    const fetchFn = async () => {
      const idx = callIdx++;
      requestStarts.push(now);
      now += responseDurations[idx];
      return new Response(
        JSON.stringify({ choices: [{ message: { content: responseTexts[idx] } }] }),
        { status: 200 },
      );
    };

    const genRes = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      requestPacer: pacer,
      fetchFn,
    });
    assert.equal(genRes.ok, true);

    // Simulate 250ms local compile time before repair #1
    now += 250;
    const repair1 = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      refinedPrompt: brief,
      repairContext: {
        brokenGlsl: "#version 300 es\nvoid main(){}",
        compilerError: "error 1",
        attempt: 1,
      },
      requestPacer: pacer,
      fetchFn,
    });
    assert.equal(repair1.ok, true);

    // Simulate 100ms local compile time before repair #2
    now += 100;
    const repair2 = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      refinedPrompt: brief,
      repairContext: {
        brokenGlsl: "#version 300 es\nvoid main(){}",
        compilerError: "error 2",
        attempt: 2,
      },
      requestPacer: pacer,
      fetchFn,
    });
    assert.equal(repair2.ok, true);

    assert.deepEqual(requestStarts, [0, 1900, 4200, 6500]);
    assert.deepEqual(sleeps, [1500, 1250, 1400]);
  }

  // Soft Stage 1 fallback (EMPTY_RESPONSE) still pauses 1500ms before Stage 2
  {
    let now = 0;
    /** @type {number[]} */
    const sleeps = [];
    let calls = 0;
    const pacer = createLlmRequestPacer({
      nowFn: () => now,
      sleepFn: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      requestPacer: pacer,
      fetchFn: async () => {
        calls++;
        const text = calls === 1 ? "" : VALID_SHADER;
        return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(calls, 2);
    assert.deepEqual(sleeps, [1500]);
  }

  // CONFIG_ERROR returns immediately without waiting or marking a response timestamp
  {
    let now = 0;
    /** @type {number[]} */
    const sleeps = [];
    const pacer = createLlmRequestPacer({
      nowFn: () => now,
      sleepFn: async (ms) => {
        sleeps.push(ms);
        now += ms;
      },
    });
    const missingKeyRes = await generateShader({
      config: { provider: "openai", apiKey: "" },
      prompt: "Neon fox",
      requestPacer: pacer,
      fetchFn: async () => new Response("{}", { status: 200 }),
    });
    assert.equal(missingKeyRes.ok, false);
    if (!missingKeyRes.ok) assert.equal(missingKeyRes.code, "CONFIG_ERROR");

    const nextRes = await testLlmConnection({
      config: baseCfg,
      requestPacer: pacer,
      fetchFn: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
          status: 200,
        }),
    });
    assert.equal(nextRes.ok, true);
    assert.deepEqual(sleeps, []);
  }

  // Aborting during pause between Stage 1 and Stage 2 stops before Stage 2
  {
    let now = 0;
    let calls = 0;
    const ac = new AbortController();
    const tracker = createLlmSessionUsageTracker();
    const pacer = createLlmRequestPacer({
      nowFn: () => now,
      sleepFn: async (ms) => {
        now += ms;
        ac.abort();
      },
    });
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      signal: ac.signal,
      usageTracker: tracker,
      requestPacer: pacer,
      fetchFn: async () => {
        calls++;
        return new Response(JSON.stringify({ choices: [{ message: { content: brief } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "ABORTED");
    assert.equal(calls, 1);
    assert.equal(tracker.getSnapshot().totalRequests, 1);
  }

  // resetLlmRequestPacer clears default module-level pacer state cleanly
  resetLlmRequestPacer();
  const quickRes = await testLlmConnection({
    config: baseCfg,
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "OK" } }] }), {
        status: 200,
      }),
  });
  assert.equal(quickRes.ok, true);
  resetLlmRequestPacer();
});

Deno.test("createLlmRequestPacer invokes onWaitStart once per active wait and skips non-waiting paths", async () => {
  let now = 1000;
  /** @type {number[]} */
  const waits = [];
  /** @type {string[]} */
  const events = [];
  const pacer = createLlmRequestPacer({
    nowFn: () => now,
    sleepFn: async (ms) => {
      events.push(`sleep:${ms}`);
      now += ms;
    },
  });

  // First request (lastResponseAt === null) never notifies
  assert.equal(await pacer.waitBeforeRequest(null, (ms) => waits.push(ms)), true);
  assert.deepEqual(waits, []);

  // Full 1500ms cooldown invokes onWaitStart(1500) before sleepFn runs
  pacer.markResponseReceived();
  assert.equal(
    await pacer.waitBeforeRequest(null, (ms) => {
      events.push(`wait:${ms}`);
      waits.push(ms);
    }),
    true,
  );
  assert.deepEqual(waits, [1500]);
  assert.deepEqual(events, ["wait:1500", "sleep:1500"]);

  // Partial elapsed time (600ms) invokes onWaitStart(900)
  pacer.markResponseReceived();
  now += 600;
  assert.equal(await pacer.waitBeforeRequest(null, (ms) => waits.push(ms)), true);
  assert.deepEqual(waits, [1500, 900]);

  // Elapsed >= minPauseMs never notifies
  pacer.markResponseReceived();
  now += 1500;
  assert.equal(await pacer.waitBeforeRequest(null, (ms) => waits.push(ms)), true);
  pacer.markResponseReceived();
  now += 2500;
  assert.equal(await pacer.waitBeforeRequest(null, (ms) => waits.push(ms)), true);
  assert.deepEqual(waits, [1500, 900]);

  // Already-aborted signal never notifies
  pacer.markResponseReceived();
  const ac = new AbortController();
  ac.abort();
  assert.equal(await pacer.waitBeforeRequest(ac.signal, (ms) => waits.push(ms)), false);
  assert.deepEqual(waits, [1500, 900]);

  // minPauseMs <= 0 never notifies
  const noPause = createLlmRequestPacer({ minPauseMs: 0, nowFn: () => now });
  noPause.markResponseReceived();
  assert.equal(await noPause.waitBeforeRequest(null, (ms) => waits.push(ms)), true);
  assert.deepEqual(waits, [1500, 900]);

  // Early wake causing a second sleep loop still notifies onWaitStart only once
  {
    let clock = 0;
    let sleepCalls = 0;
    /** @type {number[]} */
    const earlyWaits = [];
    const earlyPacer = createLlmRequestPacer({
      minPauseMs: 1500,
      nowFn: () => clock,
      sleepFn: async () => {
        sleepCalls++;
        clock += sleepCalls === 1 ? 500 : 1000;
      },
    });
    earlyPacer.markResponseReceived();
    assert.equal(await earlyPacer.waitBeforeRequest(null, (ms) => earlyWaits.push(ms)), true);
    assert.equal(sleepCalls, 2);
    assert.deepEqual(earlyWaits, [1500]);
  }
});

Deno.test("generateShader and refineShaderPrompt emit accurate sleeping and active stage transitions", async () => {
  const baseCfg = { provider: "openai", apiKey: "test-key" };
  const brief = "Geometric cyan fox emblem with smooth breathing rim glow.";

  const makeClockPacer = (onSleep = null) => {
    let now = 0;
    const pacer = createLlmRequestPacer({
      minPauseMs: 1500,
      nowFn: () => now,
      sleepFn: async (ms) => {
        now += ms;
        onSleep?.(ms);
      },
    });
    return pacer;
  };

  // Happy: refine -> sleep -> generate -> sleep -> repair
  {
    const pacer = makeClockPacer();
    const stages = [];
    let call = 0;
    const fetchFn = async () => {
      call++;
      const text = call === 1 ? brief : VALID_SHADER;
      return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
        status: 200,
      });
    };

    const genRes = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      onStageChange: (stage) => stages.push(stage),
      requestPacer: pacer,
      fetchFn,
    });
    assert.equal(genRes.ok, true);
    assert.deepEqual(stages, ["refining", "sleeping", "generating"]);

    const repairStages = [];
    const repairRes = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      refinedPrompt: brief,
      repairContext: {
        brokenGlsl: "#version 300 es\nvoid main(){}",
        compilerError: "syntax error",
        attempt: 1,
      },
      onStageChange: (stage) => repairStages.push(stage),
      requestPacer: pacer,
      fetchFn,
    });
    assert.equal(repairRes.ok, true);
    assert.deepEqual(repairStages, ["sleeping", "repairing"]);
  }

  // Happy: soft Stage 1 fallbacks (EMPTY_RESPONSE and INVALID_REFINED_PROMPT)
  for (const badStage1 of ["", VALID_SHADER]) {
    const pacer = makeClockPacer();
    const stages = [];
    let call = 0;
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      onStageChange: (stage) => stages.push(stage),
      requestPacer: pacer,
      fetchFn: async () => {
        call++;
        const text = call === 1 ? badStage1 : VALID_SHADER;
        return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.deepEqual(stages, ["refining", "sleeping", "generating"]);
  }

  // Happy: back-to-back generation within 1.5s emits leading sleeping
  {
    const pacer = makeClockPacer();
    pacer.markResponseReceived();
    const stages = [];
    let call = 0;
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      onStageChange: (stage) => stages.push(stage),
      requestPacer: pacer,
      fetchFn: async () => {
        call++;
        const text = call === 1 ? brief : VALID_SHADER;
        return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.deepEqual(stages, ["sleeping", "refining", "sleeping", "generating"]);
  }

  // Happy: skipRefinement with hot pacer emits ["sleeping", "generating"]
  {
    const pacer = makeClockPacer();
    pacer.markResponseReceived();
    const stages = [];
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      skipRefinement: true,
      onStageChange: (stage) => stages.push(stage),
      requestPacer: pacer,
      fetchFn: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: VALID_SHADER } }] }), {
          status: 200,
        }),
    });
    assert.equal(res.ok, true);
    assert.deepEqual(stages, ["sleeping", "generating"]);
  }

  // Happy: direct refineShaderPrompt cold vs hot pacer
  {
    const coldPacer = makeClockPacer();
    const coldStages = [];
    const coldRes = await refineShaderPrompt({
      config: baseCfg,
      prompt: "Neon fox",
      onStageChange: (stage) => coldStages.push(stage),
      requestPacer: coldPacer,
      fetchFn: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: brief } }] }), {
          status: 200,
        }),
    });
    assert.equal(coldRes.ok, true);
    assert.deepEqual(coldStages, ["refining"]);

    const hotStages = [];
    const hotRes = await refineShaderPrompt({
      config: baseCfg,
      prompt: "Neon fox",
      onStageChange: (stage) => hotStages.push(stage),
      requestPacer: coldPacer,
      fetchFn: async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: brief } }] }), {
          status: 200,
        }),
    });
    assert.equal(hotRes.ok, true);
    assert.deepEqual(hotStages, ["sleeping", "refining"]);
  }

  // Sad: abort during sleep between Stage 1 and Stage 2
  {
    const ac = new AbortController();
    const pacer = makeClockPacer(() => ac.abort());
    const stages = [];
    let calls = 0;
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      signal: ac.signal,
      onStageChange: (stage) => stages.push(stage),
      requestPacer: pacer,
      fetchFn: async () => {
        calls++;
        return new Response(JSON.stringify({ choices: [{ message: { content: brief } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "ABORTED");
    assert.equal(calls, 1);
    assert.deepEqual(stages, ["refining", "sleeping"]);
  }

  // Sad: abort during pre-repair sleep emits ["sleeping"] only
  {
    const ac = new AbortController();
    const pacer = makeClockPacer(() => ac.abort());
    pacer.markResponseReceived();
    const stages = [];
    let calls = 0;
    const res = await generateShader({
      config: baseCfg,
      prompt: "Neon fox",
      refinedPrompt: brief,
      repairContext: {
        brokenGlsl: "#version 300 es\nvoid main(){}",
        compilerError: "syntax error",
        attempt: 1,
      },
      signal: ac.signal,
      onStageChange: (stage) => stages.push(stage),
      requestPacer: pacer,
      fetchFn: async () => {
        calls++;
        return new Response("{}", { status: 200 });
      },
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "ABORTED");
    assert.equal(calls, 0);
    assert.deepEqual(stages, ["sleeping"]);
  }

  // Sad: CONFIG_ERROR emits no stages even when pacer is hot
  for (
    const badCfg of [
      { provider: "openai", apiKey: "" },
      { provider: "custom", endpointUrl: "http://example.com/v1" },
    ]
  ) {
    const pacer = makeClockPacer();
    pacer.markResponseReceived();
    const stages = [];
    const res = await generateShader({
      config: badCfg,
      prompt: "Neon fox",
      onStageChange: (stage) => stages.push(stage),
      requestPacer: pacer,
      fetchFn: async () => new Response("{}", { status: 200 }),
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, "CONFIG_ERROR");
    assert.deepEqual(stages, []);
  }
});

Deno.test("refineShaderPrompt routes promptMode to character or scene Stage 1 system prompt", async () => {
  const brief = "Synthwave horizon highway with glowing grid and sunset landmark.";
  const baseCfg = { provider: "openai", apiKey: "test-key" };

  for (
    const [promptMode, expectedSystem] of [
      ["scene", SCENE_REFINEMENT_SYSTEM_PROMPT],
      ["character", CHARACTER_REFINEMENT_SYSTEM_PROMPT],
      [undefined, CHARACTER_REFINEMENT_SYSTEM_PROMPT],
      ["basic", CHARACTER_REFINEMENT_SYSTEM_PROMPT],
      ["detailed", CHARACTER_REFINEMENT_SYSTEM_PROMPT],
      ["invalid", CHARACTER_REFINEMENT_SYSTEM_PROMPT],
      [null, CHARACTER_REFINEMENT_SYSTEM_PROMPT],
    ]
  ) {
    let capturedSystem = "";
    const res = await refineShaderPrompt({
      config: baseCfg,
      prompt: "Neon canyon highway",
      ...(promptMode === undefined ? {} : { promptMode: /** @type {any} */ (promptMode) }),
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        capturedSystem = body.messages[0].content;
        return new Response(JSON.stringify({ choices: [{ message: { content: brief } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(capturedSystem, expectedSystem);
  }
});

Deno.test("generateShader routes promptMode across Stage 1, Stage 2, and Stage 3 repairs for all providers", async () => {
  const brief = "Bold stylized scene or floating lantern with smooth rim glow.";
  const providerSpecs = [
    {
      config: { provider: "gemini", apiKey: "k1" },
      bodyFor: (text) => ({ candidates: [{ content: { parts: [{ text }] } }] }),
      getSystem: (body) => body.systemInstruction.parts[0].text,
    },
    {
      config: { provider: "openai", apiKey: "k2" },
      bodyFor: (text) => ({ choices: [{ message: { content: text } }] }),
      getSystem: (body) => body.messages[0].content,
    },
    {
      config: { provider: "anthropic", apiKey: "k3" },
      bodyFor: (text) => ({ content: [{ type: "text", text }] }),
      getSystem: (body) => body.system,
    },
    {
      config: { provider: "custom", endpointUrl: "http://127.0.0.1:11434/v1", apiKey: "" },
      bodyFor: (text) => ({ message: { content: text } }),
      getSystem: (body) => body.messages[0].content,
    },
  ];

  for (const spec of providerSpecs) {
    // "character" across all providers
    const characterBodies = [];
    const characterRes = await generateShader({
      config: spec.config,
      prompt: "Amber lantern",
      promptMode: "character",
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        characterBodies.push(body);
        const text = characterBodies.length === 1 ? brief : VALID_SHADER;
        return new Response(JSON.stringify(spec.bodyFor(text)), { status: 200 });
      },
    });
    assert.equal(characterRes.ok, true);
    assert.equal(characterBodies.length, 2);
    assert.equal(spec.getSystem(characterBodies[0]), CHARACTER_REFINEMENT_SYSTEM_PROMPT);
    assert.equal(spec.getSystem(characterBodies[1]), CHARACTER_SHADER_SYSTEM_PROMPT);

    // "scene" across all providers
    const sceneBodies = [];
    const sceneRes = await generateShader({
      config: spec.config,
      prompt: "Synthwave canyon",
      promptMode: "scene",
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}"));
        sceneBodies.push(body);
        const text = sceneBodies.length === 1 ? brief : VALID_SHADER;
        return new Response(JSON.stringify(spec.bodyFor(text)), { status: 200 });
      },
    });
    assert.equal(sceneRes.ok, true);
    assert.equal(sceneBodies.length, 2);
    assert.equal(spec.getSystem(sceneBodies[0]), SCENE_REFINEMENT_SYSTEM_PROMPT);
    assert.equal(spec.getSystem(sceneBodies[1]), SCENE_SHADER_SYSTEM_PROMPT);
  }

  const openaiCfg = { provider: "openai", apiKey: "test-key" };

  // skipRefinement respects both promptMode values and falls back legacy/invalid to character
  for (
    const [promptMode, expectedSystem] of [
      ["character", CHARACTER_SHADER_SYSTEM_PROMPT],
      ["scene", SCENE_SHADER_SYSTEM_PROMPT],
      ["basic", CHARACTER_SHADER_SYSTEM_PROMPT],
      ["detailed", CHARACTER_SHADER_SYSTEM_PROMPT],
      ["invalid", CHARACTER_SHADER_SYSTEM_PROMPT],
      [null, CHARACTER_SHADER_SYSTEM_PROMPT],
    ]
  ) {
    const bodies = [];
    const res = await generateShader({
      config: openaiCfg,
      prompt: "Amber lantern",
      skipRefinement: true,
      promptMode: /** @type {any} */ (promptMode),
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify({ choices: [{ message: { content: VALID_SHADER } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(bodies.length, 1);
    assert.equal(bodies[0].messages[0].content, expectedSystem);
  }

  // Repair skips Stage 1, forwards promptMode, and falls back omitted/legacy/invalid to character
  for (
    const [promptMode, expectedSystem] of [
      ["character", CHARACTER_SHADER_SYSTEM_PROMPT],
      ["scene", SCENE_SHADER_SYSTEM_PROMPT],
      [undefined, CHARACTER_SHADER_SYSTEM_PROMPT],
      ["basic", CHARACTER_SHADER_SYSTEM_PROMPT],
      ["detailed", CHARACTER_SHADER_SYSTEM_PROMPT],
      ["invalid", CHARACTER_SHADER_SYSTEM_PROMPT],
      [null, CHARACTER_SHADER_SYSTEM_PROMPT],
    ]
  ) {
    const bodies = [];
    const res = await generateShader({
      config: openaiCfg,
      prompt: "Amber lantern",
      ...(promptMode === undefined ? {} : { promptMode: /** @type {any} */ (promptMode) }),
      repairContext: {
        brokenGlsl: "#version 300 es\nvoid main(){}",
        compilerError: "syntax error",
        attempt: 1,
      },
      requestPacer: NO_PAUSE_PACER,
      fetchFn: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify({ choices: [{ message: { content: VALID_SHADER } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(bodies.length, 1);
    assert.equal(bodies[0].messages[0].content, expectedSystem);
  }
});
