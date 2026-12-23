import assert from "node:assert/strict";
import {
  buildProviderRequest,
  generateShader,
  refineShaderPrompt,
  testLlmConnection,
} from "../src/llm/shader-llm-client.js";
import { PROMPT_REFINEMENT_SYSTEM_PROMPT, SHADER_SYSTEM_PROMPT } from "../src/llm/shader-prompt.js";

const VALID_SHADER = `#version 300 es
precision highp float;
uniform vec2 u_resolution;
uniform float u_time;
out vec4 fragColor;
void main() {
  fragColor = vec4(0.2, 0.7, 0.9 + 0.1 * sin(u_time), 1.0);
}
`;

Deno.test("buildProviderRequest constructs requests for Gemini, OpenAI, Anthropic, and custom/Ollama endpoints", () => {
  const msgs = { system: "sys", user: "usr" };

  const gem = buildProviderRequest(
    { provider: "gemini", apiKey: "gem-key", model: "gemini-3.5-flash-lite" },
    msgs,
  );
  assert.match(
    gem.url,
    /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/,
  );
  assert.equal(/** @type {any} */ (gem.init.headers)["x-goog-api-key"], "gem-key");

  const gemMigrated = buildProviderRequest(
    { provider: "gemini", apiKey: "gem-key", model: "gemini-2.5-flash" },
    msgs,
  );
  assert.match(
    gemMigrated.url,
    /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/,
  );

  const oai = buildProviderRequest(
    { provider: "openai", apiKey: "oai-key", model: "gpt-4o-mini" },
    msgs,
  );
  assert.equal(oai.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(/** @type {any} */ (oai.init.headers).Authorization, "Bearer oai-key");

  const ant = buildProviderRequest(
    { provider: "anthropic", apiKey: "ant-key", model: "claude-3-5-sonnet-latest" },
    msgs,
  );
  assert.equal(ant.url, "https://api.anthropic.com/v1/messages");
  assert.equal(/** @type {any} */ (ant.init.headers)["x-api-key"], "ant-key");

  const ollama = buildProviderRequest(
    { provider: "custom", endpointUrl: "http://localhost:11434/v1", model: "llama3.1", apiKey: "" },
    msgs,
  );
  assert.equal(ollama.url, "http://localhost:11434/v1/chat/completions");
  assert.equal(/** @type {any} */ (ollama.init.headers).Authorization, undefined);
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
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: "Bad key" } }), { status: 401 }),
  });
  assert.equal(authRes.ok, false);
  if (!authRes.ok) assert.equal(authRes.code, "AUTH");

  const rateRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: "Slow down" } }), { status: 429 }),
  });
  assert.equal(rateRes.ok, false);
  if (!rateRes.ok) assert.equal(rateRes.code, "RATE_LIMIT");

  const errRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    fetchFn: async () =>
      new Response(JSON.stringify({ error: { message: "Server down" } }), { status: 500 }),
  });
  assert.equal(errRes.ok, false);
  if (!errRes.ok) assert.equal(errRes.code, "HTTP_ERROR");

  const netRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    fetchFn: async () => {
      throw new Error("ECONNREFUSED");
    },
  });
  assert.equal(netRes.ok, false);
  if (!netRes.ok) assert.equal(netRes.code, "NETWORK");

  const badJsonRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    fetchFn: async () => new Response("{not-json", { status: 200 }),
  });
  assert.equal(badJsonRes.ok, false);
  if (!badJsonRes.ok) assert.equal(badJsonRes.code, "INVALID_RESPONSE");

  const emptyRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), { status: 200 }),
  });
  assert.equal(emptyRes.ok, false);
  if (!emptyRes.ok) assert.equal(emptyRes.code, "EMPTY_RESPONSE");

  const badGlslRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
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
    fetchFn: async () => new Response("{}", { status: 200 }),
  });
  assert.equal(abortRes.ok, false);
  if (!abortRes.ok) assert.equal(abortRes.code, "ABORTED");

  const connOk = await testLlmConnection({
    config: baseCfg,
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
        assert.equal(payload.systemInstruction.parts[0].text, PROMPT_REFINEMENT_SYSTEM_PROMPT);
        assert.equal(payload.generationConfig.maxOutputTokens, 1024);
        assert.equal(payload.generationConfig.temperature, 0.65);
      },
    },
    {
      config: { provider: "openai", apiKey: "k2" },
      body: { choices: [{ message: { content: brief } }] },
      check(payload) {
        assert.equal(payload.messages[0].content, PROMPT_REFINEMENT_SYSTEM_PROMPT);
        assert.equal(payload.max_tokens, 1024);
        assert.equal(payload.temperature, 0.65);
      },
    },
    {
      config: { provider: "anthropic", apiKey: "k3" },
      body: { content: [{ type: "text", text: brief }] },
      check(payload) {
        assert.equal(payload.system, PROMPT_REFINEMENT_SYSTEM_PROMPT);
        assert.equal(payload.max_tokens, 1024);
        assert.equal(payload.temperature, 0.65);
      },
    },
    {
      config: { provider: "custom", endpointUrl: "http://127.0.0.1:11434/v1", apiKey: "" },
      body: { message: { content: brief } },
      check(payload) {
        assert.equal(payload.messages[0].content, PROMPT_REFINEMENT_SYSTEM_PROMPT);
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
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), { status: 200 }),
  });
  assert.equal(emptyResp.ok, false);
  if (!emptyResp.ok) assert.equal(emptyResp.code, "EMPTY_RESPONSE");

  const glslResp = await refineShaderPrompt({
    config: baseCfg,
    prompt: "Fox",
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
      fetchFn: async () => new Response(JSON.stringify({ error: { message: "err" } }), { status }),
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.code, expectedCode);
  }

  const netRes = await refineShaderPrompt({
    config: baseCfg,
    prompt: "Fox",
    fetchFn: async () => {
      throw new Error("Offline");
    },
  });
  assert.equal(netRes.ok, false);
  if (!netRes.ok) assert.equal(netRes.code, "NETWORK");

  const badJsonRes = await refineShaderPrompt({
    config: baseCfg,
    prompt: "Fox",
    fetchFn: async () => new Response("{bad", { status: 200 }),
  });
  assert.equal(badJsonRes.ok, false);
  if (!badJsonRes.ok) assert.equal(badJsonRes.code, "INVALID_RESPONSE");

  const timeoutRes = await refineShaderPrompt({
    config: baseCfg,
    prompt: "Fox",
    timeoutMs: 1000,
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
    assert.equal(bodies[0].messages[0].content, PROMPT_REFINEMENT_SYSTEM_PROMPT);
    assert.equal(bodies[0].temperature, 0.65);
    assert.equal(bodies[1].messages[0].content, SHADER_SYSTEM_PROMPT);
    assert.equal(bodies[1].temperature, 0.35);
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
    assert.equal(bodies[0].temperature, 0.35);
    assert.deepEqual(stages, []);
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
      fetchFn: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify({ choices: [{ message: { content: VALID_SHADER } }] }), {
          status: 200,
        });
      },
    });
    assert.equal(res.ok, true);
    assert.equal(bodies.length, 1);
    assert.equal(bodies[0].temperature, 0.35);
    assert.deepEqual(stages, ["generating"]);
    assert.equal(bodies[0].messages[0].content, SHADER_SYSTEM_PROMPT);
  }
});
