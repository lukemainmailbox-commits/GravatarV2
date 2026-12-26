import assert from "node:assert/strict";
import {
  createAvatarMediaBridge,
  extractRequestedDeviceId,
  shouldInterceptAudio,
  shouldInterceptVideo,
  stripVirtualDeviceId,
  VIRTUAL_CAMERA_ID,
  VIRTUAL_CAMERA_LABEL,
  VIRTUAL_MIC_ID,
  VIRTUAL_MIC_LABEL,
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
  assert.equal(
    extractRequestedDeviceId({ deviceId: { exact: VIRTUAL_CAMERA_ID } }),
    VIRTUAL_CAMERA_ID,
  );
  assert.equal(extractRequestedDeviceId({ deviceId: { ideal: [VIRTUAL_MIC_ID] } }), VIRTUAL_MIC_ID);
  assert.equal(extractRequestedDeviceId(true), null);

  assert.equal(stripVirtualDeviceId({ deviceId: VIRTUAL_CAMERA_ID }, VIRTUAL_CAMERA_ID), true);
  assert.deepEqual(
    stripVirtualDeviceId(
      { deviceId: { exact: VIRTUAL_CAMERA_ID }, width: 1280 },
      VIRTUAL_CAMERA_ID,
    ),
    { width: 1280 },
  );

  assert.equal(shouldInterceptVideo({ video: true }, DEFAULT_AVATAR_SETTINGS), true);
  assert.equal(
    shouldInterceptVideo(
      { video: true },
      { ...DEFAULT_AVATAR_SETTINGS, interceptMode: "virtual-device" },
    ),
    false,
  );
  // CTL-4: when settings.enabled === false, virtual devices must NOT be intercepted
  assert.equal(
    shouldInterceptVideo(
      { video: { deviceId: { exact: VIRTUAL_CAMERA_ID } } },
      { ...DEFAULT_AVATAR_SETTINGS, enabled: false, interceptMode: "virtual-device" },
    ),
    false,
  );
  assert.equal(
    shouldInterceptVideo(
      { video: { deviceId: { exact: VIRTUAL_CAMERA_ID } } },
      { ...DEFAULT_AVATAR_SETTINGS, enabled: true, interceptMode: "virtual-device" },
    ),
    true,
  );

  assert.equal(shouldInterceptAudio({ audio: true }, DEFAULT_AVATAR_SETTINGS), true);
  assert.equal(
    shouldInterceptAudio(
      { audio: true },
      {
        ...DEFAULT_AVATAR_SETTINGS,
        audio: { ...DEFAULT_AVATAR_SETTINGS.audio, reactive: false, mode: "passthrough" },
      },
    ),
    false,
  );
  assert.equal(
    shouldInterceptAudio(
      { audio: { deviceId: VIRTUAL_MIC_ID } },
      { ...DEFAULT_AVATAR_SETTINGS, enabled: false },
    ),
    false,
  );
  assert.equal(
    shouldInterceptAudio(
      { audio: { deviceId: VIRTUAL_MIC_ID } },
      { ...DEFAULT_AVATAR_SETTINGS, enabled: true, interceptMode: "virtual-device" },
    ),
    true,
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
      const reader = () => ({
        freqData: new Uint8Array(512),
        timeData: new Uint8Array(1024),
        sampleRate: 48000,
        fftSize: 1024,
      });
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
  assert.ok(
    devices.some((d) => d.deviceId === VIRTUAL_CAMERA_ID && d.label === VIRTUAL_CAMERA_LABEL),
  );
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
  await bridge.updateSettings({
    shader: "singularity",
    camera: { enabled: true },
    audio: { mode: "studio" },
  });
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

Deno.test("enumerateDevices omits virtual camera and mic when settings.enabled === false", async () => {
  const mediaDevices = {
    async enumerateDevices() {
      return [
        { deviceId: "hw-cam", kind: "videoinput", label: "FaceTime HD" },
        { deviceId: "hw-mic", kind: "audioinput", label: "MacBook Mic" },
      ];
    },
    async getUserMedia() {
      throw new Error("unused");
    },
  };

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { enabled: false },
  });

  const disabledDevices = await mediaDevices.enumerateDevices();
  assert.equal(disabledDevices.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), false);
  assert.equal(disabledDevices.some((d) => d.deviceId === VIRTUAL_MIC_ID), false);

  await bridge.updateSettings({ enabled: true });
  const enabledDevices = await mediaDevices.enumerateDevices();
  assert.equal(enabledDevices.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), true);
  assert.equal(enabledDevices.some((d) => d.deviceId === VIRTUAL_MIC_ID), true);

  await bridge.uninstall();
});

Deno.test("shouldInterceptAudio respects interceptMode === 'virtual-device'", () => {
  const vdSettings = {
    ...DEFAULT_AVATAR_SETTINGS,
    enabled: true,
    interceptMode: /** @type {const} */ ("virtual-device"),
    audio: {
      ...DEFAULT_AVATAR_SETTINGS.audio,
      reactive: true,
      mode: /** @type {const} */ ("studio"),
    },
  };
  assert.equal(shouldInterceptAudio({ audio: true }, vdSettings), false);
  assert.equal(shouldInterceptAudio({ audio: { deviceId: "hw-mic" } }, vdSettings), false);
  assert.equal(shouldInterceptAudio({ audio: { deviceId: VIRTUAL_MIC_ID } }, vdSettings), true);
});

Deno.test("extractRequestedDeviceId and stripVirtualDeviceId handle groupId, sourceId, advanced, mandatory, and optional constraints", () => {
  assert.equal(extractRequestedDeviceId({ sourceId: VIRTUAL_CAMERA_ID }), VIRTUAL_CAMERA_ID);
  assert.equal(
    extractRequestedDeviceId({ advanced: [{ width: 1280 }, { deviceId: VIRTUAL_MIC_ID }] }),
    VIRTUAL_MIC_ID,
  );
  assert.equal(
    extractRequestedDeviceId({ mandatory: { sourceId: VIRTUAL_CAMERA_ID, minWidth: 1280 } }),
    VIRTUAL_CAMERA_ID,
  );
  assert.equal(
    extractRequestedDeviceId({ optional: [{ sourceId: VIRTUAL_MIC_ID }] }),
    VIRTUAL_MIC_ID,
  );

  assert.equal(
    stripVirtualDeviceId({ groupId: { exact: "shader-avatar-group" } }, VIRTUAL_CAMERA_ID),
    true,
  );
  assert.equal(
    stripVirtualDeviceId({ sourceId: VIRTUAL_CAMERA_ID }, VIRTUAL_CAMERA_ID),
    true,
  );
  assert.deepEqual(
    stripVirtualDeviceId(
      { advanced: [{ deviceId: VIRTUAL_MIC_ID }, { echoCancellation: true }] },
      VIRTUAL_MIC_ID,
    ),
    { advanced: [{ echoCancellation: true }] },
  );
  assert.deepEqual(
    stripVirtualDeviceId(
      { mandatory: { sourceId: VIRTUAL_CAMERA_ID, minWidth: 1280 } },
      VIRTUAL_CAMERA_ID,
    ),
    { mandatory: { minWidth: 1280 } },
  );
  assert.equal(
    stripVirtualDeviceId({ optional: [{ sourceId: VIRTUAL_MIC_ID }] }, VIRTUAL_MIC_ID),
    true,
  );
});

Deno.test("getUserMedia falls back to DEFAULT_VIDEO_CONSTRAINTS / { audio: true } on OverconstrainedError without swallowing errors", async () => {
  const rawCalls = [];
  const hwMic = makeFakeTrack("audio", "hw-mic");
  const hwCam = makeFakeTrack("video", "hw-cam");
  let failAudioOverconstrained = true;
  let failCamOverconstrained = true;
  /** @type {Error | null} */
  let nextCamError = null;

  const mediaDevices = {
    async enumerateDevices() {
      return [];
    },
    async getUserMedia(constraints) {
      rawCalls.push(constraints);
      if (constraints.audio && failAudioOverconstrained) {
        failAudioOverconstrained = false;
        const err = new Error("Bad audio constraint");
        err.name = "OverconstrainedError";
        throw err;
      }
      if (constraints.video && nextCamError) {
        throw nextCamError;
      }
      if (constraints.video && failCamOverconstrained) {
        failCamOverconstrained = false;
        const err = new Error("Bad video constraint");
        err.name = "OverconstrainedError";
        throw err;
      }
      const tracks = [];
      if (constraints.audio) tracks.push(hwMic);
      if (constraints.video) tracks.push(hwCam);
      return makeFakeStream(tracks);
    },
  };

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { camera: { enabled: true } },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => ({
      muted: false,
      playsInline: false,
      autoplay: false,
      readyState: 4,
      videoWidth: 640,
      videoHeight: 480,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid");
      return /** @type {any} */ ({
        settings: opts.initialSettings,
        setSettings() {},
        setAudioReader() {},
        setCameraVideo() {},
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      });
    },
    createAudioPipeline(stream, opts) {
      const outTrack = makeFakeTrack("audio", "av-aud");
      return /** @type {any} */ ({
        mode: opts.mode,
        setMode: (m) => m,
        isDisposed: () => false,
        readSamples: () => null,
        getOutputTrack: () => outTrack,
        async dispose() {
          for (const t of stream.getTracks()) t.stop();
        },
      });
    },
  });

  // Audio OverconstrainedError falls back to { audio: true, video: false }
  const audStream = await mediaDevices.getUserMedia({ audio: { sampleRate: { exact: 192000 } } });
  assert.equal(audStream.getAudioTracks().length, 1);
  assert.deepEqual(rawCalls[1], { audio: true, video: false });

  // Camera OverconstrainedError falls back to DEFAULT_VIDEO_CONSTRAINTS
  await mediaDevices.getUserMedia({ video: { width: { exact: 7680 } } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(bridge.getStatus().cameraLayerRunning, true);

  // Non-recoverable camera error populates lastCameraError
  const permErr = new Error("Permission denied");
  permErr.name = "NotAllowedError";
  nextCamError = permErr;
  await bridge.updateSettings({ camera: { enabled: false } });
  await bridge.updateSettings({ camera: { enabled: true } });
  await new Promise((r) => setTimeout(r, 10));
  assert.match(bridge.getStatus().lastCameraError ?? "", /permission|denied/i);

  await bridge.uninstall();
});

Deno.test("createAudioSession stops micStream tracks when getAudioTracks is empty or pipelineFactory throws", async () => {
  // 1. Empty audio tracks
  {
    const strayTrack = makeFakeTrack("video", "stray");
    const mediaDevices = {
      async getUserMedia() {
        return makeFakeStream([strayTrack]);
      },
    };
    const bridge = createAvatarMediaBridge({
      mediaDevices: /** @type {any} */ (mediaDevices),
      doc: null,
    });
    await assert.rejects(() => mediaDevices.getUserMedia({ audio: true }), /audio track/i);
    assert.equal(strayTrack.stopped, true);
    assert.match(bridge.getStatus().lastAudioError ?? "", /audio track/i);
    await bridge.uninstall();
  }

  // 2. pipelineFactory throws -> micStream tracks must be stopped
  {
    const micTrack = makeFakeTrack("audio", "hw-mic");
    const mediaDevices = {
      async getUserMedia() {
        return makeFakeStream([micTrack]);
      },
    };
    const bridge = createAvatarMediaBridge({
      mediaDevices: /** @type {any} */ (mediaDevices),
      doc: null,
      createAudioPipeline() {
        throw new Error("AudioContext init failed");
      },
    });
    await assert.rejects(
      () => mediaDevices.getUserMedia({ audio: true }),
      /AudioContext init failed/,
    );
    assert.equal(
      micTrack.stopped,
      true,
      "micStream tracks must be stopped when pipelineFactory throws",
    );
    assert.match(bridge.getStatus().lastAudioError ?? "", /AudioContext init failed/);
    await bridge.uninstall();
  }
});

Deno.test("getUserMedia preserves combined { audio, video } acquisition when physical cam and mic are both enabled", async () => {
  const rawCalls = [];
  const hwMic = makeFakeTrack("audio", "hw-mic");
  const hwCam = makeFakeTrack("video", "hw-cam");

  const mediaDevices = {
    async getUserMedia(constraints) {
      rawCalls.push(constraints);
      const tracks = [];
      if (constraints.audio) tracks.push(hwMic);
      if (constraints.video) tracks.push(hwCam);
      return makeFakeStream(tracks);
    },
  };

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { camera: { enabled: true } },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => ({
      muted: false,
      playsInline: false,
      autoplay: false,
      readyState: 4,
      videoWidth: 1280,
      videoHeight: 720,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid");
      return /** @type {any} */ ({
        settings: opts.initialSettings,
        setSettings() {},
        setAudioReader() {},
        setCameraVideo() {},
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      });
    },
    createAudioPipeline(stream, opts) {
      const outTrack = makeFakeTrack("audio", "av-aud");
      return /** @type {any} */ ({
        mode: opts.mode,
        setMode: (m) => m,
        isDisposed: () => false,
        readSamples: () => null,
        getOutputTrack: () => outTrack,
        async dispose() {
          for (const t of stream.getTracks()) t.stop();
        },
      });
    },
  });

  const combined = await mediaDevices.getUserMedia({ audio: true, video: true });
  assert.equal(combined.getAudioTracks().length, 1);
  assert.equal(combined.getVideoTracks().length, 1);
  assert.equal(
    rawCalls.length,
    1,
    "Combined { audio, video } should not split into two separate prompts",
  );
  assert.ok(rawCalls[0].audio && rawCalls[0].video);

  await bridge.uninstall();
});

Deno.test("updateSettings preserves active sessions in passthrough mode when enabled becomes false and recovers on re-enable", async () => {
  const hwMic = makeFakeTrack("audio", "hw-mic");
  const hwCam = makeFakeTrack("video", "hw-cam");
  const mediaDevices = {
    async enumerateDevices() {
      return [{ deviceId: "hw-cam", kind: "videoinput", label: "FaceTime" }];
    },
    async getUserMedia(c) {
      const tracks = [];
      if (c.audio) tracks.push(hwMic);
      if (c.video) tracks.push(hwCam);
      return makeFakeStream(tracks);
    },
  };

  let engineDisposed = false;
  let pipelineDisposed = false;
  const bypassCalls = [];
  const createdEngines = [];
  const createdPipelines = [];

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { enabled: true, camera: { enabled: false } },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => ({
      muted: false,
      playsInline: false,
      autoplay: false,
      readyState: 4,
      videoWidth: 1280,
      videoHeight: 720,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid");
      const eng = {
        settings: opts.initialSettings,
        audioReader: opts.audioReader ?? null,
        cameraVideo: null,
        setSettings(next) {
          eng.settings = next;
        },
        setAudioReader(fn) {
          eng.audioReader = fn;
        },
        setCameraVideo(v) {
          eng.cameraVideo = v;
        },
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {
          engineDisposed = true;
        },
      };
      createdEngines.push(eng);
      return /** @type {any} */ (eng);
    },
    createAudioPipeline(stream, opts) {
      const outTrack = makeFakeTrack("audio", "av-aud");
      const reader = () => ({
        freqData: new Uint8Array(512),
        timeData: new Uint8Array(1024),
        sampleRate: 48000,
        fftSize: 1024,
      });
      const pipe = {
        mode: opts.mode,
        bypassed: Boolean(opts.bypassed),
        setMode: (m) => {
          pipe.mode = m;
          return m;
        },
        setBypass(b) {
          pipe.bypassed = b;
          bypassCalls.push(b);
          return b;
        },
        isBypassed: () => pipe.bypassed,
        isDisposed: () => pipelineDisposed,
        getContextState: () => "running",
        readSamples: reader,
        getOutputTrack: () => outTrack,
        async dispose() {
          pipelineDisposed = true;
          for (const t of stream.getTracks()) t.stop();
        },
      };
      createdPipelines.push(pipe);
      return /** @type {any} */ (pipe);
    },
  });

  await mediaDevices.getUserMedia({ audio: true, video: true });
  assert.equal(bridge.getStatus().activeVideoSessions, 1);
  assert.equal(bridge.getStatus().activeAudioPipelines, 1);
  assert.equal(bridge.getStatus().videoPassthroughActive, false);
  assert.equal(bridge.getStatus().cameraLayerRunning, false);

  await bridge.updateSettings({ enabled: false });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(bridge.getStatus().activeVideoSessions, 1);
  assert.equal(bridge.getStatus().activeAudioPipelines, 1);
  assert.equal(engineDisposed, false);
  assert.equal(pipelineDisposed, false);
  assert.equal(hwMic.stopped, false);
  assert.equal(bridge.getStatus().videoPassthroughActive, true);
  assert.equal(bridge.getStatus().audioReactiveRunning, false);
  assert.equal(bypassCalls[bypassCalls.length - 1], true);
  assert.equal(createdEngines[0].audioReader, null);
  assert.equal(bridge.getStatus().cameraLayerRunning, true);
  assert.equal(hwCam.stopped, false);
  assert.ok(createdEngines[0].cameraVideo !== null);

  await bridge.updateSettings({ enabled: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(bypassCalls[bypassCalls.length - 1], false);
  assert.strictEqual(createdEngines[0].audioReader, createdPipelines[0].readSamples);
  assert.equal(bridge.getStatus().videoPassthroughActive, false);
  assert.equal(hwCam.stopped, true);
  assert.equal(bridge.getStatus().cameraLayerRunning, false);

  await bridge.uninstall();
});

Deno.test("primaryAudioPipeline fails over to next live session when temporary mic probe disposes or hardware track ends", async () => {
  let micCount = 0;
  const micTracks = [];
  const mediaDevices = {
    async getUserMedia(c) {
      const tracks = [];
      if (c.audio) {
        micCount++;
        const t = makeFakeTrack("audio", `hw-mic-${micCount}`);
        t.addEventListener = () => {};
        micTracks.push(t);
        tracks.push(t);
      }
      return makeFakeStream(tracks);
    },
  };

  const createdEngines = [];
  const createdPipelines = [];

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    createCanvasElement: () => ({ width: 0, height: 0 }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid");
      const eng = {
        settings: opts.initialSettings,
        audioReader: opts.audioReader ?? null,
        setSettings() {},
        setAudioReader(fn) {
          eng.audioReader = fn;
        },
        setCameraVideo() {},
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      };
      createdEngines.push(eng);
      return /** @type {any} */ (eng);
    },
    createAudioPipeline(stream, opts) {
      const idx = createdPipelines.length + 1;
      const outTrack = makeFakeTrack("audio", `av-aud-${idx}`);
      const reader = () => ({
        freqData: new Uint8Array(512),
        timeData: new Uint8Array(1024),
        sampleRate: 48000,
        fftSize: 1024,
      });
      const pipe = {
        id: idx,
        mode: opts.mode,
        disposed: false,
        setMode: (m) => m,
        isDisposed: () => pipe.disposed,
        getContextState: () => "running",
        readSamples: reader,
        getOutputTrack: () => outTrack,
        async dispose() {
          if (pipe.disposed) return;
          pipe.disposed = true;
          for (const t of stream.getTracks()) t.stop();
          opts.onDispose?.();
        },
      };
      createdPipelines.push(pipe);
      return /** @type {any} */ (pipe);
    },
  });

  await mediaDevices.getUserMedia({ video: true });
  const mainStream = await mediaDevices.getUserMedia({ audio: true });
  assert.strictEqual(createdEngines[0].audioReader, createdPipelines[0].readSamples);

  // Temporary mic probe opens; must NOT hijack primary audioReader from main call stream
  const probeStream = await mediaDevices.getUserMedia({ audio: true });
  assert.strictEqual(
    createdEngines[0].audioReader,
    createdPipelines[0].readSamples,
    "Temporary mic probe must not hijack primaryAudioPipeline",
  );

  // When main call stream stops, primaryAudioPipeline fails over to remaining live session
  mainStream.getAudioTracks()[0].stop();
  await new Promise((r) => setTimeout(r, 0));
  assert.strictEqual(createdEngines[0].audioReader, createdPipelines[1].readSamples);

  probeStream.getAudioTracks()[0].stop();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(createdEngines[0].audioReader, null);

  await bridge.uninstall();
});

Deno.test("Mute (Standby) surfaces audioWarning when audioSessions is empty and syncAudio acquires reactive audio mid-call", async () => {
  let micCount = 0;
  const mediaDevices = {
    async getUserMedia(c) {
      const tracks = [];
      if (c.audio) {
        micCount++;
        tracks.push(makeFakeTrack("audio", `hw-mic-${micCount}`));
      }
      return makeFakeStream(tracks);
    },
  };

  const createdEngines = [];
  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { audio: { reactive: false, mode: "passthrough" } },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid");
      const eng = {
        settings: opts.initialSettings,
        audioReader: opts.audioReader ?? null,
        setSettings(s) {
          eng.settings = s;
        },
        setAudioReader(fn) {
          eng.audioReader = fn;
        },
        setCameraVideo() {},
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      };
      createdEngines.push(eng);
      return /** @type {any} */ (eng);
    },
    createAudioPipeline(stream, opts) {
      const outTrack = makeFakeTrack("audio", "av-aud");
      const reader = () => ({
        freqData: new Uint8Array(512),
        timeData: new Uint8Array(1024),
        sampleRate: 48000,
        fftSize: 1024,
      });
      const pipe = {
        disposed: false,
        setMode: (m) => m,
        isDisposed: () => pipe.disposed,
        getContextState: () => "running",
        readSamples: reader,
        getOutputTrack: () => outTrack,
        async dispose() {
          pipe.disposed = true;
          for (const t of stream.getTracks()) t.stop();
          opts.onDispose?.();
        },
      };
      return /** @type {any} */ (pipe);
    },
  });

  // Video-only call while audio.reactive === false
  await mediaDevices.getUserMedia({ video: true });
  assert.equal(bridge.getStatus().activeAudioPipelines, 0);

  // Switching to Mute (Standby) with no intercepted audio session surfaces privacy warning
  await bridge.updateSettings({ audio: { mode: "mute" } });
  assert.match(bridge.getStatus().audioWarning ?? "", /mute|mic|audio/i);

  // Restoring passthrough clears warning; toggling audio.reactive -> true acquires mic mid-call
  await bridge.updateSettings({ audio: { mode: "passthrough", reactive: true } });
  assert.equal(bridge.getStatus().audioWarning, null);
  assert.equal(bridge.getStatus().activeAudioPipelines, 1);
  assert.ok(createdEngines[0].audioReader !== null);

  await bridge.uninstall();
});

Deno.test("mountHiddenElement places hiddenHost within viewport bounds and re-attaches when disconnected by SPA hydration", async () => {
  const hosts = [];
  const doc = {
    body: {
      children: [],
      appendChild(node) {
        node.isConnected = true;
        this.children.push(node);
      },
    },
    createElement(tag) {
      const el = {
        tagName: tag.toUpperCase(),
        style: {},
        attrs: {},
        isConnected: false,
        children: [],
        width: 0,
        height: 0,
        setAttribute(k, v) {
          this.attrs[k] = v;
        },
        appendChild(child) {
          child.isConnected = true;
          this.children.push(child);
        },
        remove() {
          this.isConnected = false;
        },
      };
      if (tag === "div") hosts.push(el);
      return el;
    },
  };

  const mediaDevices = {
    async getUserMedia() {
      return makeFakeStream([]);
    },
  };

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: /** @type {any} */ (doc),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid");
      return /** @type {any} */ ({
        settings: opts.initialSettings,
        setSettings() {},
        setAudioReader() {},
        setCameraVideo() {},
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      });
    },
  });

  await mediaDevices.getUserMedia({ video: true });
  assert.equal(hosts.length, 1);
  const firstHost = hosts[0];
  assert.equal(firstHost.style.position, "fixed");
  assert.equal(firstHost.style.left, "0px");
  assert.equal(firstHost.style.top, "0px");
  assert.ok(parseInt(firstHost.style.width, 10) >= 2);
  assert.ok(parseInt(firstHost.style.height, 10) >= 2);
  assert.equal(firstHost.style.opacity, "0.001");
  assert.equal(firstHost.style.pointerEvents, "none");
  assert.equal(firstHost.style.zIndex, "-1");
  assert.equal(firstHost.isConnected, true);

  // Simulate SPA clearing document.body so firstHost becomes disconnected
  firstHost.isConnected = false;
  await mediaDevices.getUserMedia({ video: true });
  assert.ok(
    hosts.some((h) => h.isConnected === true),
    "Disconnected hiddenHost must be recreated/re-attached",
  );

  await bridge.uninstall();
});

Deno.test("concurrent VideoSessions share one physical camera stream and release it only when last session stops", async () => {
  let camOpenCount = 0;
  const camTracks = [];
  const mediaDevices = {
    async getUserMedia(c) {
      if (c.video) {
        camOpenCount++;
        const t = makeFakeTrack("video", `hw-cam-${camOpenCount}`);
        t.readyState = "live";
        t.addEventListener = () => {};
        t.removeEventListener = () => {};
        camTracks.push(t);
        return makeFakeStream([t]);
      }
      return makeFakeStream([]);
    },
  };

  const createdEngines = [];
  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { camera: { enabled: true } },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => ({
      muted: false,
      playsInline: false,
      autoplay: false,
      readyState: 4,
      videoWidth: 1280,
      videoHeight: 720,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", `av-vid-${createdEngines.length + 1}`);
      const eng = {
        settings: opts.initialSettings,
        cameraVideo: null,
        setSettings() {},
        setAudioReader() {},
        setCameraVideo(v) {
          eng.cameraVideo = v;
        },
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      };
      createdEngines.push(eng);
      return /** @type {any} */ (eng);
    },
  });

  const s1 = await mediaDevices.getUserMedia({ video: true });
  const s2 = await mediaDevices.getUserMedia({ video: true });
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(
    camOpenCount,
    1,
    "Concurrent VideoSessions must share a single physical camera stream",
  );
  assert.ok(createdEngines[0].cameraVideo !== null);
  assert.strictEqual(createdEngines[0].cameraVideo, createdEngines[1].cameraVideo);

  // Stopping session 1 keeps physical camera alive for session 2
  s1.getVideoTracks()[0].stop();
  assert.equal(camTracks[0].stopped, false);
  assert.equal(bridge.getStatus().cameraLayerRunning, true);

  // Stopping session 2 releases the physical camera
  s2.getVideoTracks()[0].stop();
  assert.equal(camTracks[0].stopped, true);
  assert.equal(bridge.getStatus().cameraLayerRunning, false);

  await bridge.uninstall();
});

Deno.test("hardware camera track ended event resets stream and allows re-acquisition", async () => {
  let camOpenCount = 0;
  const camTracks = [];
  const mediaDevices = {
    async getUserMedia(c) {
      if (c.video) {
        camOpenCount++;
        const listeners = new Map();
        const t = {
          kind: "video",
          id: `hw-cam-${camOpenCount}`,
          stopped: false,
          readyState: "live",
          stop() {
            this.stopped = true;
            this.readyState = "ended";
          },
          addEventListener(type, fn) {
            const set = listeners.get(type) ?? new Set();
            set.add(fn);
            listeners.set(type, set);
          },
          removeEventListener(type, fn) {
            listeners.get(type)?.delete(fn);
          },
          emit(type) {
            for (const fn of [...(listeners.get(type) ?? [])]) fn();
          },
        };
        camTracks.push(t);
        return makeFakeStream([t]);
      }
      return makeFakeStream([]);
    },
  };

  const createdEngines = [];
  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { camera: { enabled: true } },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => ({
      muted: false,
      playsInline: false,
      autoplay: false,
      readyState: 4,
      videoWidth: 1280,
      videoHeight: 720,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid");
      const eng = {
        settings: opts.initialSettings,
        cameraVideo: null,
        setSettings(s) {
          eng.settings = s;
        },
        setAudioReader() {},
        setCameraVideo(v) {
          eng.cameraVideo = v;
        },
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      };
      createdEngines.push(eng);
      return /** @type {any} */ (eng);
    },
  });

  await mediaDevices.getUserMedia({ video: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(bridge.getStatus().cameraLayerRunning, true);

  // Unplug webcam -> ended event
  camTracks[0].readyState = "ended";
  camTracks[0].emit("ended");
  await new Promise((r) => setTimeout(r, 5));

  assert.equal(bridge.getStatus().cameraLayerRunning, false);
  assert.equal(createdEngines[0].cameraVideo, null);

  // Re-sync acquires a fresh physical camera stream
  await bridge.updateSettings({ camera: { enabled: true } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(camOpenCount, 2);
  assert.equal(bridge.getStatus().cameraLayerRunning, true);

  await bridge.uninstall();
});

Deno.test("createVideoSession does not block getUserMedia resolution on slow videoEl.play() and gates engine camera binding on frame readiness", async () => {
  let resolvePlay;
  const playPromise = new Promise((r) => {
    resolvePlay = r;
  });
  const videoListeners = new Map();
  const fakeVideo = {
    muted: false,
    playsInline: false,
    autoplay: false,
    readyState: 0,
    videoWidth: 0,
    videoHeight: 0,
    srcObject: null,
    addEventListener(type, fn) {
      const set = videoListeners.get(type) ?? new Set();
      set.add(fn);
      videoListeners.set(type, set);
    },
    removeEventListener(type, fn) {
      videoListeners.get(type)?.delete(fn);
    },
    emit(type) {
      for (const fn of [...(videoListeners.get(type) ?? [])]) fn();
    },
    play: () => playPromise,
    pause: () => {},
  };

  const mediaDevices = {
    async getUserMedia() {
      return makeFakeStream([makeFakeTrack("video", "hw-cam")]);
    },
  };

  const boundVideos = [];
  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { camera: { enabled: true } },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => fakeVideo,
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid");
      return /** @type {any} */ ({
        settings: opts.initialSettings,
        setSettings() {},
        setAudioReader() {},
        setCameraVideo(v) {
          boundVideos.push(v);
        },
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      });
    },
  });

  // getUserMedia must resolve immediately without waiting for slow videoEl.play()
  const stream = await Promise.race([
    mediaDevices.getUserMedia({ video: true }),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("getUserMedia hung on play()")), 30)
    ),
  ]);
  assert.equal(stream.getVideoTracks().length, 1);

  // Before play() finishes and before frame is decoded, engine must not receive an unready video
  assert.equal(boundVideos.some((v) => v !== null), false);

  // Resolve play(), still readyState=0 -> still not bound until decoded frame arrives
  resolvePlay();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(boundVideos.some((v) => v !== null), false);

  // Simulate decoded frame arriving -> loadeddata binds video immediately
  fakeVideo.readyState = 2;
  fakeVideo.videoWidth = 1280;
  fakeVideo.videoHeight = 720;
  fakeVideo.emit("loadeddata");
  assert.strictEqual(boundVideos[boundVideos.length - 1], fakeVideo);

  await bridge.uninstall();
});

Deno.test("rapid camera.enabled true -> false -> true toggle while hardwareCamPending is true performs follow-up sync instead of stranding camera OFF", async () => {
  let resolveCam1;
  let camCalls = 0;
  const mediaDevices = {
    async getUserMedia(c) {
      if (c.video) {
        camCalls++;
        if (camCalls === 1) {
          return await new Promise((r) => {
            resolveCam1 = r;
          });
        }
        return makeFakeStream([makeFakeTrack("video", `hw-cam-${camCalls}`)]);
      }
      return makeFakeStream([]);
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
      readyState: 4,
      videoWidth: 1280,
      videoHeight: 720,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid");
      return /** @type {any} */ ({
        settings: opts.initialSettings,
        setSettings() {},
        setAudioReader() {},
        setCameraVideo() {},
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      });
    },
  });

  await mediaDevices.getUserMedia({ video: true });

  // Start enabling camera (leaves rawGetUserMedia pending)
  const p1 = bridge.updateSettings({ camera: { enabled: true } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(camCalls, 1);

  // Rapidly toggle false -> true while camCalls === 1 is still pending
  await bridge.updateSettings({ camera: { enabled: false } });
  const p2 = bridge.updateSettings({ camera: { enabled: true } });

  // First acquisition resolves -> sees dirty/re-sync needed -> ends up running!
  const track1 = makeFakeTrack("video", "hw-cam-1");
  resolveCam1(makeFakeStream([track1]));
  await Promise.all([p1, p2]);
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(bridge.getStatus().cameraLayerRunning, true);

  await bridge.uninstall();
});

Deno.test("respects settings.camera.deviceId when non-empty and exposes lastCameraError on delayed gesture failure", async () => {
  const rawCalls = [];
  let rejectNext = false;
  const mediaDevices = {
    async getUserMedia(c) {
      rawCalls.push(c);
      if (rejectNext) {
        const err = new Error("User gesture required");
        err.name = "NotAllowedError";
        throw err;
      }
      return makeFakeStream([makeFakeTrack("video", "usb-cam")]);
    },
  };

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { camera: { enabled: true, deviceId: "usb-brio-4k" } },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => ({
      muted: false,
      playsInline: false,
      autoplay: false,
      readyState: 4,
      videoWidth: 1280,
      videoHeight: 720,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid");
      return /** @type {any} */ ({
        settings: opts.initialSettings,
        setSettings() {},
        setAudioReader() {},
        setCameraVideo() {},
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      });
    },
  });

  await mediaDevices.getUserMedia({ video: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(rawCalls[0].video.deviceId, { exact: "usb-brio-4k" });

  // Delayed syncCamera failure exposes actionable lastCameraError
  rejectNext = true;
  await bridge.updateSettings({ camera: { enabled: false } });
  await bridge.updateSettings({ camera: { enabled: true } });
  await new Promise((r) => setTimeout(r, 10));
  assert.match(bridge.getStatus().lastCameraError ?? "", /NotAllowedError|gesture|permission/i);

  await bridge.uninstall();
});

Deno.test("getStatus exposes audioContextState, accurate audioReactiveRunning, and honors settings.audio.deviceId", async () => {
  const rawCalls = [];
  let ctxState = "suspended";
  const mediaDevices = {
    async getUserMedia(c) {
      rawCalls.push(c);
      return makeFakeStream([makeFakeTrack("audio", "scarlett-mic")]);
    },
  };

  let currentMode = "passthrough";
  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { audio: { reactive: true, mode: "passthrough", deviceId: "scarlett-usb" } },
    createAudioPipeline(stream, opts) {
      const outTrack = makeFakeTrack("audio", "av-aud");
      return /** @type {any} */ ({
        disposed: false,
        setMode(m) {
          currentMode = m;
          return m;
        },
        isMuted: () => currentMode === "mute",
        isDisposed: () => false,
        getContextState: () => ctxState,
        readSamples: () => (ctxState === "running"
          ? {
            freqData: new Uint8Array(512),
            timeData: new Uint8Array(1024),
            sampleRate: 48000,
            fftSize: 1024,
          }
          : null),
        getOutputTrack: () => outTrack,
        async dispose() {
          for (const t of stream.getTracks()) t.stop();
          opts.onDispose?.();
        },
      });
    },
  });

  // Before audio session starts
  assert.equal(bridge.getStatus().audioContextState, "none");
  assert.equal(bridge.getStatus().audioReactiveRunning, false);

  await mediaDevices.getUserMedia({ audio: true });
  assert.deepEqual(rawCalls[0].audio.deviceId, { exact: "scarlett-usb" });

  // While AudioContext is suspended, audioReactiveRunning must be false
  assert.equal(bridge.getStatus().audioContextState, "suspended");
  assert.equal(bridge.getStatus().audioReactiveRunning, false);

  // Once running, audioReactiveRunning is true
  ctxState = "running";
  assert.equal(bridge.getStatus().audioContextState, "running");
  assert.equal(bridge.getStatus().audioReactiveRunning, true);

  // When audio.reactive is false or mode is mute, audioReactiveRunning must be false
  await bridge.updateSettings({ audio: { reactive: false } });
  assert.equal(bridge.getStatus().audioReactiveRunning, false);
  await bridge.updateSettings({ audio: { reactive: true, mode: "mute" } });
  assert.equal(bridge.getStatus().audioReactiveRunning, false);

  await bridge.uninstall();
});

Deno.test("updateCustomShader hot-swaps active video sessions and exposes lastShaderError on compile failure or context loss", async () => {
  const swappedSources = [];
  let failSwap = false;
  let capturedOnContextLost = null;
  const mediaDevices = {
    async getUserMedia() {
      return makeFakeStream([]);
    },
  };

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    createCanvasElement: () => ({ width: 0, height: 0 }),
    initialSettings: { shader: "custom", camera: { enabled: false }, audio: { reactive: false } },
    initialCustomShader:
      "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(0.0);}",
    createEngine(_canvas, opts) {
      capturedOnContextLost = opts.onContextLost;
      const outTrack = makeFakeTrack("video", "custom-vid");
      return /** @type {any} */ ({
        setSettings() {},
        setAudioReader() {},
        setCameraVideo() {},
        setCustomShader(src) {
          swappedSources.push(src);
          return failSwap
            ? { ok: false, error: "Compile error line 3" }
            : { ok: true, error: null };
        },
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      });
    },
  });

  await mediaDevices.getUserMedia({ video: true });
  const okRes = bridge.updateCustomShader(
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(1.0);}",
  );
  assert.equal(okRes.ok, true);
  assert.equal(bridge.getStatus().lastShaderError, null);
  assert.equal(swappedSources.length, 1);

  failSwap = true;
  const badRes = bridge.updateCustomShader(
    "#version 300 es\nprecision highp float;\nout vec4 fragColor;\nvoid main(){fragColor=vec4(2.0);}",
  );
  assert.equal(badRes.ok, false);
  assert.equal(bridge.getStatus().lastShaderError, "Compile error line 3");

  capturedOnContextLost?.("WebGL2 context lost; fell back to Voice Orb.");
  assert.equal(bridge.getSettings().shader, "voice");
  assert.match(bridge.getStatus().lastShaderError ?? "", /WebGL2 context lost/);

  await bridge.uninstall();
});

Deno.test("shouldInterceptVideo and shouldInterceptAudio allow switchable sessions in replace mode when disabled while staying non-intercepting in virtual-device mode", () => {
  const replaceOff = {
    ...DEFAULT_AVATAR_SETTINGS,
    enabled: false,
    interceptMode: /** @type {const} */ ("replace"),
  };
  assert.equal(shouldInterceptVideo({ video: true }, replaceOff), true);
  assert.equal(shouldInterceptAudio({ audio: true }, replaceOff), true);
  assert.equal(shouldInterceptVideo({ video: { deviceId: VIRTUAL_CAMERA_ID } }, replaceOff), false);
  assert.equal(shouldInterceptAudio({ audio: { deviceId: VIRTUAL_MIC_ID } }, replaceOff), false);

  const vdOff = {
    ...DEFAULT_AVATAR_SETTINGS,
    enabled: false,
    interceptMode: /** @type {const} */ ("virtual-device"),
  };
  assert.equal(shouldInterceptVideo({ video: true }, vdOff), false);
  assert.equal(shouldInterceptAudio({ audio: true }, vdOff), false);
  assert.equal(shouldInterceptVideo({ video: { deviceId: VIRTUAL_CAMERA_ID } }, vdOff), false);
  assert.equal(shouldInterceptAudio({ audio: { deviceId: VIRTUAL_MIC_ID } }, vdOff), false);
});

Deno.test("OFF -> ON mid-call in replace mode acquires combined stream once, starts in bypass, and activates shader on toggle", async () => {
  const rawCalls = [];
  const hwMic = makeFakeTrack("audio", "hw-mic-off");
  const hwCam = makeFakeTrack("video", "hw-cam-off");

  const mediaDevices = {
    async getUserMedia(constraints) {
      rawCalls.push(constraints);
      const tracks = [];
      if (constraints.audio) tracks.push(hwMic);
      if (constraints.video) tracks.push(hwCam);
      return makeFakeStream(tracks);
    },
  };

  const createdEngines = [];
  const pipelineOpts = [];
  const bypassCalls = [];

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: {
      enabled: false,
      camera: { enabled: false },
      audio: { reactive: true, mode: "passthrough" },
    },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => ({
      muted: false,
      playsInline: false,
      autoplay: false,
      readyState: 4,
      videoWidth: 1280,
      videoHeight: 720,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid-off");
      const eng = {
        settings: opts.initialSettings,
        audioReader: opts.audioReader ?? null,
        cameraVideo: null,
        setSettings(next) {
          eng.settings = next;
        },
        setAudioReader(fn) {
          eng.audioReader = fn;
        },
        setCameraVideo(v) {
          eng.cameraVideo = v;
        },
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      };
      createdEngines.push(eng);
      return /** @type {any} */ (eng);
    },
    createAudioPipeline(stream, opts) {
      pipelineOpts.push(opts);
      const outTrack = makeFakeTrack("audio", "av-aud-off");
      const reader = () => ({
        freqData: new Uint8Array(512),
        timeData: new Uint8Array(1024),
        sampleRate: 48000,
        fftSize: 1024,
      });
      const pipe = {
        bypassed: Boolean(opts.bypassed),
        setMode: (m) => m,
        setBypass(b) {
          pipe.bypassed = b;
          bypassCalls.push(b);
          return b;
        },
        isDisposed: () => false,
        getContextState: () => (pipe.bypassed ? "none" : "running"),
        readSamples: reader,
        getOutputTrack: () => outTrack,
        async dispose() {
          for (const t of stream.getTracks()) t.stop();
        },
      };
      return /** @type {any} */ (pipe);
    },
  });

  const callStream = await mediaDevices.getUserMedia({ audio: true, video: true });
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(callStream.getAudioTracks().length, 1);
  assert.equal(callStream.getVideoTracks().length, 1);
  assert.equal(rawCalls.length, 1, "Starting OFF must acquire audio+video in one combined prompt");
  assert.ok(rawCalls[0].audio && rawCalls[0].video);
  assert.equal(pipelineOpts[0].bypassed, true);
  assert.equal(bridge.getStatus().videoPassthroughActive, true);
  assert.equal(bridge.getStatus().cameraLayerRunning, true);
  assert.equal(createdEngines[0].audioReader, null);

  await bridge.updateSettings({ enabled: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(createdEngines[0].settings.enabled, true);
  assert.equal(bypassCalls[bypassCalls.length - 1], false);
  assert.ok(createdEngines[0].audioReader !== null);
  assert.equal(bridge.getStatus().videoPassthroughActive, false);
  assert.equal(hwCam.stopped, true);
  assert.equal(bridge.getStatus().cameraLayerRunning, false);

  await bridge.uninstall();
});

Deno.test("updateSettings dispatches devicechange event only when enabled toggles and tolerates missing dispatchEvent", async () => {
  const dispatched = [];
  const mediaDevices = {
    async getUserMedia() {
      return makeFakeStream([]);
    },
    dispatchEvent(ev) {
      dispatched.push(ev.type);
      return true;
    },
  };

  for (
    const interceptMode of [
      /** @type {const} */ ("replace"),
      /** @type {const} */ ("virtual-device"),
    ]
  ) {
    dispatched.length = 0;
    const bridge = createAvatarMediaBridge({
      mediaDevices: /** @type {any} */ (mediaDevices),
      doc: null,
      initialSettings: { enabled: true, interceptMode },
    });

    await bridge.updateSettings({ shader: "singularity", fps: 60 });
    assert.equal(dispatched.length, 0, "Non-enabled patches must not dispatch devicechange");

    await bridge.updateSettings({ enabled: false });
    await bridge.updateSettings({ enabled: true });
    assert.deepEqual(dispatched, ["devicechange", "devicechange"]);

    await bridge.uninstall();
  }

  // Missing dispatchEvent must not throw
  const minimalDevices = {
    async getUserMedia() {
      return makeFakeStream([]);
    },
  };
  const minimalBridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (minimalDevices),
    doc: null,
  });
  await minimalBridge.updateSettings({ enabled: false });
  assert.equal(minimalBridge.getSettings().enabled, false);
  await minimalBridge.uninstall();
});

Deno.test("rapid ON -> OFF -> ON stops late pending camera track and NotAllowedError on ON -> OFF preserves videoSession", async () => {
  // 1. Rapid ON -> OFF -> ON while acquirePhysicalCameraStream is pending
  {
    let resolveCam;
    const mediaDevices = {
      async getUserMedia(c) {
        if (c.video) {
          return await new Promise((r) => {
            resolveCam = (stream) => r(stream);
          });
        }
        return makeFakeStream([]);
      },
    };

    const bridge = createAvatarMediaBridge({
      mediaDevices: /** @type {any} */ (mediaDevices),
      doc: null,
      initialSettings: { enabled: true, camera: { enabled: false }, audio: { reactive: false } },
      createCanvasElement: () => ({ width: 0, height: 0 }),
      createVideoElement: () => ({
        muted: false,
        playsInline: false,
        autoplay: false,
        readyState: 4,
        videoWidth: 1280,
        videoHeight: 720,
        srcObject: null,
        play: async () => {},
        pause: () => {},
      }),
      MediaStreamClass: /** @type {any} */ (function (tracks) {
        return makeFakeStream(tracks);
      }),
      createEngine(_canvas, opts) {
        const outTrack = makeFakeTrack("video", "av-vid");
        return /** @type {any} */ ({
          settings: opts.initialSettings,
          setSettings() {},
          setAudioReader() {},
          setCameraVideo() {},
          start() {},
          captureStream: () => makeFakeStream([outTrack]),
          dispose() {},
        });
      },
    });

    await mediaDevices.getUserMedia({ video: true });
    const pOff = bridge.updateSettings({ enabled: false });
    await new Promise((r) => setTimeout(r, 0));
    const pOn = bridge.updateSettings({ enabled: true });

    const camTrack = makeFakeTrack("video", "late-hw-cam");
    resolveCam(makeFakeStream([camTrack]));
    await Promise.all([pOff, pOn]);
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(
      camTrack.stopped,
      true,
      "Late hardware camera track must be stopped when already back ON",
    );
    assert.equal(bridge.getStatus().cameraLayerRunning, false);

    await bridge.uninstall();
  }

  // 2. NotAllowedError when switching ON -> OFF preserves session and sets actionable lastCameraError
  {
    const mediaDevices = {
      async getUserMedia(c) {
        if (c.video) {
          const err = new Error("Permission denied");
          err.name = "NotAllowedError";
          throw err;
        }
        return makeFakeStream([]);
      },
    };

    const bridge = createAvatarMediaBridge({
      mediaDevices: /** @type {any} */ (mediaDevices),
      doc: null,
      initialSettings: { enabled: true, camera: { enabled: false }, audio: { reactive: false } },
      createCanvasElement: () => ({ width: 0, height: 0 }),
      MediaStreamClass: /** @type {any} */ (function (tracks) {
        return makeFakeStream(tracks);
      }),
      createEngine(_canvas, opts) {
        const outTrack = makeFakeTrack("video", "av-vid-perm");
        return /** @type {any} */ ({
          settings: opts.initialSettings,
          setSettings() {},
          setAudioReader() {},
          setCameraVideo() {},
          start() {},
          captureStream: () => makeFakeStream([outTrack]),
          dispose() {},
        });
      },
    });

    await mediaDevices.getUserMedia({ video: true });
    await bridge.updateSettings({ enabled: false });
    await new Promise((r) => setTimeout(r, 10));

    assert.equal(bridge.getStatus().activeVideoSessions, 1);
    assert.match(bridge.getStatus().lastCameraError ?? "", /camera access|permission/i);

    // Toggling back ON clears the passthrough camera notice and recovers immediately
    await bridge.updateSettings({ enabled: true });
    assert.equal(bridge.getStatus().activeVideoSessions, 1);
    assert.equal(bridge.getStatus().lastCameraError, null);

    await bridge.uninstall();
  }
});

Deno.test("VIRTUAL_CAMERA_LABEL uses concise display name, needsPhysicalCamera stays stable under per-shader cameraEnabled: false, and audioReactiveRunning respects per-shader audioReactive", async () => {
  assert.equal(VIRTUAL_CAMERA_LABEL, "Shader Avatar Camera");

  const camTracks = [];
  let camAcquires = 0;
  const mediaDevices = {
    async enumerateDevices() {
      return [];
    },
    async getUserMedia(constraints) {
      const tracks = [];
      if (constraints.video) {
        camAcquires++;
        const t = makeFakeTrack("video", `hw-cam-${camAcquires}`);
        camTracks.push(t);
        tracks.push(t);
      }
      if (constraints.audio) {
        tracks.push(makeFakeTrack("audio", "hw-mic-1"));
      }
      return makeFakeStream(tracks);
    },
  };

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: {
      enabled: true,
      shader: "voice",
      camera: { enabled: true },
      audio: { reactive: true, mode: "passthrough" },
      voice: { audioReactive: true, cameraEnabled: true },
      horizon: { audioReactive: false, cameraEnabled: false },
    },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => ({
      muted: false,
      playsInline: false,
      autoplay: false,
      readyState: 4,
      videoWidth: 640,
      videoHeight: 480,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", "av-vid-parity");
      return /** @type {any} */ ({
        settings: opts.initialSettings,
        setSettings() {},
        setAudioReader() {},
        setCameraVideo() {},
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      });
    },
    createAudioPipeline(stream, opts) {
      const outTrack = makeFakeTrack("audio", "av-aud-parity");
      return /** @type {any} */ ({
        mode: opts.mode,
        setMode: (m) => m,
        isMuted: () => false,
        isDisposed: () => false,
        getContextState: () => "running",
        readSamples: () => null,
        getOutputTrack: () => outTrack,
        async dispose() {
          for (const t of stream.getTracks()) t.stop();
        },
      });
    },
  });

  await mediaDevices.getUserMedia({ video: true, audio: true });
  assert.equal(camAcquires, 1);
  assert.equal(camTracks[0].stopped, false);
  assert.equal(bridge.getStatus().audioReactiveRunning, true);

  // Switching to horizon (audioReactive: false, cameraEnabled: false) keeps hardware webcam alive
  await bridge.updateSettings({ shader: "horizon" });
  assert.equal(camAcquires, 1);
  assert.equal(camTracks[0].stopped, false);
  assert.equal(bridge.getStatus().audioReactiveRunning, false);

  // Switching back to voice restores audioReactiveRunning: true without re-acquiring webcam
  await bridge.updateSettings({ shader: "voice" });
  assert.equal(camAcquires, 1);
  assert.equal(camTracks[0].stopped, false);
  assert.equal(bridge.getStatus().audioReactiveRunning, true);

  await bridge.uninstall();
});

Deno.test("bridge.getStatus() exposes paused, gates audioReactiveRunning, propagates paused to all sessions, and keeps shared camera warm", async () => {
  const camTracks = [];
  let camAcquires = 0;
  const createdEngines = [];
  const mediaDevices = {
    async enumerateDevices() {
      return [];
    },
    async getUserMedia(constraints) {
      const tracks = [];
      if (constraints.video) {
        camAcquires++;
        const t = makeFakeTrack("video", `hw-cam-${camAcquires}`);
        camTracks.push(t);
        tracks.push(t);
      }
      if (constraints.audio) {
        tracks.push(makeFakeTrack("audio", "hw-mic-1"));
      }
      return makeFakeStream(tracks);
    },
  };

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: {
      enabled: true,
      paused: false,
      camera: { enabled: true },
      audio: { reactive: true, mode: "passthrough" },
    },
    createCanvasElement: () => ({ width: 0, height: 0 }),
    createVideoElement: () => ({
      muted: false,
      playsInline: false,
      autoplay: false,
      readyState: 4,
      videoWidth: 640,
      videoHeight: 480,
      srcObject: null,
      play: async () => {},
      pause: () => {},
    }),
    MediaStreamClass: /** @type {any} */ (function (tracks) {
      return makeFakeStream(tracks);
    }),
    createEngine(_canvas, opts) {
      const outTrack = makeFakeTrack("video", `av-vid-pause-${createdEngines.length + 1}`);
      const eng = {
        settings: opts.initialSettings,
        setSettings(next) {
          eng.settings = next;
        },
        setAudioReader() {},
        setCameraVideo() {},
        start() {},
        captureStream: () => makeFakeStream([outTrack]),
        dispose() {},
      };
      createdEngines.push(eng);
      return /** @type {any} */ (eng);
    },
    createAudioPipeline(stream, opts) {
      const outTrack = makeFakeTrack("audio", "av-aud-pause");
      return /** @type {any} */ ({
        mode: opts.mode,
        setMode: (m) => m,
        setBypass() {},
        isMuted: () => false,
        isDisposed: () => false,
        getContextState: () => "running",
        readSamples: () => null,
        getOutputTrack: () => outTrack,
        async dispose() {
          for (const t of stream.getTracks()) t.stop();
        },
      });
    },
  });

  // Edge path: pausing with zero active video sessions still reports paused: true
  assert.equal(bridge.getStatus().paused, false);
  await bridge.updateSettings({ paused: true });
  assert.equal(bridge.getStatus().paused, true);
  assert.equal(bridge.getStatus().activeVideoSessions, 0);
  await bridge.updateSettings({ paused: false });
  assert.equal(bridge.getStatus().paused, false);

  // Two active video sessions + live audio pipeline
  await mediaDevices.getUserMedia({ video: true, audio: true });
  await mediaDevices.getUserMedia({ video: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(createdEngines.length, 2);
  assert.equal(camAcquires, 1);
  assert.equal(bridge.getStatus().paused, false);
  assert.equal(bridge.getStatus().audioReactiveRunning, true);

  // Pause propagates to every session, gates audioReactiveRunning, and retains warm camera
  await bridge.updateSettings({ paused: true });
  assert.equal(bridge.getStatus().paused, true);
  assert.equal(bridge.getStatus().audioReactiveRunning, false);
  assert.equal(createdEngines[0].settings.paused, true);
  assert.equal(createdEngines[1].settings.paused, true);
  assert.equal(camTracks[0].stopped, false);
  assert.equal(camAcquires, 1);

  // Resume restores audioReactiveRunning without re-acquiring webcam
  await bridge.updateSettings({ paused: false });
  assert.equal(bridge.getStatus().paused, false);
  assert.equal(bridge.getStatus().audioReactiveRunning, true);
  assert.equal(createdEngines[0].settings.paused, false);
  assert.equal(createdEngines[1].settings.paused, false);
  assert.equal(camAcquires, 1);

  // Edge path: pausing while enabled: false (passthrough) propagates without tearing down shared camera
  await bridge.updateSettings({ enabled: false });
  await bridge.updateSettings({ paused: true });
  assert.equal(bridge.getStatus().paused, true);
  assert.equal(bridge.getStatus().videoPassthroughActive, true);
  assert.equal(bridge.getStatus().audioReactiveRunning, false);
  assert.equal(createdEngines[0].settings.paused, true);
  assert.equal(createdEngines[1].settings.paused, true);
  assert.equal(camTracks[0].stopped, false);
  assert.equal(camAcquires, 1);

  await bridge.uninstall();
});

Deno.test("createAvatarMediaBridge lazily bypasses interception on sandbox documents and keeps intercepting non-sandbox or minimal docs", async () => {
  function setupBridge(doc) {
    let rawGetUserMediaCalls = 0;
    let engineCalls = 0;
    let pipelineCalls = 0;
    const rawCamTrack = makeFakeTrack("video", "raw-cam");
    const rawMicTrack = makeFakeTrack("audio", "raw-mic");
    const mediaDevices = {
      async enumerateDevices() {
        return [{ deviceId: "hw-cam", kind: "videoinput", label: "Built-in Camera" }];
      },
      async getUserMedia(constraints) {
        rawGetUserMediaCalls++;
        const tracks = [];
        if (constraints.video) tracks.push(rawCamTrack);
        if (constraints.audio) tracks.push(rawMicTrack);
        return makeFakeStream(tracks);
      },
    };
    const bridge = createAvatarMediaBridge({
      mediaDevices: /** @type {any} */ (mediaDevices),
      doc: /** @type {any} */ (doc),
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
      createEngine() {
        engineCalls++;
        const outTrack = makeFakeTrack("video", "avatar-vid");
        return /** @type {any} */ ({
          setSettings() {},
          setAudioReader() {},
          setCameraVideo() {},
          start() {},
          captureStream: () => makeFakeStream([outTrack]),
          dispose() {},
        });
      },
      createAudioPipeline(stream, opts) {
        pipelineCalls++;
        const outTrack = makeFakeTrack("audio", "avatar-aud");
        return /** @type {any} */ ({
          mode: opts.mode,
          setMode: (m) => m,
          setBypass() {},
          isMuted: () => false,
          isDisposed: () => false,
          getContextState: () => "running",
          readSamples: () => null,
          getOutputTrack: () => outTrack,
          async dispose() {
            for (const t of stream.getTracks()) t.stop();
          },
        });
      },
    });
    return {
      bridge,
      mediaDevices,
      rawCamTrack,
      rawMicTrack,
      counts: () => ({ rawGetUserMediaCalls, engineCalls, pipelineCalls }),
    };
  }

  // Happy path: data-shader-avatar-app="true" on documentElement
  {
    const env = setupBridge({
      documentElement: {
        getAttribute: (name) => (name === "data-shader-avatar-app" ? "true" : null),
      },
      querySelector: () => null,
    });
    const devices = await env.mediaDevices.enumerateDevices();
    assert.equal(devices.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), false);
    assert.equal(devices.some((d) => d.deviceId === VIRTUAL_MIC_ID), false);

    const stream = await env.mediaDevices.getUserMedia({ video: true, audio: true });
    assert.equal(env.counts().engineCalls, 0);
    assert.equal(env.counts().pipelineCalls, 0);
    assert.equal(env.counts().rawGetUserMediaCalls, 1);
    assert.strictEqual(stream.getVideoTracks()[0], env.rawCamTrack);
    assert.strictEqual(stream.getAudioTracks()[0], env.rawMicTrack);
    await env.bridge.uninstall();
  }

  // Happy path: <meta name="shader-avatar-sandbox" content="true">
  {
    const env = setupBridge({
      documentElement: { getAttribute: () => null },
      querySelector: (sel) =>
        sel === 'meta[name="shader-avatar-sandbox"][content="true"]' ? {} : null,
    });
    const devices = await env.mediaDevices.enumerateDevices();
    assert.equal(devices.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), false);
    assert.equal(devices.some((d) => d.deviceId === VIRTUAL_MIC_ID), false);

    await env.mediaDevices.getUserMedia({ video: true, audio: true });
    assert.equal(env.counts().engineCalls, 0);
    assert.equal(env.counts().pipelineCalls, 0);
    assert.equal(env.counts().rawGetUserMediaCalls, 1);
    await env.bridge.uninstall();
  }

  // Happy path: lazy evaluation after document_start when attr/meta appear later
  {
    let appAttr = null;
    const docAttr = {
      documentElement: {
        getAttribute: (name) => (name === "data-shader-avatar-app" ? appAttr : null),
      },
      querySelector: () => null,
    };
    const envAttr = setupBridge(docAttr);
    appAttr = "true";
    const devicesAttr = await envAttr.mediaDevices.enumerateDevices();
    assert.equal(devicesAttr.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), false);
    await envAttr.mediaDevices.getUserMedia({ video: true, audio: true });
    assert.equal(envAttr.counts().engineCalls, 0);
    assert.equal(envAttr.counts().pipelineCalls, 0);
    await envAttr.bridge.uninstall();

    let metaPresent = false;
    const docMeta = {
      documentElement: { getAttribute: () => null },
      querySelector: (sel) =>
        metaPresent && sel === 'meta[name="shader-avatar-sandbox"][content="true"]' ? {} : null,
    };
    const envMeta = setupBridge(docMeta);
    metaPresent = true;
    const devicesMeta = await envMeta.mediaDevices.enumerateDevices();
    assert.equal(devicesMeta.some((d) => d.deviceId === VIRTUAL_MIC_ID), false);
    await envMeta.mediaDevices.getUserMedia({ video: true, audio: true });
    assert.equal(envMeta.counts().engineCalls, 0);
    assert.equal(envMeta.counts().pipelineCalls, 0);
    await envMeta.bridge.uninstall();
  }

  // Sad / boundary paths: non-sandbox, null, minimal {}, and throwing querySelector still intercept
  for (
    const doc of [
      {
        documentElement: { getAttribute: () => null },
        querySelector: () => null,
      },
      null,
      {},
      {
        documentElement: { getAttribute: () => null },
        querySelector() {
          throw new Error("querySelector blocked");
        },
      },
    ]
  ) {
    const env = setupBridge(doc);
    const devices = await env.mediaDevices.enumerateDevices();
    assert.equal(devices.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), true);
    assert.equal(devices.some((d) => d.deviceId === VIRTUAL_MIC_ID), true);

    await env.mediaDevices.getUserMedia({ video: true, audio: true });
    assert.equal(env.counts().engineCalls, 1);
    assert.equal(env.counts().pipelineCalls, 1);
    await env.bridge.uninstall();
  }
});

Deno.test("index.html declares sandbox markers and filters virtual avatar devices from pickers", async () => {
  const html = await Deno.readTextFile(new URL("../src/pwa/index.html", import.meta.url));
  assert.match(html, /<html\s+lang="en"\s+data-shader-avatar-app="true">/);
  assert.match(html, /<meta\s+name="shader-avatar-sandbox"\s+content="true"\s*\/?>/);
  assert.match(
    html,
    /function\s+populateDeviceDropdown\(devices\)\s*\{[\s\S]*?shader-avatar-mic/,
  );
  assert.match(
    html,
    /function\s+populateCameraDropdown\(devices\)\s*\{[\s\S]*?shader-avatar-cam/,
  );
});

Deno.test("enumerateDevices withholds virtual devices while real devices of that kind are unlabeled", async () => {
  /** @type {any[]} */
  let baseDevices = [];
  const mediaDevices = {
    async enumerateDevices() {
      return baseDevices;
    },
    async getUserMedia() {
      throw new Error("unused");
    },
  };

  const bridge = createAvatarMediaBridge({
    mediaDevices: /** @type {any} */ (mediaDevices),
    doc: null,
    initialSettings: { enabled: true },
  });

  // Both unlabeled (empty and whitespace-only labels) -> neither virtual device exposed
  baseDevices = [
    { deviceId: "", kind: "audioinput", label: "" },
    { deviceId: "", kind: "videoinput", label: "   " },
  ];
  const bothUnlabeled = await mediaDevices.enumerateDevices();
  assert.equal(bothUnlabeled.some((d) => d.deviceId === VIRTUAL_MIC_ID), false);
  assert.equal(bothUnlabeled.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), false);
  assert.equal(bothUnlabeled.length, 2);

  // Only videoinput labeled -> only virtual camera exposed
  baseDevices = [
    { deviceId: "", kind: "audioinput", label: "" },
    { deviceId: "hw-cam", kind: "videoinput", label: "MacBook Pro Camera" },
  ];
  const onlyCamLabeled = await mediaDevices.enumerateDevices();
  assert.equal(onlyCamLabeled.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), true);
  assert.equal(onlyCamLabeled.some((d) => d.deviceId === VIRTUAL_MIC_ID), false);

  // Both labeled -> both virtual devices exposed
  baseDevices = [
    { deviceId: "hw-mic", kind: "audioinput", label: "MacBook Pro Microphone" },
    { deviceId: "hw-cam", kind: "videoinput", label: "MacBook Pro Camera" },
  ];
  const bothLabeled = await mediaDevices.enumerateDevices();
  assert.equal(bothLabeled.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), true);
  assert.equal(bothLabeled.some((d) => d.deviceId === VIRTUAL_MIC_ID), true);

  // Empty base list -> both virtual devices exposed
  baseDevices = [];
  const emptyBase = await mediaDevices.enumerateDevices();
  assert.equal(emptyBase.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), true);
  assert.equal(emptyBase.some((d) => d.deviceId === VIRTUAL_MIC_ID), true);

  // Absent audioinput with labeled videoinput -> both virtual devices exposed
  baseDevices = [{ deviceId: "hw-cam", kind: "videoinput", label: "MacBook Pro Camera" }];
  const noAudioBase = await mediaDevices.enumerateDevices();
  assert.equal(noAudioBase.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), true);
  assert.equal(noAudioBase.some((d) => d.deviceId === VIRTUAL_MIC_ID), true);

  await bridge.uninstall();
});

Deno.test("enumerateDevices virtual entries inherit MediaDeviceInfo/InputDeviceInfo with own data properties and non-enumerable methods", async () => {
  const prevMDI = Object.getOwnPropertyDescriptor(globalThis, "MediaDeviceInfo");
  const prevIDI = Object.getOwnPropertyDescriptor(globalThis, "InputDeviceInfo");

  const restore = () => {
    if (prevMDI) Object.defineProperty(globalThis, "MediaDeviceInfo", prevMDI);
    else delete /** @type {any} */ (globalThis).MediaDeviceInfo;
    if (prevIDI) Object.defineProperty(globalThis, "InputDeviceInfo", prevIDI);
    else delete /** @type {any} */ (globalThis).InputDeviceInfo;
  };

  try {
    class MockMediaDeviceInfo {
      get deviceId() {
        throw new TypeError("Illegal invocation");
      }
      get groupId() {
        throw new TypeError("Illegal invocation");
      }
      get kind() {
        throw new TypeError("Illegal invocation");
      }
      get label() {
        throw new TypeError("Illegal invocation");
      }
      toJSON() {
        throw new TypeError("Illegal invocation");
      }
    }

    // 1. MediaDeviceInfo only (Firefox-style)
    Object.defineProperty(globalThis, "MediaDeviceInfo", {
      value: MockMediaDeviceInfo,
      configurable: true,
      writable: true,
    });
    delete /** @type {any} */ (globalThis).InputDeviceInfo;

    const mediaDevices1 = {
      async enumerateDevices() {
        return [
          { deviceId: "hw-mic", kind: "audioinput", label: "MacBook Pro Microphone" },
          { deviceId: "hw-cam", kind: "videoinput", label: "MacBook Pro Camera" },
        ];
      },
      async getUserMedia() {
        throw new Error("unused");
      },
    };
    const bridge1 = createAvatarMediaBridge({
      mediaDevices: /** @type {any} */ (mediaDevices1),
      doc: null,
      initialSettings: { enabled: true },
    });
    const list1 = await mediaDevices1.enumerateDevices();
    for (const id of [VIRTUAL_CAMERA_ID, VIRTUAL_MIC_ID]) {
      const dev = /** @type {any} */ (list1.find((d) => d.deviceId === id));
      assert.ok(dev);
      assert.equal(dev instanceof MockMediaDeviceInfo, true);
      assert.deepEqual(Object.keys(dev).sort(), ["deviceId", "groupId", "kind", "label"]);
      assert.equal(dev.deviceId, id);
      assert.equal(dev.groupId, "shader-avatar-group");
      assert.equal(
        dev.label,
        id === VIRTUAL_CAMERA_ID ? VIRTUAL_CAMERA_LABEL : VIRTUAL_MIC_LABEL,
      );
      const json = dev.toJSON();
      assert.deepEqual(json, {
        deviceId: dev.deviceId,
        groupId: dev.groupId,
        kind: dev.kind,
        label: dev.label,
      });
      assert.deepEqual(JSON.parse(JSON.stringify(dev)), json);
      assert.equal(Object.hasOwn(dev, "getCapabilities"), false);
    }
    await bridge1.uninstall();

    // 2. InputDeviceInfo extends MediaDeviceInfo (Chromium-style)
    class MockInputDeviceInfo extends MockMediaDeviceInfo {
      getCapabilities() {
        throw new TypeError("Illegal invocation");
      }
    }
    Object.defineProperty(globalThis, "InputDeviceInfo", {
      value: MockInputDeviceInfo,
      configurable: true,
      writable: true,
    });

    const mediaDevices2 = {
      async enumerateDevices() {
        return [
          { deviceId: "hw-mic", kind: "audioinput", label: "MacBook Pro Microphone" },
          { deviceId: "hw-cam", kind: "videoinput", label: "MacBook Pro Camera" },
        ];
      },
      async getUserMedia() {
        throw new Error("unused");
      },
    };
    const bridge2 = createAvatarMediaBridge({
      mediaDevices: /** @type {any} */ (mediaDevices2),
      doc: null,
      initialSettings: { enabled: true },
    });
    const list2 = await mediaDevices2.enumerateDevices();
    for (const id of [VIRTUAL_CAMERA_ID, VIRTUAL_MIC_ID]) {
      const dev = /** @type {any} */ (list2.find((d) => d.deviceId === id));
      assert.ok(dev);
      assert.equal(dev instanceof MockMediaDeviceInfo, true);
      assert.equal(dev instanceof MockInputDeviceInfo, true);
      assert.deepEqual(Object.keys(dev).sort(), ["deviceId", "groupId", "kind", "label"]);
      assert.deepEqual(dev.getCapabilities(), { deviceId: id, groupId: "shader-avatar-group" });
      assert.deepEqual(JSON.parse(JSON.stringify(dev)), dev.toJSON());
    }
    await bridge2.uninstall();
  } finally {
    restore();
  }
});

Deno.test("enumerateDevices exposes virtual camera after a virtual video session is served even while real videoinput stays unlabeled", async () => {
  // Happy path: privacy mode (camera.enabled: false) never opens the physical webcam
  {
    let rawVideoCalls = 0;
    const mediaDevices = {
      async enumerateDevices() {
        return [
          { deviceId: "", kind: "videoinput", label: "" },
          { deviceId: "hw-mic", kind: "audioinput", label: "MacBook Pro Microphone" },
        ];
      },
      async getUserMedia(constraints) {
        if (constraints?.video) rawVideoCalls++;
        return makeFakeStream([]);
      },
    };

    const bridge = createAvatarMediaBridge({
      mediaDevices: /** @type {any} */ (mediaDevices),
      doc: null,
      initialSettings: { enabled: true, camera: { enabled: false } },
      createCanvasElement: () => ({ width: 0, height: 0 }),
      MediaStreamClass: /** @type {any} */ (function (tracks) {
        return makeFakeStream(tracks);
      }),
      createEngine() {
        const outTrack = makeFakeTrack("video", "av-vid-privacy");
        return /** @type {any} */ ({
          setSettings() {},
          setAudioReader() {},
          setCameraVideo() {},
          start() {},
          captureStream: () => makeFakeStream([outTrack]),
          dispose() {},
        });
      },
    });

    // Before getUserMedia({ video: true }): virtual camera withheld, virtual mic exposed
    const before = await mediaDevices.enumerateDevices();
    assert.equal(before.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), false);
    assert.equal(before.some((d) => d.deviceId === VIRTUAL_MIC_ID), true);

    // Acquire virtual video stream without touching the physical webcam
    const stream = await mediaDevices.getUserMedia({ video: true });
    assert.equal(rawVideoCalls, 0);

    // Virtual camera is now exposed even though real videoinput remains unlabeled
    const during = await mediaDevices.enumerateDevices();
    assert.equal(during.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), true);
    assert.equal(during.some((d) => d.deviceId === VIRTUAL_MIC_ID), true);

    // Stopping the video track (e.g. lobby probe teardown) still keeps virtual camera exposed
    stream.getVideoTracks()[0].stop();
    const afterStop = await mediaDevices.enumerateDevices();
    assert.equal(afterStop.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), true);

    await bridge.uninstall();
  }

  // Sad path: failed video session creation must not expose virtual camera prematurely
  {
    const mediaDevices = {
      async enumerateDevices() {
        return [{ deviceId: "", kind: "videoinput", label: "" }];
      },
      async getUserMedia() {
        return makeFakeStream([]);
      },
    };

    const bridge = createAvatarMediaBridge({
      mediaDevices: /** @type {any} */ (mediaDevices),
      doc: null,
      initialSettings: { enabled: true, camera: { enabled: false } },
      createCanvasElement: () => ({ width: 0, height: 0 }),
      createEngine() {
        throw new Error("WebGL2 init failed");
      },
    });

    await assert.rejects(() => mediaDevices.getUserMedia({ video: true }), /WebGL2 init failed/);
    const afterFail = await mediaDevices.enumerateDevices();
    assert.equal(afterFail.some((d) => d.deviceId === VIRTUAL_CAMERA_ID), false);

    await bridge.uninstall();
  }
});
