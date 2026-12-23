import assert from "node:assert/strict";
import {
  AUDIO_TEX_WIDTH,
  BASS_RANGE,
  computeBands,
  createAudioAnalyzer,
  HIGH_RANGE,
  hzToBin,
  MID_RANGE,
  packAudioTextureData,
} from "../src/audio-analysis.js";

Deno.test("hzToBin maps frequencies accurately and clamps to valid bin range", () => {
  const sampleRate = 48000;
  const fftSize = 1024; // 512 bins, 46.875 Hz/bin

  assert.equal(hzToBin(0, sampleRate, fftSize), 0);
  assert.equal(hzToBin(-50, sampleRate, fftSize), 0);
  assert.equal(hzToBin(46.875, sampleRate, fftSize), 1);
  assert.equal(hzToBin(1000, sampleRate, fftSize), Math.round((1000 * fftSize) / sampleRate));
  assert.equal(hzToBin(24000, sampleRate, fftSize), 511);
  assert.equal(hzToBin(99999, sampleRate, fftSize), 511);
});

Deno.test("computeBands returns all zeroes on silent FFT and centered waveform", () => {
  const fftSize = 1024;
  const freqData = new Uint8Array(fftSize / 2).fill(0);
  const timeData = new Uint8Array(fftSize).fill(128);

  const bands = computeBands(freqData, timeData, 48000, fftSize, 1.0);
  assert.equal(bands.bass, 0);
  assert.equal(bands.mid, 0);
  assert.equal(bands.high, 0);
  assert.equal(bands.rms, 0);
});

Deno.test("computeBands isolates pure bass, mid, and high impulses into distinct bands", () => {
  const sampleRate = 48000;
  const fftSize = 1024;
  const timeData = new Uint8Array(fftSize).fill(128);

  // Bass impulse at ~94 Hz (bin 2)
  const bassFreq = new Uint8Array(fftSize / 2).fill(0);
  const bassBin = hzToBin(94, sampleRate, fftSize);
  bassFreq[bassBin] = 255;
  const bassRes = computeBands(bassFreq, timeData, sampleRate, fftSize, 1.0);
  assert.ok(bassRes.bass > 0, `expected bass > 0, got ${bassRes.bass}`);
  assert.equal(bassRes.mid, 0);
  assert.equal(bassRes.high, 0);

  // Mid impulse at ~500 Hz
  const midFreq = new Uint8Array(fftSize / 2).fill(0);
  const midBin = hzToBin(500, sampleRate, fftSize);
  midFreq[midBin] = 255;
  const midRes = computeBands(midFreq, timeData, sampleRate, fftSize, 1.0);
  assert.equal(midRes.bass, 0);
  assert.ok(midRes.mid > 0, `expected mid > 0, got ${midRes.mid}`);
  assert.equal(midRes.high, 0);

  // High impulse at ~4000 Hz
  const highFreq = new Uint8Array(fftSize / 2).fill(0);
  const highBin = hzToBin(4000, sampleRate, fftSize);
  highFreq[highBin] = 255;
  const highRes = computeBands(highFreq, timeData, sampleRate, fftSize, 1.0);
  assert.equal(highRes.bass, 0);
  assert.equal(highRes.mid, 0);
  assert.ok(highRes.high > 0, `expected high > 0, got ${highRes.high}`);

  // Confirm exported band boundaries match plan
  assert.deepEqual(BASS_RANGE, [20, 160]);
  assert.deepEqual(MID_RANGE, [160, 1400]);
  assert.deepEqual(HIGH_RANGE, [1400, 8000]);
});

Deno.test("computeBands computes normalized time-domain RMS accurately", () => {
  const fftSize = 1024;
  const freqData = new Uint8Array(fftSize / 2).fill(0);
  // Half-scale square wave around 128: values alternate 128 + 64 = 192 and 128 - 64 = 64
  // Normalized amplitude is 64/128 = 0.5 => RMS = 0.5
  const timeData = new Uint8Array(fftSize);
  for (let i = 0; i < fftSize; i++) {
    timeData[i] = i % 2 === 0 ? 192 : 64;
  }

  const res = computeBands(freqData, timeData, 48000, fftSize, 1.0);
  assert.ok(Math.abs(res.rms - 0.5) < 0.01, `expected rms ~0.5, got ${res.rms}`);
});

Deno.test("computeBands applies gain scaling and clamps outputs strictly to [0, 1]", () => {
  const sampleRate = 48000;
  const fftSize = 1024;
  const freqData = new Uint8Array(fftSize / 2).fill(128);
  const timeData = new Uint8Array(fftSize).fill(255); // full positive offset

  const lowGain = computeBands(freqData, timeData, sampleRate, fftSize, 0.5);
  const highGain = computeBands(freqData, timeData, sampleRate, fftSize, 3.0);

  assert.ok(lowGain.bass > 0 && lowGain.bass < highGain.bass);
  assert.ok(highGain.bass <= 1.0 && highGain.bass >= 0.0);
  assert.ok(highGain.mid <= 1.0 && highGain.mid >= 0.0);
  assert.ok(highGain.high <= 1.0 && highGain.high >= 0.0);
  assert.ok(highGain.rms <= 1.0 && highGain.rms >= 0.0);

  const zeroGain = computeBands(freqData, timeData, sampleRate, fftSize, 0.0);
  assert.deepEqual(zeroGain, { bass: 0, mid: 0, high: 0, rms: 0 });
});

Deno.test("createAudioAnalyzer applies fast attack, smooth release, and guards against bad dt", () => {
  const analyzer = createAudioAnalyzer();
  const sampleRate = 48000;
  const fftSize = 1024;
  const loudFreq = new Uint8Array(fftSize / 2).fill(220);
  const silentFreq = new Uint8Array(fftSize / 2).fill(0);
  const loudTime = new Uint8Array(fftSize).fill(220);
  const silentTime = new Uint8Array(fftSize).fill(128);

  // Sudden spike rises quickly within a single 16ms frame
  const hit = analyzer.update(loudFreq, loudTime, sampleRate, fftSize, 1.0, 0.016);
  assert.ok(hit.bass > 0.35, `expected fast attack on bass, got ${hit.bass}`);

  // Silence decays smoothly (still above 0 right after hit, lower after several frames)
  const decay1 = analyzer.update(silentFreq, silentTime, sampleRate, fftSize, 1.0, 0.016);
  assert.ok(
    decay1.bass < hit.bass && decay1.bass > 0.05,
    `expected smooth release, got ${decay1.bass}`,
  );

  let after = decay1;
  for (let i = 0; i < 30; i++) {
    after = analyzer.update(silentFreq, silentTime, sampleRate, fftSize, 1.0, 0.016);
  }
  assert.ok(after.bass < 0.05, `expected bass to settle near 0, got ${after.bass}`);

  // Edge dt values (0, negative, huge spike, NaN) never produce NaN or out-of-range values
  for (const dt of [0, -0.5, 10.0, Number.NaN]) {
    const out = analyzer.update(loudFreq, loudTime, sampleRate, fftSize, 1.0, dt);
    for (const key of ["bass", "mid", "high", "rms", "beatPulse"]) {
      assert.ok(Number.isFinite(out[key]), `${key} should be finite for dt=${dt}`);
      assert.ok(out[key] >= 0 && out[key] <= 1, `${key}=${out[key]} out of [0, 1] for dt=${dt}`);
    }
  }
});

Deno.test("createAudioAnalyzer detects bass onsets while adapting to steady bass", () => {
  const analyzer = createAudioAnalyzer();
  const sampleRate = 48000;
  const fftSize = 1024;
  const silentTime = new Uint8Array(fftSize).fill(128);

  // Feed steady moderate bass for 60 frames so rolling average adapts
  const steadyFreq = new Uint8Array(fftSize / 2).fill(0);
  steadyFreq[1] = 90;
  steadyFreq[2] = 90;
  let last;
  for (let i = 0; i < 60; i++) {
    last = analyzer.update(steadyFreq, silentTime, sampleRate, fftSize, 1.0, 0.016);
  }
  assert.ok(
    last.beatPulse < 0.15,
    `steady bass should settle beatPulse near 0, got ${last.beatPulse}`,
  );

  // Sudden kick spike well above rolling baseline triggers beatPulse > 0.6
  const kickFreq = new Uint8Array(fftSize / 2).fill(0);
  kickFreq[1] = 250;
  kickFreq[2] = 250;
  const kick = analyzer.update(kickFreq, silentTime, sampleRate, fftSize, 1.0, 0.016);
  assert.ok(kick.beatPulse > 0.6, `expected sharp onset beatPulse > 0.6, got ${kick.beatPulse}`);

  // Return to steady bass and confirm pulse decays cleanly
  let decayed = kick;
  for (let i = 0; i < 25; i++) {
    decayed = analyzer.update(steadyFreq, silentTime, sampleRate, fftSize, 1.0, 0.016);
  }
  assert.ok(decayed.beatPulse < 0.2, `expected beatPulse to decay, got ${decayed.beatPulse}`);
});

Deno.test("packAudioTextureData packs 512x2 FFT+waveform buffer without reallocating", () => {
  assert.equal(AUDIO_TEX_WIDTH, 512);
  const target = new Uint8Array(AUDIO_TEX_WIDTH * 2);
  const freqData = new Uint8Array(512);
  const timeData = new Uint8Array(1024);

  for (let i = 0; i < 512; i++) freqData[i] = i % 200;
  for (let i = 0; i < 1024; i++) timeData[i] = 128 + (i % 2 === 0 ? 40 : -40);

  const out = packAudioTextureData(freqData, timeData, 1.5, true, target);
  assert.strictEqual(out, target, "should reuse provided target Uint8Array");
  assert.equal(out.length, 1024);

  // Row 0: gain-scaled FFT bytes clamped at 255
  assert.equal(out[0], 0);
  assert.equal(out[100], Math.min(255, Math.round(100 * 1.5)));
  assert.equal(out[199], Math.min(255, Math.round(199 * 1.5)));

  // Row 1: waveform bytes (downsampled across timeData)
  assert.equal(out[512], timeData[0]);

  // Inactive clears Row 0 to 0 and Row 1 to centered 128
  const cleared = packAudioTextureData(freqData, timeData, 1.5, false, target);
  assert.strictEqual(cleared, target);
  assert.equal(cleared[100], 0);
  assert.equal(cleared[512], 128);
  assert.equal(cleared[1023], 128);
});
