import { DEFAULT_AVATAR_SETTINGS } from "./lib/avatar-settings.js";
import {
  generateShader,
  getSessionLlmUsage,
  testLlmConnection,
} from "./lib/llm/shader-llm-client.js";
import { sanitizeGenerationPromptMode } from "./lib/llm/shader-prompt.js";
import {
  getWebExtApi,
  loadLlmConfig,
  loadStoredAvatarSettings,
  loadStoredAvatarSettingsWithMeta,
  saveCustomGenState,
  saveStoredAvatarSettings,
  subscribeAvatarSettingsChanges,
  syncCustomCallSiteContentScripts,
  updateExtensionBadge,
} from "./lib/extension/webext-api.js";

const ext = getWebExtApi();
/** @type {{ requestId: string, controller: AbortController } | null} */
let activeJob = null;

async function initDefaultsAndBadge() {
  if (!ext?.storage) return;
  const loaded = await loadStoredAvatarSettingsWithMeta();
  const settings = loaded.found
    ? loaded.settings
    : await saveStoredAvatarSettings(DEFAULT_AVATAR_SETTINGS);
  await updateExtensionBadge(settings.enabled);
}

if (ext?.runtime?.onInstalled) {
  ext.runtime.onInstalled.addListener(() => {
    void initDefaultsAndBadge();
    void syncCustomCallSiteContentScripts();
  });
}

if (ext?.runtime?.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    void initDefaultsAndBadge();
    void syncCustomCallSiteContentScripts();
  });
}

if (ext?.permissions?.onRemoved && typeof ext.permissions.onRemoved.addListener === "function") {
  ext.permissions.onRemoved.addListener(() => {
    void syncCustomCallSiteContentScripts();
  });
}

subscribeAvatarSettingsChanges((next) => {
  void updateExtensionBadge(next.enabled);
});

async function handleGenerateOrRepair(message, isRepair) {
  if (activeJob) {
    activeJob.controller.abort();
    activeJob = null;
  }
  const requestId = typeof message.requestId === "string" && message.requestId
    ? message.requestId
    : `gen-${Date.now()}`;
  const prompt = typeof message.prompt === "string" ? message.prompt : "";
  const attempt = typeof message.attempt === "number" ? message.attempt : 1;
  const incomingRefinedPrompt = typeof message.refinedPrompt === "string"
    ? message.refinedPrompt
    : "";
  const controller = new AbortController();
  activeJob = { requestId, controller };
  let stageSaveChain = Promise.resolve();

  const persistStage = (stage) => {
    if (controller.signal.aborted || activeJob?.requestId !== requestId) return;
    stageSaveChain = stageSaveChain
      .then(() => {
        if (controller.signal.aborted || activeJob?.requestId !== requestId) return;
        return saveCustomGenState({
          status: stage,
          requestId,
          attempt,
          error: "",
          candidateGlsl: "",
          prompt,
        });
      })
      .catch(() => {});
  };

  try {
    const config = await loadLlmConfig();
    const promptMode = message.promptMode !== undefined
      ? sanitizeGenerationPromptMode(message.promptMode)
      : sanitizeGenerationPromptMode((await loadStoredAvatarSettings()).custom.promptMode);
    await saveCustomGenState({
      status: isRepair ? "repairing" : "refining",
      requestId,
      attempt,
      error: "",
      candidateGlsl: "",
      prompt,
    });

    let result = await generateShader({
      config,
      prompt,
      refinedPrompt: isRepair ? incomingRefinedPrompt : "",
      promptMode,
      onStageChange: persistStage,
      repairContext: isRepair
        ? {
          brokenGlsl: String(message.brokenGlsl ?? ""),
          compilerError: String(message.compilerError ?? ""),
          attempt,
        }
        : null,
      signal: controller.signal,
    });

    let effectiveRefinedPrompt = typeof result.refinedPrompt === "string" && result.refinedPrompt
      ? result.refinedPrompt
      : incomingRefinedPrompt;

    await stageSaveChain;

    if (
      !isRepair &&
      !result.ok &&
      result.code === "INVALID_GLSL" &&
      result.rawGlsl &&
      !controller.signal.aborted
    ) {
      await saveCustomGenState({
        status: "repairing",
        requestId,
        attempt: 1,
        error: result.error,
        candidateGlsl: "",
        prompt,
      });
      result = await generateShader({
        config,
        prompt,
        refinedPrompt: effectiveRefinedPrompt,
        promptMode,
        onStageChange: persistStage,
        repairContext: {
          brokenGlsl: result.rawGlsl,
          compilerError: result.error,
          attempt: 1,
        },
        signal: controller.signal,
      });
      await stageSaveChain;
      if (typeof result.refinedPrompt === "string" && result.refinedPrompt) {
        effectiveRefinedPrompt = result.refinedPrompt;
      }
    }

    if (activeJob?.requestId === requestId) {
      activeJob = null;
    }

    if (result.ok) {
      await saveCustomGenState({
        status: "ready",
        requestId,
        attempt,
        error: "",
        candidateGlsl: result.glsl,
        prompt,
      });
      return {
        ok: true,
        glsl: result.glsl,
        refinedPrompt: effectiveRefinedPrompt,
        requestId,
        sessionUsage: getSessionLlmUsage(),
      };
    }

    if (result.code === "ABORTED") {
      if (!activeJob) {
        await saveCustomGenState({
          status: "idle",
          requestId: "",
          attempt: 0,
          error: "",
          candidateGlsl: "",
          prompt,
        });
      }
      return {
        ok: false,
        code: "ABORTED",
        error: result.error,
        requestId,
        sessionUsage: getSessionLlmUsage(),
      };
    }

    await saveCustomGenState({
      status: "error",
      requestId,
      attempt,
      error: result.error,
      candidateGlsl: "",
      prompt,
    });
    return {
      ok: false,
      code: result.code,
      error: result.error,
      requestId,
      limitReached: Boolean(result.limitReached),
      retryAfterSeconds: result.retryAfterSeconds ?? null,
      provider: result.provider,
      model: result.model,
      sessionUsage: getSessionLlmUsage(),
    };
  } catch (err) {
    if (activeJob?.requestId === requestId) {
      activeJob = null;
    }
    const msg = err && typeof err === "object" && "message" in err
      ? String(err.message)
      : "Generation failed.";
    await saveCustomGenState({
      status: "error",
      requestId,
      attempt,
      error: msg,
      candidateGlsl: "",
      prompt,
    });
    return { ok: false, code: "INTERNAL", error: msg, requestId };
  }
}

if (ext?.runtime?.onMessage) {
  ext.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message.type !== "string") return false;

    const replyError = (err, fallback) => {
      const msg = err && typeof err === "object" && "message" in err
        ? String(err.message)
        : fallback;
      sendResponse({ ok: false, code: "INTERNAL", error: msg });
    };

    if (message.type === "GENERATE_CUSTOM_SHADER") {
      void handleGenerateOrRepair(message, false)
        .then((resp) => sendResponse(resp))
        .catch((err) => replyError(err, "Generation failed."));
      return true;
    }

    if (message.type === "REPAIR_CUSTOM_SHADER") {
      void handleGenerateOrRepair(message, true)
        .then((resp) => sendResponse(resp))
        .catch((err) => replyError(err, "Repair failed."));
      return true;
    }

    if (message.type === "CANCEL_CUSTOM_SHADER") {
      if (activeJob) {
        activeJob.controller.abort();
        activeJob = null;
      }
      void Promise.resolve()
        .then(() =>
          saveCustomGenState({
            status: "idle",
            requestId: "",
            attempt: 0,
            error: "",
            candidateGlsl: "",
          })
        )
        .then(() => sendResponse({ ok: true }))
        .catch((err) => replyError(err, "Failed to cancel custom shader generation."));
      return true;
    }

    if (message.type === "TEST_LLM_CONNECTION") {
      void (async () => {
        const config = message.config ?? (await loadLlmConfig());
        const res = await testLlmConnection({ config });
        return { ...res, sessionUsage: getSessionLlmUsage() };
      })()
        .then((res) => sendResponse(res))
        .catch((err) => replyError(err, "Connection test failed."));
      return true;
    }

    if (message.type === "GET_LLM_SESSION_USAGE") {
      void Promise.resolve()
        .then(() => sendResponse({ ok: true, sessionUsage: getSessionLlmUsage() }))
        .catch((err) => replyError(err, "Failed to read session LLM usage."));
      return true;
    }

    if (message.type === "SYNC_CUSTOM_CALL_SITES") {
      void Promise.resolve()
        .then(() => syncCustomCallSiteContentScripts())
        .then((res) => sendResponse(res))
        .catch((err) => replyError(err, "Failed to sync custom call sites."));
      return true;
    }

    return false;
  });
}
