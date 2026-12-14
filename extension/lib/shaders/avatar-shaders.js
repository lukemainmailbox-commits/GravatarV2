/**
 * @fileoverview Single-source-of-truth GLSL ES 3.00 shaders and metadata for the
 * portable video-call avatar shaders (**Voice Orb** and **Singularity**) plus
 * the shared fullscreen vertex shader and optional camera compositor shader.
 * @module shaders/avatar-shaders
 */

/**
 * Supported personal avatar shader identifiers.
 * @type {readonly ["voice", "singularity"]}
 */
export const AVATAR_SHADER_IDS = Object.freeze(["voice", "singularity"]);

/**
 * Default orbit camera parameters for the **Singularity** shader.
 * @type {Readonly<{ yaw: number, pitch: number, distance: number }>}
 */
export const DEFAULT_SINGULARITY_CAMERA = Object.freeze({
  yaw: 0.0,
  pitch: 0.21,
  distance: 8.2,
});

/**
 * Default orbit camera parameters for the **Voice Orb** shader.
 * @type {Readonly<{ yaw: number, pitch: number, distance: number }>}
 */
export const DEFAULT_VOICE_CAMERA = Object.freeze({
  yaw: 0.0,
  pitch: 0.08,
  distance: 3.35,
});

/**
 * Display metadata, palette names, and parameter bounds for avatar shaders.
 */
export const AVATAR_SHADER_META = Object.freeze({
  voice: Object.freeze({
    id: "voice",
    name: "Voice Orb",
    shortDescription:
      "Calm studio-lit 3D liquid glass sphere tuned for voice calls with silence dimming.",
    palettes: Object.freeze([
      "Studio Azure",
      "Aurora Silk",
      "Warm Amber",
      "Iridescent Pearl",
    ]),
    params: Object.freeze({
      fluid: Object.freeze({ min: 0.3, max: 2.0, step: 0.05, default: 1.0 }),
      glow: Object.freeze({ min: 0.3, max: 2.0, step: 0.05, default: 1.0 }),
      palette: Object.freeze({ min: 0, max: 3, default: 0 }),
    }),
  }),
  singularity: Object.freeze({
    id: "singularity",
    name: "Singularity",
    shortDescription:
      "Relativistic black hole with gravitational lensing and FFT-driven accretion disk.",
    palettes: Object.freeze([
      "Gargantua Gold",
      "Quasar Cyan",
      "Event Crimson",
      "Void Violet",
    ]),
    params: Object.freeze({
      spin: Object.freeze({ min: 0.2, max: 2.5, step: 0.05, default: 1.0 }),
      gravity: Object.freeze({ min: 0.5, max: 1.8, step: 0.05, default: 1.0 }),
      palette: Object.freeze({ min: 0, max: 3, default: 0 }),
    }),
  }),
});

/**
 * Shared fullscreen triangle vertex shader using `gl_VertexID`.
 * @type {string}
 */
export const VERTEX_SHADER = `#version 300 es
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);

void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}
`;

/**
 * Fragment Shader: Singularity — Relativistic Black Hole & Accretion Disk.
 * @type {string}
 */
export const SINGULARITY_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2      u_resolution;
uniform float     u_time;
uniform vec2      u_angles;      // yaw, pitch orbit angles
uniform float     u_distance;    // camera orbit distance
uniform float     u_spin;        // accretion disk swirl speed
uniform float     u_gravity;     // spacetime lensing strength
uniform int       u_palette;     // color palette index
uniform vec4      u_audio;       // x: bass, y: mid, z: high, w: rms
uniform float     u_beatPulse;   // onset/kick impulse (0..1)
uniform float     u_audioActive; // 0.0 off, 1.0 live audio
uniform float     u_audioReact;  // reactivity multiplier
uniform sampler2D u_audioTex;    // 512x2: row 0 = FFT spectrum, row 1 = waveform

out vec4 fragColor;

const float PI  = 3.14159265;
const float TAU = 6.28318530;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}

float hash31(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbmDisk(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 3; i++) {
    v += a * noise2D(p);
    p = p * 2.15 + vec2(13.1, 7.7);
    a *= 0.48;
  }
  return v;
}

void getSingularityPalette(int id, out vec3 cCore, out vec3 cMid, out vec3 cOuter, out vec3 cNebula) {
  if (id == 0) {
    // Gargantua Gold
    cCore   = vec3(1.00, 0.95, 0.84);
    cMid    = vec3(1.00, 0.52, 0.12);
    cOuter  = vec3(0.55, 0.12, 0.03);
    cNebula = vec3(0.14, 0.10, 0.18);
  } else if (id == 1) {
    // Quasar Cyan
    cCore   = vec3(0.90, 0.99, 1.00);
    cMid    = vec3(0.10, 0.78, 1.00);
    cOuter  = vec3(0.04, 0.18, 0.58);
    cNebula = vec3(0.06, 0.14, 0.22);
  } else if (id == 2) {
    // Event Crimson
    cCore   = vec3(1.00, 0.88, 0.72);
    cMid    = vec3(1.00, 0.16, 0.12);
    cOuter  = vec3(0.42, 0.02, 0.08);
    cNebula = vec3(0.18, 0.05, 0.09);
  } else {
    // Void Violet
    cCore   = vec3(0.96, 0.88, 1.00);
    cMid    = vec3(0.74, 0.22, 1.00);
    cOuter  = vec3(0.20, 0.05, 0.55);
    cNebula = vec3(0.11, 0.06, 0.20);
  }
}

vec3 sampleStarfield(vec3 dir, vec3 cNebula, vec3 cMid, float high, float audioOn) {
  // Spherical grid projection of deflected ray direction so stars warp into Einstein arcs
  float theta = atan(dir.z, dir.x);
  float phi   = asin(clamp(dir.y, -1.0, 1.0));
  vec2 sp = vec2(theta, phi) * vec2(26.0, 26.0);
  vec2 cell = floor(sp);
  vec2 f = fract(sp) - 0.5;

  vec3 bg = vec3(0.004, 0.006, 0.012);

  // Subtle galactic dust band
  float band = exp(-5.5 * abs(dir.y * 0.85 + dir.x * 0.28));
  float dust = fbmDisk(vec2(theta * 2.2, phi * 3.5));
  bg += cNebula * band * (0.25 + 0.75 * dust);

  float rnd = hash21(cell);
  if (rnd > 0.945) {
    vec2 jitter = vec2(hash21(cell + 11.3), hash21(cell + 27.9)) - 0.5;
    float d = length(f - jitter * 0.55);
    float twinkle = 0.65 + 0.35 * sin(u_time * (2.0 + 6.0 * rnd) + rnd * 50.0);
    float star = exp(-70.0 * d * d) * smoothstep(0.945, 0.995, rnd);
    vec3 starTint = mix(vec3(0.80, 0.88, 1.00), mix(vec3(1.0, 0.92, 0.82), cMid, 0.35), hash31(vec3(cell, 1.0)));
    bg += starTint * star * twinkle * (1.2 + 0.9 * high * audioOn);
  }
  return bg;
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;

  float audioOn = u_audioActive * u_audioReact;
  float bass = u_audio.x;
  float mid  = u_audio.y;
  float high = u_audio.z;
  float kick = max(bass, u_beatPulse);

  vec3 cCore, cMid, cOuter, cNebula;
  getSingularityPalette(u_palette, cCore, cMid, cOuter, cNebula);

  // Orbit camera with subtle bass/onset breathing
  float effDist = max(3.6, u_distance - (0.38 * bass + 0.26 * u_beatPulse) * audioOn);
  float yaw = u_angles.x;
  float pitch = u_angles.y;
  vec3 ro = effDist * vec3(
    cos(pitch) * sin(yaw),
    sin(pitch),
    cos(pitch) * cos(yaw)
  );

  vec3 cw = normalize(-ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  float fov = 1.48 - clamp(0.10 * kick * audioOn, 0.0, 0.24);
  vec3 rd = normalize(uv.x * cu + uv.y * cv + fov * cw);

  // Live waveform modulation around the photon/Einstein ring
  float screenAng = abs(atan(uv.y, uv.x)) / PI;
  float ringWave = (texture(u_audioTex, vec2(clamp(screenAng, 0.01, 0.99), 0.75)).r - 0.5) * 2.0;

  float rs = 1.0 + 0.06 * bass * audioOn;
  float photonR = rs * (1.48 + 0.08 * ringWave * audioOn);

  vec3 p = ro;
  vec3 accum = vec3(0.0);
  float transmittance = 1.0;
  bool absorbed = false;
  float minR = 1e6;

  // Curved-spacetime volumetric raymarch
  for (int i = 0; i < 96; i++) {
    float r = length(p);
    minR = min(minR, r);

    if (r < rs * 1.02) {
      absorbed = true;
      break;
    }
    if (r > 22.0) {
      break;
    }

    float stepSize = clamp(r * 0.095, 0.045, 0.38);

    // Gravitational deflection bends light around the singularity
    float grav = (1.65 * u_gravity + 0.32 * kick * audioOn) * stepSize / max(r * r * r, 0.24);
    rd = normalize(rd - p * grav);

    // Volumetric accretion disk accumulation near the equatorial plane (y = 0)
    float diskInner = rs * 1.36;
    float diskOuter = 6.2;
    if (r > diskInner && r < diskOuter) {
      float diskHalfH = 0.09 + 0.032 * r + 0.055 * bass * audioOn;
      float vertFalloff = exp(-(p.y * p.y) / max(diskHalfH * diskHalfH, 0.002));

      if (vertFalloff > 0.015) {
        float radialT = clamp((r - diskInner) / (diskOuter - diskInner), 0.0, 1.0);
        float radialMask = smoothstep(0.0, 0.12, radialT) * (1.0 - smoothstep(0.55, 1.0, radialT));

        // Keplerian differential swirl + spiral filament turbulence
        float angle = atan(p.z, p.x);
        float swirl = angle + u_time * u_spin * (2.5 / pow(r, 0.72)) + 2.8 / (r + 0.3);
        vec2 spiralUv = vec2(cos(swirl), sin(swirl)) * (r * 0.72) + vec2(r * 1.6, -u_time * 0.35 * u_spin);
        float filaments = fbmDisk(spiralUv);
        float bands = 0.55 + 0.45 * sin(r * 7.5 - u_time * 2.2 * u_spin + filaments * 5.0);

        // Map disk radius to live FFT spectrum (bass inner -> highs outer)
        float freqU = clamp(radialT * 0.78 + 0.02, 0.01, 0.99);
        float spec = texture(u_audioTex, vec2(freqU, 0.25)).r;
        float audioBoost = 1.0 + (1.65 * spec + 0.55 * mid + 0.45 * kick) * audioOn;

        // Relativistic Doppler beaming (approaching side glows hotter/brighter)
        vec3 tangent = normalize(vec3(-p.z, 0.0, p.x));
        float doppler = clamp(dot(tangent, -rd), -1.0, 1.0);
        float beaming = 0.72 + 0.52 * doppler;

        vec3 diskCol = mix(cCore, cMid, smoothstep(0.02, 0.42, radialT));
        diskCol = mix(diskCol, cOuter, smoothstep(0.38, 0.95, radialT));
        diskCol = mix(diskCol, cCore, clamp(doppler * 0.35 + spec * 0.35 * audioOn, 0.0, 0.85));

        float density = vertFalloff * radialMask * (0.35 + 0.95 * filaments * bands);
        float emission = density * beaming * audioBoost * stepSize * 0.95;

        accum += diskCol * emission * transmittance;
        transmittance *= exp(-density * stepSize * 0.42);
        if (transmittance < 0.02) break;
      }
    }

    // Subtle photon-sphere corona glow
    float photonDelta = abs(r - photonR);
    float corona = exp(-12.0 * photonDelta) * stepSize * (0.14 + 0.28 * kick * audioOn);
    accum += mix(cMid, cCore, 0.65) * corona * transmittance;

    p += rd * stepSize;
  }

  vec3 col = accum;

  // Escaped rays sample the gravitationally bent background starfield
  if (!absorbed) {
    col += sampleStarfield(rd, cNebula, cMid, high, audioOn) * transmittance;
  }

  // Razor-sharp Einstein / photon ring hug right around the black hole shadow
  float ringGlow = exp(-26.0 * abs(minR - photonR));
  col += mix(cMid, cCore, 0.7) * ringGlow * (0.38 + (0.65 * kick + 0.35 * abs(ringWave)) * audioOn);

  // Filmic tone mapping, gamma, and subtle vignette
  col = acesToneMap(col * 1.15);
  col = pow(col, vec3(1.0 / 2.2));
  col *= 1.0 - 0.18 * dot(uv, uv);

  fragColor = vec4(col, 1.0);
}
`;

/**
 * Fragment Shader: Voice Orb — Calm Studio Liquid Sphere for Voice Calls.
 * @type {string}
 */
export const VOICE_ORB_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2      u_resolution;
uniform float     u_time;
uniform vec2      u_angles;      // gentle orbit yaw, pitch
uniform float     u_distance;    // camera zoom distance
uniform float     u_fluid;       // organic liquid fluidity multiplier
uniform float     u_glow;        // aura & ring glow intensity
uniform int       u_palette;     // studio palette index
uniform vec4      u_audio;       // x: bass, y: mid, z: high, w: rms
uniform float     u_beatPulse;   // onset/syllable transient (0..1)
uniform float     u_audioActive; // 0.0 idle, 1.0 live audio
uniform float     u_audioReact;  // reactivity multiplier
uniform sampler2D u_audioTex;    // 512x2: row 0 = FFT spectrum, row 1 = waveform

out vec4 fragColor;

const float PI = 3.14159265;

void getVoicePalette(
  int id,
  out vec3 bgDeep,
  out vec3 bgSoft,
  out vec3 cPrimary,
  out vec3 cSecondary,
  out vec3 cHighlight
) {
  if (id == 0) {
    // Studio Azure — crisp, calm cobalt & sky blue
    bgDeep     = vec3(0.014, 0.020, 0.038);
    bgSoft     = vec3(0.042, 0.075, 0.145);
    cPrimary   = vec3(0.14, 0.56, 1.00);
    cSecondary = vec3(0.32, 0.88, 1.00);
    cHighlight = vec3(0.88, 0.96, 1.00);
  } else if (id == 1) {
    // Aurora Silk — tranquil emerald teal & lavender mist
    bgDeep     = vec3(0.012, 0.024, 0.032);
    bgSoft     = vec3(0.045, 0.105, 0.120);
    cPrimary   = vec3(0.12, 0.86, 0.72);
    cSecondary = vec3(0.58, 0.44, 1.00);
    cHighlight = vec3(0.90, 0.98, 0.96);
  } else if (id == 2) {
    // Warm Amber — cozy podcast rose-gold & cream
    bgDeep     = vec3(0.026, 0.016, 0.020);
    bgSoft     = vec3(0.110, 0.055, 0.058);
    cPrimary   = vec3(1.00, 0.48, 0.34);
    cSecondary = vec3(1.00, 0.76, 0.44);
    cHighlight = vec3(1.00, 0.96, 0.90);
  } else {
    // Iridescent Pearl — sleek opal pastel on charcoal
    bgDeep     = vec3(0.018, 0.018, 0.026);
    bgSoft     = vec3(0.068, 0.065, 0.095);
    cPrimary   = vec3(0.68, 0.74, 1.00);
    cSecondary = vec3(0.96, 0.62, 0.88);
    cHighlight = vec3(0.97, 0.98, 1.00);
  }
}

vec2 intersectSphere(vec3 ro, vec3 rd, float rad) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - rad * rad;
  float h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

// Smooth organic fluid wave field tailored for human voice syllables
float liquidField(vec3 p, float t, float speech) {
  float w1 = sin(p.x * 2.6 + t * 1.15) * cos(p.y * 2.4 - t * 0.95) * sin(p.z * 2.5 + t * 0.80);
  float w2 = sin((p.x - p.y) * 4.2 - t * 1.65) * cos((p.y + p.z) * 3.8 + t * 1.35);
  float w3 = cos(length(p.xy) * 5.2 - t * (1.8 + 1.4 * speech));
  return w1 * 0.52 + w2 * 0.32 + w3 * 0.16;
}

float orbSDF(vec3 p, float t, float speech, float audioOn) {
  float r = length(p);
  vec3 dir = p / max(r, 1e-4);

  // Serene idle breathing + expressive expansion when speaking
  float baseR = 0.86 + 0.022 * sin(t * 1.4) + 0.14 * speech;

  // Fluid spherical harmonic ripples
  float fluidAmp = (0.026 + 0.115 * speech) * u_fluid;
  float ripple = liquidField(dir * 1.15, t * (0.85 + 0.45 * u_fluid), speech) * fluidAmp;

  // Map human vocal frequencies (row 0) & live speech waveform (row 1) smoothly across orb
  float latU = clamp(dir.y * 0.5 + 0.5, 0.02, 0.98);
  float azimU = abs(atan(dir.z, dir.x)) / PI;
  float vocalSpec = texture(u_audioTex, vec2(clamp(0.025 + 0.36 * latU, 0.01, 0.99), 0.25)).r;
  float vocalWave = (texture(u_audioTex, vec2(clamp(azimU, 0.01, 0.99), 0.75)).r - 0.5) * 2.0;

  float voiceDisp = (vocalSpec * 0.095 + vocalWave * 0.065) * audioOn * u_fluid;

  return r - (baseR + ripple + voiceDisp);
}

vec3 calcOrbNormal(vec3 p, float t, float speech, float audioOn) {
  const vec2 e = vec2(0.0025, -0.0025);
  return normalize(
    e.xyy * orbSDF(p + e.xyy, t, speech, audioOn) +
    e.yyx * orbSDF(p + e.yyx, t, speech, audioOn) +
    e.yxy * orbSDF(p + e.yxy, t, speech, audioOn) +
    e.xxx * orbSDF(p + e.xxx, t, speech, audioOn)
  );
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / u_resolution.y;

  float audioOn = u_audioActive * u_audioReact;
  float bass = u_audio.x;
  float mid  = u_audio.y;
  float high = u_audio.z;
  float rms  = u_audio.w;

  // Speech-tuned vocal envelope emphasizing vocal fundamentals, formants, and RMS
  float speech = clamp((mid * 0.58 + rms * 0.68 + bass * 0.24 + high * 0.18 + u_beatPulse * 0.16) * audioOn, 0.0, 1.65);

  // When live audio is being recorded (u_audioActive == 1.0), dim light intensity smoothly
  // during silence and illuminate as soon as voice/sound is detected; stay full brightness when not recording.
  float rawLevel = max(rms, max(mid * 0.85, max(bass * 0.55, high * 0.45)));
  float voicePresence = smoothstep(0.035, 0.22, rawLevel);
  float lightLevel = mix(1.0, mix(0.24, 1.08, voicePresence), u_audioActive);

  vec3 bgDeep, bgSoft, cPrimary, cSecondary, cHighlight;
  getVoicePalette(u_palette, bgDeep, bgSoft, cPrimary, cSecondary, cHighlight);

  // Calm studio backdrop that dims subtly in quiet standby and warms while speaking
  float rUv = length(uv);
  vec3 bg = mix(mix(bgDeep, bgSoft, 0.35 + 0.65 * lightLevel), bgDeep, smoothstep(0.0, 0.85, rUv));
  bg += mix(cPrimary, cSecondary, 0.45) * exp(-4.2 * rUv * rUv) * (0.08 + 0.22 * speech) * u_glow * lightLevel;

  // Gentle concentric voice waveform & vocal-spectrum rings around the orb
  float ang = abs(atan(uv.y, uv.x)) / PI;
  float wave = (texture(u_audioTex, vec2(clamp(ang, 0.01, 0.99), 0.75)).r - 0.5) * 2.0;
  float vocalFft = texture(u_audioTex, vec2(clamp(0.02 + 0.34 * ang, 0.01, 0.99), 0.25)).r;

  float innerRingR = 0.32 + 0.010 * sin(u_time * 1.4) + 0.042 * speech + 0.038 * wave * audioOn;
  float outerRingR = 0.38 + 0.015 * cos(u_time * 1.1) + 0.075 * speech + 0.045 * vocalFft * audioOn;

  float innerRing = exp(-120.0 * abs(rUv - innerRingR));
  float outerRing = exp(-58.0 * abs(rUv - outerRingR));

  vec3 ringAura = mix(cSecondary, cHighlight, 0.45) * innerRing * (0.14 + 0.55 * speech + 0.35 * abs(wave) * audioOn);
  ringAura += mix(cPrimary, cSecondary, 0.65) * outerRing * (0.06 + 0.32 * speech + 0.25 * vocalFft * audioOn);
  vec3 col = bg + ringAura * u_glow * lightLevel;

  // Orbit camera focused on the floating liquid voice orb
  float yaw = u_angles.x;
  float pitch = u_angles.y;
  float dist = max(2.2, u_distance - 0.10 * speech);
  vec3 ro = dist * vec3(
    cos(pitch) * sin(yaw),
    sin(pitch),
    cos(pitch) * cos(yaw)
  );

  vec3 cw = normalize(-ro);
  vec3 cu = normalize(cross(cw, vec3(0.0, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  vec3 rd = normalize(uv.x * cu + uv.y * cv + 1.95 * cw);

  vec2 bounds = intersectSphere(ro, rd, 1.85);
  if (bounds.y > 0.0) {
    float t = max(0.0, bounds.x);
    float tMax = bounds.y;
    bool hit = false;
    float minDist = 1e6;

    for (int i = 0; i < 64; i++) {
      vec3 p = ro + rd * t;
      float d = orbSDF(p, u_time, speech, audioOn);
      minDist = min(minDist, d);
      if (d < 0.0012) {
        hit = true;
        break;
      }
      t += d * 0.72;
      if (t > tMax) break;
    }

    if (hit) {
      vec3 p = ro + rd * t;
      vec3 n = calcOrbNormal(p, u_time, speech, audioOn);
      vec3 v = -rd;

      // Internal silky aurora ribbons flowing smoothly inside the glass orb
      float flow1 = liquidField(p * 1.45 + n * 0.35, u_time * 0.85, speech);
      float flow2 = liquidField(p * 2.2 - n * 0.45, u_time * 1.15 + 1.7, speech);
      float blend = smoothstep(-0.55, 0.65, flow1 * 0.7 + flow2 * 0.3 + n.y * 0.25);

      vec3 innerCol = mix(cPrimary, cSecondary, blend);
      // Subtle iridescent opal shift for Pearl palette or expressive speech highs
      vec3 iridescence = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + 0.45 * dot(n, v) + 0.25 * flow2));
      float iriMix = (u_palette == 3 ? 0.32 : 0.10) + 0.14 * high * audioOn;
      innerCol = mix(innerCol, iridescence, clamp(iriMix, 0.0, 0.55));

      // Soft studio key + fill + backlit subsurface translucency
      vec3 keyDir  = normalize(vec3(0.55, 0.72, 0.65));
      vec3 fillDir = normalize(vec3(-0.65, -0.25, 0.50));
      float diffKey = max(dot(n, keyDir), 0.0);
      float diffFill = max(dot(n, fillDir), 0.0);
      float ndv = max(dot(n, v), 0.0);
      float fresnel = pow(1.0 - ndv, 3.0);

      // Subsurface core glow blooms gently with voice amplitude
      float coreGlow = pow(ndv, 1.45) * (0.42 + 0.48 * speech) * u_glow;
      vec3 hKey = normalize(keyDir + v);
      float spec = pow(max(dot(n, hKey), 0.0), 64.0);

      vec3 orbCol = innerCol * (0.28 + 0.62 * diffKey + 0.28 * diffFill);
      orbCol += mix(innerCol, cHighlight, 0.45) * coreGlow;
      orbCol += mix(cSecondary, cHighlight, 0.6) * fresnel * (0.58 + 0.55 * speech) * u_glow;
      orbCol += cHighlight * spec * (0.72 + 0.35 * high * audioOn);
      orbCol *= lightLevel;

      // Gentle glass rim antialias into the studio aura
      float edgeSoft = smoothstep(0.0, 0.14, ndv);
      col = mix(col + mix(cPrimary, cSecondary, 0.5) * 0.18 * u_glow * lightLevel, orbCol, mix(0.65, 1.0, edgeSoft));
    } else {
      // Soft atmospheric bloom right outside the orb silhouette
      float halo = exp(-7.5 * max(minDist, 0.0));
      col += mix(cPrimary, cSecondary, 0.5) * halo * (0.16 + 0.30 * speech) * u_glow * lightLevel;
    }
  }

  // Smooth filmic tone map, gamma, and gentle studio vignette
  col = acesToneMap(col * 1.06);
  col = pow(col, vec3(1.0 / 2.2));
  col *= 1.0 - 0.14 * dot(uv, uv);

  fragColor = vec4(col, 1.0);
}
`;

/**
 * Fragment Shader: Camera Layer Compositor (applies active shader over optional camera feed).
 * @type {string}
 */
export const COMPOSITE_FRAGMENT_SHADER = `#version 300 es
precision highp float;

uniform vec2      u_resolution;
uniform vec2      u_cameraResolution;
uniform sampler2D u_cameraTex;
uniform sampler2D u_shaderTex;
uniform float     u_cameraOpacity;
uniform int       u_cameraBlend;
uniform float     u_cameraMirror;
uniform float     u_cameraBlur;

out vec4 fragColor;

vec2 coverCameraUV(vec2 uv, vec2 canvasRes, vec2 camRes) {
  float canvasAspect = canvasRes.x / max(canvasRes.y, 1.0);
  float camAspect = camRes.x / max(camRes.y, 1.0);
  vec2 scaled = uv - 0.5;
  if (canvasAspect > camAspect) {
    scaled.y *= camAspect / canvasAspect;
  } else {
    scaled.x *= canvasAspect / camAspect;
  }
  return scaled + 0.5;
}

// Extreme resolution-adaptive privacy blur: combines deep mipmap downsampling (~14px
// effective width) with a 2-ring wide-radius Gaussian disc (~25-30% of the frame) so
// camera pixels become an unrecognizable smooth ambient color field.
vec3 sampleBlurredCamera(vec2 uv, vec2 camRes, float blurAmount) {
  float maxDim = max(camRes.x, camRes.y);
  float lod = clamp(log2(max(maxDim, 1.0) / 14.0), 3.0, 8.0) * blurAmount;
  float aspect = camRes.x / max(camRes.y, 1.0);
  vec2 aspectScale = vec2(1.0 / max(aspect, 0.5), 1.0);

  vec3 accum = textureLod(u_cameraTex, clamp(uv, 0.0, 1.0), lod).rgb * 0.16;
  float totalW = 0.16;

  float r1 = 0.055 * blurAmount;
  float r2 = 0.115 * blurAmount;

  for (int i = 0; i < 8; i++) {
    float a1 = float(i) * 0.78539816;
    vec2 o1 = vec2(cos(a1), sin(a1)) * r1 * aspectScale;
    accum += textureLod(u_cameraTex, clamp(uv + o1, 0.01, 0.99), lod).rgb * 0.07;
    totalW += 0.07;

    float a2 = a1 + 0.39269908;
    vec2 o2 = vec2(cos(a2), sin(a2)) * r2 * aspectScale;
    accum += textureLod(u_cameraTex, clamp(uv + o2, 0.01, 0.99), lod).rgb * 0.035;
    totalW += 0.035;
  }

  return accum / totalW;
}

float luma(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}

vec3 blendOverlay(vec3 base, vec3 top) {
  return mix(
    2.0 * base * top,
    1.0 - 2.0 * (1.0 - base) * (1.0 - top),
    step(0.5, base)
  );
}

void main() {
  vec2 uv = gl_FragCoord.xy / max(u_resolution, vec2(1.0));
  vec3 shaderCol = texture(u_shaderTex, uv).rgb;

  // Aspect-ratio-preserving cover crop for camera video with optional selfie mirror & Y-flip
  vec2 camUv = coverCameraUV(uv, u_resolution, u_cameraResolution);
  if (u_cameraMirror > 0.5) {
    camUv.x = 1.0 - camUv.x;
  }
  camUv.y = 1.0 - camUv.y;
  vec3 camCol = u_cameraBlur > 0.001
    ? sampleBlurredCamera(camUv, u_cameraResolution, clamp(u_cameraBlur, 0.0, 1.0))
    : texture(u_cameraTex, clamp(camUv, 0.0, 1.0)).rgb;

  float opacity = clamp(u_cameraOpacity, 0.0, 1.0);
  vec3 outCol;

  if (u_cameraBlend == 0) {
    // Screen: dark shader voids become transparent, bright visuals glow over camera
    vec3 screened = 1.0 - (1.0 - camCol) * (1.0 - shaderCol);
    outCol = mix(camCol, screened, opacity);
  } else if (u_cameraBlend == 1) {
    // Additive: luminous holographic projection on top of camera
    outCol = clamp(camCol + shaderCol * opacity, 0.0, 1.0);
  } else if (u_cameraBlend == 2) {
    // Luma Key: smoothly keys out dark shader backdrop while keeping bright subjects opaque
    float mask = smoothstep(0.06, 0.34, luma(shaderCol));
    outCol = mix(camCol, shaderCol, mask * opacity);
  } else if (u_cameraBlend == 3) {
    // Normal: direct alpha blend over camera
    outCol = mix(camCol, shaderCol, opacity);
  } else {
    // Overlay: vivid high-contrast blend combining camera lighting and shader color
    vec3 overlaid = blendOverlay(camCol, shaderCol);
    outCol = mix(camCol, overlaid, opacity);
  }

  fragColor = vec4(outCol, 1.0);
}
`;
