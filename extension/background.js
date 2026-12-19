import { DEFAULT_AVATAR_SETTINGS } from "./lib/avatar-settings.js";
import { generateShader, testLlmConnection } from "./lib/llm/shader-llm-client.js";
import {
  getWebExtApi,
  loadLlmConfig,
  loadStoredAvatarSettingsWithMeta,
  saveCustomGenState,
  saveStoredAvatarSettings,
  subscribeAvatarSettingsChanges,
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
  });
}

if (ext?.runtime?.onStartup) {
  ext.runtime.onStartup.addListener(() => {
    void initDefaultsAndBadge();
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
  const controller = new AbortController();
  activeJob = { requestId, controller };

  try {
    const config = await loadLlmConfig();
    await saveCustomGenState({
      status: isRepair ? "repairing" : "generating",
      requestId,
      attempt,
      error: "",
      candidateGlsl: "",
      prompt,
    });

    let result = await generateShader({
      config,
      prompt,
      repairContext: isRepair
        ? {
            brokenGlsl: String(message.brokenGlsl ?? ""),
            compilerError: String(message.compilerError ?? ""),
            attempt,
          }
        : null,
      signal: controller.signal,
    });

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
        repairContext: {
          brokenGlsl: result.rawGlsl,
          compilerError: result.error,
          attempt: 1,
        },
        signal: controller.signal,
      });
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
      return { ok: true, glsl: result.glsl, requestId };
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
      return { ok: false, code: "ABORTED", error: result.error, requestId };
    }

    await saveCustomGenState({
      status: "error",
      requestId,
      attempt,
      error: result.error,
      candidateGlsl: "",
      prompt,
    });
    return { ok: false, code: result.code, error: result.error, requestId };
  } catch (err) {
    if (activeJob?.requestId === requestId) {
      activeJob = null;
    }
    const msg = err && typeof err === "object" && "message" in err ? String(err.message) : "Generation failed.";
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
      const msg = err && typeof err === "object" && "message" in err ? String(err.message) : fallback;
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
        return await testLlmConnection({ config });
      })()
        .then((res) => sendResponse(res))
        .catch((err) => replyError(err, "Connection test failed."));
      return true;
    }

    return false;
  });
}
