import assert from "node:assert/strict";
import {
  VIRTUAL_CAMERA_ID,
  VIRTUAL_CAMERA_LABEL,
  VIRTUAL_MIC_ID,
  VIRTUAL_MIC_LABEL,
  createAvatarMediaBridge,
  extractRequestedDeviceId,
  shouldInterceptAudio,
  shouldInterceptVideo,
  stripVirtualDeviceId,
} from "../src/avatar-media-bridge.js";
import { DEFAULT_AVATAR_SETTINGS } from "../src/avatar-settings.js";

function makeFakeTrack(kind, id) {
  return {
    kind,
    id,
    stopped: false,
    stop() {
      this.stopped = true;
    },
  };
}

function makeFakeStream(tracks) {
  return {
    getTracks: () => [...tracks],
    getVideoTracks: () => tracks.filter((t) => t.kind === "video"),
    getAudioTracks: () => tracks.filter((t) => t.kind === "audio"),
  };
}

Deno.test("deviceId extraction, stripping, and interception predicates handle replace vs virtual-device modes", () => {
  assert.equal(extractRequestedDeviceId({ deviceId: "cam-1" }), "cam-1");
  assert.equal(extractRequestedDeviceId({ deviceId: { exact: VIRTUAL_CAMERA_ID } }), VIRTUAL_CAMERA_ID);
  assert.equal(extractRequestedDeviceId({ deviceId: { ideal: [VIRTUAL_MIC_ID] } }), VIRTUAL_MIC_ID);
  assert.equal(extractRequestedDeviceId(true), null);

  assert.equal(stripVirtualDeviceId({ deviceId: VIRTUAL_CAMERA_ID }, VIRTUAL_CAMERA_ID), true);
  assert.deepEqual(
    stripVirtualDeviceId({ deviceId: { exact: VIRTUAL_CAMERA_ID }, width: 1280 }, VIRTUAL_CAMERA_ID),
    { width: 1280 }
  );

  assert.equal(shouldInterceptVideo({ video: true }, DEFAULT_AVATAR_SETTINGS), true);
  assert.equal(
    shouldInterceptVideo(
      { video: true },
      { ...DEFAULT_AVATAR_SETTINGS, interceptMode: "virtual-device" }
    ),
    false
  );
  assert.equal(
    shouldInterceptVideo(
      { video: { deviceId: { exact: VIRTUAL_CAMERA_ID } } },
      { ...DEFAULT_AVATAR_SETTINGS, enabled: false, interceptMode: "virtual-device" }
    ),
    true
  );

  assert.equal(shouldInterceptAudio({ audio: true }, DEFAULT_AVATAR_SETTINGS), true);
  assert.equal(
    shouldInterceptAudio(
      { audio: true },
      { ...DEFAULT_AVATAR_SETTINGS, audio: { ...DEFAULT_AVATAR_SETTINGS.audio, reactive: false, mode: "passthrough" } }
    ),
    false
  );
  assert.equal(
    shouldInterceptAudio(
      { audio: { deviceId: VIRTUAL_MIC_ID } },
      { ...DEFAULT_AVATAR_SETTINGS, enabled: false }
    ),
    true
  );
});

Deno.test("createAvatarMediaBridge wraps enumerateDevices, shares audio bus across separate getUserMedia calls, and toggles hardware cam lazily", async () => {
  const rawCalls = [];
  const camHardwareTracks = [];
  const micHardwareTracks = [];
  const createdEngines = [];
  const createdPipelines = [];

  const mediaDevices = {
    async enumerateDevices() {
      return [{ deviceId: "hw-cam", kind: "videoinput", label: "FaceTime HD" }];
    },
    async getUserMedia(constraints) {
      rawCalls.push(constraints);
      const tracks = [];
      if (constraints.video) {
        const t = makeFakeTrack("video", `hw-cam-${camHardwareTracks.length + 1}`);
        camHardwareTracks.push(t);
        tracks.push(t);
      }
      if (constraints.audio) {
        const t = makeFakeTrack("audio", `hw-mic-${micHardwareTracks.length + 1}`);
        micHardwareTracks.push(t);
        tracks.push(t);
      }
      return makeFakeStream(tracks);
    },
  };

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => ({
      muted: false,
      playsInline: false,
      autoplay: false,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outVideoTrack = makeFakeTrack("video", `avatar-vid-${createdEngines.length + 1}`);
      const eng = {
        settings: opts.initialSettings,
        audioReader: opts.audioReader ?? null,
        cameraVideo: null,
        started: false,
        disposed: false,
        setSettings(next) {
          eng.settings = next;
        },
        setAudioReader(fn) {
          eng.audioReader = fn;
        },
        setCameraVideo(v) {
          eng.cameraVideo = v;
        },
        start() {
          eng.started = true;
        },
        captureStream() {
          return makeFakeStream([outVideoTrack]);
        },
        dispose() {
          eng.disposed = true;
        },
      };
      createdEngines.push(eng);
      return /** @type {any} */ (eng);
    },
    createAudioPipeline(_stream, opts) {
      const outAudioTrack = makeFakeTrack("audio", `avatar-aud-${createdPipelines.length + 1}`);
      const reader = () => ({ freqData: new Uint8Array(512), timeData: new Uint8Array(1024), sampleRate: 48000, fftSize: 1024 });
      const pipe = {
        mode: opts.mode,
        disposed: false,
        setMode(m) {
          pipe.mode = m;
          return m;
        },
        isDisposed: () => pipe.disposed,
        readSamples: reader,
        getOutputTrack: () => outAudioTrack,
        async dispose() {
          pipe.disposed = true;
          for (const t of _stream.getTracks()) t.stop();
        },
      };
      createdPipelines.push(pipe);
      return /** @type {any} */ (pipe);
    },
  });

  // 1. enumerateDevices appends virtual camera & mic
  const devices = await mediaDevices.enumerateDevices();
  assert.ok(devices.some((d) => d.deviceId === VIRTUAL_CAMERA_ID && d.label === VIRTUAL_CAMERA_LABEL));
  assert.ok(devices.some((d) => d.deviceId === VIRTUAL_MIC_ID && d.label === VIRTUAL_MIC_LABEL));

  // 2. Separate video-only getUserMedia starts avatar WITHOUT opening real webcam (camera.enabled === false)
  const videoStream = await mediaDevices.getUserMedia({ video: { deviceId: VIRTUAL_CAMERA_ID } });
  assert.equal(videoStream.getVideoTracks().length, 1);
  assert.equal(camHardwareTracks.length, 0);
  assert.equal(createdEngines[0].started, true);
  assert.equal(createdEngines[0].audioReader, null);

  // 3. Separate audio-only getUserMedia opens real mic and connects shared audioReader to existing video engine
  const audioStream = await mediaDevices.getUserMedia({ audio: { echoCancellation: true } });
  assert.equal(audioStream.getAudioTracks().length, 1);
  assert.equal(micHardwareTracks.length, 1);
  assert.deepEqual(rawCalls[0], { audio: { echoCancellation: true }, video: false });
  assert.equal(createdEngines[0].audioReader, createdPipelines[0].readSamples);

  // 4. Mid-call updateSettings lazily starts real webcam when camera.enabled -> true, and stops it when false
  await bridge.updateSettings({ shader: "singularity", camera: { enabled: true }, audio: { mode: "studio" } });
  assert.equal(camHardwareTracks.length, 1);
  assert.equal(camHardwareTracks[0].stopped, false);
  assert.ok(createdEngines[0].cameraVideo !== null);
  assert.equal(createdPipelines[0].mode, "studio");

  await bridge.updateSettings({ camera: { enabled: false } });
  assert.equal(camHardwareTracks[0].stopped, true);
  assert.equal(createdEngines[0].cameraVideo, null);

  // 5. Stopping outgoing tracks cleans up session, pipeline, and hardware mic
  videoStream.getVideoTracks()[0].stop();
  assert.equal(createdEngines[0].disposed, true);

  audioStream.getAudioTracks()[0].stop();
  await Promise.resolve();
  assert.equal(createdPipelines[0].disposed, true);
  assert.equal(micHardwareTracks[0].stopped, true);

  // 6. Uninstall restores original mediaDevices methods
  await bridge.uninstall();
  const afterDevices = await mediaDevices.enumerateDevices();
  assert.equal(afterDevices.length, 1);
});
