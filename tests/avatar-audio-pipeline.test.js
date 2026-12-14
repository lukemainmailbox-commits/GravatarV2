import assert from "node:assert/strict";
import { createAvatarAudioPipeline } from "../src/avatar-audio-pipeline.js";

function createFakeAudioEnv() {
  const connections = [];
  const disconnected = [];
  let closed = false;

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

  const outTrack = { kind: "audio", id: "out-audio-1", stop() {} };
  const outStream = {
    getAudioTracks: () => [outTrack],
    getTracks: () => [outTrack],
  };

  class FakeAudioContext {
    constructor() {
      this.state = "running";
      this.sampleRate = 48000;
      this.currentTime = 1.5;
    }
    createMediaStreamSource() {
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
    }
  }

  return {
    FakeAudioContext,
    connections,
    disconnected,
    isClosed: () => closed,
    outStream,
    outTrack,
  };
}

Deno.test("createAvatarAudioPipeline wires analysis + outgoing audio graph and outputs MediaStream", () => {
  const env = createFakeAudioEnv();
  const inTrack = { kind: "audio", stopped: false, stop() { this.stopped = true; } };
  const inStream = { getTracks: () => [inTrack] };

  const pipeline = createAvatarAudioPipeline(/** @type {any} */ (inStream), {
    AudioContextClass: /** @type {any} */ (env.FakeAudioContext),
    mode: "passthrough",
  });

  assert.deepEqual(env.connections, [
    ["source", "analyser"],
    ["source", "highpass"],
    ["highpass", "compressor"],
    ["compressor", "gain"],
    ["gain", "destination"],
  ]);
  assert.equal(pipeline.getMode(), "passthrough");
  assert.equal(pipeline.isMuted(), false);
  assert.equal(pipeline.getOutputStream(), env.outStream);
  assert.equal(pipeline.getOutputTrack(), env.outTrack);
});

Deno.test("setMode switches between passthrough, studio, and mute and zeroes samples when muted", async () => {
  const env = createFakeAudioEnv();
  const inTrack = { kind: "audio", stopped: false, stop() { this.stopped = true; } };
  const inStream = { getTracks: () => [inTrack] };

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
