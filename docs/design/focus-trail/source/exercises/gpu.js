/* The same picture, painted by the graphics chip: every edge is smooth, and it keeps the full sharpness of the screen while it moves.
   The painter hands over surfaces already turned to the camera; this file draws them, then the hair of space around each limb.
   That hair is drawn from the outline itself, segment by segment, each at its own depth: what is far enough behind it steps back.
   Without a graphics chip the painter draws everything by itself, as before. */
const Placa = (() => {
  const VS = `#version 300 es
precision highp float; layout(location=0) in vec3 p; layout(location=1) in vec2 n; layout(location=2) in vec2 t; layout(location=3) in float m; uniform vec2 tela; out vec2 vn; out vec2 vt; flat out vec2 casa; flat out int vm; flat out float esq;
void main(){ gl_Position = vec4(p.x / tela.x * 2. - 1., 1. - p.y / tela.y * 2., -p.z / 8000., 1.); vn = n; vt = t; casa = floor((t + .02) / 8.) * 8.; vm = int(m + .5); }`;
  const FS = `#version 300 es
precision highp float; precision highp sampler2DArray; in vec2 vn; in vec2 vt; flat in vec2 casa; flat in int vm; out vec4 cor;
uniform sampler2DArray mats; uniform sampler2D alto, musc, veste, raios; uniform int camada[16]; uniform int fogo; uniform vec2 tam; uniform vec2 tela; uniform float nit, forca, raio; uniform ivec3 tem;
float le(sampler2D s, vec2 t){ return texture(s, (clamp(t, casa, casa + 7.) + .5) / tam).r * 255.; }
vec3 mat(int c, vec2 q){ return texture(mats, vec3(q * .49609375 + .5, float(c))).rgb; }
void main(){
  vec2 q = vn; float l = length(q); if (l > .995) q *= .995 / l; bool pele = vm == 1 || vm == 3; float pano = 0., barra = 0.;
  if (pele && tem.z > 0) { float e = le(veste, vt) - 128., k = e * nit + .5; pano = clamp(k, 0., 1.); barra = clamp((26. - e) / 12., 0., 1.); }
  if (pele && forca > 0. && pano < 1.) {
    vec2 a = clamp(vt - 1., casa, casa + 7.), b = clamp(vt + 1., casa, casa + 7.); float hx = (le(alto, vec2(b.x, vt.y)) - le(alto, vec2(a.x, vt.y))) / max(b.x - a.x, .5), hy = (le(alto, vec2(vt.x, b.y)) - le(alto, vec2(vt.x, a.y))) / max(b.y - a.y, .5);
    vec2 dx = dFdx(vt), dy = dFdy(vt), d = vec2(hx * dx.x + hy * dx.y, hx * dy.x + hy * dy.y) * 2. * forca; float s = length(d); if (s > .315) d *= .315 / s; q -= d; l = length(q); if (l > .992) q *= .992 / l; }
  vec3 c = mat(camada[vm], q); float f = 0.;
  if (pele && tem.y > 0) f = smoothstep(.34, .62, texture(raios, gl_FragCoord.xy / tela).r) * raio;
  if (vm == 1 && tem.x > 0) f = max(f, clamp((le(musc, vt) - 128.) * nit + .5, 0., 1.));
  if (f > 0.) c = mix(c, mat(fogo, q), f);
  if (pano > 0.) c = mix(c, min(vec3(1.), mat(camada[15], q) * (1. + barra * .75)), pano);
  cor = vec4(c, 1.);
}`;
  /* one piece of outline: a strip around the segment, erasing what lies deeper than it by more than `folga` asks for at that distance.
     Where what lies behind is hardly wider than the strip, the strip thins out to nothing: no loose scraps beside a limb */
  const VL = `#version 300 es
precision highp float; layout(location=0) in vec3 a; layout(location=1) in vec3 b; uniform vec2 tela; uniform float R; uniform sampler2D cheio; uniform vec3 folha; out vec2 p; out float some; flat out vec3 fa, fb;
float ve(vec2 q){ return texture(cheio, vec2(q.x, folha.z - q.y) / folha.xy).a; }
void main(){ vec2 d = b.xy - a.xy; float l = length(d); d = l > 1e-4 ? d / l : vec2(1., 0.); vec2 o = vec2(-d.y, d.x), n = o * (R + 1.), e = d * (R + 1.); bool de = (gl_VertexID & 1) == 0; vec2 c = de ? a.xy : b.xy, q = (de ? a.xy - e : b.xy + e) + ((gl_VertexID & 2) == 0 ? n : -n);
  float um = 0., dois = 0.; for (int k = -1; k < 2; k++) { vec2 v = (o - d * .45 * float(k)) * R; float ha = 1., hb = 1.; for (int i = 0; i < 5; i++) { vec2 w = v * (.55 + .5 * float(i)); ha = min(ha, ve(c + w)); hb = min(hb, ve(c - w)); um += ha; dois += hb; } } some = smoothstep(4., 14., min(um, dois));
  p = q; fa = a; fb = b; gl_Position = vec4(q.x / tela.x * 2. - 1., 1. - q.y / tela.y * 2., 0., 1.); }`;
  const FL = `#version 300 es
precision highp float; in vec2 p; in float some; flat in vec3 fa, fb; uniform float R, base; uniform vec3 punho[2]; uniform float pulso; out vec4 cor;
void main(){ vec2 d = fb.xy - fa.xy; float t = clamp(dot(p - fa.xy, d) / max(dot(d, d), 1e-6), 0., 1.), s = length(p - fa.xy - d * t), a = clamp(R * some + .5 - s, 0., 1.) * min(1., some * 5.); if (a <= 0.) discard;
  float quer = base + s / R * 54.; if (pulso > 0.) for (int i = 0; i < 2; i++) if (punho[i].z > 0. && all(lessThan(abs(punho[i].xy - p), vec2(pulso)))) quer = max(quer, 150.);
  gl_FragDepth = .5 - (mix(fa.z, fb.z, t) - quer) / 16000.; cor = vec4(0., 0., 0., a); }`;
  /* a photograph of a plate, standing where the plate stands */
  const VF = `#version 300 es
precision highp float; layout(location=0) in vec3 p; layout(location=1) in vec2 t; layout(location=2) in vec2 o; uniform vec2 tela; out vec2 vt, vo; void main(){ gl_Position = vec4(p.x / tela.x * 2. - 1., 1. - p.y / tela.y * 2., -p.z / 8000., 1.); vt = t; vo = o; }`;
  const FF = `#version 300 es
precision highp float; in vec2 vt, vo; uniform sampler2D foto; out vec4 cor; void main(){ float r = length(vo), w = fwidth(r), k = vo.x > 9. ? 1. : clamp((1. - r) / max(w, 1e-5) + .5, 0., 1.); vec4 c = texture(foto, vt) * k; if (c.a < .02) discard; cor = c; }`;
  /* where a muscle on the far side shows through: first the depths, then its own patches, a few layers deep */
  const VR = `#version 300 es
precision highp float; layout(location=0) in vec3 p; layout(location=1) in vec2 n; layout(location=2) in vec2 t; layout(location=3) in float nz; uniform vec2 tela; uniform float passo, K; flat out vec2 casa; flat out float fundura; out vec2 vt; out float z; void main(){ float d = passo * float(gl_InstanceID); fundura = d; vec3 q = p - vec3(n.x * K, -n.y * K, nz) * d; gl_Position = vec4(q.x / tela.x * 2. - 1., 1. - q.y / tela.y * 2., -q.z / 8000., 1.); vt = t; casa = floor((t + .02) / 8.) * 8.; z = q.z; }`;
  const FP = `#version 300 es
precision highp float; flat in vec2 casa; in vec2 vt; in float z; uniform sampler2D parte; uniform vec2 tam; uniform int pele; out vec4 cor; void main(){ cor = pele == 1 ? vec4(texelFetch(parte, ivec2(casa / 8. + .5), 0).r + 1. / 255., 0., 0., 1.) : vec4(0., 0., 0., 1.); }`;
  const FT = `#version 300 es
precision highp float; flat in vec2 casa; in vec2 vt; in float z; uniform highp sampler2D perto; uniform vec2 meia; out vec4 cor; void main(){ float f = (.5 - texture(perto, gl_FragCoord.xy / meia).r) * 16000.; if (z > f - 1.) discard; cor = vec4(0.); }`;
  /* a muscle is thick in its middle and thin at its border: the deeper the layer, the further in it starts */
  const FR = `#version 300 es
precision highp float; flat in vec2 casa; flat in float fundura; in vec2 vt; in float z; uniform highp sampler2D perto, longe; uniform sampler2D quem, musc; uniform vec2 meia, tam; uniform vec3 vale; out vec4 cor; void main(){ vec2 s = gl_FragCoord.xy / meia; float f = (.5 - texture(perto, s).r) * 16000., b = (.5 - texture(longe, s).r) * 16000.; if (z > f + 4. || b > -7900. && z < b - 3.) discard; int q = int(texture(quem, s).r * 255. + .5); if (q < 1 || q > 3 || vale[q - 1] < .5) discard; float v = (texture(musc, (clamp(vt, casa, casa + 7.) + .5) / tam).r * 255. - 128. - fundura * 1.9) * 3. / 255.; if (v <= 0.) discard; cor = vec4(min(v, 1.), 0., 0., 1.); }`;

  /* then its border is made round: a blur that never crosses from one limb to another, and a clean edge cut out of it */
  const VT = `#version 300 es
void main(){ vec2 q = vec2((gl_VertexID & 1) * 4 - 1, (gl_VertexID & 2) * 2 - 1); gl_Position = vec4(q, 0., 1.); }`;
  const FB = `#version 300 es
precision highp float; uniform highp sampler2D perto; uniform sampler2D de; uniform vec2 passa; uniform vec2 meia; out vec4 cor; void main(){ vec2 s = gl_FragCoord.xy / meia; float f = texture(perto, s).r, a = 0., b = 0.; for (int i = -7; i <= 7; i++) { vec2 q = s + passa * float(i) / meia; float w = exp(-float(i * i) / 24.), z = texture(perto, q).r; if (abs(z - f) * 16000. > 9. + 7. * abs(float(i)) * length(passa)) continue; a += w * texture(de, q).r; b += w; } cor = vec4(b > 0. ? a / b : 0., 0., 0., 1.); }`;
  let g = null, cv = null, X = null, quedas = 0, falhou = false;
  const faz = () => {
    const sh = (t, s) => { const q = g.createShader(t); g.shaderSource(q, s); g.compileShader(q); return q; }, prog = (v, f) => { const p = g.createProgram(), a = sh(g.VERTEX_SHADER, v), b = sh(g.FRAGMENT_SHADER, f); g.attachShader(p, a); g.attachShader(p, b); g.linkProgram(p); if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getShaderInfoLog(a) || g.getShaderInfoLog(b) || g.getProgramInfoLog(p)); const U = {}; for (let i = 0, n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i < n; i++) { const k = g.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); U[k] = g.getUniformLocation(p, k); } return { p, U }; };
    const lisa = (f = g.LINEAR) => { const t = g.createTexture(); g.bindTexture(g.TEXTURE_2D, t); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, f); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, f); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE); return t; };
    X = { corpo: prog(VS, FS), linha: prog(VL, FL), foto: prog(VF, FF), pre: prog(VR, FP), tras: prog(VR, FT), raio: prog(VR, FR), suave: prog(VT, FB), lisa, W: 0, H: 0, w2: 0, h2: 0, CAM: 24, slot: new Map(), vez: 0, tex: new WeakMap(), fotos: new Map(), am: Math.min(4, g.getParameter(g.MAX_SAMPLES)), uv: new WeakMap() };
    X.mats = g.createTexture(); g.bindTexture(g.TEXTURE_2D_ARRAY, X.mats); g.texStorage3D(g.TEXTURE_2D_ARRAY, 1, g.RGB8, 256, 256, X.CAM); [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T].forEach((q) => g.texParameteri(g.TEXTURE_2D_ARRAY, q, g.CLAMP_TO_EDGE)); g.texParameteri(g.TEXTURE_2D_ARRAY, g.TEXTURE_MIN_FILTER, g.LINEAR); g.texParameteri(g.TEXTURE_2D_ARRAY, g.TEXTURE_MAG_FILTER, g.LINEAR);
    X.nada = lisa(); g.texImage2D(g.TEXTURE_2D, 0, g.R8, 1, 1, 0, g.RED, g.UNSIGNED_BYTE, new Uint8Array(1)); ['bp', 'bu', 'bi', 'bl', 'bf', 'br'].forEach((k) => { X[k] = g.createBuffer(); }); g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
  };
  const abre = () => {
    if (g) return g; if (falhou || typeof document === 'undefined' || globalThis.SEM_PLACA) return null;
    try { cv = document.createElement('canvas'); cv.width = cv.height = 16; g = cv.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, premultipliedAlpha: true }); if (!g) { falhou = true; return null; } cv.addEventListener('webglcontextlost', (e) => { e.preventDefault?.(); g = X = null; if (++quedas > 4) falhou = true; }); faz(); } catch (e) { g = X = null; falhou = true; }
    return g;
  };
  /* room for the picture: it only grows */
  const espaco = (w, h) => {
    if (w > X.W || h > X.H) { X.W = Math.max(X.W, w); X.H = Math.max(X.H, h); cv.width = X.W; cv.height = X.H; if (X.fb) { g.deleteFramebuffer(X.fb); g.deleteRenderbuffer(X.rc); g.deleteRenderbuffer(X.rd); } X.fb = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, X.fb); X.rc = g.createRenderbuffer(); g.bindRenderbuffer(g.RENDERBUFFER, X.rc); g.renderbufferStorageMultisample(g.RENDERBUFFER, X.am, g.RGBA8, X.W, X.H); g.framebufferRenderbuffer(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.RENDERBUFFER, X.rc); X.rd = g.createRenderbuffer(); g.bindRenderbuffer(g.RENDERBUFFER, X.rd); g.renderbufferStorageMultisample(g.RENDERBUFFER, X.am, g.DEPTH24_STENCIL8, X.W, X.H); g.framebufferRenderbuffer(g.FRAMEBUFFER, g.DEPTH_STENCIL_ATTACHMENT, g.RENDERBUFFER, X.rd);
      if (X.fc) { g.deleteFramebuffer(X.fc); g.deleteTexture(X.cheio); } g.activeTexture(g.TEXTURE0); X.cheio = X.lisa(); g.texStorage2D(g.TEXTURE_2D, 1, g.RGBA8, X.W, X.H); X.fc = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, X.fc); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, X.cheio, 0); }
  };
  const meiaFolha = (w, h) => {
    if (w === X.w2 && h === X.h2) return; X.w2 = w; X.h2 = h; (X.velhas || []).forEach((t) => g.deleteTexture(t)); [X.f1, X.f2, X.f3, X.f4].forEach((f) => f && g.deleteFramebuffer(f));
    const prof = () => { const t = X.lisa(g.NEAREST); g.texImage2D(g.TEXTURE_2D, 0, g.DEPTH_COMPONENT24, w, h, 0, g.DEPTH_COMPONENT, g.UNSIGNED_INT, null); return t; }, cor = (f) => { const t = X.lisa(f); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null); return t; }, fb = (c, d) => { const f = g.createFramebuffer(); g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, c, 0); if (d) g.framebufferTexture2D(g.FRAMEBUFFER, g.DEPTH_ATTACHMENT, g.TEXTURE_2D, d, 0); return f; };
    X.zp = prof(); X.zl = prof(); X.quem = cor(g.NEAREST); X.lixo = cor(g.NEAREST); X.rx = cor(g.LINEAR); X.f1 = fb(X.quem, X.zp); X.f2 = fb(X.lixo, X.zl); X.ry = cor(g.LINEAR); X.f3 = fb(X.rx); X.f4 = fb(X.ry); X.velhas = [X.zp, X.zl, X.quem, X.lixo, X.rx, X.ry];
  };
  const campo = (A, w, h) => { if (!A) return X.nada; let t = X.tex.get(A); if (!t) { t = X.lisa(); g.texImage2D(g.TEXTURE_2D, 0, g.R8, w, h, 0, g.RED, g.UNSIGNED_BYTE, A); X.tex.set(A, t); } return t; };
  const esfera = (M, usados) => { let s = X.slot.get(M); if (s == null) { do { s = X.vez++ % X.CAM; } while (usados.has(s)); for (const [k, v] of X.slot) if (v === s) X.slot.delete(k); g.bindTexture(g.TEXTURE_2D_ARRAY, X.mats); g.texSubImage3D(g.TEXTURE_2D_ARRAY, 0, 0, 0, s, 256, 256, 1, g.RGB, g.UNSIGNED_BYTE, M); X.slot.set(M, s); } usados.add(s); return s; };
  const retrato = (img) => { let t = X.fotos.get(img); if (t !== undefined) return t; try { t = X.lisa(); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, img); g.generateMipmap(g.TEXTURE_2D); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR); } catch { t = null; } g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); X.fotos.set(img, t); return t; };
  const liga = (n, t) => { g.activeTexture(g.TEXTURE0 + n); g.bindTexture(g.TEXTURE_2D, t); };
  const at = (i, n, passo, de, div = 0) => { g.enableVertexAttribArray(i); g.vertexAttribPointer(i, n, g.FLOAT, false, passo * 4, de * 4); g.vertexAttribDivisor(i, div); };

  /* F: what the painter gathered. `o`: the same options its own finish takes */
  const pinta = (F, o) => {
    const { w, h, K, PV, nv, IX, grupos, linhas, LB, fotos, punhos } = F, U = X.corpo.U, usados = new Set(); g.bindVertexArray(null); g.disable(g.CULL_FACE); g.disable(g.DITHER);
    const cam = new Int32Array(16); o.mats.forEach((M, i) => { if (M && i < 16) cam[i] = esfera(M, usados); }); const fogo = o.laranja ? esfera(o.laranja, usados) : 0, TW = o.tw, TH = o.th, R = o.folga;
    g.bindBuffer(g.ARRAY_BUFFER, X.bp); g.bufferData(g.ARRAY_BUFFER, PV.subarray(0, nv * 6), g.STREAM_DRAW); const ix = (A) => { let b = X.uv.get(A); if (!b) { b = g.createBuffer(); g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, b); g.bufferData(g.ELEMENT_ARRAY_BUFFER, A, g.STATIC_DRAW); X.uv.set(A, b); } return b; }, uv = (A) => { let b = X.uv.get(A); if (!b) { b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, A, g.STATIC_DRAW); X.uv.set(A, b); } return b; };
    if (F.ni) { g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, X.bi); g.bufferData(g.ELEMENT_ARRAY_BUFFER, IX.subarray(0, F.ni), g.STREAM_DRAW); }
    /* draws one gathered group. Column 5 of a vertex is its material, or how much its normal points at the eye */
    const grupo = (q, f) => { g.bindBuffer(g.ARRAY_BUFFER, X.bp); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 3, g.FLOAT, false, 24, q.v0 * 24); g.enableVertexAttribArray(1); g.vertexAttribPointer(1, 2, g.FLOAT, false, 24, q.v0 * 24 + 12); g.vertexAttribDivisor(0, 0); g.vertexAttribDivisor(1, 0); g.vertexAttribDivisor(2, 0); g.vertexAttribDivisor(3, 0);
      if (q.uv) { g.bindBuffer(g.ARRAY_BUFFER, uv(q.uv)); g.enableVertexAttribArray(2); g.vertexAttribPointer(2, 2, g.FLOAT, false, 0, 0); } else { g.disableVertexAttribArray(2); g.vertexAttrib2f(2, 0, 0); } if (q.m && !f) { g.disableVertexAttribArray(3); g.vertexAttrib1f(3, q.m); } else { g.bindBuffer(g.ARRAY_BUFFER, X.bp); g.enableVertexAttribArray(3); g.vertexAttribPointer(3, 1, g.FLOAT, false, 24, q.v0 * 24 + 20); }
      g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, q.ix ? ix(q.ix) : X.bi); if (f) g.drawElementsInstanced(g.TRIANGLES, q.n, g.UNSIGNED_INT, (q.i0 || 0) * 4, f); else g.drawElements(g.TRIANGLES, q.n, g.UNSIGNED_INT, (q.i0 || 0) * 4); };
    let raios = X.nada; if (F.raio) {
      const w2 = Math.max(8, Math.ceil(w / 2)), h2 = Math.max(8, Math.ceil(h / 2)), q = F.raio, m = o.tex, musc = campo(m, TW, TH), parte = campo(q.parte, TW >> 3, TH >> 3); meiaFolha(w2, h2); g.viewport(0, 0, w2, h2); g.enable(g.DEPTH_TEST); g.depthMask(true); g.depthFunc(g.LESS); g.disable(g.BLEND); g.disable(g.STENCIL_TEST); g.disable(g.SCISSOR_TEST); g.clearColor(0, 0, 0, 0); g.clearDepth(1);
      const usa = (p) => { g.useProgram(p.p); g.uniform2f(p.U.tela, w, h); g.uniform1f(p.U.passo, 0); g.uniform1f(p.U.K, K); if (p.U.tam) g.uniform2f(p.U.tam, TW, TH); if (p.U.meia) g.uniform2f(p.U.meia, w2, h2); };
      g.bindFramebuffer(g.FRAMEBUFFER, X.f1); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); usa(X.pre); liga(0, parte); g.uniform1i(X.pre.U.parte, 0); g.enable(g.CULL_FACE); g.frontFace(g.CCW); g.cullFace(g.BACK); grupos.forEach((z) => { g.uniform1i(X.pre.U.pele, z.uv ? 1 : 0); grupo(z, 1); });
      g.bindFramebuffer(g.FRAMEBUFFER, X.f2); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT); usa(X.tras); liga(0, X.zp); g.uniform1i(X.tras.U.perto, 0); g.cullFace(g.FRONT); grupos.forEach((z) => { if (z.uv) grupo(z, 1); }); g.disable(g.CULL_FACE);
      g.bindFramebuffer(g.FRAMEBUFFER, X.f3); g.clear(g.COLOR_BUFFER_BIT); usa(X.raio); g.disable(g.DEPTH_TEST); g.enable(g.BLEND); g.blendEquation(g.MAX); g.blendFunc(g.ONE, g.ONE); liga(0, X.zp); liga(1, X.zl); liga(2, X.quem); liga(3, musc); const V = X.raio.U; g.uniform1i(V.perto, 0); g.uniform1i(V.longe, 1); g.uniform1i(V.quem, 2); g.uniform1i(V.musc, 3); g.uniform3f(V.vale, ...q.vale); g.uniform1f(V.passo, 4.5); grupo(q, Math.floor(q.fundo / 4.5) + 1); g.blendEquation(g.FUNC_ADD); g.disable(g.BLEND); g.useProgram(X.suave.p); [0, 1, 2, 3].forEach((i) => g.disableVertexAttribArray(i)); const Q = X.suave.U, mm = Math.max(0.5, 3 * K / 2); g.uniform2f(Q.meia, w2, h2); g.uniform1i(Q.perto, 0); g.uniform1i(Q.de, 1); liga(0, X.zp); [[X.f4, X.rx, mm, 0], [X.f3, X.ry, 0, mm]].forEach(([f, de, x, y]) => { g.bindFramebuffer(g.FRAMEBUFFER, f); liga(1, de); g.uniform2f(Q.passa, x, y); g.drawArrays(g.TRIANGLES, 0, 3); }); raios = X.rx;
    }
    /* the surfaces */
    espaco(w, h); g.bindFramebuffer(g.FRAMEBUFFER, X.fb); g.viewport(0, 0, w, h); g.enable(g.SCISSOR_TEST); g.scissor(0, 0, w, h); g.clearColor(0, 0, 0, 0); g.clearDepth(1); g.clearStencil(0); g.stencilMask(255); g.depthMask(true); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT | g.STENCIL_BUFFER_BIT); g.enable(g.DEPTH_TEST); g.depthFunc(g.LESS); g.disable(g.BLEND); g.enable(g.STENCIL_TEST); g.stencilOp(g.KEEP, g.KEEP, g.REPLACE); g.enable(g.CULL_FACE); g.frontFace(g.CCW); g.cullFace(g.BACK);
    g.useProgram(X.corpo.p); g.uniform2f(U.tela, w, h); g.uniform2f(U.tam, TW, TH); g.uniform1iv(U.camada, cam); g.uniform1i(U.fogo, fogo); g.uniform1f(U.nit, K / 8); g.uniform1f(U.forca, o.sulcos ? o.fundo * K : 0); g.uniform1f(U.raio, o.raio || 0); g.uniform3i(U.tem, o.tex ? 1 : 0, F.raio ? 1 : 0, o.veste ? 1 : 0); [campo(o.sulcos, TW, TH), campo(o.tex, TW, TH), campo(o.veste, TW, TH), raios].forEach((t, i) => liga(i + 1, t)); g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D_ARRAY, X.mats); ['mats', 'alto', 'musc', 'veste', 'raios'].forEach((n, i) => g.uniform1i(U[n], i));
    grupos.forEach((q) => { if (q.faixas) return q.faixas.forEach(([p, i0, n]) => { g.stencilFunc(g.ALWAYS, 1 << p, 255); grupo({ ...q, i0, n }); }); g.stencilFunc(g.ALWAYS, q.m === 2 ? 128 : q.m ? 1 : 0, 255); grupo(q); }); g.disable(g.CULL_FACE);
    /* the photographs, the farthest first */
    g.disableVertexAttribArray(3); if (fotos.length) { g.useProgram(X.foto.p); g.uniform2f(X.foto.U.tela, w, h); g.uniform1i(X.foto.U.foto, 0); g.enable(g.BLEND); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA); g.stencilFunc(g.ALWAYS, 0, 255); g.bindBuffer(g.ARRAY_BUFFER, X.bf); g.bufferData(g.ARRAY_BUFFER, Float32Array.from(fotos.flatMap((f) => f.v)), g.STREAM_DRAW); at(0, 3, 7, 0); at(1, 2, 7, 3); at(2, 2, 7, 5); fotos.map((f, i) => [f, i]).sort((a, b) => a[0].z - b[0].z).forEach(([f, i]) => { liga(0, f.t); g.drawArrays(g.TRIANGLE_STRIP, i * 4, 4); }); }
    /* the hair of space */
    if (R > 0) { const V = X.linha.U, P = R * 3, parte = (A, i) => Math.ceil(Math.min(40, Math.hypot(A[i + 3] - A[i], A[i + 4] - A[i + 1]) / P)) || 1, n = linhas.map((q) => { let s = 0; for (let i = 0; i < q.n; i += 6) s += parte(q.A, i); return s; }), tudo = n.reduce((a, b) => a + b, 0); if (tudo) {
      g.disable(g.SCISSOR_TEST); g.bindFramebuffer(g.DRAW_FRAMEBUFFER, X.fc); g.blitFramebuffer(0, 0, w, h, 0, 0, w, h, g.COLOR_BUFFER_BIT, g.NEAREST); g.bindFramebuffer(g.FRAMEBUFFER, X.fb); g.enable(g.SCISSOR_TEST); liga(0, X.cheio);
      const L = LB(tudo * 6); let k = 0; linhas.forEach(({ A, n }) => { for (let i = 0; i < n; i += 6) { const m = parte(A, i); for (let j = 0; j < m; j++) for (const e of [j / m, (j + 1) / m]) for (let c = 0; c < 3; c++) L[k++] = A[i + c] + (A[i + 3 + c] - A[i + c]) * e; } });   /* a long edge goes in pieces, each with its own view of what lies behind */ g.useProgram(X.linha.p); g.uniform2f(V.tela, w, h); g.uniform1f(V.R, R); g.uniform1i(V.cheio, 0); g.uniform3f(V.folha, X.W, X.H, h); const pu = new Float32Array(6); punhos.slice(0, 2).forEach((p, i) => pu.set([p[0], p[1], 1], i * 3)); g.uniform3fv(V.punho, pu); g.bindBuffer(g.ARRAY_BUFFER, X.bl); g.bufferData(g.ARRAY_BUFFER, L.subarray(0, k), g.STREAM_DRAW); g.disableVertexAttribArray(2); g.enable(g.BLEND); g.blendFunc(g.ZERO, g.ONE_MINUS_SRC_ALPHA); g.depthMask(false); g.stencilOp(g.KEEP, g.KEEP, g.KEEP);
      const risca = (de, ate, ref, masc, base, pulso = 0, f = g.EQUAL) => { const a = n.slice(0, de).reduce((x, y) => x + y, 0), q = n.slice(de, ate).reduce((x, y) => x + y, 0); if (!q) return; at(0, 3, 6, a * 6, 1); at(1, 3, 6, a * 6 + 3, 1); g.stencilFunc(f, ref, masc); g.uniform1f(V.base, base); g.uniform1f(V.pulso, pulso); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, q); };   /* groups: 0 things, 1-7 limbs, 8 hands. Within one limb only a deep fold is worth a line */
      risca(0, 1, 0, 127, 16, 0, g.NOTEQUAL); risca(0, 8, 128, 128, 40, 62 * K); risca(1, 2, 0, 129, 16); risca(1, 2, 1, 129, 120); risca(2, 8, 0, 128, 30); risca(8, 9, 0, 128, 60, 62 * K); g.vertexAttribDivisor(0, 0); g.vertexAttribDivisor(1, 0); g.depthMask(true); } }
    g.disable(g.BLEND); g.disable(g.STENCIL_TEST); g.disable(g.DEPTH_TEST); g.disable(g.SCISSOR_TEST); g.bindFramebuffer(g.READ_FRAMEBUFFER, X.fb); g.bindFramebuffer(g.DRAW_FRAMEBUFFER, null); g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT); g.blitFramebuffer(0, 0, w, h, 0, 0, w, h, g.COLOR_BUFFER_BIT, g.NEAREST); g.bindFramebuffer(g.FRAMEBUFFER, null);
    return cv;
  };
  return { abre, pinta, retrato: (i) => X && retrato(i), get tela() { return cv; }, get alto() { return X.H; }, get viva() { return !!g; } };
})();
