import assert from "node:assert/strict";
import { createAudioCaptureController } from "../src/audio-capture.js";

function createFakeTrack(kind, label = `${kind} track`) {
  const listeners = new Map();
  return {
    kind,
    label,
    stopped: false,
    stop() {
      this.stopped = true;
    },
    addEventListener(event, fn) {
      listeners.set(event, [...(listeners.get(event) || []), fn]);
    },
    emit(event) {
      for (const fn of listeners.get(event) || []) fn();
    },
  };
}

function createFakeStream(tracks) {
  return {
    tracks,
    getTracks() {
      return tracks;
    },
    getAudioTracks() {
      return tracks.filter((t) => t.kind === "audio");
    },
    getVideoTracks() {
      return tracks.filter((t) => t.kind === "video");
    },
  };
}

function createMockEnv() {
  const calls = {
    getUserMedia: [],
    getDisplayMedia: [],
    audioContexts: [],
    listeners: new Map(),
  };

  let devices = [
    { deviceId: "mic-1", kind: "audioinput", label: "MacBook Pro Microphone" },
    { deviceId: "bh-2", kind: "audioinput", label: "BlackHole 2ch" },
    { deviceId: "spk-1", kind: "audiooutput", label: "MacBook Speakers" },
  ];

  const mediaDevices = {
    async getUserMedia(constraints) {
      calls.getUserMedia.push(constraints);
      if (env.nextUserMediaError) {
        const err = env.nextUserMediaError;
        env.nextUserMediaError = null;
        throw err;
      }
      const track = createFakeTrack("audio", env.nextMicLabel || "MacBook Pro Microphone");
      return createFakeStream([track]);
    },
    async getDisplayMedia(constraints) {
      calls.getDisplayMedia.push(constraints);
      if (env.nextDisplayMediaError) {
        const err = env.nextDisplayMediaError;
        env.nextDisplayMediaError = null;
        throw err;
      }
      if (env.nextDisplayTracks) {
        const t = env.nextDisplayTracks;
        env.nextDisplayTracks = null;
        return createFakeStream(t);
      }
      return createFakeStream([
        createFakeTrack("video", "Tab Video"),
        createFakeTrack("audio", "Spotify Tab Audio"),
      ]);
    },
    async enumerateDevices() {
      return devices;
    },
    addEventListener(event, fn) {
      calls.listeners.set(event, [...(calls.listeners.get(event) || []), fn]);
    },
    removeEventListener(event, fn) {
      const list = calls.listeners.get(event) || [];
      calls.listeners.set(event, list.filter((f) => f !== fn));
    },
  };

  class MockAudioContext {
    constructor() {
      this.sampleRate = 48000;
      this.state = "running";
      this.closed = false;
      this.analyser = null;
      this.sourceConnectedTo = null;
      calls.audioContexts.push(this);
    }
    async resume() {
      this.state = "running";
    }
    createMediaStreamSource(stream) {
      return {
        stream,
        connect: (dest) => {
          this.sourceConnectedTo = dest;
        },
        disconnect() {},
      };
    }
    createAnalyser() {
      const node = {
        fftSize: 2048,
        smoothingTimeConstant: 0.8,
        minDecibels: -100,
        maxDecibels: -30,
        get frequencyBinCount() {
          return this.fftSize / 2;
        },
        getByteFrequencyData(arr) {
          arr.fill(0);
        },
        getByteTimeDomainData(arr) {
          arr.fill(128);
        },
      };
      this.analyser = node;
      return node;
    }
    async close() {
      this.closed = true;
      this.state = "closed";
    }
  }

  const env = {
    calls,
    mediaDevices,
    AudioContextClass: MockAudioContext,
    nextUserMediaError: null,
    nextDisplayMediaError: null,
    nextDisplayTracks: null,
    nextMicLabel: null,
    setDevices(next) {
      devices = next;
    },
    emitDeviceChange() {
      for (const fn of calls.listeners.get("devicechange") || []) fn();
    },
  };
  return env;
}

Deno.test("startMic requests music-friendly constraints, configures AnalyserNode, and enumerates audio inputs", async () => {
  const env = createMockEnv();
  const stateUpdates = [];
  const deviceLists = [];

  const ctrl = createAudioCaptureController({
    mediaDevices: env.mediaDevices,
    AudioContextClass: env.AudioContextClass,
    onStateChange: (s) => stateUpdates.push(s),
    onDevicesChange: (d) => deviceLists.push(d),
  });

  const res = await ctrl.startMic("bh-2");
  assert.equal(res.ok, true);
  assert.equal(ctrl.getState().mode, "mic");
  assert.equal(ctrl.getState().active, true);

  // Verify music-friendly constraints + exact deviceId
  assert.equal(env.calls.getUserMedia.length, 1);
  assert.deepEqual(env.calls.getUserMedia[0], {
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      deviceId: { exact: "bh-2" },
    },
  });

  // Verify AnalyserNode configuration
  const ctx = env.calls.audioContexts[0];
  assert.equal(ctx.analyser.fftSize, 1024);
  assert.equal(ctx.analyser.smoothingTimeConstant, 0.76);
  assert.equal(ctx.analyser.minDecibels, -85);
  assert.equal(ctx.analyser.maxDecibels, -15);
  assert.strictEqual(ctx.sourceConnectedTo, ctx.analyser);

  // Verify only audioinput devices are reported
  assert.ok(deviceLists.length >= 1);
  const lastDevices = deviceLists[deviceLists.length - 1];
  assert.equal(lastDevices.length, 2);
  assert.equal(lastDevices[0].deviceId, "mic-1");
  assert.equal(lastDevices[1].deviceId, "bh-2");

  await ctrl.destroy();
});

Deno.test("startTab rejects streams without audio tracks and cleans up stray video tracks", async () => {
  const env = createMockEnv();
  const videoOnly = createFakeTrack("video", "Screen Only");
  env.nextDisplayTracks = [videoOnly];

  const ctrl = createAudioCaptureController({
    mediaDevices: env.mediaDevices,
    AudioContextClass: env.AudioContextClass,
  });

  const res = await ctrl.startTab();
  assert.equal(res.ok, false);
  assert.match(res.error, /audio/i);
  assert.equal(videoOnly.stopped, true, "stray video track must be stopped");
  assert.equal(ctrl.getState().mode, "off");
  assert.equal(ctrl.getState().active, false);
  assert.equal(env.calls.audioContexts.length, 0);

  await ctrl.destroy();
});

Deno.test("startTab automatically stops and resets to off when audio track ends", async () => {
  const env = createMockEnv();
  const videoTrack = createFakeTrack("video", "Tab Video");
  const audioTrack = createFakeTrack("audio", "YouTube Tab");
  env.nextDisplayTracks = [videoTrack, audioTrack];

  const modes = [];
  const ctrl = createAudioCaptureController({
    mediaDevices: env.mediaDevices,
    AudioContextClass: env.AudioContextClass,
    onStateChange: (s) => modes.push(s.mode),
  });

  const res = await ctrl.startTab();
  assert.equal(res.ok, true);
  assert.equal(ctrl.getState().mode, "tab");
  assert.equal(env.calls.getDisplayMedia.length, 1);
  assert.equal(env.calls.getDisplayMedia[0].audio, true);
  assert.equal(env.calls.getDisplayMedia[0].video, true);
  assert.equal(env.calls.getDisplayMedia[0].systemAudio, "include");

  // Simulate user clicking browser's "Stop sharing" button
  audioTrack.emit("ended");
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(ctrl.getState().mode, "off");
  assert.equal(ctrl.getState().active, false);
  assert.equal(videoTrack.stopped, true);
  assert.equal(audioTrack.stopped, true);
  assert.equal(env.calls.audioContexts[0].closed, true);
  assert.equal(modes[modes.length - 1], "off");

  await ctrl.destroy();
});

Deno.test("switching sources stops previous tracks and closes previous AudioContext", async () => {
  const env = createMockEnv();
  const ctrl = createAudioCaptureController({
    mediaDevices: env.mediaDevices,
    AudioContextClass: env.AudioContextClass,
  });

  await ctrl.startMic();
  const firstCtx = env.calls.audioContexts[0];
  assert.equal(firstCtx.closed, false);

  await ctrl.startTab();
  assert.equal(firstCtx.closed, true, "previous AudioContext must be closed on switch");
  assert.equal(ctrl.getState().mode, "tab");
  assert.equal(env.calls.audioContexts.length, 2);

  await ctrl.stop();
  await ctrl.stop(); // idempotent
  assert.equal(env.calls.audioContexts[1].closed, true);
  assert.equal(ctrl.getState().mode, "off");

  await ctrl.destroy();
});

Deno.test("handles NotAllowedError cleanly and updates devices on devicechange", async () => {
  const env = createMockEnv();
  const err = new Error("Permission denied");
  err.name = "NotAllowedError";
  env.nextUserMediaError = err;

  const deviceUpdates = [];
  const ctrl = createAudioCaptureController({
    mediaDevices: env.mediaDevices,
    AudioContextClass: env.AudioContextClass,
    onDevicesChange: (d) => deviceUpdates.push(d),
  });

  const res = await ctrl.startMic();
  assert.equal(res.ok, false);
  assert.match(res.error, /permission|denied|blocked/i);
  assert.equal(ctrl.getState().mode, "off");

  // Trigger devicechange event
  env.setDevices([
    { deviceId: "usb-1", kind: "audioinput", label: "Scarlett 2i2 USB" },
  ]);
  env.emitDeviceChange();
  await new Promise((r) => setTimeout(r, 0));

  assert.ok(deviceUpdates.length >= 1);
  assert.equal(deviceUpdates[deviceUpdates.length - 1][0].label, "Scarlett 2i2 USB");

  await ctrl.destroy();
  assert.equal((env.calls.listeners.get("devicechange") || []).length, 0);
});

Deno.test("startTab falls back to basic { audio, video } if extended systemAudio constraints throw TypeError", async () => {
  const env = createMockEnv();
  let attempt = 0;
  const origGetDisplayMedia = env.mediaDevices.getDisplayMedia;
  env.mediaDevices.getDisplayMedia = async (constraints) => {
    attempt++;
    if (attempt === 1 && constraints.systemAudio) {
      env.calls.getDisplayMedia.push(constraints);
      throw new TypeError("Unsupported constraint");
    }
    return origGetDisplayMedia(constraints);
  };

  const ctrl = createAudioCaptureController({
    mediaDevices: env.mediaDevices,
    AudioContextClass: env.AudioContextClass,
  });

  const res = await ctrl.startTab();
  assert.equal(res.ok, true);
  assert.equal(env.calls.getDisplayMedia.length, 2);
  assert.deepEqual(env.calls.getDisplayMedia[1], { audio: true, video: true });

  await ctrl.destroy();
});

Deno.test("attachStream stops nextStream tracks and closes AudioContext when resume or createMediaStreamSource throws", async () => {
  // 1. resume() rejects
  {
    const env = createMockEnv();
    const leakedTrack = createFakeTrack("audio", "Suspended Mic");
    env.mediaDevices.getUserMedia = async (c) => {
      env.calls.getUserMedia.push(c);
      return createFakeStream([leakedTrack]);
    };
    const origCtor = env.AudioContextClass;
    env.AudioContextClass = class extends origCtor {
      constructor() {
        super();
        this.state = "suspended";
      }
      async resume() {
        throw new Error("Autoplay blocked");
      }
    };
    const ctrl = createAudioCaptureController({
      mediaDevices: env.mediaDevices,
      AudioContextClass: env.AudioContextClass,
    });
    const res = await ctrl.startMic();
    assert.equal(res.ok, false);
    assert.equal(leakedTrack.stopped, true, "nextStream track must be stopped when resume rejects");
    assert.equal(ctrl.getState().mode, "off");
    assert.equal(ctrl.getState().active, false);
    assert.equal(env.calls.audioContexts.length, 1);
    assert.equal(env.calls.audioContexts[0].closed, true);
    await ctrl.destroy();
  }

  // 2. createMediaStreamSource() throws + explicit track stop check
  {
    const env = createMockEnv();
    const leakedTrack = createFakeTrack("audio", "USB Mic");
    const origGetUserMedia = env.mediaDevices.getUserMedia;
    env.mediaDevices.getUserMedia = async (c) => {
      env.calls.getUserMedia.push(c);
      return createFakeStream([leakedTrack]);
    };
    const origCtor = env.AudioContextClass;
    env.AudioContextClass = class extends origCtor {
      createMediaStreamSource() {
        throw new Error("Source attach failed");
      }
    };
    const ctrl = createAudioCaptureController({
      mediaDevices: env.mediaDevices,
      AudioContextClass: env.AudioContextClass,
    });
    const res = await ctrl.startMic();
    assert.equal(res.ok, false);
    assert.equal(
      leakedTrack.stopped,
      true,
      "nextStream track must be stopped when attachStream throws",
    );
    assert.equal(
      env.calls.audioContexts[0].closed,
      true,
      "AudioContext must be closed when attachStream throws",
    );
    assert.equal(ctrl.getState().mode, "off");
    assert.equal(ctrl.getState().active, false);
    env.mediaDevices.getUserMedia = origGetUserMedia;
    await ctrl.destroy();
  }
});

Deno.test("refreshDevices filters out virtual shader-avatar-mic device", async () => {
  const env = createMockEnv();
  env.setDevices([
    { deviceId: "mic-1", kind: "audioinput", label: "MacBook Pro Microphone" },
    { deviceId: "shader-avatar-mic", kind: "audioinput", label: "Shader Avatar Mic" },
    { deviceId: "spk-1", kind: "audiooutput", label: "MacBook Speakers" },
  ]);
  const reported = [];
  const ctrl = createAudioCaptureController({
    mediaDevices: env.mediaDevices,
    AudioContextClass: env.AudioContextClass,
    onDevicesChange: (d) => reported.push(d),
  });

  const list = await ctrl.refreshDevices();
  assert.equal(list.length, 1);
  assert.equal(list[0].deviceId, "mic-1");
  assert.equal(reported.at(-1)?.some((d) => d.deviceId === "shader-avatar-mic"), false);

  await ctrl.destroy();
});
