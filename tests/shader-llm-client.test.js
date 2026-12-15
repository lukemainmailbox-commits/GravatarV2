import assert from "node:assert/strict";
import {
  buildProviderRequest,
  generateShader,
  testLlmConnection,
} from "../src/llm/shader-llm-client.js";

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
    msgs
  );
  assert.match(gem.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/);
  assert.equal(/** @type {any} */ (gem.init.headers)["x-goog-api-key"], "gem-key");

  const gemMigrated = buildProviderRequest(
    { provider: "gemini", apiKey: "gem-key", model: "gemini-2.5-flash" },
    msgs
  );
  assert.match(gemMigrated.url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent$/);

  const oai = buildProviderRequest(
    { provider: "openai", apiKey: "oai-key", model: "gpt-4o-mini" },
    msgs
  );
  assert.equal(oai.url, "https://api.openai.com/v1/chat/completions");
  assert.equal(/** @type {any} */ (oai.init.headers).Authorization, "Bearer oai-key");

  const ant = buildProviderRequest(
    { provider: "anthropic", apiKey: "ant-key", model: "claude-3-5-sonnet-latest" },
    msgs
  );
  assert.equal(ant.url, "https://api.anthropic.com/v1/messages");
  assert.equal(/** @type {any} */ (ant.init.headers)["x-api-key"], "ant-key");

  const ollama = buildProviderRequest(
    { provider: "custom", endpointUrl: "http://localhost:11434/v1", model: "llama3.1", apiKey: "" },
    msgs
  );
  assert.equal(ollama.url, "http://localhost:11434/v1/chat/completions");
  assert.equal(/** @type {any} */ (ollama.init.headers).Authorization, undefined);
});

Deno.test("buildProviderRequest rejects missing API keys for cloud providers and insecure non-localhost HTTP", () => {
  assert.throws(
    () => buildProviderRequest({ provider: "gemini", apiKey: "" }, { system: "s", user: "u" }),
    /API key/i
  );
  assert.throws(
    () => buildProviderRequest({ provider: "custom", endpointUrl: "http://example.com/v1" }, { system: "s", user: "u" }),
    /https:\/\//i
  );
});

Deno.test("generateShader handles happy path for all providers and strips markdown fences", async () => {
  const responses = [
    {
      provider: "gemini",
      apiKey: "k1",
      body: { candidates: [{ content: { parts: [{ text: "```glsl\n" + VALID_SHADER + "\n```" }] } }] },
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
    fetchFn: async () => new Response(JSON.stringify({ error: { message: "Bad key" } }), { status: 401 }),
  });
  assert.equal(authRes.ok, false);
  if (!authRes.ok) assert.equal(authRes.code, "AUTH");

  const rateRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    fetchFn: async () => new Response(JSON.stringify({ error: { message: "Slow down" } }), { status: 429 }),
  });
  assert.equal(rateRes.ok, false);
  if (!rateRes.ok) assert.equal(rateRes.code, "RATE_LIMIT");

  const errRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    fetchFn: async () => new Response(JSON.stringify({ error: { message: "Server down" } }), { status: 500 }),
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
    fetchFn: async () => new Response(JSON.stringify({ choices: [{ message: { content: "" } }] }), { status: 200 }),
  });
  assert.equal(emptyRes.ok, false);
  if (!emptyRes.ok) assert.equal(emptyRes.code, "EMPTY_RESPONSE");

  const badGlslRes = await generateShader({
    config: baseCfg,
    prompt: "Neon owl",
    fetchFn: async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: "void main() {}" } }] }), { status: 200 }),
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
