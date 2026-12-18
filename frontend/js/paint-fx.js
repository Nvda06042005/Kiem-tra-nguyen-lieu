/*
 * KovaNano — Hiệu ứng sơn bóng (WebGL2): dải sơn dọc mép dưới thanh trên trông như sơn ướt, có vệt phản chiếu chạy chậm.
 * Chuyển sang JavaScript thuần từ React Bits "Metallic Paint" (bản đã chỉnh trong DATN-2026);
 * gốc: https://github.com/DavidHDev/react-bits — src/ts-default/Animations/MetallicPaint/MetallicPaint.tsx.
 * Copyright (c) 2026 David Haz. MIT + Commons Clause — xem third-party/react-bits/LICENSE.md.
 * Thay đổi so với bản gốc: thêm chế độ "sơn màu" (giữ màu từng lớp, vệt bóng chạy trên mặt sơn thay vì màu kim loại);
 * vẽ nhiều lớp (mỗi lớp một mặt nạ, một màu) chồng nhau trong một canvas; giới hạn kích thước khi tính bề mặt sơn;
 * vệt bóng chỉ chạy một lúc (khi mở trang, khi rê chuột qua) rồi chậm dần và đứng yên — đứng yên thì không vẽ lại khung
 * nào, không tốn CPU/card đồ họa, không làm giật khi cuộn trang; tối đa 30 khung/giây, dừng khi ẩn tab hoặc canvas bị ẩn;
 * bật "giảm chuyển động" hoặc máy vẽ bằng CPU (không có card đồ họa) thì chỉ vẽ một khung tĩnh.
 * Chỉ để trang trí: máy không có WebGL2 thì không hiện gì.
 */
(function () {
  'use strict';
  const KN = window.KN;

  const VERTEX = `#version 300 es
layout(location = 0) in vec2 a_position;
uniform vec2 u_resolution;
uniform float u_imageAspect;
uniform float u_scale;
uniform float u_rotation;
out vec2 v_imageUV;

void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
  vec2 uv = a_position * 0.5;
  float r = u_rotation * 3.14159265358979323846 / 180.0;
  mat2 turn = mat2(cos(r), sin(r), -sin(r), cos(r));
  vec2 imageBox;
  imageBox.x = min(u_resolution.x / u_imageAspect, u_resolution.y) * u_imageAspect;
  imageBox.y = imageBox.x / u_imageAspect;
  v_imageUV = uv * (u_resolution / imageBox) / u_scale;
  v_imageUV.x *= u_imageAspect;
  v_imageUV = turn * v_imageUV;
  v_imageUV.x /= u_imageAspect;
  v_imageUV += 0.5;
  v_imageUV.y = 1.0 - v_imageUV.y;
}`;

  const FRAGMENT = `#version 300 es
precision highp float;

uniform sampler2D u_image;
uniform vec2 u_resolution;
uniform float u_time;
uniform vec4 u_colorBack;
uniform vec4 u_colorTint;
uniform float u_softness;
uniform float u_repetition;
uniform float u_shiftRed;
uniform float u_shiftBlue;
uniform float u_distortion;
uniform float u_contour;
uniform float u_angle;
uniform vec2 u_tilt;
uniform float u_reveal;
uniform float u_light;
uniform float u_paint;

in vec2 v_imageUV;

out vec4 fragColor;

#define PI 3.14159265358979323846

vec2 rotate(vec2 uv, float th) {
  return mat2(cos(th), sin(th), -sin(th), cos(th)) * uv;
}

vec3 permute(vec3 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float getColorChanges(float c1, float c2, float stripe, vec3 w, float blur, float bump, float tint) {
  float ch = mix(c2, c1, smoothstep(0.0, 2.0 * blur, stripe));
  float border = w[0];
  ch = mix(ch, c2, smoothstep(border, border + 2.0 * blur, stripe));
  bump = smoothstep(0.2, 0.8, bump);
  border = w[0] + 0.4 * (1.0 - bump) * w[1];
  ch = mix(ch, c1, smoothstep(border, border + 2.0 * blur, stripe));
  border = w[0] + 0.5 * (1.0 - bump) * w[1];
  ch = mix(ch, c2, smoothstep(border, border + 2.0 * blur, stripe));
  border = w[0] + w[1];
  ch = mix(ch, c1, smoothstep(border, border + 2.0 * blur, stripe));
  float gradientT = (stripe - w[0] - w[1]) / w[2];
  float gradient = mix(c1, c2, smoothstep(0.0, 1.0, gradientT));
  ch = mix(ch, gradient, smoothstep(border, border + 0.5 * blur, stripe));
  ch = mix(ch, 1.0 - min(1.0, (1.0 - ch) / max(tint, 0.0001)), u_colorTint.a * (1.0 - u_paint));
  return ch;
}

float getImgFrame(vec2 uv, float th) {
  float frame = 1.0;
  frame *= smoothstep(0.0, th, uv.y);
  frame *= 1.0 - smoothstep(1.0 - th, 1.0, uv.y);
  frame *= smoothstep(0.0, th, uv.x);
  frame *= 1.0 - smoothstep(1.0 - th, 1.0, uv.x);
  return frame;
}

float blurEdge3x3(sampler2D tex, vec2 uv, vec2 dudx, vec2 dudy, float radius, float centerSample) {
  vec2 texel = 1.0 / vec2(textureSize(tex, 0));
  vec2 r = radius * texel;
  float sum = 4.0 * centerSample;
  sum += 2.0 * textureGrad(tex, uv + vec2(0.0, -r.y), dudx, dudy).r;
  sum += 2.0 * textureGrad(tex, uv + vec2(0.0, r.y), dudx, dudy).r;
  sum += 2.0 * textureGrad(tex, uv + vec2(-r.x, 0.0), dudx, dudy).r;
  sum += 2.0 * textureGrad(tex, uv + vec2(r.x, 0.0), dudx, dudy).r;
  sum += textureGrad(tex, uv + vec2(-r.x, -r.y), dudx, dudy).r;
  sum += textureGrad(tex, uv + vec2(r.x, -r.y), dudx, dudy).r;
  sum += textureGrad(tex, uv + vec2(-r.x, r.y), dudx, dudy).r;
  sum += textureGrad(tex, uv + vec2(r.x, r.y), dudx, dudy).r;
  return sum / 16.0;
}

void main() {
  const float firstFrameOffset = 2.8;
  float t = 0.3 * (u_time + firstFrameOffset);

  vec2 uv = v_imageUV;
  vec2 dudx = dFdx(v_imageUV);
  vec2 dudy = dFdy(v_imageUV);
  vec4 img = textureGrad(u_image, uv, dudx, dudy);

  float cycleWidth = u_repetition;

  vec2 rotatedUV = uv - vec2(0.5);
  float angle = (-u_angle + 70.0) * PI / 180.0;
  float cosA = cos(angle);
  float sinA = sin(angle);
  rotatedUV = vec2(rotatedUV.x * cosA - rotatedUV.y * sinA, rotatedUV.x * sinA + rotatedUV.y * cosA) + vec2(0.5);

  float edge = blurEdge3x3(u_image, uv, dudx, dudy, 6.0, img.r);
  edge = pow(edge, 1.6);
  edge *= smoothstep(0.0, 0.4, u_contour);

  float opacity = img.g * getImgFrame(v_imageUV, 0.0);
  float depth = img.r;

  float diagBLtoTR = rotatedUV.x - rotatedUV.y;
  float diagTLtoBR = rotatedUV.x + rotatedUV.y;

  vec3 color1 = mix(vec3(0.98, 0.98, 1.0), vec3(0.9, 0.9, 0.93), u_light);
  vec3 color2 = vec3(0.1, 0.1, 0.1 + 0.1 * smoothstep(0.7, 1.3, diagTLtoBR));

  vec2 gradUV = uv - 0.5 - u_tilt * vec2(0.18, -0.12);
  float dist = length(gradUV + vec2(0.0, 0.2 * diagBLtoTR));
  gradUV = rotate(gradUV, (0.25 - 0.2 * diagBLtoTR) * PI);
  float direction = gradUV.x;

  float bump = pow(1.8 * dist, 1.2);
  bump = 1.0 - bump;
  bump *= pow(uv.y, 0.3);

  float thinStrip1 = 0.12 / cycleWidth * (1.0 - 0.4 * bump);
  float thinStrip2 = 0.07 / cycleWidth * (1.0 + 0.4 * bump);
  float wideStrip = 1.0 - thinStrip1 - thinStrip2;

  float noise = snoise(uv - t);
  edge += (1.0 - edge) * u_distortion * noise;

  direction += diagBLtoTR;
  direction -= 2.0 * noise * diagBLtoTR * (smoothstep(0.0, 1.0, edge) * (1.0 - smoothstep(0.0, 1.0, edge)));
  direction *= mix(1.0, 1.0 - edge, smoothstep(0.5, 1.0, u_contour));
  direction -= 1.7 * edge * smoothstep(0.5, 1.0, u_contour);
  direction += 0.2 * pow(u_contour, 4.0) * (1.0 - smoothstep(0.0, 1.0, edge));

  bump *= clamp(pow(uv.y, 0.1), 0.3, 1.0);
  direction *= 0.1 + (1.1 - edge) * bump;
  direction *= 0.4 + 0.6 * (1.0 - smoothstep(0.5, 1.0, edge));
  direction += 0.18 * (smoothstep(0.1, 0.2, uv.y) * (1.0 - smoothstep(0.2, 0.4, uv.y)));
  direction += 0.03 * (smoothstep(0.1, 0.2, 1.0 - uv.y) * (1.0 - smoothstep(0.2, 0.4, 1.0 - uv.y)));
  direction *= 0.5 + 0.5 * pow(uv.y, 2.0);
  direction *= cycleWidth;
  direction -= t + dot(u_tilt, vec2(0.35, 0.2));

  float colorDispersion = clamp(1.0 - bump, 0.0, 1.0);
  float dispersionRed = colorDispersion;
  dispersionRed += 0.03 * bump * noise;
  dispersionRed += 5.0 * (smoothstep(-0.1, 0.2, uv.y) * (1.0 - smoothstep(0.1, 0.5, uv.y))) * (smoothstep(0.4, 0.6, bump) * (1.0 - smoothstep(0.4, 1.0, bump)));
  dispersionRed -= diagBLtoTR;

  float dispersionBlue = colorDispersion * 1.3;
  dispersionBlue += (smoothstep(0.0, 0.4, uv.y) * (1.0 - smoothstep(0.1, 0.8, uv.y))) * (smoothstep(0.4, 0.6, bump) * (1.0 - smoothstep(0.4, 0.8, bump)));
  dispersionBlue -= 0.2 * edge;

  dispersionRed *= u_shiftRed / 20.0;
  dispersionBlue *= u_shiftBlue / 20.0;

  float softness = 0.05 * u_softness;
  float blur = softness + 0.5 * smoothstep(1.0, 10.0, u_repetition) * smoothstep(0.0, 1.0, edge);
  float smallCanvas = 1.0 - smoothstep(100.0, 500.0, min(u_resolution.x, u_resolution.y));
  blur += smallCanvas * smoothstep(0.0, 1.0, edge);
  float rExtraBlur = softness * (0.05 + 0.1 * (u_shiftRed / 20.0) * bump);
  float gExtraBlur = softness * 0.05 / max(0.001, abs(1.0 - diagBLtoTR));

  vec3 w = vec3(thinStrip1 * cycleWidth, thinStrip2 * cycleWidth, wideStrip);
  w[1] -= 0.02 * smoothstep(0.0, 1.0, edge + bump);
  float stripeR = fract(direction + dispersionRed);
  float r = getColorChanges(color1.r, color2.r, stripeR, w, blur + fwidth(stripeR) + rExtraBlur, bump, u_colorTint.r);
  float stripeG = fract(direction);
  float g = getColorChanges(color1.g, color2.g, stripeG, w, blur + fwidth(stripeG) + gExtraBlur, bump, u_colorTint.g);
  float stripeB = fract(direction - dispersionBlue);
  float b = getColorChanges(color1.b, color2.b, stripeB, w, blur + fwidth(stripeB), bump, u_colorTint.b);

  if (u_paint > 0.5) {
    // KovaNano — chế độ "sơn màu": giữ các dải phản chiếu chạy của hiệu ứng nhưng phủ lên màu sơn gốc
    // (dải tối = sơn đậm hơn, dải sáng = vệt bóng trắng, mép hình tối hơn như lớp sơn dày) thay vì màu kim loại.
    float l = (r + g + b) / 3.0;
    float rimDark = smoothstep(0.55, 1.0, depth);
    float ridge = 1.0 - smoothstep(0.0, 0.6, depth); // giữa dải (xa mép) sáng nhẹ như ống sơn bóng
    vec3 shade = u_colorTint.rgb * mix(0.74, 1.1, smoothstep(0.1, 0.8, l));
    float spec = smoothstep(0.8, 0.98, l) * 0.7;
    vec3 paint = shade * (1.0 - 0.3 * rimDark) + vec3(spec * (1.0 - 0.6 * rimDark) + 0.14 * ridge);
    r = paint.r;
    g = paint.g;
    b = paint.b;
  } else {
    vec3 sheen = mix(vec3(1.0), u_colorTint.rgb, 0.45 * u_colorTint.a);
    r *= sheen.r;
    g *= sheen.g;
    b *= sheen.b;

    float rim = smoothstep(0.78, 1.0, depth) * u_light;
    r *= 1.0 - rim * 0.62;
    g *= 1.0 - rim * 0.62;
    b *= 1.0 - rim * 0.58;
  }

  float pour = u_reveal * 1.25 - 0.1;
  opacity *= smoothstep(1.0 - pour, 1.15 - pour, depth) * smoothstep(0.0, 0.25, u_reveal);

  vec3 color = vec3(r, g, b) * opacity;
  vec3 back = u_colorBack.rgb * u_colorBack.a;
  color += back * (1.0 - opacity);
  opacity += u_colorBack.a * (1.0 - opacity);
  color += opacity / 256.0 * (fract(sin(dot(0.014 * gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453123) - 0.5);
  fragColor = vec4(color, opacity);
}`;

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const reduceQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => !!(reduceQuery && reduceQuery.matches);

  let colorCtx = null;
  /** Màu CSS bất kỳ → [r, g, b, a] trong khoảng 0..1. */
  function parseColor(value, fallback) {
    colorCtx = colorCtx || document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    if (!colorCtx) return fallback;
    colorCtx.clearRect(0, 0, 1, 1);
    colorCtx.fillStyle = 'rgba(0, 0, 0, 0)';
    colorCtx.fillStyle = String(value);
    colorCtx.fillRect(0, 0, 1, 1);
    const d = colorCtx.getImageData(0, 0, 1, 1).data;
    return [d[0] / 255, d[1] / 255, d[2] / 255, d[3] / 255];
  }

  /** "Độ sâu" mượt bên trong hình (giải Poisson), để mép hình cong như lớp sơn dày. */
  function solvePoisson(mask, width, height) {
    const red = [];
    const black = [];
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (!mask[i]) continue;
        if (!mask[i - 1] || !mask[i + 1] || !mask[i - width] || !mask[i + width]
          || !mask[i - width - 1] || !mask[i - width + 1] || !mask[i + width - 1] || !mask[i + width + 1]) continue;
        ((x + y) % 2 === 0 ? red : black).push(i);
      }
    }
    const field = new Float32Array(width * height);
    const relax = (list) => {
      for (let k = 0; k < list.length; k++) {
        const i = list[k];
        const sum = field[i + 1] + field[i - 1] + field[i - width] + field[i + width];
        field[i] = 1.9 * ((0.01 + sum) / 4) - 0.9 * field[i];
      }
    };
    for (let it = 0; it < 40; it++) { relax(red); relax(black); }
    let peak = 0;
    for (const list of [red, black]) for (const i of list) if (field[i] > peak) peak = field[i];
    return { field, peak: peak || 1 };
  }

  const WORKING_SIZE = 512;
  const WORK_PIXELS = 260000; // giới hạn để tính bề mặt sơn không làm khựng trang (vài chục mili giây)

  /**
   * Mặt nạ (canvas, phần có màu là hình) → ảnh dữ liệu cho shader: R = độ sâu, G = độ phủ.
   * workPixels: số điểm tối đa khi giải độ sâu (độ sâu là mặt cong mượt nên tính thưa rồi phóng lên vẫn đẹp).
   */
  function processShape(source, workPixels = WORK_PIXELS) {
    const width = source.width;
    const height = source.height;
    const fit = Math.min(WORKING_SIZE / Math.min(width, height), Math.sqrt(workPixels / (width * height)));
    const workW = Math.max(2, Math.round(width * fit));
    const workH = Math.max(2, Math.round(height * fit));

    const small = document.createElement('canvas');
    small.width = workW;
    small.height = workH;
    const smallCtx = small.getContext('2d', { willReadFrequently: true });
    smallCtx.drawImage(source, 0, 0, workW, workH);
    const smallData = smallCtx.getImageData(0, 0, workW, workH).data;
    const mask = new Uint8Array(workW * workH);
    for (let i = 0; i < mask.length; i++) mask[i] = smallData[i * 4 + 3] > 0 ? 1 : 0;

    const { field, peak } = solvePoisson(mask, workW, workH);
    const gradient = smallCtx.createImageData(workW, workH);
    for (let i = 0; i < mask.length; i++) {
      const p = i * 4;
      const value = mask[i] ? 255 * (1 - field[i] / peak) : 255;
      gradient.data[p] = value;
      gradient.data[p + 1] = value;
      gradient.data[p + 2] = value;
      gradient.data[p + 3] = mask[i] ? 255 : 0;
    }
    smallCtx.putImageData(gradient, 0, 0);

    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const outCtx = out.getContext('2d', { willReadFrequently: true });
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(small, 0, 0, workW, workH, 0, 0, width, height);
    const result = outCtx.getImageData(0, 0, width, height);
    const original = source.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height).data;
    for (let i = 0; i < result.data.length; i += 4) {
      const alpha = original[i + 3];
      if (alpha === 0) {
        result.data[i] = 255;
        result.data[i + 1] = 0;
      } else {
        result.data[i] = result.data[i + 3] === 0 ? 0 : result.data[i];
        result.data[i + 1] = alpha;
      }
      result.data[i + 2] = 255;
      result.data[i + 3] = 255;
    }
    return result;
  }

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader;
    gl.deleteShader(shader);
    return null;
  }

  // Vệt bóng chạy: lúc mới hiện (INTRO_MS), mỗi lần rê chuột qua (thêm NUDGE_MS), chậm dần trong GLIDE_MS cuối
  const INTRO_MS = 2600;
  const NUDGE_MS = 1400;
  const GLIDE_MS = 900;

  const DEFAULTS = {
    density: 1.8, softness: 0.4, dispersion: 0.02, distortion: 0.05, edgeBend: 0.5,
    angle: 70, speed: 0.32, scale: 1, rotation: 0, mouseTilt: 0.15, lightMode: false,
    paintMode: false, // true: sơn màu (giữ màu lớp, thêm vệt bóng chạy) — false: sơn mài/kim loại như bản gốc
  };

  /**
   * Gắn hiệu ứng vào một canvas. Trả về null nếu máy không có WebGL2 (khi đó giữ nguyên chữ/hình thường).
   * opts: thông số như React Bits (density, softness, …) + pointerTarget (phần tử nhận rê chuột để nghiêng ánh sáng),
   * onLost (gọi khi mất WebGL giữa chừng).
   */
  function create(canvas, opts = {}) {
    const s = { ...DEFAULTS, ...opts };
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return null;
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    const program = gl.createProgram();
    if (!vertex || !fragment || !program) return null;
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) { gl.deleteProgram(program); return null; }
    gl.useProgram(program);
    // Máy không có card đồ họa (vẽ bằng CPU: SwiftShader, llvmpipe, Remote Desktop…) thì chỉ vẽ một khung tĩnh cho nhẹ máy
    let renderer = String(gl.getParameter(gl.RENDERER) || '');
    if (/^webkit webgl$/i.test(renderer)) { // Chrome che tên thật; Firefox đã trả tên thật (và báo lỗi thời nếu gọi tiện ích)
      const info = gl.getExtension('WEBGL_debug_renderer_info');
      if (info) renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) || renderer);
    }
    const softwareGl = /swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);

    const u = {};
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      if (info) u[info.name] = gl.getUniformLocation(program, info.name);
    }

    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(u.u_image, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // các lớp chồng lên nhau (màu đã nhân độ phủ)

    const st = {
      raf: 0, last: 0, time: 0, width: 0, height: 0, alive: true,
      visible: document.visibilityState === 'visible', inView: true,
      layers: [], // { texture, tint: [r,g,b,a], aspect }
      tiltX: 0, tiltY: 0, velocityX: 0, velocityY: 0, targetX: 0, targetY: 0,
      until: 0, // vệt bóng chạy tới thời điểm này (performance.now) rồi chậm dần, đứng yên
      box: null, // vị trí canvas, đo lại khi chuột đi vào hoặc đổi cỡ (không đo ở mỗi lần rê chuột)
    };

    function resize() {
      const rect = canvas.getBoundingClientRect();
      st.box = null;
      const ratio = clamp(window.devicePixelRatio || 1, 1, 2); // màn hình thường vẽ 1x, màn hình nét vẽ tối đa 2x
      const width = Math.max(1, Math.round(rect.width * ratio));
      const height = Math.max(1, Math.round(rect.height * ratio));
      if (width === st.width && height === st.height) return;
      st.width = width;
      st.height = height;
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }

    function draw() {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!st.layers.length) return;
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform2f(u.u_resolution, st.width, st.height);
      gl.uniform1f(u.u_time, st.time);
      gl.uniform1f(u.u_scale, s.scale);
      gl.uniform1f(u.u_rotation, s.rotation);
      gl.uniform4f(u.u_colorBack, 0, 0, 0, 0);
      gl.uniform1f(u.u_softness, clamp(s.softness, 0, 1));
      gl.uniform1f(u.u_repetition, clamp(s.density, 0.5, 12));
      gl.uniform1f(u.u_shiftRed, clamp(s.dispersion, -1, 1));
      gl.uniform1f(u.u_shiftBlue, clamp(s.dispersion, -1, 1));
      gl.uniform1f(u.u_distortion, clamp(s.distortion, 0, 1));
      gl.uniform1f(u.u_contour, clamp(s.edgeBend, 0, 1));
      gl.uniform1f(u.u_angle, s.angle);
      gl.uniform2f(u.u_tilt, st.tiltX, st.tiltY);
      gl.uniform1f(u.u_reveal, 1);
      gl.uniform1f(u.u_light, s.lightMode ? 1 : 0);
      gl.uniform1f(u.u_paint, s.paintMode ? 1 : 0);
      for (const layer of st.layers) {
        gl.bindTexture(gl.TEXTURE_2D, layer.texture);
        gl.uniform1f(u.u_imageAspect, layer.aspect);
        gl.uniform4f(u.u_colorTint, layer.tint[0], layer.tint[1], layer.tint[2], layer.tint[3]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }

    function frame(now) {
      st.raf = 0;
      if (!st.alive || !st.visible) return;
      if (st.last && now - st.last < 1000 / 30) { st.raf = requestAnimationFrame(frame); return; }
      const dt = st.last ? Math.min(0.05, (now - st.last) / 1000) : 1 / 60;
      st.last = now;
      const canMove = !reduced() && !softwareGl && s.speed !== 0 && st.layers.length > 0;
      // Chậm dần trong GLIDE_MS cuối rồi đứng yên: hết thời gian chạy thì không xin khung hình nào nữa
      const glide = canMove ? clamp((st.until - now) / GLIDE_MS, 0, 1) : 0;
      if (glide > 0) st.time += dt * s.speed * glide * (2 - glide);
      let busy = glide > 0;
      const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        st.velocityX += (60 * (st.targetX * s.mouseTilt - st.tiltX) - 14 * st.velocityX) * h;
        st.velocityY += (60 * (st.targetY * s.mouseTilt - st.tiltY) - 14 * st.velocityY) * h;
        st.tiltX += st.velocityX * h;
        st.tiltY += st.velocityY * h;
      }
      if (Math.abs(st.targetX * s.mouseTilt - st.tiltX) > 0.0005 || Math.abs(st.targetY * s.mouseTilt - st.tiltY) > 0.0005
        || Math.abs(st.velocityX) + Math.abs(st.velocityY) > 0.0005) busy = true;
      draw();
      if (busy && st.visible) st.raf = requestAnimationFrame(frame);
      else st.last = 0;
    }

    function wake() {
      if (!st.raf && st.alive && st.visible) st.raf = requestAnimationFrame(frame);
    }

    /** Cho vệt bóng chạy thêm ms mili giây (tính từ bây giờ). */
    function kick(ms) {
      st.until = Math.max(st.until, performance.now() + ms);
      wake();
    }

    const pointerTarget = s.pointerTarget || canvas.parentElement || canvas;
    const onMove = (event) => {
      const rect = st.box || (st.box = canvas.getBoundingClientRect());
      if (!rect.width || !rect.height) return;
      st.targetX = clamp(((event.clientX - rect.left) / rect.width) * 2 - 1, -1.2, 1.2);
      st.targetY = clamp(((event.clientY - rect.top) / rect.height) * 2 - 1, -1.2, 1.2);
      if (event.pointerType === 'mouse') kick(NUDGE_MS); // chạm màn hình cảm ứng thì chỉ nghiêng, không chạy lại
      else wake();
    };
    const onEnter = () => { st.box = null; };
    const onLeave = () => { st.targetX = 0; st.targetY = 0; wake(); };
    const onVisibility = () => {
      st.visible = document.visibilityState === 'visible' && st.inView;
      if (st.visible) wake();
      else { cancelAnimationFrame(st.raf); st.raf = 0; st.last = 0; }
    };
    const onLost = (event) => {
      event.preventDefault();
      st.alive = false;
      cancelAnimationFrame(st.raf);
      if (s.onLost) s.onLost();
    };
    const onMotion = () => { st.last = 0; draw(); wake(); };
    // Đổi cỡ: cấp lại bộ đệm vẽ tốn vài chục ms → đợi kéo xong (trong lúc kéo trình duyệt tự co giãn khung cũ)
    let resizeTimer = 0;
    const resizeObserver = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => { if (st.alive) { resize(); draw(); } }, 150);
    });
    resizeObserver.observe(canvas);
    // Canvas bị ẩn (trang đăng nhập, màn hình treo tường) hoặc ra khỏi khung nhìn thì dừng vẽ
    const seen = window.IntersectionObserver ? new IntersectionObserver((entries) => {
      st.inView = entries.some((e) => e.isIntersecting);
      onVisibility();
    }) : null;
    if (seen) seen.observe(canvas);
    document.addEventListener('visibilitychange', onVisibility);
    canvas.addEventListener('webglcontextlost', onLost);
    pointerTarget.addEventListener('pointerenter', onEnter);
    pointerTarget.addEventListener('pointermove', onMove);
    pointerTarget.addEventListener('pointerleave', onLeave);
    if (reduceQuery && reduceQuery.addEventListener) reduceQuery.addEventListener('change', onMotion);

    function dropLayers() {
      for (const layer of st.layers) gl.deleteTexture(layer.texture);
      st.layers = [];
    }

    resize();
    draw();

    return {
      /**
       * layers: [{ mask: canvas (phần có màu = hình), tint: màu CSS }] — vẽ theo thứ tự, lớp sau đè lớp trước.
       * workPixels: giới hạn số điểm khi tính độ sâu mỗi lớp (xem processShape).
       */
      setLayers(layers, workPixels) {
        if (!st.alive) return;
        dropLayers();
        for (const layer of layers) {
          const data = processShape(layer.mask, workPixels);
          const texture = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data);
          gl.generateMipmap(gl.TEXTURE_2D);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
          gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
          st.layers.push({ texture, tint: parseColor(layer.tint, [1, 1, 1, 1]), aspect: data.width / data.height });
        }
        resize();
        draw();
        kick(INTRO_MS);
      },
      /** Đổi màu các lớp mà không tính lại hình (đổi giao diện sáng/tối). */
      setTints(tints) {
        st.layers.forEach((layer, i) => { if (tints[i]) layer.tint = parseColor(tints[i], layer.tint); });
        draw();
      },
      redraw() { resize(); draw(); wake(); },
      get alive() { return st.alive && !gl.isContextLost(); },
      get animated() { return !softwareGl && !reduced(); },
      destroy() {
        st.alive = false;
        cancelAnimationFrame(st.raf);
        clearTimeout(resizeTimer);
        resizeObserver.disconnect();
        if (seen) seen.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
        canvas.removeEventListener('webglcontextlost', onLost);
        pointerTarget.removeEventListener('pointerenter', onEnter);
        pointerTarget.removeEventListener('pointermove', onMove);
        pointerTarget.removeEventListener('pointerleave', onLeave);
        if (reduceQuery && reduceQuery.removeEventListener) reduceQuery.removeEventListener('change', onMotion);
        dropLayers();
        gl.deleteBuffer(buffer);
        gl.deleteVertexArray(vao);
        gl.deleteProgram(program);
      },
    };
  }

  /* ---------------- Dải sơn dọc mép dưới thanh trên ---------------- */
  // Màu như các dải sơn trong assets/paint-ribbons.svg; vẽ từ sau ra trước (đỏ KOVA trên cùng).
  // start: chỗ bắt đầu (phần bề ngang, đầu dải thon dần) · width: độ dày lớn nhất (px) · dy: lệch khỏi đường giữa (px)
  // amp/wave: biên độ và bước sóng (px) · twist: bước xoắn (px, dải mỏng đi rồi dày lại như lụa xoắn)
  const BAND = [
    { color: '#16a092', start: 0.16, width: 8, dy: -3.5, amp: 4.6, wave: 440, phase: 0.10, twist: 270, twistPhase: 0.0 },
    { color: '#f5b43a', start: 0.08, width: 11, dy: 2.5, amp: 5.4, wave: 580, phase: 0.45, twist: 340, twistPhase: 0.3 },
    { color: '#ef6a42', start: 0.24, width: 10, dy: -1.5, amp: 4.2, wave: 390, phase: 0.70, twist: 300, twistPhase: 0.6 },
    { color: '#d62027', start: 0.03, width: 13, dy: 3, amp: 5.8, wave: 640, phase: 0.95, twist: 370, twistPhase: 0.15 },
  ];

  /** Một dải sơn: đường giữa uốn sóng, đầu trái thon dần, bề dày đổi theo bước xoắn; chạy ra khỏi mép phải. */
  function ribbonMask(W, H, ratio, r) {
    const mask = document.createElement('canvas');
    mask.width = Math.max(2, Math.round(W * ratio));
    mask.height = Math.max(2, Math.round(H * ratio));
    const ctx = mask.getContext('2d', { willReadFrequently: true });
    ctx.scale(ratio, ratio);
    ctx.fillStyle = '#000';
    const x0 = W * r.start;
    const x1 = W + 24;
    const len = x1 - x0;
    const P = (t) => {
      const x = x0 + len * t;
      return [x, H / 2 + r.dy + r.amp * Math.sin(2 * Math.PI * ((x - x0) / r.wave + r.phase))];
    };
    const N = Math.max(60, Math.round(len / 4));
    const top = [];
    const bottom = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const [x, y] = P(t);
      const [xa, ya] = P(Math.max(0, t - 0.5 / N));
      const [xb, yb] = P(Math.min(1, t + 0.5 / N));
      let dx = xb - xa;
      let dy = yb - ya;
      const l = Math.hypot(dx, dy) || 1;
      dx /= l;
      dy /= l;
      const taper = Math.min(1, (len * t) / Math.min(260, len * 0.35)) ** 1.4;
      const w = r.width * taper * (0.6 + 0.4 * Math.abs(Math.cos(Math.PI * ((x - x0) / r.twist + r.twistPhase))));
      top.push([x - (dy * w) / 2, y + (dx * w) / 2]);
      bottom.push([x + (dy * w) / 2, y - (dx * w) / 2]);
    }
    ctx.beginPath();
    top.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    for (let i = bottom.length - 1; i >= 0; i--) ctx.lineTo(bottom[i][0], bottom[i][1]);
    ctx.closePath();
    ctx.fill();
    return mask;
  }

  /** Dải sơn bóng nhiều màu dọc mép dưới thanh trên, vệt bóng chạy chậm trên mặt sơn. */
  function attachBand(topbar) {
    if (!topbar || !window.ResizeObserver) return null;
    const canvas = document.createElement('canvas');
    canvas.className = 'paint-fx paint-fx-band';
    canvas.setAttribute('aria-hidden', 'true');
    topbar.appendChild(canvas);
    let fx = null;
    let timer = 0;
    let size = '';
    const stop = () => {
      clearTimeout(timer);
      sizer.disconnect();
      if (fx) fx.destroy();
      fx = null;
      canvas.remove();
    };
    const sizer = new ResizeObserver(() => { clearTimeout(timer); timer = setTimeout(build, 120); });
    fx = create(canvas, { pointerTarget: topbar, onLost: stop, paintMode: true, density: 1.6, speed: 0.45, mouseTilt: 0.1 });
    if (!fx) { canvas.remove(); return null; }
    function build() {
      if (!fx) return;
      const box = canvas.getBoundingClientRect();
      const W = Math.round(box.width);
      const H = Math.round(box.height);
      if (!W || !H) return;
      if (size === W + 'x' + H) return;
      size = W + 'x' + H;
      // Mặt nạ theo độ nét màn hình (tối đa 1,5×), độ sâu tính trên ~90 nghìn điểm: dựng lại chỉ còn vài chục ms
      const ratio = clamp(window.devicePixelRatio || 1, 1, 1.5);
      fx.setLayers(BAND.map((r) => ({ tint: r.color, mask: ribbonMask(W, H, ratio, r) })), 90000);
      canvas.classList.add('is-ready');
    }
    sizer.observe(canvas);
    build();
    return { stop };
  }

  KN.paintFx = { create, processShape, parseColor, attachBand };
})();
