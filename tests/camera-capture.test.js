import assert from "node:assert/strict";
import { createCameraCaptureController } from "../src/camera-capture.js";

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

function createFakeVideo() {
  return {
    srcObject: null,
    muted: false,
    playsInline: false,
    autoplay: false,
    readyState: 0,
    videoWidth: 0,
    videoHeight: 0,
    playCalls: 0,
    pauseCalls: 0,
    nextPlayError: null,
    async play() {
      this.playCalls++;
      if (this.nextPlayError) {
        const err = this.nextPlayError;
        this.nextPlayError = null;
        throw err;
      }
    },
    pause() {
      this.pauseCalls++;
    },
  };
}

function createMockEnv() {
  const calls = {
    getUserMedia: [],
    listeners: new Map(),
  };

  let devices = [
    { deviceId: "cam-1", kind: "videoinput", label: "FaceTime HD Camera" },
    { deviceId: "cam-2", kind: "videoinput", label: "Desk View Camera" },
    { deviceId: "mic-1", kind: "audioinput", label: "MacBook Pro Microphone" },
  ];

  const video = createFakeVideo();

  const mediaDevices = {
    async getUserMedia(constraints) {
      calls.getUserMedia.push(constraints);
      if (env.nextUserMediaError) {
        const err = env.nextUserMediaError;
        env.nextUserMediaError = null;
        throw err;
      }
      if (env.nextTracks) {
        const t = env.nextTracks;
        env.nextTracks = null;
        return createFakeStream(t);
      }
      const track = createFakeTrack("video", env.nextCamLabel || "FaceTime HD Camera");
      env.lastTracks.push(track);
      return createFakeStream([track]);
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

  const env = {
    calls,
    mediaDevices,
    video,
    lastTracks: [],
    nextUserMediaError: null,
    nextTracks: null,
    nextCamLabel: null,
    setDevices(next) {
      devices = next;
    },
    emitDeviceChange() {
      for (const fn of calls.listeners.get("devicechange") || []) fn();
    },
  };
  return env;
}

Deno.test("startCamera requests video-only constraints, configures video playback, and enumerates videoinput devices", async () => {
  const env = createMockEnv();
  const deviceLists = [];

  const ctrl = createCameraCaptureController({
    mediaDevices: env.mediaDevices,
    createVideoElement: () => env.video,
    onDevicesChange: (d) => deviceLists.push(d),
  });

  // Starts off by default (optional)
  assert.equal(ctrl.getState().active, false);
  assert.equal(ctrl.getFrame(), null);

  const res = await ctrl.startCamera();
  assert.equal(res.ok, true);
  assert.equal(ctrl.getState().active, true);
  assert.equal(ctrl.getState().label, "FaceTime HD Camera");

  // Requests video only (never touches microphone)
  assert.equal(env.calls.getUserMedia.length, 1);
  assert.equal(env.calls.getUserMedia[0].audio, false);
  assert.equal(env.calls.getUserMedia[0].video.facingMode, "user");

  // Configures hidden video element cleanly
  assert.equal(env.video.muted, true);
  assert.equal(env.video.playsInline, true);
  assert.equal(env.video.autoplay, true);
  assert.equal(env.video.playCalls, 1);
  assert.ok(env.video.srcObject !== null);

  // Filters strictly to videoinput devices
  assert.ok(deviceLists.length >= 1);
  const lastDevices = deviceLists[deviceLists.length - 1];
  assert.equal(lastDevices.length, 2);
  assert.equal(lastDevices[0].deviceId, "cam-1");
  assert.equal(lastDevices[1].deviceId, "cam-2");

  // Starting with a specific deviceId uses exact deviceId without conflicting facingMode
  const res2 = await ctrl.startCamera("cam-2");
  assert.equal(res2.ok, true);
  assert.equal(env.lastTracks[0].stopped, true, "previous camera track must be stopped on switch");
  assert.deepEqual(env.calls.getUserMedia[1].video.deviceId, { exact: "cam-2" });
  assert.equal(env.calls.getUserMedia[1].video.facingMode, undefined);

  await ctrl.destroy();
});

Deno.test("getFrame returns null until decoded video pixels are ready, then returns video and dimensions", async () => {
  const env = createMockEnv();
  const ctrl = createCameraCaptureController({
    mediaDevices: env.mediaDevices,
    createVideoElement: () => env.video,
  });

  await ctrl.startCamera();
  assert.equal(ctrl.getFrame(), null, "readyState=0 must return null");

  env.video.readyState = 2;
  env.video.videoWidth = 0;
  env.video.videoHeight = 0;
  assert.equal(ctrl.getFrame(), null, "zero dimensions must return null");

  env.video.videoWidth = 1280;
  env.video.videoHeight = 720;
  const frame = ctrl.getFrame();
  assert.ok(frame !== null);
  assert.strictEqual(frame.video, env.video);
  assert.equal(frame.width, 1280);
  assert.equal(frame.height, 720);
  assert.equal(ctrl.getState().width, 1280);
  assert.equal(ctrl.getState().height, 720);

  await ctrl.stop();
  await ctrl.stop(); // idempotent
  assert.equal(ctrl.getState().active, false);
  assert.equal(ctrl.getFrame(), null);
  assert.equal(env.video.srcObject, null);
  assert.ok(env.video.pauseCalls >= 1);

  await ctrl.destroy();
});

Deno.test("automatically stops and cleans up when camera video track ends", async () => {
  const env = createMockEnv();
  const videoTrack = createFakeTrack("video", "External USB Webcam");
  env.nextTracks = [videoTrack];

  const states = [];
  const ctrl = createCameraCaptureController({
    mediaDevices: env.mediaDevices,
    createVideoElement: () => env.video,
    onStateChange: (s) => states.push(s),
  });

  const res = await ctrl.startCamera();
  assert.equal(res.ok, true);
  assert.equal(ctrl.getState().active, true);

  videoTrack.emit("ended");
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(ctrl.getState().active, false);
  assert.equal(videoTrack.stopped, true);
  assert.equal(env.video.srcObject, null);
  assert.match(states[states.length - 1].status, /ended/i);

  await ctrl.destroy();
});

Deno.test("handles permission denial, video.play() errors, and devicechange cleanup", async () => {
  const env = createMockEnv();
  const denied = new Error("Permission denied");
  denied.name = "NotAllowedError";
  env.nextUserMediaError = denied;

  const deviceUpdates = [];
  const ctrl = createCameraCaptureController({
    mediaDevices: env.mediaDevices,
    createVideoElement: () => env.video,
    onDevicesChange: (d) => deviceUpdates.push(d),
  });

  const res = await ctrl.startCamera();
  assert.equal(res.ok, false);
  assert.match(res.error, /permission|denied|blocked/i);
  assert.equal(ctrl.getState().active, false);

  // If video.play() throws, acquired tracks must be stopped cleanly
  const track = createFakeTrack("video", "PlayFail Cam");
  env.nextTracks = [track];
  env.video.nextPlayError = new Error("Autoplay blocked");
  const playRes = await ctrl.startCamera();
  assert.equal(playRes.ok, false);
  assert.equal(track.stopped, true, "acquired camera track must be stopped when play() fails");
  assert.equal(env.video.srcObject, null);

  // devicechange refreshes videoinput list
  env.setDevices([
    { deviceId: "cam-usb", kind: "videoinput", label: "Logitech Brio 4K" },
  ]);
  env.emitDeviceChange();
  await new Promise((r) => setTimeout(r, 0));

  assert.ok(deviceUpdates.length >= 1);
  assert.equal(deviceUpdates[deviceUpdates.length - 1][0].label, "Logitech Brio 4K");

  await ctrl.destroy();
  assert.equal((env.calls.listeners.get("devicechange") || []).length, 0);
});

Deno.test("refreshDevices filters out virtual shader-avatar-cam device", async () => {
  const env = createMockEnv();
  env.setDevices([
    { deviceId: "cam-1", kind: "videoinput", label: "FaceTime HD Camera" },
    { deviceId: "shader-avatar-cam", kind: "videoinput", label: "Shader Avatar Camera" },
    { deviceId: "mic-1", kind: "audioinput", label: "MacBook Pro Microphone" },
  ]);
  const reported = [];
  const ctrl = createCameraCaptureController({
    mediaDevices: env.mediaDevices,
    createVideoElement: () => env.video,
    onDevicesChange: (d) => reported.push(d),
  });

  const list = await ctrl.refreshDevices();
  assert.equal(list.length, 1);
  assert.equal(list[0].deviceId, "cam-1");
  assert.equal(reported.at(-1)?.some((d) => d.deviceId === "shader-avatar-cam"), false);

  await ctrl.destroy();
});
