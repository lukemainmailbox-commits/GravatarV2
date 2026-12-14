import assert from "node:assert/strict";
import { ANALYSER_CONFIG } from "../src/audio-analysis.js";
import { createAvatarAudioPipeline } from "../src/avatar-audio-pipeline.js";

function createFakeTrack(kind, id) {
  const listeners = new Map();
  const track = {
    kind,
    id,
    enabled: true,
    muted: false,
    readyState: "live",
    stopped: false,
    addEventListener(type, fn) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    emit(type, ev = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) {
        fn(ev);
      }
    },
    stop() {
      this.stopped = true;
      this.readyState = "ended";
    },
    clone() {
      const cloned = createFakeTrack(kind, `${id}-clone`);
      cloned.enabled = this.enabled;
      return cloned;
    },
  };
  return track;
}

function createFakeEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, ev = {}) {
      for (const fn of [...(listeners.get(type) ?? [])]) {
        fn(ev);
      }
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function createFakeAudioEnv(initialState = "running") {
  const connections = [];
  const disconnected = [];
  const sourceStreams = [];
  let closed = false;
  let resumeCalls = 0;

  function makeParam(initial = 0) {
    const param = {
      value: initial,
      targetUpdates: [],
      setTargetAtTime(v) {
        param.value = v;
        param.targetUpdates.push(v);
      },
    };
    return param;
  }

  function makeNode(name) {
    const node = {
      name,
      connect(dest) {
        connections.push([name, dest.name]);
        return dest;
      },
      disconnect() {
        disconnected.push(name);
      },
    };
    return node;
  }

  const outTrack = createFakeTrack("audio", "out-audio-1");
  const outStream = {
    getAudioTracks: () => [outTrack],
    getTracks: () => [outTrack],
  };

  /** @type {any} */
  let ctxInstance = null;

  class FakeAudioContext {
    constructor() {
      this.state = initialState;
      this.sampleRate = 48000;
      this.currentTime = 1.5;
      this.destination = { name: "destinationNode" };
      this._listeners = new Map();
      ctxInstance = this;
    }
    addEventListener(type, fn) {
      const set = this._listeners.get(type) ?? new Set();
      set.add(fn);
      this._listeners.set(type, set);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    emitStateChange(nextState) {
      this.state = nextState;
      for (const fn of [...(this._listeners.get("statechange") ?? [])]) {
        fn({});
      }
    }
    async resume() {
      resumeCalls++;
      this.state = "running";
    }
    createMediaStreamSource(stream) {
      sourceStreams.push(stream);
      return makeNode("source");
    }
    createAnalyser() {
      const node = makeNode("analyser");
      node.fftSize = 1024;
      node.frequencyBinCount = 512;
      node.smoothingTimeConstant = 0;
      node.minDecibels = -100;
      node.maxDecibels = -30;
      node.getByteFrequencyData = (arr) => arr.fill(180);
      node.getByteTimeDomainData = (arr) => arr.fill(200);
      return node;
    }
    createBiquadFilter() {
      const node = makeNode("highpass");
      node.type = "lowpass";
      node.frequency = makeParam(350);
      return node;
    }
    createDynamicsCompressor() {
      const node = makeNode("compressor");
      node.threshold = makeParam(0);
      node.knee = makeParam(0);
      node.ratio = makeParam(1);
      node.attack = makeParam(0.003);
      node.release = makeParam(0.25);
      return node;
    }
    createGain() {
      const node = makeNode("gain");
      node.gain = makeParam(1);
      return node;
    }
    createMediaStreamDestination() {
      return { name: "destination", stream: outStream };
    }
    async close() {
      closed = true;
      this.state = "closed";
    }
  }

  return {
    FakeAudioContext,
    connections,
    disconnected,
    sourceStreams,
    isClosed: () => closed,
    getResumeCalls: () => resumeCalls,
    getContext: () => ctxInstance,
    outStream,
    outTrack,
  };
}

Deno.test("createAvatarAudioPipeline in studio mode wires analysis + outgoing audio DSP graph and outputs MediaStream", async () => {
  const env = createFakeAudioEnv();
  const inTrack = createFakeTrack("audio", "in-audio-1");
  const inStream = {
    getTracks: () => [inTrack],
    getAudioTracks: () => [inTrack],
  };

  const pipeline = createAvatarAudioPipeline(/** @type {any} */ (inStream), {
    AudioContextClass: /** @type {any} */ (env.FakeAudioContext),
    mode: "studio",
  });

  assert.ok(env.connections.some(([a, b]) => a === "source" && b === "analyser"));
  assert.ok(env.connections.some(([a, b]) => a === "source" && b === "highpass"));
  assert.ok(env.connections.some(([a, b]) => a === "highpass" && b === "compressor"));
  assert.ok(env.connections.some(([a, b]) => a === "compressor" && b === "gain"));
  assert.ok(env.connections.some(([a, b]) => a === "gain" && b === "destination"));
  assert.equal(pipeline.getMode(), "studio");
  assert.equal(pipeline.isMuted(), false);
  assert.equal(pipeline.getOutputStream(), env.outStream);
  assert.equal(pipeline.getOutputTrack(), env.outTrack);

  await pipeline.dispose();
});

Deno.test("passthrough mode preserves native mic track for WebRTC AEC while tapping a cloned track into AnalyserNode", async () => {
  const env = createFakeAudioEnv();
  const nativeTrack = createFakeTrack("audio", "native-mic-1");
  const inStream = {
    getTracks: () => [nativeTrack],
    getAudioTracks: () => [nativeTrack],
  };

  const pipeline = createAvatarAudioPipeline(/** @type {any} */ (inStream), {
    AudioContextClass: /** @type {any} */ (env.FakeAudioContext),
    mode: "passthrough",
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return {
        getAudioTracks: () => tracks,
        getTracks: () => tracks,
      };
    }),
  });

  // Native track is returned directly so browser WebRTC AEC stays intact
  assert.strictEqual(pipeline.getOutputTrack(), nativeTrack);
  assert.strictEqual(pipeline.outputStream.getAudioTracks()[0], nativeTrack);

  // Highpass and compressor are bypassed for outgoing audio in passthrough mode
  assert.equal(env.connections.some(([a, b]) => a === "source" && b === "highpass"), false);

  // Analysis branch taps a cloned track (not the live call track)
  assert.equal(env.sourceStreams.length, 1);
  const analysisTrack = env.sourceStreams[0].getAudioTracks()[0];
  assert.notStrictEqual(analysisTrack, nativeTrack);
  assert.equal(analysisTrack.stopped, false);
  assert.equal(nativeTrack.stopped, false);

  await pipeline.dispose();
  assert.equal(analysisTrack.stopped, true);
  assert.equal(nativeTrack.stopped, true);
});

Deno.test("setMode switches between passthrough, studio, and mute and zeroes samples when muted", async () => {
  const env = createFakeAudioEnv();
  const inTrack = createFakeTrack("audio", "in-audio-2");
  const inStream = {
    getTracks: () => [inTrack],
    getAudioTracks: () => [inTrack],
  };

  const pipeline = createAvatarAudioPipeline(/** @type {any} */ (inStream), {
    AudioContextClass: /** @type {any} */ (env.FakeAudioContext),
  });

  const liveSamples = pipeline.readSamples();
  assert.ok(liveSamples);
  assert.equal(liveSamples.freqData[0], 180);
  assert.equal(liveSamples.timeData[0], 200);
  assert.equal(liveSamples.sampleRate, 48000);

  assert.equal(pipeline.setMode("studio"), "studio");
  assert.equal(pipeline.isMuted(), false);

  assert.equal(pipeline.setMode("mute"), "mute");
  assert.equal(pipeline.isMuted(), true);
  const mutedSamples = pipeline.readSamples();
  assert.ok(mutedSamples);
  assert.equal(mutedSamples.freqData[0], 0);
  assert.equal(mutedSamples.timeData[0], 128);

  await pipeline.dispose();
  assert.equal(pipeline.isDisposed(), true);
  assert.equal(pipeline.readSamples(), null);
  assert.equal(inTrack.stopped, true);
  assert.equal(env.isClosed(), true);
});

Deno.test("pipeline uses canonical ANALYSER_CONFIG smoothingTimeConstant without drift", async () => {
  const env = createFakeAudioEnv();
  let capturedAnalyser = null;
  const BaseCtx = env.FakeAudioContext;
  class SpyCtx extends BaseCtx {
    createAnalyser() {
      const a = super.createAnalyser();
      capturedAnalyser = a;
      return a;
    }
  }
  const inTrack = createFakeTrack("audio", "in-audio-3");
  const inStream = {
    getTracks: () => [inTrack],
    getAudioTracks: () => [inTrack],
  };

  const pipeline = createAvatarAudioPipeline(/** @type {any} */ (inStream), {
    AudioContextClass: /** @type {any} */ (SpyCtx),
  });

  assert.ok(capturedAnalyser);
  assert.equal(capturedAnalyser.smoothingTimeConstant, ANALYSER_CONFIG.smoothingTimeConstant);
  assert.equal(ANALYSER_CONFIG.smoothingTimeConstant, 0.76);
  await pipeline.dispose();
});

Deno.test("readSamples returns null when audioCtx.state is suspended or interrupted instead of emitting zero buffers as active", async () => {
  const env = createFakeAudioEnv("suspended");
  // Prevent initial resume() from auto-running during construction to simulate autoplay block
  const BaseCtx = env.FakeAudioContext;
  class BlockedCtx extends BaseCtx {
    async resume() {
      return;
    }
  }
  const inTrack = createFakeTrack("audio", "in-blocked");
  const inStream = {
    getTracks: () => [inTrack],
    getAudioTracks: () => [inTrack],
  };

  const pipeline = createAvatarAudioPipeline(/** @type {any} */ (inStream), {
    AudioContextClass: /** @type {any} */ (BlockedCtx),
  });

  assert.equal(pipeline.readSamples(), null, "suspended AudioContext must return null");

  env.getContext().emitStateChange("interrupted");
  assert.equal(pipeline.readSamples(), null, "interrupted AudioContext must return null");

  env.getContext().emitStateChange("running");
  assert.ok(pipeline.readSamples() !== null, "running AudioContext returns live samples");

  await pipeline.dispose();
});

Deno.test("registers statechange listener and one-shot pointerdown/keydown gesture unlock to recover suspended/interrupted AudioContext", async () => {
  const env = createFakeAudioEnv("suspended");
  const target = createFakeEventTarget();
  let allowUnlock = false;
  const BaseCtx = env.FakeAudioContext;
  class GestureCtx extends BaseCtx {
    async resume() {
      if (allowUnlock) {
        return super.resume();
      }
      throw new Error("NotAllowedError: user gesture required");
    }
  }

  const inTrack = createFakeTrack("audio", "in-gesture");
  const inStream = {
    getTracks: () => [inTrack],
    getAudioTracks: () => [inTrack],
  };

  const pipeline = createAvatarAudioPipeline(/** @type {any} */ (inStream), {
    AudioContextClass: /** @type {any} */ (GestureCtx),
    eventTarget: /** @type {any} */ (target),
  });

  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.getContext().state, "suspended");
  assert.ok(target.listenerCount("pointerdown") >= 1);
  assert.ok(target.listenerCount("keydown") >= 1);

  // Transition to Safari interrupted state and unlock via pointerdown
  env.getContext().emitStateChange("interrupted");
  allowUnlock = true;
  target.dispatch("pointerdown");
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(env.getContext().state, "running");

  await pipeline.dispose();
  assert.equal(target.listenerCount("pointerdown"), 0);
  assert.equal(target.listenerCount("keydown"), 0);
});

Deno.test("readSamples returns null when outTrack.enabled === false (call-app mute button)", async () => {
  const env = createFakeAudioEnv("running");
  const inTrack = createFakeTrack("audio", "in-mute-btn");
  const inStream = {
    getTracks: () => [inTrack],
    getAudioTracks: () => [inTrack],
  };

  const pipeline = createAvatarAudioPipeline(/** @type {any} */ (inStream), {
    AudioContextClass: /** @type {any} */ (env.FakeAudioContext),
    mode: "passthrough",
  });

  const outTrack = pipeline.getOutputTrack();
  assert.ok(outTrack);
  assert.ok(pipeline.readSamples() !== null);

  outTrack.enabled = false;
  assert.equal(pipeline.readSamples(), null, "call-app track.enabled = false must suppress shader audio reactivity");

  outTrack.enabled = true;
  assert.ok(pipeline.readSamples() !== null);

  await pipeline.dispose();
});

Deno.test("hardware input track ended listener triggers pipeline disposal and cleans up listeners", async () => {
  const env = createFakeAudioEnv("running");
  const target = createFakeEventTarget();
  const inTrack = createFakeTrack("audio", "usb-mic");
  const inStream = {
    getTracks: () => [inTrack],
    getAudioTracks: () => [inTrack],
  };

  let onEndedCalled = false;
  const pipeline = createAvatarAudioPipeline(/** @type {any} */ (inStream), {
    AudioContextClass: /** @type {any} */ (env.FakeAudioContext),
    eventTarget: /** @type {any} */ (target),
    onEnded() {
      onEndedCalled = true;
    },
  });

  inTrack.emit("ended");
  await new Promise((r) => setTimeout(r, 5));

  assert.equal(onEndedCalled, true);
  assert.equal(pipeline.isDisposed(), true);
  assert.equal(env.isClosed(), true);
  assert.equal(target.listenerCount("pointerdown"), 0);
});

Deno.test("handles track cloning (clone -> stop original) without killing live cloned call audio", async () => {
  const env = createFakeAudioEnv("running");
  const inTrack = createFakeTrack("audio", "cloneable-mic");
  const inStream = {
    getTracks: () => [inTrack],
    getAudioTracks: () => [inTrack],
  };

  const pipeline = createAvatarAudioPipeline(/** @type {any} */ (inStream), {
    AudioContextClass: /** @type {any} */ (env.FakeAudioContext),
    mode: "passthrough",
  });

  const outTrack = pipeline.getOutputTrack();
  assert.ok(outTrack);
  const cloned = outTrack.clone();

  // Stopping the original lobby preview track must NOT kill the cloned call track
  outTrack.stop();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(pipeline.isDisposed(), false, "Pipeline must stay alive while cloned output track is active");
  assert.equal(inTrack.stopped, false, "Underlying mic must remain live for cloned call track");

  // Stopping the last clone finally disposes the pipeline and stops the hardware mic
  cloned.stop();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(pipeline.isDisposed(), true);
  assert.equal(inTrack.stopped, true);
});
