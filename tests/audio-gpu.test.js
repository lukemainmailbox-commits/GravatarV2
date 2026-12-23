import assert from "node:assert/strict";
import {
  computeFrameAudioUniforms,
  initAudioTexture,
  uploadAudioTexture,
} from "../src/audio-gpu.js";

function createMockGL() {
  const calls = [];
  const fakeTex = { id: "audio-tex-1" };
  const gl = {
    TEXTURE0: 0x84c0,
    TEXTURE_2D: 0x0de1,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    CLAMP_TO_EDGE: 0x812f,
    LINEAR: 0x2601,
    UNPACK_ALIGNMENT: 0x0cf5,
    R8: 0x8229,
    RED: 0x1903,
    UNSIGNED_BYTE: 0x1401,
    createTexture() {
      calls.push({ fn: "createTexture" });
      return fakeTex;
    },
    activeTexture(unit) {
      calls.push({ fn: "activeTexture", unit });
    },
    bindTexture(target, tex) {
      calls.push({ fn: "bindTexture", target, tex });
    },
    pixelStorei(pname, param) {
      calls.push({ fn: "pixelStorei", pname, param });
    },
    texParameteri(target, pname, param) {
      calls.push({ fn: "texParameteri", target, pname, param });
    },
    texImage2D(...args) {
      calls.push({ fn: "texImage2D", args });
    },
    texSubImage2D(...args) {
      calls.push({ fn: "texSubImage2D", args });
    },
  };
  return { gl, calls, fakeTex };
}

Deno.test("initAudioTexture allocates a 512x2 R8 texture with CLAMP_TO_EDGE, LINEAR, and UNPACK_ALIGNMENT=1", () => {
  const { gl, calls, fakeTex } = createMockGL();
  const tex = initAudioTexture(gl, 512);
  assert.strictEqual(tex, fakeTex);

  assert.ok(
    calls.some((c) => c.fn === "pixelStorei" && c.pname === gl.UNPACK_ALIGNMENT && c.param === 1),
  );
  assert.ok(
    calls.some((c) =>
      c.fn === "texParameteri" && c.pname === gl.TEXTURE_WRAP_S && c.param === gl.CLAMP_TO_EDGE
    ),
  );
  assert.ok(
    calls.some((c) =>
      c.fn === "texParameteri" && c.pname === gl.TEXTURE_WRAP_T && c.param === gl.CLAMP_TO_EDGE
    ),
  );
  assert.ok(
    calls.some((c) =>
      c.fn === "texParameteri" && c.pname === gl.TEXTURE_MIN_FILTER && c.param === gl.LINEAR
    ),
  );
  assert.ok(
    calls.some((c) =>
      c.fn === "texParameteri" && c.pname === gl.TEXTURE_MAG_FILTER && c.param === gl.LINEAR
    ),
  );

  const imgCall = calls.find((c) => c.fn === "texImage2D");
  assert.ok(imgCall, "expected texImage2D call");
  const [target, level, internalFormat, width, height, border, format, type, data] = imgCall.args;
  assert.equal(target, gl.TEXTURE_2D);
  assert.equal(level, 0);
  assert.equal(internalFormat, gl.R8);
  assert.equal(width, 512);
  assert.equal(height, 2);
  assert.equal(border, 0);
  assert.equal(format, gl.RED);
  assert.equal(type, gl.UNSIGNED_BYTE);
  assert.equal(data.length, 1024);
  assert.equal(data[0], 0);
  assert.equal(data[512], 128);
});

Deno.test("uploadAudioTexture updates texture unit 0 in-place with texSubImage2D", () => {
  const { gl, calls, fakeTex } = createMockGL();
  const buf = new Uint8Array(1024);
  buf[10] = 200;
  buf[600] = 180;

  uploadAudioTexture(gl, fakeTex, buf, 512);

  assert.ok(!calls.some((c) => c.fn === "texImage2D"), "must not reallocate via texImage2D");
  assert.ok(calls.some((c) => c.fn === "activeTexture" && c.unit === gl.TEXTURE0));
  assert.ok(calls.some((c) => c.fn === "bindTexture" && c.tex === fakeTex));

  const subCall = calls.find((c) => c.fn === "texSubImage2D");
  assert.ok(subCall, "expected texSubImage2D call");
  assert.deepEqual(subCall.args, [
    gl.TEXTURE_2D,
    0,
    0,
    0,
    512,
    2,
    gl.RED,
    gl.UNSIGNED_BYTE,
    buf,
  ]);
});

Deno.test("computeFrameAudioUniforms preserves baseline when audio is off", () => {
  // Mandelbulb gets zeroes when audio is off
  const mb = computeFrameAudioUniforms({
    activeShader: "mandelbulb",
    audioActive: false,
    liveAudio: { bass: 0.9, mid: 0.8, high: 0.7, rms: 0.6, beatPulse: 0.9 },
    beatCount: 4.0,
    bpm: 132,
    audioReact: 1.0,
    dt: 0.016,
  });
  assert.equal(mb.audioActive, 0.0);
  assert.deepEqual(mb.audio, [0, 0, 0, 0]);
  assert.equal(mb.beatPulse, 0);

  // Techno gets synthetic BPM beat at exact downbeat (beatCount = 4.0 -> bFrac = 0 -> bass = 1)
  const tech = computeFrameAudioUniforms({
    activeShader: "techno",
    audioActive: false,
    liveAudio: { bass: 0, mid: 0, high: 0, rms: 0, beatPulse: 0 },
    beatCount: 4.0,
    bpm: 132,
    audioReact: 1.0,
    dt: 0.016,
  });
  assert.equal(tech.audioActive, 0.0);
  assert.ok(tech.audio[0] > 0.95, `expected synthetic downbeat bass ~1, got ${tech.audio[0]}`);
  assert.ok(tech.beatPulse > 0.95);
  assert.ok(Math.abs(tech.beatDelta - 0.016 * (132 / 60)) < 1e-6);
});

Deno.test("computeFrameAudioUniforms passes pure live audio with zero synthetic bleed when active", () => {
  // Silent live input on exact synthetic downbeat MUST yield 0 bass on Techno (no synthetic leak!)
  const silentTech = computeFrameAudioUniforms({
    activeShader: "techno",
    audioActive: true,
    liveAudio: { bass: 0, mid: 0, high: 0, rms: 0, beatPulse: 0 },
    beatCount: 4.0,
    bpm: 132,
    audioReact: 1.25,
    dt: 0.016,
  });
  assert.equal(silentTech.audioActive, 1.0);
  assert.deepEqual(silentTech.audio, [0, 0, 0, 0]);
  assert.equal(silentTech.beatPulse, 0);
  assert.equal(silentTech.audioReact, 1.25);

  // Loud live audio accelerates beatDelta smoothly compared to silence
  const loudTech = computeFrameAudioUniforms({
    activeShader: "techno",
    audioActive: true,
    liveAudio: { bass: 0.85, mid: 0.6, high: 0.4, rms: 0.7, beatPulse: 0.9 },
    beatCount: 4.0,
    bpm: 132,
    audioReact: 1.0,
    dt: 0.016,
  });
  assert.equal(loudTech.audioActive, 1.0);
  assert.deepEqual(loudTech.audio, [0.85, 0.6, 0.4, 0.7]);
  assert.equal(loudTech.beatPulse, 0.9);
  assert.ok(
    loudTech.beatDelta > silentTech.beatDelta,
    "loud audio should drive faster tunnel travel",
  );

  // Mandelbulb receives the same live uniforms when active
  const loudMb = computeFrameAudioUniforms({
    activeShader: "mandelbulb",
    audioActive: true,
    liveAudio: { bass: 0.85, mid: 0.6, high: 0.4, rms: 0.7, beatPulse: 0.9 },
    beatCount: 4.0,
    bpm: 132,
    audioReact: 1.5,
    dt: 0.016,
  });
  assert.equal(loudMb.audioActive, 1.0);
  assert.deepEqual(loudMb.audio, [0.85, 0.6, 0.4, 0.7]);
  assert.equal(loudMb.beatPulse, 0.9);
  assert.equal(loudMb.audioReact, 1.5);
});

Deno.test("computeFrameAudioUniforms respects per-shader shaderAudioEnabled toggle for all shaders", () => {
  const liveAudio = { bass: 0.9, mid: 0.7, high: 0.5, rms: 0.8, beatPulse: 0.95 };

  // Mandelbulb, Horizon, Singularity, and Voice Orb opted out -> stay calm baseline despite live audio stream
  for (const shader of ["mandelbulb", "horizon", "singularity", "voice"]) {
    const optOut = computeFrameAudioUniforms({
      activeShader: shader,
      audioActive: true,
      shaderAudioEnabled: false,
      liveAudio,
      beatCount: 4.0,
      bpm: 132,
      audioReact: 1.0,
      dt: 0.016,
    });
    assert.equal(optOut.audioActive, 0.0, `${shader} should report audioActive=0 when opted out`);
    assert.deepEqual(optOut.audio, [0, 0, 0, 0]);
    assert.equal(optOut.beatPulse, 0);

    // Opted in -> receives full live audio
    const optIn = computeFrameAudioUniforms({
      activeShader: shader,
      audioActive: true,
      shaderAudioEnabled: true,
      liveAudio,
      beatCount: 4.0,
      bpm: 132,
      audioReact: 1.2,
      dt: 0.016,
    });
    assert.equal(optIn.audioActive, 1.0, `${shader} should report audioActive=1 when opted in`);
    assert.deepEqual(optIn.audio, [0.9, 0.7, 0.5, 0.8]);
    assert.equal(optIn.beatPulse, 0.95);
  }

  // Techno opted out -> reverts to synthetic BPM beat despite live audio stream
  const techOptOut = computeFrameAudioUniforms({
    activeShader: "techno",
    audioActive: true,
    shaderAudioEnabled: false,
    liveAudio: { bass: 0, mid: 0, high: 0, rms: 0, beatPulse: 0 },
    beatCount: 4.0,
    bpm: 132,
    audioReact: 1.0,
    dt: 0.016,
  });
  assert.equal(techOptOut.audioActive, 0.0);
  assert.ok(techOptOut.audio[0] > 0.95, "opted-out techno should fall back to synthetic BPM beat");
});
