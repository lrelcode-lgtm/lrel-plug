// Lrel.plug web: los mismos shaders de los plugins de Resolume, corriendo en WebGL2 (iPhone / Android / navegador).
'use strict';

// ------------------------------------------------------------------ controles de cada efecto
const FX = {
  liquid: { name: 'Liquid', params: [
    { id: 'Relief', def: 0.6 }, { id: 'Soft', def: 0.45 }, { id: 'Holo', def: 0 }, { id: 'Threshold', def: 0.5 },
    { id: 'Invert', type: 'bool', def: false }, { id: 'Satin', def: 0.5 }, { id: 'Waves', def: 0.3 },
    { id: 'Background', type: 'color', def: '#e0c2eb' }, { id: 'Tint', def: 0 }, { id: 'Plush', def: 0 },
    { id: 'Plush Color', type: 'color', def: '#ff6bb3' }, { id: 'Mix', def: 1 }, { id: 'Alpha Shape', type: 'bool', def: false },
  ] },
  motion: { name: 'Motion', params: [
    { id: 'Melt', def: 0 }, { id: 'Trails', def: 0.4 }, { id: 'Warp', def: 0 }, { id: 'Flow Color', def: 1 },
    { id: 'Sensitivity', def: 0.5 }, { id: 'Wet', def: 1 }, { id: 'Motion View', type: 'bool', def: false },
    { id: 'Clear', type: 'event' },
  ] },
  glitch: { name: 'Glitch', params: [
    { id: 'Glass', def: 0.8 }, { id: 'Ribs', def: 0.5 }, { id: 'Glass Speed', def: 0.3 }, { id: 'Grain', def: 0.5 },
    { id: 'Hue', def: 0 }, { id: 'Saturation', def: 0.4 }, { id: 'Prism', def: 0 },
    { id: 'Palette', type: 'option', options: ['Holo', 'Pastel', 'Acid'], def: 0 }, { id: 'Echo', def: 0 }, { id: 'Wet', def: 1 },
    { id: 'Clear', type: 'event' },
  ] },
};
// Lrel.plug (recrea RokVid): sus shaders van cifrados en p.enc y solo se abren con el link privado (#k=clave)
const FX_PRIVATE = { lrel: { name: 'Lrel.plug', params: [
  { id: 'Error', def: 0 }, { id: 'Candy', def: 0 }, { id: 'Stark', def: 0 }, { id: 'Ghost', def: 0 }, { id: 'Wet', def: 1 },
  { id: 'Feedback 30 fps', type: 'bool', def: true }, { id: 'Clear', type: 'event' },
] } };
const STORE = 'lrelweb.v2';   // v2: Liquid con colores originales (Tint), sin Rainbow
const state = { fx: 'liquid', values: {}, quality: 1280 };
function initValues(k) { state.values[k] = {}; for (const p of FX[k].params) if (p.type !== 'event') state.values[k][p.id] = p.def; }
for (const k in FX) { state.values[k] = {}; for (const p of FX[k].params) if (p.type !== 'event') state.values[k][p.id] = p.def; }
let saved = null;
try { saved = JSON.parse(localStorage.getItem(STORE)); if (saved) { state.fx = FX[saved.fx] ? saved.fx : state.fx;
  for (const k in FX) Object.assign(state.values[k], (saved.values || {})[k] || {}); } } catch (e) {}
const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ fx: state.fx, values: state.values })); } catch (e) {} };
const V = (id) => state.values[state.fx][id];
const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255);

// ------------------------------------------------------------------ WebGL2
const $ = (id) => document.getElementById(id);
const canvas = $('view');
const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: false });
function fail(msg) { $('err').textContent = msg; $('err').classList.remove('hidden'); console.error(msg); }
const hasFloat = gl && (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

const COPY_FS = `#version 300 es
precision highp float;
uniform sampler2D Src; uniform float Mirror;
in vec2 uv; out vec4 o;
void main(){ vec2 p = uv; if( Mirror > 0.5 ) p.x = 1.0 - p.x; o = texture( Src, p ); }`;

function program(vsSrc, fsSrc, label) {
  const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(label + ': ' + gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram();
  gl.attachShader(p, mk(gl.VERTEX_SHADER, vsSrc)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fsSrc));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(label + ' link: ' + gl.getProgramInfoLog(p));
  const loc = {};
  return { p, label,
    u(name, ...v) { if (!(name in loc)) loc[name] = gl.getUniformLocation(p, name); const l = loc[name]; if (!l) return;
      if (v.length === 1) gl.uniform1f(l, v[0]); else if (v.length === 2) gl.uniform2f(l, v[0], v[1]); else gl.uniform3f(l, v[0], v[1], v[2]); },
    t(name, unit, tex) { if (!(name in loc)) loc[name] = gl.getUniformLocation(p, name);
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); if (loc[name]) gl.uniform1i(loc[name], unit); } };
}

// ---------- link privado: descifra p.enc (AES-256-CBC, clave derivada con PBKDF2-SHA256, formato de openssl enc)
const KEYSTORE = 'lrelweb.key';
async function decryptPrivate(pass) {
  const buf = new Uint8Array(await (await fetch('p.enc', { cache: 'no-store' })).arrayBuffer());
  if (new TextDecoder().decode(buf.slice(0, 8)) !== 'Salted__') throw new Error('p.enc inválido');
  const salt = buf.slice(8, 16), data = buf.slice(16);
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, base, 384));
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-CBC', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: bits.slice(32, 48) }, key, data);
  return JSON.parse(new TextDecoder().decode(plain));
}
let PRIV = null;
async function unlock() {
  const m = location.hash.match(/k=([A-Za-z0-9_-]+)/);
  const pass = m ? m[1] : localStorage.getItem(KEYSTORE);
  if (!pass) return;
  // la clave no se queda en la barra de direcciones (por si haces captura de pantalla)
  if (m) history.replaceState(null, '', location.pathname + location.search);
  try { PRIV = await decryptPrivate(pass); } catch (e) { localStorage.removeItem(KEYSTORE); return; }
  localStorage.setItem(KEYSTORE, pass);
  // Lrel.plug va primero: es el plugin original
  const all = Object.assign({}, FX_PRIVATE, FX); for (const k in FX) delete FX[k]; Object.assign(FX, all);
  initValues('lrel'); if (saved && saved.values && saved.values.lrel) Object.assign(state.values.lrel, saved.values.lrel);
  if (saved && saved.fx === 'lrel') state.fx = 'lrel';
  if (P) buildPrivatePrograms();
  buildTabs(); buildControls();
}
function buildPrivatePrograms() {
  if (!PRIV || !P || P.pStark) return;
  const S = PRIV;
  Object.assign(P, { pStark: program(S.P_VS, S.P_FS_STARK, 'Stark'), pErrFb: program(S.P_VS, S.P_FS_ERRFB, 'Error fb'),
    pErrMix: program(S.P_VS, S.P_FS_ERRMIX, 'Error mix'), pTail: program(S.P_VS, S.P_FS_TAIL, 'Candy/Ghost'),
    pOut: program(S.P_VS, S.P_FS_OUT, 'Wet') });
}

let P = null;
function buildPrograms() {
  const S = SHADERS;
  P = {
    copy: program(S.L_VS, COPY_FS, 'copy'),
    lMask: program(S.L_VS, S.L_FS_MASK, 'Liquid mask'), lBlur: program(S.L_VS, S.L_FS_BLUR, 'Liquid blur'),
    lShade: program(S.L_VS, S.L_FS_SHADE, 'Liquid shade'),
    lQuart: program(S.L_VS, S.L_FS_QUART, 'Liquid fur quart'), lVel: program(S.L_VS, S.L_FS_VEL, 'Liquid fur inertia'),
    mLum: program(S.M_VS, S.M_FS_LUM, 'Motion lum'), mLK: program(S.M_VS, S.M_FS_LK, 'Motion flow'),
    mSmooth: program(S.M_VS, S.M_FS_SMOOTH, 'Motion smooth'), mFx: program(S.M_VS, S.M_FS_FX, 'Motion fx'),
    mOut: program(S.M_VS, S.M_FS_OUT, 'Motion out'),
    gColor: program(S.G_VS, S.G_FS_COLOR, 'Glitch prism'), gGlass: program(S.G_VS, S.G_FS_GLASS, 'Glitch glass'),
    gEcho: program(S.G_VS, S.G_FS_ECHO, 'Glitch echo'), gOut: program(S.G_VS, S.G_FS_OUT, 'Glitch out'),
  };
}

// cuadrado de pantalla completa: posición (location 0) y uv (location 1)
let vao = null;
function buildQuad() {
  vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 0, 1, -1, 1, 0, -1, 1, 0, 1, 1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
}

function makeTex(w, h, float) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}
function target(w, h, float) {
  const tex = makeTex(w, h, float), fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  return { tex, fb, w, h };
}
function drawTo(t, prog) {
  gl.useProgram(prog.p);
  if (t) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, t.w, t.h); }
  else { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); }
}
function draw() { gl.bindVertexArray(vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
function freeTargets(obj) { for (const k in obj) { const t = obj[k]; if (t && t.fb) { gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); } } }

// ------------------------------------------------------------------ fuente (cámara, video o foto)
const video = document.createElement('video');
video.playsInline = true; video.muted = true; video.loop = true; video.setAttribute('playsinline', '');
let image = null, stream = null, facing = 'user', srcKind = null;
let srcTex = null, newFrame = true;

function srcSize() {
  if (srcKind === 'image') return [image.naturalWidth, image.naturalHeight];
  return [video.videoWidth, video.videoHeight];
}
function watchFrames() {
  if (!('requestVideoFrameCallback' in video)) return;
  const cb = () => { newFrame = true; video.requestVideoFrameCallback(cb); };
  video.requestVideoFrameCallback(cb);
}
async function openCamera(face) {
  stopSource();
  facing = face || facing;
  stream = await navigator.mediaDevices.getUserMedia({ audio: false,
    video: { facingMode: facing, width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } });
  video.srcObject = stream; video.loop = false;
  await video.play(); srcKind = 'camera'; watchFrames();
}
async function openVideoURL(url) {
  stopSource();
  video.srcObject = null; video.src = url; video.loop = true;
  await video.play(); srcKind = 'video'; watchFrames();
}
function openImage(url) {
  stopSource();
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => { image = im; srcKind = 'image'; newFrame = true; res(); };
    im.onerror = rej; im.src = url; });
}
function stopSource() {
  if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
  video.pause(); image = null; srcKind = null;
}

// ------------------------------------------------------------------ motor
let W = 0, H = 0, bufs = {}, bufKey = '';
let clock = 0, lastT = performance.now(), lastProc = performance.now();
let ping = 0, haveState = false;

function ensureBuffers() {
  const [sw, sh] = srcSize(); if (!sw || !sh) return false;
  const k = Math.min(1, state.quality / Math.max(sw, sh));
  const w = Math.max(2, Math.round(sw * k / 2) * 2), h = Math.max(2, Math.round(sh * k / 2) * 2);
  const key = state.fx + w + 'x' + h;
  if (key === bufKey) return true;
  freeTargets(bufs); bufs = {}; W = w; H = h; canvas.width = w; canvas.height = h;
  bufs.In = target(w, h, false);
  if (state.fx === 'liquid') {
    for (const n of ['M', 'B1', 'B2', 'B3', 'B4']) bufs[n] = target(w, h, true);
    const qw = Math.max(16, Math.floor(w / 4)), qh = Math.max(9, Math.floor(h / 4));
    Object.assign(bufs, { qw, qh, Q0: target(qw, qh, true), Q1: target(qw, qh, true), V0: target(qw, qh, true), V1: target(qw, qh, true) });
    furState = false;
  } else if (state.fx === 'glitch') {
    for (const n of ['A', 'B', 'E0', 'E1']) bufs[n] = target(w, h, true);
    clearGlitch();
  } else if (state.fx === 'lrel') {
    // como en el plugin: estados de feedback de 8 bits (igual que Jitter) y la mezcla de Error en 16 bits
    bufs.Y = target(w, h, true);
    for (const n of ['S0', 'S1', 'E0', 'E1', 'G0', 'G1']) bufs[n] = target(w, h, false);
    clearLrel();
  } else {
    const lw = Math.max(32, Math.floor(w / 6)), lh = Math.max(18, Math.floor(h / 6));
    Object.assign(bufs, { lw, lh, L0: target(lw, lh, true), L1: target(lw, lh, true), F0: target(lw, lh, true), F1: target(lw, lh, true),
      V: target(lw, lh, true), O0: target(w, h, true), O1: target(w, h, true), T0: target(w, h, true), T1: target(w, h, true),
      X: target(w, h, true) });
    bufs.mrt = gl.createFramebuffer();
    haveState = false;
  }
  bufKey = key; fitCanvas();
  return true;
}

function upload() {
  if (!srcTex) { srcTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
  gl.bindTexture(gl.TEXTURE_2D, srcTex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcKind === 'image' ? image : video);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  // entrada a la resolución de trabajo (espejo con la cámara frontal, como un espejo)
  drawTo(bufs.In, P.copy); P.copy.u('MaxUV', 1, 1); P.copy.u('Mirror', srcKind === 'camera' && facing === 'user' ? 1 : 0);
  P.copy.t('Src', 0, srcTex); draw();
}

let furClock = 0, furState = false, furPing = 0;
function renderLiquid(dt) {
  clock += dt * V('Waves') * 3.0;
  furClock = (furClock + dt) % 2000;   // el pelo de Plush fluye siempre
  const m = P.lMask; drawTo(bufs.M, m);
  m.t('Src', 0, bufs.In.tex); m.u('Thresh', V('Threshold')); m.u('Invert', V('Invert') ? 1 : 0);
  m.u('AlphaShape', V('Alpha Shape') ? 1 : 0); m.u('Texel', 1 / W, 1 / H); m.u('MaxUV', 1, 1); draw();
  const radius = (4 + V('Soft') * 44) * H / 1080, b = P.lBlur;
  const blur = (src, dst, dir, r) => { drawTo(dst, b); b.u('Texel', 1 / W, 1 / H); b.u('Radius', r); b.u('MaxUV', 1, 1);
    b.u('Dir', dir[0], dir[1]); b.t('Src', 0, src.tex); draw(); };
  blur(bufs.M, bufs.B1, [1, 0], radius); blur(bufs.B1, bufs.B2, [0, 1], radius);
  const r2 = radius * 3.2 + 12 * H / 1080;
  blur(bufs.B2, bufs.B3, [1, 0], r2); blur(bufs.B3, bufs.B4, [0, 1], r2);
  // pelo con inercia (mismo cálculo que el plugin): forma ancha a 1/4 → velocidad + resorte
  if (V('Plush') > 0.001) {
    const a = furPing, b = 1 - furPing, Q = [bufs.Q0, bufs.Q1], Vb = [bufs.V0, bufs.V1];
    let p = P.lQuart; drawTo(Q[b], p); p.t('Src', 0, bufs.B4.tex); p.u('SrcTexel', 1 / W, 1 / H); p.u('MaxUV', 1, 1); draw();
    if (!furState) for (const t of Vb) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    p = P.lVel; drawTo(Vb[b], p); p.t('Cur', 0, Q[b].tex); p.t('Prev', 1, Q[a].tex); p.t('State', 2, Vb[a].tex);
    p.u('Texel', 1 / bufs.qw, 1 / bufs.qh); p.u('Res', W, H); p.u('PxK', H / 1080); p.u('Dt', Math.max(1 / 240, dt));
    p.u('Valid', furState ? 1 : 0); p.u('MaxUV', 1, 1); draw();
    furPing = b; furState = true;
  } else furState = false;
  const s = P.lShade; drawTo(null, s);
  s.t('Src', 0, bufs.In.tex); s.t('H', 1, bufs.B2.tex); s.t('H2', 2, bufs.B4.tex); s.t('Vel', 3, (furPing ? bufs.V1 : bufs.V0).tex);
  s.u('Texel', 1 / W, 1 / H); s.u('Relief', V('Relief')); s.u('Holo', V('Holo')); s.u('Tint', V('Tint'));
  s.u('Satin', V('Satin')); s.u('Plush', V('Plush')); s.u('PlushCol', ...hex2rgb(V('Plush Color')));
  s.u('PxScale', H / 1080); s.u('Time', clock); s.u('FurTime', furClock); s.u('Mix', V('Mix')); s.u('Aspect', W / H);
  s.u('Bg', ...hex2rgb(V('Background'))); s.u('MaxUV', 1, 1); draw();
}

function renderMotion(dtFrame) {
  const dt = Math.min(0.25, Math.max(1 / 240, dtFrame)), norm = (1 / 30) / dt;
  const a = ping, b = 1 - ping, B = bufs;
  const L = [B.L0, B.L1], F = [B.F0, B.F1], O = [B.O0, B.O1], T = [B.T0, B.T1];
  const lum = (dst) => { const p = P.mLum; drawTo(dst, p); p.t('Src', 0, B.In.tex); p.u('SrcTexel', 1 / W, 1 / H);
    p.u('Step', W / B.lw / 3); p.u('MaxUV', 1, 1); draw(); };
  lum(L[b]); if (!haveState) lum(L[a]);
  let p = P.mLK; drawTo(B.V, p); p.t('Cur', 0, L[b].tex); p.t('Prev', 1, L[a].tex); p.u('Texel', 1 / B.lw, 1 / B.lh);
  p.u('Thresh', 0.045 * Math.pow(0.06, V('Sensitivity'))); p.u('MaxUV', 1, 1); draw();
  p = P.mSmooth; drawTo(F[b], p); p.t('Raw', 0, B.V.tex); p.t('Prev', 1, F[a].tex); p.u('Texel', 1 / B.lw, 1 / B.lh);
  p.u('Keep', Math.pow(0.45, 1 / norm)); p.u('MaxUV', 1, 1); draw();
  if (!haveState) for (const t of [O[a], T[a]]) { drawTo(t, P.copy); P.copy.u('MaxUV', 1, 1); P.copy.u('Mirror', 0); P.copy.t('Src', 0, B.In.tex); draw(); }
  // efectos: tres salidas a la vez (melt, trails, resultado)
  gl.bindFramebuffer(gl.FRAMEBUFFER, B.mrt);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, O[b].tex, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, T[b].tex, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, B.X.tex, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
  gl.viewport(0, 0, W, H);
  p = P.mFx; gl.useProgram(p.p);
  p.t('Src', 0, B.In.tex); p.t('Flow', 1, F[b].tex); p.t('PrevO', 2, O[a].tex); p.t('PrevT', 3, T[a].tex);
  p.u('LowSize', B.lw, B.lh); p.u('SrcTexel', 1 / W, 1 / H); p.u('Melt', V('Melt')); p.u('Trails', V('Trails'));
  p.u('Warp', V('Warp')); p.u('FlowColor', V('Flow Color')); p.u('Norm', norm); p.u('MaxUV', 1, 1); draw();
  // separar las texturas del framebuffer de 3 salidas antes de leerlas
  for (let i = 0; i < 3; i++) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, null, 0);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  ping = b; haveState = true;
  p = P.mOut; drawTo(null, p); p.t('Src', 0, B.In.tex); p.t('Fx', 1, B.X.tex); p.t('Flow', 2, F[ping].tex);
  p.u('Wet', V('Wet')); p.u('View', V('Motion View') ? 1 : 0); p.u('LowSize', B.lw, B.lh); p.u('MaxUV', 1, 1); draw();
}

// Lrel.plug Glitch (mismo pipeline que el plugin de Resolume): PRISM → GLASS (+grano, tono, saturación) → ECHO → WET
let gClock = 0, ribPhase = 0, gPing = 0;
function clearGlitch() { for (const n of ['E0', 'E1']) { gl.bindFramebuffer(gl.FRAMEBUFFER, bufs[n].fb); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); } }
function renderGlitch(dtRaw) {
  const dt = Math.min(0.25, Math.max(1 / 240, dtRaw)), f30 = dt * 30, B = bufs;
  gClock = (gClock + dt) % 1000;
  ribPhase = (ribPhase + dt * 1.25 * V('Glass Speed')) % 1;
  const pxK = H / 1080, echo = V('Echo');
  let p = P.gColor; drawTo(B.A, p); p.t('Src', 0, B.In.tex); p.u('Res', W, H); p.u('PxK', pxK); p.u('Prism', V('Prism'));
  p.u('Palette', V('Palette')); p.u('Time', gClock); p.u('MaxUV', 1, 1); draw();
  p = P.gGlass; drawTo(B.B, p); p.t('Src', 0, B.A.tex); p.u('Res', W, H); p.u('PxK', pxK); p.u('Glass', V('Glass'));
  p.u('Ribs', V('Ribs')); p.u('Phase', ribPhase); p.u('Grain', V('Grain')); p.u('Hue', V('Hue')); p.u('Sat', V('Saturation'));
  p.u('Time', gClock); p.u('MaxUV', 1, 1); draw();
  const a = gPing, b = 1 - gPing, E = [B.E0, B.E1];
  const decay30 = echo > 0 ? 1 - 1 / (1 + 29 * echo) : 0;
  p = P.gEcho; drawTo(E[b], p); p.t('Cur', 0, B.B.tex); p.t('Prev', 1, E[a].tex); p.u('Echo', echo);
  p.u('Decay', decay30 > 0 ? Math.pow(decay30, f30) : 0); p.u('Zoom', Math.pow(1 + 0.016 * echo, f30));
  p.u('Rot', 0.0045 * echo * f30); p.u('Hue', 0.035 * echo * f30); p.u('Aspect', W / H); p.u('MaxUV', 1, 1); draw();
  gPing = b;
  p = P.gOut; drawTo(null, p); p.t('Src', 0, B.In.tex); p.t('Fx', 1, E[b].tex); p.u('Wet', V('Wet')); p.u('Dither', 1);
  p.u('Time', gClock); p.u('MaxUV', 1, 1); draw();
}

let lastStep = 0;
function clearLrel() {
  for (const n of ['S0', 'S1', 'E0', 'E1', 'G0', 'G1']) { gl.bindFramebuffer(gl.FRAMEBUFFER, bufs[n].fb); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
  haveState = false;
}
function renderLrel(now) {
  const B = bufs;
  if (!haveState && !B.cleared) { clearLrel(); B.cleared = true; }
  // RokVid corría a 30 fps: con "Feedback 30 fps" el feedback avanza a ese ritmo aunque la pantalla vaya a 60
  const step = !haveState || !V('Feedback 30 fps') || (now - lastStep) / 1000 >= 1 / 30 - 0.002;
  if (step) {
    const a = ping, b = 1 - ping, S = [B.S0, B.S1], E = [B.E0, B.E1], G = [B.G0, B.G1];
    let p = P.pStark; drawTo(S[b], p); p.t('Src', 0, B.In.tex); p.t('Prev', 1, S[a].tex); p.u('Amt', V('Stark')); p.u('MaxUV', 1, 1); draw();
    p = P.pErrFb; drawTo(E[b], p); p.t('Src', 0, S[b].tex); p.t('Prev', 1, E[a].tex); p.u('MaxUV', 1, 1); draw();
    p = P.pErrMix; drawTo(B.Y, p); p.t('Src', 0, S[b].tex); p.t('Err', 1, E[b].tex); p.u('ErrAmt', V('Error')); p.u('MaxUV', 1, 1); draw();
    p = P.pTail; drawTo(G[b], p); p.t('Y', 0, B.Y.tex); p.t('Prev', 1, G[a].tex); p.u('Candy', V('Candy')); p.u('Ghost', V('Ghost'));
    p.u('Texel', 1 / W, 1 / H); p.u('MaxUV', 1, 1); draw();
    ping = b; haveState = true; lastStep = now;
  }
  const p = P.pOut; drawTo(null, p); p.t('Src', 0, B.In.tex); p.t('Fx', 1, (ping ? B.G1 : B.G0).tex);
  p.u('Wet', V('Wet')); p.u('MaxUV', 1, 1); draw();
}

let photoWanted = false;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.25, (now - lastT) / 1000); lastT = now;
  if (!P || !srcKind || !ensureBuffers()) return;
  const live = srcKind !== 'image';
  if (!('requestVideoFrameCallback' in video) && live) newFrame = true;
  try {
    if (state.fx === 'motion') {
      // el movimiento se mide entre fotogramas reales del video: sin fotograma nuevo no se procesa
      if (!newFrame && live) return;
      newFrame = false; upload();
      const dtF = (now - lastProc) / 1000; lastProc = now;
      renderMotion(live ? dtF : 1 / 30);
    } else if (state.fx === 'lrel') {
      if (newFrame || live) { upload(); newFrame = false; }
      renderLrel(now);
    } else if (state.fx === 'glitch') {
      if (newFrame || live) { upload(); newFrame = false; }
      renderGlitch(dt);
    } else {
      if (newFrame || live) { upload(); newFrame = false; }
      renderLiquid(dt);
    }
  } catch (e) { fail(String(e && e.stack || e)); }
  if (photoWanted) { photoWanted = false; canvas.toBlob((b) => b && showSave(b, 'foto'), 'image/jpeg', 0.95); }
}

// ------------------------------------------------------------------ interfaz
function fitCanvas() {
  // con la cámara llena toda la pantalla (como la app de cámara); videos y fotos se ven completos
  const vw = innerWidth, vh = innerHeight, k = srcKind === 'camera' ? Math.max(vw / W, vh / H) : Math.min(vw / W, vh / H);
  canvas.style.width = Math.floor(W * k) + 'px'; canvas.style.height = Math.floor(H * k) + 'px';
}
addEventListener('resize', () => W && fitCanvas());

function buildTabs() {
  const tabs = $('tabs'); tabs.innerHTML = '';
  for (const k in FX) {
    const b = document.createElement('button'); b.textContent = FX[k].name; b.className = k === state.fx ? 'on' : '';
    b.onclick = () => { state.fx = k; save(); buildTabs(); buildControls(); };
    tabs.appendChild(b);
  }
}
function buildControls() {
  const box = $('controls'); box.innerHTML = '';
  for (const p of FX[state.fx].params) {
    const row = document.createElement('div'); row.className = 'row';
    const lab = document.createElement('label'); lab.textContent = p.id; row.appendChild(lab);
    const vals = state.values[state.fx];
    if (p.type === 'option') {
      const seg = document.createElement('div'); seg.className = 'seg';
      p.options.forEach((name, i) => {
        const b = document.createElement('button'); b.textContent = name; b.className = vals[p.id] === i ? 'on' : '';
        b.onclick = () => { vals[p.id] = i; [...seg.children].forEach((c, j) => c.className = j === i ? 'on' : ''); save(); };
        seg.appendChild(b); });
      row.appendChild(seg); row.appendChild(document.createElement('span'));
    } else if (p.type === 'bool') {
      const sw = document.createElement('button'); sw.className = 'switch' + (vals[p.id] ? ' on' : '');
      sw.setAttribute('aria-label', p.id);
      sw.onclick = () => { vals[p.id] = !vals[p.id]; sw.classList.toggle('on', vals[p.id]); save(); };
      row.appendChild(sw); row.appendChild(document.createElement('span'));
    } else if (p.type === 'color') {
      const c = document.createElement('input'); c.type = 'color'; c.value = vals[p.id];
      c.oninput = () => { vals[p.id] = c.value; save(); };
      row.appendChild(c); row.appendChild(document.createElement('span'));
    } else if (p.type === 'event') {
      const btn = document.createElement('button'); btn.className = 'chip'; btn.textContent = 'Limpiar';
      btn.onclick = () => { haveState = false; if (bufs.cleared) bufs.cleared = false; if (state.fx === 'glitch' && bufs.E0) clearGlitch(); };
      row.appendChild(btn); row.appendChild(document.createElement('span'));
    } else {
      const r = document.createElement('input'); r.type = 'range'; r.min = 0; r.max = 1; r.step = 0.001; r.value = vals[p.id];
      const out = document.createElement('output');
      const upd = () => { out.textContent = Math.round(vals[p.id] * 100); r.style.setProperty('--p', (vals[p.id] * 100) + '%'); };
      r.oninput = () => { vals[p.id] = +r.value; upd(); save(); };
      r.ondblclick = () => { vals[p.id] = p.def; r.value = p.def; upd(); save(); };
      upd(); row.appendChild(r); row.appendChild(out);
    }
    box.appendChild(row);
  }
  bufKey = '';
}

function showApp() {
  $('start').classList.add('hidden'); $('top').classList.remove('hidden'); $('panel').classList.remove('hidden');
  $('btnFlip').classList.toggle('hidden', srcKind !== 'camera');
  bufKey = ''; haveState = false;
}
async function start(kind, arg) {
  $('msg').textContent = '';
  try {
    if (!gl) throw new Error('Este navegador no tiene WebGL2.');
    if (!hasFloat) throw new Error('Este navegador no puede usar texturas de 16 bits (WebGL2 EXT_color_buffer_float).');
    if (!P) { buildPrograms(); buildQuad(); buildPrivatePrograms(); }
    if (kind === 'camera') {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('La cámara solo funciona si la página se abre con https://');
      await openCamera(arg);
    } else if (kind === 'video') await openVideoURL(arg);
    else await openImage(arg);
    showApp();
  } catch (e) {
    const m = e && e.name === 'NotAllowedError' ? 'Permiso de cámara denegado. Actívalo en Ajustes → Safari → Cámara.' : String(e.message || e);
    if ($('start').classList.contains('hidden')) fail(m); else $('msg').textContent = m;
  }
}

$('btnCam').onclick = () => start('camera', 'user');
$('btnDemo').onclick = () => start('video', 'demo.mp4');
$('btnFile').onclick = $('btnSource').onclick = () => $('file').click();
$('file').onchange = () => {
  const f = $('file').files[0]; if (!f) return;
  const url = URL.createObjectURL(f);
  start(f.type.startsWith('image/') ? 'image' : 'video', url);
  $('file').value = '';
};
$('btnFlip').onclick = () => start('camera', facing === 'user' ? 'environment' : 'user');
$('handle').onclick = () => $('sheet').classList.toggle('closed');
$('btnClean').onclick = () => document.body.classList.add('clean');
canvas.onclick = () => document.body.classList.remove('clean');
$('btnPhoto').onclick = () => { photoWanted = true; };

// ------------------------------------------------------------------ grabar video
let rec = null, chunks = [], recStart = 0, recTimer = 0;
function pickMime() {
  const opts = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
  return opts.find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || '';
}
$('rec').onclick = () => {
  if (rec) { rec.stop(); return; }
  if (!canvas.captureStream || !window.MediaRecorder) { fail('Este navegador no puede grabar video.'); return; }
  const mime = pickMime();
  rec = new MediaRecorder(canvas.captureStream(30), { mimeType: mime || undefined, videoBitsPerSecond: 16e6 });
  chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  rec.onstop = () => {
    clearInterval(recTimer); $('timer').classList.add('hidden'); $('rec').classList.remove('on');
    const type = rec.mimeType || mime || 'video/mp4'; rec = null;
    showSave(new Blob(chunks, { type }), 'video');
  };
  rec.start(500); recStart = performance.now(); $('rec').classList.add('on'); $('timer').classList.remove('hidden');
  const tick = () => { const s = Math.floor((performance.now() - recStart) / 1000); $('timer').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  tick(); recTimer = setInterval(tick, 500);
};

let saveUrl = null, saveFile = null;
function showSave(blob, kind) {
  const ext = kind === 'foto' ? 'jpg' : (blob.type.includes('webm') ? 'webm' : 'mp4');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  saveFile = new File([blob], `lrelplug-${stamp}.${ext}`, { type: blob.type });
  if (saveUrl) URL.revokeObjectURL(saveUrl);
  saveUrl = URL.createObjectURL(blob);
  const pv = $('preview'); pv.innerHTML = '';
  const el = document.createElement(kind === 'foto' ? 'img' : 'video'); el.src = saveUrl;
  if (kind !== 'foto') { el.controls = true; el.playsInline = true; el.loop = true; el.muted = true; el.autoplay = true; }
  pv.appendChild(el);
  $('lnkDownload').href = saveUrl; $('lnkDownload').download = saveFile.name;
  $('btnShare').classList.toggle('hidden', !(navigator.canShare && navigator.canShare({ files: [saveFile] })));
  $('save').classList.remove('hidden');
}
$('btnShare').onclick = async () => { try { await navigator.share({ files: [saveFile] }); } catch (e) {} };
$('btnClose').onclick = () => { $('save').classList.add('hidden'); $('preview').innerHTML = ''; };

buildTabs(); buildControls();
requestAnimationFrame(frame);
unlock();
// atajo para pruebas: ?demo abre el video de demo directo
if (/[?&]demo\b/.test(location.search)) start('video', 'demo.mp4');
