/* Share cards (share templates, owner decisions 2026-11-11): the image Share sends is drawn here, on a canvas, on the
   device. No server, no upload and no DOM screenshot. `create(host)` below is the Share screen: it builds a plain card
   model (shareCardModel) from the host's log and runs the sheet; the renderer only draws that model.

   Six templates, one idea each, in Story 9:16 (1080×1920) and Square 1:1 (1080×1080):
     hero     — one big number: a record, the most improved lift, or for someone starting out, the workouts done;
     progress — one lift's line over its sessions, with the gain;
     stats    — four numbers (records, time, exercises, sets, the week; never volume, never a zero);
     badge    — the lead on its own chip, a sticker that reads on any photo;
     sticker  — a transparent line and numbers row for layering in a Story;
     summary  — the day, three numbers and every lift.
   Grounds: photo | dark | orange | clear (a transparent PNG). Contrast is automatic: over a photo the renderer measures
   the photo under the type and darkens only what that needs (shade), or, with the shade off, picks dark or white ink
   from it. The photo is only a drawing source: it is painted into the card and nothing keeps it.
   The lifter's editor adjusts a card with `offset` (canvas pixels) and `scale`; the canvas reports where its content
   landed (`hit`) so the editor can follow it. Every card is signed with the mark and taurifer.com. */
(function (root) {
  "use strict";
  const SANS = '"Plex Sans", system-ui, sans-serif';
  const SIZES = Object.freeze({ story: [1080, 1920], square: [1080, 1080] });
  const TEMPLATES = Object.freeze(["hero", "progress", "stats", "badge", "sticker", "summary"]);
  const GROUNDS = Object.freeze(["photo", "dark", "orange", "clear"]);
  /** The grounds each template offers: the full-bleed cards never go clear; the stickers never go flat orange. */
  const OFFERS = Object.freeze({ hero: ["photo", "dark", "orange"], progress: ["photo", "dark", "orange"], stats: ["photo", "dark", "orange"], badge: ["photo", "dark", "clear"], sticker: ["photo", "dark", "clear"], summary: ["photo", "dark", "orange"] });
  const ORANGE = "#B8410E";

  const INK = {
    dark: { ink: "#F4F1EC", soft: "rgba(244,241,236,.74)", accent: "#F2703B", shadow: null },
    orange: { ink: "#FFFFFF", soft: "rgba(255,255,255,.8)", accent: "#FFFFFF", shadow: null },
    light: { ink: "#FFFFFF", soft: "rgba(255,255,255,.9)", accent: "#FFB386", shadow: "rgba(0,0,0,.5)" },
    darkInk: { ink: "#17150F", soft: "rgba(23,21,15,.72)", accent: ORANGE, shadow: "rgba(255,255,255,.28)" },
  };

  function ready(doc = root.document) {
    const faces = [400, 500, 600, 700].map((w) => `${w} 40px ${SANS}`);
    return Promise.all(faces.map((f) => doc.fonts.load(f, "0123456789,. kg×·Aaçãéê"))).then(() => true, () => false);
  }

  /* ---- type ---- */
  function font(ctx, weight, size) { ctx.font = `${weight} ${size}px ${SANS}`; if ("fontVariantNumeric" in ctx) ctx.fontVariantNumeric = "tabular-nums"; }
  /* A performed set's partial count ("6+3") prints smaller and in the accent colour, as it does in the app. */
  const PARTIAL = /(?<=\d)\+([1-5])(?![\d.])/g, PARTIAL_SCALE = 0.78;
  function runs(s) {
    const str = String(s), out = [];
    let last = 0;
    for (const m of str.matchAll(PARTIAL)) {
      out.push({ t: str.slice(last, m.index), partial: false }, { t: m[0], partial: true });
      last = m.index + m[0].length;
    }
    out.push({ t: str.slice(last), partial: false });
    return out.filter((run) => run.t);
  }
  function runWidth(ctx, s, weight, size) {
    return runs(s).reduce((sum, run) => { font(ctx, weight, run.partial ? size * PARTIAL_SCALE : size); return sum + ctx.measureText(run.t).width; }, 0);
  }
  function width(ctx, s, weight, size, tracking = 0) { return runWidth(ctx, s, weight, size) + tracking * String(s).length; }
  function text(ctx, s, x, y, { weight = 500, size = 40, color = "#fff", align = "left", tracking = 0, ink = null } = {}) {
    if ("letterSpacing" in ctx) ctx.letterSpacing = `${tracking}px`;
    const w = runWidth(ctx, s, weight, size);
    const left = align === "center" ? x - w / 2 : align === "right" ? x - w : x;
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
    ctx.save();
    if (ink?.shadow) { ctx.shadowColor = ink.shadow; ctx.shadowBlur = Math.max(10, size * 0.28); ctx.shadowOffsetY = Math.max(1, size * 0.03); }
    let cursor = left;
    for (const run of runs(s)) {
      font(ctx, weight, run.partial ? size * PARTIAL_SCALE : size);
      if ("letterSpacing" in ctx) ctx.letterSpacing = `${tracking}px`;
      ctx.fillStyle = run.partial && ink?.accent ? ink.accent : color;
      for (let i = 0; i < (ink?.halo || 1); i++) ctx.fillText(run.t, cursor, y);
      cursor += ctx.measureText(run.t).width;
    }
    ctx.restore();
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    return w;
  }
  function fit(ctx, s, weight, size, max, floor = 16, tracking = 0) {
    let z = size;
    while (z > floor && width(ctx, s, weight, z, tracking) > max) z -= 2;
    return z;
  }
  function ellipsize(ctx, s, weight, size, max) {
    if (width(ctx, s, weight, size) <= max) return s;
    let t = String(s);
    while (t.length > 1 && width(ctx, t + "…", weight, size) > max) t = t.slice(0, -1);
    return t.trimEnd() + "…";
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function dot(ctx, x, y, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); }
  /** The kicker: an accent dot and a tracked caps line. */
  function kicker(ctx, s, x, y, size, ink, align = "left") {
    const t = s.toUpperCase(), tr = size * 0.1, r = size * 0.27, gap = size * 0.5;
    const w = width(ctx, t, 600, size, tr) + r * 2 + gap;
    const left = align === "center" ? x - w / 2 : x;
    dot(ctx, left + r, y - size * 0.36, r, ink.accent);
    text(ctx, t, left + r * 2 + gap, y, { weight: 600, size, color: ink.ink, tracking: tr, ink });
  }

  /* ---- the mark as a single-colour glyph ---- */
  const glyphs = new Map();
  function glyph(mark, color, doc) {
    if (!mark) return null;
    const key = color;
    if (glyphs.has(key)) return glyphs.get(key);
    const c = doc.createElement("canvas"); c.width = mark.width; c.height = mark.height;
    const g = c.getContext("2d"); g.drawImage(mark, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height), px = d.data;
    const [r, gg, b] = color.match(/\w\w/g).map((h) => parseInt(h, 16));
    for (let i = 0; i < px.length; i += 4) {
      const lum = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 255;
      const solid = Math.max(0, Math.min(1, (px[i + 3] / 255 - 0.52) / 0.36));
      const a = Math.max(0, Math.min(1, (0.82 - lum) / 0.35)) * solid;
      px[i] = r; px[i + 1] = gg; px[i + 2] = b; px[i + 3] = Math.round(a * 255);
    }
    g.putImageData(d, 0, 0);
    glyphs.set(key, c);
    return c;
  }
  /** The signature on every card (owner, 2026-11-11): the mark and taurifer.com, quiet, sized to stay legible as a
   *  thumbnail. */
  const SITE = "taurifer.com";
  function signature(ctx, x, y, size, ink, o, align = "left") {
    size *= 1.18;
    const m = size * 1.5, gap = size * 0.32, color = ink.ink;
    const nameW = width(ctx, SITE, 600, size);
    const total = m + gap + nameW;
    const left = align === "center" ? x - total / 2 : x;
    const hex = color.startsWith("#") ? color : "#FFFFFF";
    const gl = glyph(o.mark, hex, o.doc);
    if (gl) {
      ctx.save(); ctx.globalAlpha = 0.92;
      if (ink.shadow) { ctx.shadowColor = ink.shadow; ctx.shadowBlur = 12; }
      for (let i = 0; i < (ink.halo || 1); i++) ctx.drawImage(gl, left, y - m * 0.78, m, m);
      ctx.restore();
    }
    ctx.save(); ctx.globalAlpha = 0.92;
    text(ctx, SITE, left + m + gap, y, { weight: 600, size, color, ink, tracking: 0.2 });
    ctx.restore();
    return total;
  }

  /* ---- grounds and automatic contrast ---- */
  function cover(ctx, img, w, h) {
    const r = Math.max(w / img.width, h / img.height), pw = img.width * r, ph = img.height * r;
    ctx.drawImage(img, (w - pw) / 2, (h - ph) / 2, pw, ph);
  }
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  /** The photo under a block: the 95th-percentile relative luminance and how busy it is. */
  function measure(img, w, h, rect, doc) {
    const c = doc.createElement("canvas"); c.width = 72; c.height = Math.max(8, Math.round(72 * rect.h / rect.w));
    const g = c.getContext("2d");
    const r = Math.max(w / img.width, h / img.height), ox = (w - img.width * r) / 2, oy = (h - img.height * r) / 2;
    g.drawImage(img, (rect.x - ox) / r, (rect.y - oy) / r, rect.w / r, rect.h / r, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height).data, L = [];
    for (let i = 0; i < px.length; i += 4) L.push(0.2126 * lin(px[i]) + 0.7152 * lin(px[i + 1]) + 0.0722 * lin(px[i + 2]));
    const sorted = [...L].sort((a, b) => a - b), p95 = sorted[Math.floor(sorted.length * 0.95)];
    let edge = 0;
    for (let y = 0; y < c.height; y++) for (let x = 1; x < c.width; x++) edge += Math.abs(L[y * c.width + x] - L[y * c.width + x - 1]);
    return { p95, mean: L.reduce((a, b) => a + b, 0) / L.length, busy: edge / (c.width * c.height) };
  }
  /** The scrim a block needs so white type over its brightest 5% clears 4.5:1 (shadows add a margin). */
  function scrimAlpha(m) {
    const target = 1.05 / 4.5 - 0.05;
    const need = m.p95 <= target ? 0 : 1 - target / m.p95;
    return Math.min(0.82, Math.max(0.3, need + 0.06 + Math.min(0.22, m.busy * 4)));
  }
  const clampRect = (r, w, h) => {
    const x = Math.max(0, r.x), y = Math.max(0, r.y);
    return { ...r, x, y, w: Math.max(8, Math.min(w, r.x + r.w) - x), h: Math.max(8, Math.min(h, r.y + r.h) - y) };
  };
  /** Paints the ground. `block` is the region the type occupies and `from` is where it sits (bottom | all). */
  function ground(ctx, w, h, o, block) {
    if (o.ground === "dark") { ctx.fillStyle = "#141310"; ctx.fillRect(0, 0, w, h); return INK.dark; }
    if (o.ground === "orange") { ctx.fillStyle = ORANGE; ctx.fillRect(0, 0, w, h); return INK.orange; }
    if (o.ground === "clear") {
      // A transparent sticker lands on a background the app never sees, so it is white with its own soft halo.
      return { ...INK.light, shadow: "rgba(0,0,0,.6)", halo: 2 };
    }
    if (o.photo) cover(ctx, o.photo, w, h);
    else {
      const g = ctx.createLinearGradient(0, 0, w * 0.5, h);
      g.addColorStop(0, "#5E4B3C"); g.addColorStop(0.5, "#2B231D"); g.addColorStop(1, "#0F0D0B");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    }
    if (block && o.photo && o.shade === false) {
      // No shade: the type itself adapts. Dark ink over a bright patch, white over a dark one, each with a soft halo.
      const m = measure(o.photo, w, h, clampRect(block, w, h), o.doc);
      const halo = m.busy > 0.02 ? 3 : 2;
      return m.mean > 0.36 ? { ...INK.darkInk, shadow: "rgba(255,255,255,.55)", halo } : { ...INK.light, shadow: "rgba(0,0,0,.65)", halo };
    }
    if (block && o.photo) {
      const a = Math.min(0.84, scrimAlpha(measure(o.photo, w, h, clampRect(block, w, h), o.doc)) + (block.dense ? 0.14 : 0)), fade = Math.min(block.y, h * 0.22);
      const top = block.y - fade;
      const g = ctx.createLinearGradient(0, top, 0, h);
      const s = (y) => Math.max(0, Math.min(1, (y - top) / (h - top)));
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(s(block.y), `rgba(0,0,0,${(a * 0.82).toFixed(3)})`);
      g.addColorStop(s(block.y + block.h * 0.3), `rgba(0,0,0,${a.toFixed(3)})`);
      g.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, a + 0.06).toFixed(3)})`);
      ctx.fillStyle = g; ctx.fillRect(0, top, w, h - top);
    }
    return INK.light;
  }

  /* ---- shared pieces ---- */
  const SEP = "  ·  ";
  /** Whether the lead's support (strong · accent) needs two lines at this size. */
  const twoLines = (ctx, L, size, max) => width(ctx, L.strong, 600, size) + width(ctx, SEP, 500, size) + width(ctx, L.accent, 600, size) > max;
  /** The lead's support: the strong part, then the accent part; one line when it fits, else the accent goes under. */
  function support(ctx, L, x, y, right, size, ink, accentColor, lineGap, two) {
    if (!two) {
      const rw = text(ctx, L.strong, x, y, { weight: 600, size, color: ink.ink, ink });
      const sw = text(ctx, SEP, x + rw, y, { weight: 500, size, color: ink.soft, ink });
      text(ctx, L.accent, x + rw + sw, y, { weight: 600, size, color: accentColor, ink });
      return;
    }
    text(ctx, L.strong, x, y - lineGap, { weight: 600, size: fit(ctx, L.strong, 600, size, right - x, 18), color: ink.ink, ink });
    text(ctx, L.accent, x, y, { weight: 600, size: fit(ctx, L.accent, 600, size, right - x, 18), color: accentColor, ink });
  }
  /** The big figure with its unit beside it, on one baseline. */
  function figure(ctx, value, unit, x, y, size, max, color, ink) {
    const us = Math.round(size * 0.3), uw = unit ? width(ctx, " " + unit, 600, us) + 20 : 0;
    const fs = fit(ctx, value, 600, size, max - uw, 80, -size * 0.035);
    const fw = text(ctx, value, x - fs * 0.03, y, { weight: 600, size: fs, color, tracking: -fs * 0.035, ink });
    if (unit) text(ctx, unit, x + fw + fs * 0.05, y, { weight: 600, size: us, color: ink.ink, ink });
  }
  const tint = (hex, a) => { const [r, g, b] = hex.match(/\w\w/g).map((v) => parseInt(v, 16)); return `rgba(${r},${g},${b},${a})`; };
  /** A lift's line: honest straight segments, a soft area under it and the latest point in the accent. No axes. */
  function plot(ctx, pts, x, y, w, h, ink, { stroke, dot, area = false }) {
    // The floor sits below the lowest point, so a short run reads as a climb rather than a corner-to-corner diagonal.
    const hi = Math.max(...pts), lo = Math.min(...pts), max = hi, min = lo - Math.max(hi - lo, 1) * 0.6, span = max - min;
    const P = pts.map((v, i) => [x + (pts.length === 1 ? w : (i * w) / (pts.length - 1)), y + h - ((v - min) / span) * h]);
    if (area) {
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, tint(ink.ink, 0.14)); g.addColorStop(1, tint(ink.ink, 0));
      ctx.beginPath(); ctx.moveTo(P[0][0], y + h); P.forEach(([px, py]) => ctx.lineTo(px, py)); ctx.lineTo(P[P.length - 1][0], y + h); ctx.closePath();
      ctx.fillStyle = g; ctx.fill();
    }
    ctx.save();
    if (ink.shadow) { ctx.shadowColor = ink.shadow; ctx.shadowBlur = stroke * 2.2; }
    ctx.strokeStyle = ink.ink; ctx.lineWidth = stroke; ctx.lineJoin = "round"; ctx.lineCap = "round";
    ctx.beginPath(); P.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    for (let i = 0; i < (ink.halo || 1); i++) ctx.stroke();
    // Few points: each session is a visible step.
    if (pts.length <= 6) P.slice(0, -1).forEach(([px, py]) => { ctx.fillStyle = ink.ink; ctx.beginPath(); ctx.arc(px, py, stroke * 0.95, 0, Math.PI * 2); ctx.fill(); });
    const [lx, ly] = P[P.length - 1];
    ctx.fillStyle = ink.ink; ctx.beginPath(); ctx.arc(lx, ly, dot + stroke * 0.7, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.fillStyle = ink.accent === "#FFFFFF" ? "#B8410E" : ink.accent; ctx.beginPath(); ctx.arc(lx, ly, dot, 0, Math.PI * 2); ctx.fill();
  }
  /** Where a full-bleed block sits: bottom-anchored over a photo, centred on a flat ground, then moved by the user's drag
   *  (o.offset.y). It stays between the top safe area and the signature row. Returns the vertical shift. */
  function place(o, h, story, top, bottom) {
    const safeTop = story ? 250 : 80, sig = story ? h - 250 : h - 76, floor = sig - (story ? 100 : 64);
    let base = 0;
    if (o.ground !== "photo" && o.ground !== "clear") base = -Math.max(0, top - ((safeTop + sig) / 2 - (bottom - top) / 2 + h * 0.02));
    const ty = Math.max(safeTop - top, Math.min(Math.max(0, floor - bottom), base + (o.offset?.y || 0)));
    o.eff = { x: 0, y: ty - base };
    return ty;
  }
  /** Scales what follows around an anchor (the editor's size control). */
  function zoomAt(ctx, sc, ax, ay) { if (sc !== 1) { ctx.translate(ax, ay); ctx.scale(sc, sc); ctx.translate(-ax, -ay); } }
  // Size ranges the editor offers: full-bleed text is fitted to the card's width, so it grows less than a sticker.
  const BLOCK_RANGE = [0.75, 1.1], STICKER_RANGE = [0.6, 1.3], ROW_RANGE = [0.6, 1.1];
  function meta(ctx, card, right, y, size, ink) { text(ctx, `${card.day} · ${card.date}`, right, y, { weight: 500, size, color: ink.soft, align: "right", ink }); }

  /* ---- hero: one number (a record, or for someone starting out, the workouts they have done) ---- */
  function drawHero(ctx, w, h, card, o) {
    const story = h > w, pad = story ? 96 : 80, right = w - pad, L = card.lead;
    const S = story ? { sig: h - 250, over: 150, fig: 330, figGap: 80, name: 66, nameGap: 60, kick: 36, kickGap: 96, ls: 48, lg: 64 }
      : { sig: h - 76, over: 108, fig: 236, figGap: 60, name: 50, nameGap: 44, kick: 26, kickGap: 74, ls: 34, lg: 46 };
    const two = twoLines(ctx, L, S.ls, right - pad);
    const overY = S.sig - S.over, figY = overY - S.figGap - (two ? S.lg : 0), figTop = figY - S.fig * 0.72;
    const nameY = figTop - S.nameGap, kickY = nameY - S.name - S.kickGap * 0.35;
    const sc = o.scale || 1, b0 = overY + S.ls * 0.3, t0 = b0 - (b0 - (kickY - S.kick * 2)) * sc;
    const ty = place(o, h, story, t0 + S.kick, b0), top = t0 + ty;
    const ink = ground(ctx, w, h, o, { x: 0, y: top, w, h: h - top });
    ctx.save(); ctx.translate(0, ty); zoomAt(ctx, sc, pad, b0);
    kicker(ctx, L.kicker, pad, kickY, S.kick, ink);
    text(ctx, L.title, pad, nameY, { weight: 600, size: fit(ctx, L.title, 600, S.name, right - pad, 28), color: ink.ink, ink });
    figure(ctx, L.figure, L.unit, pad, figY, S.fig, right - pad, o.ground === "dark" ? ink.accent : ink.ink, ink);
    support(ctx, L, pad, overY, right, S.ls, ink, o.ground === "orange" ? ink.ink : ink.accent, S.lg, two);
    ctx.restore();
    signature(ctx, pad, S.sig, story ? 34 : 26, ink, o);
    meta(ctx, card, right, S.sig, story ? 32 : 24, ink);
    return { x: 0, y: top, w, h: b0 + ty - top, axis: "y", range: BLOCK_RANGE };
  }

  /* ---- progress: one lift's line ---- */
  function drawProgress(ctx, w, h, card, o) {
    const story = h > w, pad = story ? 96 : 80, right = w - pad, G = card.progress;
    const S = story ? { sig: h - 250, over: 150, fig: 250, figGap: 76, name: 62, nameGap: 56, kick: 36, kickGap: 96, ls: 48, top: 330, chartGap: 120, chartMax: 520 }
      : { sig: h - 76, over: 104, fig: 168, figGap: 52, name: 46, nameGap: 40, kick: 26, kickGap: 72, ls: 34, top: 96, chartGap: 64, chartMax: 250 };
    const overY = S.sig - S.over, figY = overY - S.figGap, figTop = figY - S.fig * 0.72;
    const nameY = figTop - S.nameGap, kickY = nameY - S.name - S.kickGap * 0.35;
    const chartBottom = kickY - S.kick - S.chartGap, chartH = Math.min(S.chartMax, chartBottom - S.top), chartTop = chartBottom - chartH;
    const ink = ground(ctx, w, h, o, { x: 0, y: chartTop - 40, w, h: h - chartTop + 40 });
    plot(ctx, G.points, pad + 8, chartTop, right - pad - 40, chartH, ink, { stroke: story ? 13 : 10, dot: story ? 18 : 14 });
    kicker(ctx, G.kicker, pad, kickY, S.kick, ink);
    text(ctx, G.name, pad, nameY, { weight: 600, size: fit(ctx, G.name, 600, S.name, right - pad, 28), color: ink.ink, ink });
    figure(ctx, G.delta, G.unit, pad, figY, S.fig, right - pad, o.ground === "dark" ? ink.accent : ink.ink, ink);
    const L = { strong: `${G.from} → ${G.to} ${G.unit}`, accent: G.span };
    support(ctx, L, pad, overY, right, S.ls, ink, o.ground === "orange" ? ink.ink : ink.accent, 0, false);
    signature(ctx, pad, S.sig, story ? 34 : 26, ink, o);
    meta(ctx, card, right, S.sig, story ? 32 : 24, ink);
    return null;
  }

  /* ---- stats: four numbers ---- */
  function statCell(ctx, st, x, y, labSize, valSize, maxW, ink, align = "left") {
    const lab = st.label.toUpperCase(), tr = labSize * 0.08;
    text(ctx, lab, x, y, { weight: 600, size: fit(ctx, lab, 600, labSize, maxW, 12, tr), color: ink.soft, tracking: tr, align, ink });
    const us = Math.round(valSize * 0.42), uw = st.unit ? width(ctx, st.unit, 600, us) + valSize * 0.1 : 0;
    const vs = fit(ctx, st.value, 600, valSize, maxW - uw, 24, -valSize * 0.02);
    const vw = width(ctx, st.value, 600, vs, -vs * 0.02), tot = vw + uw;
    const left = align === "center" ? x - tot / 2 : x;
    const vy = y + vs * 0.86 + labSize * 0.6;
    text(ctx, st.value, left, vy, { weight: 600, size: vs, color: st.accent ? ink.accent : ink.ink, tracking: -vs * 0.02, ink });
    if (st.unit) text(ctx, st.unit, left + vw + valSize * 0.1, vy, { weight: 600, size: us, color: ink.soft, ink });
  }
  function drawStats(ctx, w, h, card, o) {
    const story = h > w, pad = story ? 96 : 80, colW = (w - pad * 2) / 2;
    const S = story ? { sig: h - 250, step: 268, lab: 34, val: 124, kick: 38, kickGap: 130 }
      : { sig: h - 76, step: 192, lab: 26, val: 92, kick: 28, kickGap: 94 };
    const row2 = S.sig - 120 - S.val * 0.86 - S.lab * 0.6 - (story ? 20 : 4), row1 = row2 - S.step, kickY = row1 - S.kickGap;
    const sc = o.scale || 1, b0 = row2 + S.val, t0 = b0 - (b0 - (kickY - S.kick * 2)) * sc;
    const ty = place(o, h, story, t0 + S.kick, b0), top = t0 + ty;
    const ink = ground(ctx, w, h, o, { x: 0, y: top, w, h: h - top });
    ctx.save(); ctx.translate(0, ty); zoomAt(ctx, sc, pad, b0);
    kicker(ctx, `${card.day} · ${card.date}`, pad, kickY, S.kick, ink);
    card.stats.forEach((st, i) => statCell(ctx, st, pad + (i % 2) * colW, i < 2 ? row1 : row2, S.lab, S.val, colW - 32, ink));
    ctx.restore();
    signature(ctx, pad, S.sig, story ? 34 : 26, ink, o);
    return { x: 0, y: top, w, h: b0 + ty - top, axis: "y", range: BLOCK_RANGE };
  }

  /* ---- badge: the lead on its own chip ---- */
  function drawBadge(ctx, w, h, card, o) {
    const story = h > w, k = (story ? 1 : 0.84) * (o.scale || 1), L = card.lead;
    const cw = Math.round(780 * k), padIn = 64 * k, x0 = (w - cw) / 2, inner = cw - padIn * 2;
    const S = { kick: 30 * k, name: 52 * k, fig: 220 * k, line: 40 * k, sig: 30 * k, lg: 54 * k };
    const two = twoLines(ctx, L, S.line, inner);
    const ch = Math.round(padIn + S.kick + 58 * k + S.name + 34 * k + S.fig * 0.74 + 54 * k + S.line + (two ? S.lg : 0) + 74 * k + S.sig + padIn - 8 * k);
    const m0 = story ? 130 : 40, ox = o.offset?.x || 0, oy = o.offset?.y || 0;
    const cy0 = Math.round((h - ch) / 2 + (story ? 40 : 0));
    const xa = Math.max(40, Math.min(w - cw - 40, x0 + ox)), cy = Math.round(Math.max(m0, Math.min(h - ch - m0, cy0 + oy)));
    o.eff = { x: xa - x0, y: cy - cy0 };
    // On an orange ground the chip turns dark, so it never vanishes into its own colour.
    const chipFill = o.ground === "orange" ? "#141310" : ORANGE;
    if (o.ground !== "clear") ground(ctx, w, h, o, null);
    if (o.ground === "photo" && o.photo && o.shade !== false) { ctx.fillStyle = "rgba(0,0,0,.12)"; ctx.fillRect(0, 0, w, h); }
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,.32)"; ctx.shadowBlur = 60 * k; ctx.shadowOffsetY = 18 * k;
    roundRect(ctx, xa, cy, cw, ch, 56 * k); ctx.fillStyle = chipFill; ctx.fill();
    ctx.restore();
    const ink = { ink: "#FFFFFF", soft: "rgba(255,255,255,.8)", accent: "#FFFFFF", shadow: null };
    const x = xa + padIn, right = xa + cw - padIn;
    let y = cy + padIn + S.kick * 0.75;
    kicker(ctx, L.kicker, x, y, S.kick, { ...ink, accent: o.ground === "orange" ? "#F2703B" : "#FFFFFF" });
    y += 58 * k + S.name * 0.75;
    const ns = fit(ctx, L.title, 600, S.name, right - x, 30 * k);
    text(ctx, ellipsize(ctx, L.title, 600, ns, right - x), x, y, { weight: 600, size: ns, color: ink.ink });
    y += 34 * k + S.fig * 0.74;
    figure(ctx, L.figure, L.unit, x, y, S.fig, right - x, ink.ink, ink);
    y += 54 * k + S.line * 0.75 + (two ? S.lg : 0);
    support(ctx, L, x, y, right, S.line, ink, ink.soft, S.lg, two);
    y += 74 * k + S.sig * 0.75;
    signature(ctx, x, y, S.sig, ink, o);
    meta(ctx, card, right, y, S.sig * 0.92, ink);
    return { x: xa, y: cy, w: cw, h: ch, axis: "xy", range: STICKER_RANGE };
  }

  /* ---- sticker: a transparent line and numbers row ---- */
  function drawSticker(ctx, w, h, card, o) {
    const story = h > w, k = (story ? 1.3 : 1.02) * (o.scale || 1);
    const stats = card.row;
    const lab = 30 * k, val = 104 * k, gap = 84 * k, lineH = 120 * k, lineGap = 64 * k, capGap = 60 * k;
    const cols = stats.map((st) => {
      const vw = width(ctx, st.value, 600, val, -val * 0.02) + (st.unit ? width(ctx, st.unit, 600, Math.round(val * 0.36)) + val * 0.1 : 0);
      return Math.max(vw, width(ctx, st.label.toUpperCase(), 600, lab, lab * 0.14));
    });
    const total = cols.reduce((a, b) => a + b, 0) + gap * (cols.length - 1);
    const G = card.progress, lined = !!G;
    const blockH = (lined ? capGap + lineH + lineGap : 0) + lab + val + 110 * k, my = blockH / 2 + (story ? 130 : 30);
    const cx = Math.max(total / 2 + 60, Math.min(w - total / 2 - 60, w / 2 + (o.offset?.x || 0)));
    const cyBase = story ? h * 0.58 : h * 0.52, cy = Math.max(my, Math.min(h - my, cyBase + (o.offset?.y || 0)));
    o.eff = { x: cx - w / 2, y: cy - cyBase };
    const block = { x: cx - total / 2 - 40, y: cy - blockH / 2 - 20, w: total + 80, h: blockH + 40 };
    const ink = ground(ctx, w, h, o, o.ground === "dark" ? null : block);
    // The line names what it climbs: the lift and its gain, in the label voice. Without a line the row stands alone.
    let top0 = cy - blockH / 2;
    if (lined) {
      const cap = `${G.name} ${G.delta} ${G.unit}`.toUpperCase();
      text(ctx, cap, cx, top0 + lab, { weight: 600, size: fit(ctx, cap, 600, lab, total, 14, lab * 0.1), color: ink.ink, tracking: lab * 0.1, align: "center", ink });
      top0 += capGap;
      plot(ctx, G.points, cx - total * 0.35, top0, total * 0.7, lineH, ink, { stroke: 9 * k, dot: 13 * k });
      top0 += lineH + lineGap;
    }
    let x = cx - total / 2;
    const top = top0 + lab;
    stats.forEach((st, i) => { statCell(ctx, st, x + cols[i] / 2, top, lab, val, cols[i] + 4, ink, "center"); x += cols[i] + gap; });
    signature(ctx, cx, top + val * 0.86 + lab * 0.6 + 104 * k, 30 * k, ink, o, "center");
    return { x: block.x, y: block.y - 20 * k, w: block.w, h: block.h + 70 * k, axis: "xy", range: ROW_RANGE };
  }

  /* ---- summary: the day, three numbers, every lift ---- */
  /** Splits a name into at most two lines that fit `max`; the second is shortened only if it must be. */
  function wrap(ctx, s, weight, size, max) {
    if (width(ctx, s, weight, size) <= max) return [s];
    const words = String(s).split(" ");
    let a = "";
    while (words.length && width(ctx, (a ? a + " " : "") + words[0], weight, size) <= max) a = (a ? a + " " : "") + words.shift();
    if (!a) return [ellipsize(ctx, s, weight, size, max)];
    return [a, ellipsize(ctx, words.join(" "), weight, size, max)];
  }
  function drawSummary(ctx, w, h, card, o) {
    const story = h > w, pad = story ? 96 : 80, right = w - pad, max = story ? 6 : 4;
    const S = story ? { sig: h - 250, row: 100, name: 46, stLab: 32, stVal: 76, title: 88, kick: 36 }
      : { sig: h - 76, row: 66, name: 33, stLab: 23, stVal: 54, title: 60, kick: 25 };
    const lifts = card.lifts.slice(0, card.lifts.length > max ? max - 1 : max), more = card.lifts.length - lifts.length;
    // One value column for every row, so a long name never runs into a number; long names take a second line.
    const col = Math.max(...lifts.map((l) => width(ctx, l.best, 500, S.name) + (l.record ? width(ctx, "PR", 700, S.name * 0.62, 2) + S.name * 0.5 : 0)));
    const nameMax = right - pad - col - S.name * 1.2, lh = S.name * 1.18;
    const rows = lifts.map((l) => ({ l, lines: wrap(ctx, l.name, 500, S.name, nameMax) }));
    const heights = rows.map((r) => S.row + (r.lines.length - 1) * lh);
    const listH = heights.reduce((a, b) => a + b, 0) - S.row + (more ? S.row : 0);
    const lastRow = S.sig - (story ? 130 : 92), firstRow = lastRow - listH;
    const statLabY = firstRow - S.row - S.stVal * 0.86 - S.stLab * 0.6 - (story ? 24 : 6);
    const titleY = statLabY - S.stLab - (story ? 74 : 50), kickY = titleY - S.title - (story ? 22 : 12);
    const sc = o.scale || 1, b0 = lastRow + S.name * 0.3, t0 = b0 - (b0 - (kickY - S.kick * 2)) * sc;
    const ty = place(o, h, story, t0 + S.kick, b0), top = t0 + ty;
    const ink = ground(ctx, w, h, o, { x: 0, y: top, w, h: h - top, dense: true });
    ctx.save(); ctx.translate(0, ty); zoomAt(ctx, sc, pad, b0);
    kicker(ctx, card.date, pad, kickY, S.kick, ink);
    text(ctx, card.day, pad, titleY, { weight: 600, size: fit(ctx, card.day, 600, S.title, right - pad, 30), color: ink.ink, ink });
    const colW = (right - pad) / 3;
    card.stats.slice(0, 3).forEach((st, i) => statCell(ctx, st, pad + i * colW, statLabY, S.stLab, S.stVal, colW - 24, ink));
    let y = firstRow;
    rows.forEach(({ l, lines }, i) => {
      const bw = width(ctx, l.best, 500, S.name);
      lines.forEach((t, j) => text(ctx, t, pad, y + j * lh, { weight: 500, size: S.name, color: ink.ink, ink }));
      const vy = y + (lines.length - 1) * lh;
      text(ctx, l.best, right, vy, { weight: 500, size: S.name, color: l.record ? ink.accent : ink.soft, align: "right", ink });
      if (l.record) text(ctx, "PR", right - bw - S.name * 0.4, vy - S.name * 0.06, { weight: 700, size: S.name * 0.62, color: ink.accent, align: "right", tracking: 2, ink });
      y += heights[i];
    });
    if (more) text(ctx, card.more(more), pad, y, { weight: 500, size: S.name * 0.86, color: ink.soft, ink });
    ctx.restore();
    signature(ctx, pad, S.sig, story ? 34 : 26, ink, o);
    return { x: 0, y: top, w, h: b0 + ty - top, axis: "y", range: BLOCK_RANGE };
  }

  const DRAW = { hero: drawHero, progress: drawProgress, stats: drawStats, badge: drawBadge, sticker: drawSticker, summary: drawSummary };
  /** Paints one card into a new canvas and returns it with what it drew, so a proof can read it back. `shade` (photo
   *  only) darkens behind the type; off, the ink adapts to the photo instead. `offset` (canvas pixels) and `scale` come
   *  from the editor. `drawn.hit` is the movable region, its axis, its size range and where it landed, or null when the
   *  template's layout is fixed. Null for a template the card cannot fill (Progress without a line). */
  function render(card, { template, size, ground: g = "photo", photo = null, mark = null, shade = true, offset = null, scale = 1, doc = root.document } = {}) {
    if (!SIZES[size] || !DRAW[template] || !OFFERS[template].includes(g) || (template === "progress" && !card.progress)) return null;
    const [w, h] = SIZES[size];
    const canvas = doc.createElement("canvas"); canvas.width = w; canvas.height = h;
    const o = { ground: g, photo: g === "photo" ? photo : null, mark, shade, offset, scale, doc };
    const hit = DRAW[template](canvas.getContext("2d"), w, h, card, o) || null;
    // Where the content actually landed after clamping, so a drag past an edge never leaves a dead zone on the way back.
    if (hit) hit.offset = o.eff || { x: 0, y: 0 };
    return { canvas, drawn: { template, size, ground: g, photo: !!o.photo, shade: g === "photo" ? shade !== false : null, hit } };
  }
  /** The PNG that is shared or saved. */
  function toBlob(canvas) {
    return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), "image/png"));
  }

  /* ---- the Share screen (Plan 088 X1) ----
     Moved unchanged from app.js. `host` is what the coordinator provides: commands that act outside Share, readers
     for the three pieces of outside state Share looks at, and pure helpers. Share writes no outside state. The sheet's
     own state (shareSheet, shareMarkImage) lives in this closure. `mount()` binds the sheet's controls once, at boot. */
  function create(host) {
    const {
      // commands
      openModal, closeModal, afterModalSettles, closeSessionSummary, toast,
      // pure helpers
      $, $$, t, tp, esc, fmt, fmtLoad, unitLabel, shortDate, dayLabel, reducedMotion,
      liftDisplayName, liftKey, sameLoad, sum, partialCount, performedRepsText, performedWorkingRows,
      compareLogChronology, summaryLeadCard,
    } = host;
/* ---- Share (share templates, owner decisions 2026-11-11) ----
   The finish screen's row previews two of the cards; Share opens a sheet with all of them: a swiping row of the
   finished images, the format, the background and Save/Share. Edit opens the card in view in an editor inside the
   sheet: drag to move, pinch or the slider to resize, "Darken photo" and Reset; Cancel discards. Every image is drawn
   on the device by share-cards.js. The file Share hands over is made as soon as a card settles in view, so it is ready
   inside the tap (iOS ties navigator.share to the gesture). Nothing else leaves the phone, and nothing is recorded.
   The photo is decoded in memory, held only while the sheet is open and released when it closes: it is never written
   to storage or sent anywhere. */
const SHARE_TEMPLATE_KEYS=Object.freeze({hero:"share.tpl_hero",progress:"share.tpl_progress",stats:"share.tpl_stats",
  badge:"share.tpl_badge",sticker:"share.tpl_sticker",summary:"share.tpl_summary"});
const SHARE_GROUND_KEYS=Object.freeze({photo:"share.ground_photo",dark:"share.ground_dark",orange:"share.ground_orange",clear:"share.ground_clear"});
const SHARE_GROUND_ORDER=["photo","dark","orange","clear"];
// A photo is scaled down to this long edge as it is decoded: enough to cover a 1080×1920 card, far less memory.
const SHARE_PHOTO_EDGE=2160;
// Up to this many sessions, a card without a record leads with the workouts done: the beginner's story is showing up.
const SHARE_BEGINNER_SESSIONS=10;
// The Progress line draws a lift's last sessions, at most this many.
const SHARE_LINE_POINTS=10;
const SHARE_EDIT_DEFAULT=Object.freeze({offset:Object.freeze({x:0,y:0}),scale:1,shade:true});
const SHARE_MARK_SRC="assets/brand/mark.png";
const SHARE_FINISH_TEMPLATES=["hero","stats"];
let shareSheet=null,shareMarkImage=null;

/** The log's working rows up to and including this session, in the log's own chronology: a later session on the same
 *  day is not part of a card shared for an earlier one. */
function shareRowsThrough(s){
  const id=String(s.session),rows=performedWorkingRows(host.getState().log),mine=rows.filter(row=>String(row.session)===id);
  if(!mine.length)return rows.filter(row=>String(row.date)<=String(s.date));
  const first=mine.reduce((a,b)=>compareLogChronology(a,b)<=0?a:b);
  return rows.filter(row=>String(row.session)===id||compareLogChronology(row,first)<0)}
/** Sessions with performed working sets up to this one, this one included. */
function shareSessionsThrough(s){
  const ids=new Set(shareRowsThrough(s).map(row=>String(row.session)));
  ids.add(String(s.session));
  return ids.size}
/** One lift's heaviest working load in each session, oldest first, through this session. */
function shareLiftPoints(key,s){
  const bySession=new Map();
  for(const row of shareRowsThrough(s)){
    if(liftKey(row)!==key||!(+row.load>0))continue;
    const id=String(row.session),cur=bySession.get(id);
    if(!cur||+row.load>cur.load)bySession.set(id,{load:+row.load,date:String(row.date),row})}
  const all=[...bySession.values()].sort((a,b)=>compareLogChronology(a.row,b.row));
  return{count:all.length,points:all.slice(-SHARE_LINE_POINTS)}}
/** The Progress line: the lead lift's climb when it has one, else the session's biggest climb. Null when no lift in
 *  the session has gone up across at least two sessions: a flat line is not something to share. */
function shareProgressLine(s){
  let best=null;
  for(const key of new Set([s.lead?.liftKey,...s.liftGroups.map(group=>group.liftKey)].filter(Boolean))){
    const{count,points}=shareLiftPoints(key,s);
    if(points.length<2)continue;
    const gain=points.at(-1).load-points[0].load;
    if(!(gain>0)||sameLoad(points.at(-1).load,points[0].load))continue;
    const line={key,points,gain,fromStart:count===points.length};
    if(key===s.lead?.liftKey){best=line;break}
    if(!best||gain>best.gain)best=line}
  if(!best)return null;
  const group=s.liftGroups.find(entry=>entry.liftKey===best.key)||s.lead;
  return{kicker:t("share.card.progress"),name:liftDisplayName(group.name,best.key),points:best.points.map(point=>point.load),
    unit:unitLabel(),from:fmtLoad(best.points[0].load),to:fmtLoad(best.points.at(-1).load),delta:`+${fmtLoad(best.gain)}`,
    span:best.fromStart?t("share.card.since_first"):t("share.card.since_date",{date:shortDate(best.points[0].date)})}}
/** A set as the cards print it: the load and reps, or the reps alone without a load. */
const shareSetText=(row,unit)=>{
  const reps=performedRepsText(fmt(row.reps),partialCount(row));
  return +row.load>0?`${fmtLoad(row.load)} ${unit} × ${reps}`:`${reps} ${tp(row.reps,"rep")}`};
/** What the cards draw, in the lifter's language and unit. Never volume, and never a zero in a number's place. */
function shareCardModel(s){
  const unit=unitLabel(),day=dayLabel(s.day),date=shortDate(s.date),sessions=shareSessionsThrough(s);
  const progress=shareProgressLine(s),records=s.prs.length,beginner=sessions<=SHARE_BEGINNER_SESSIONS;
  const week=s.week&&s.week.planned>0?s.week:null;
  const workSets=sum(s.liftGroups.map(group=>group.sets.length));
  const over=p=>p.kind==="load"?t("summary.pr.over_load",{n:fmtLoad(p.delta),unit})
    :p.kind==="reps"?t("summary.pr.over_reps",{n:fmt(p.delta),reps:tp(p.delta,"rep")}):t("summary.pr.over_e1rm",{n:fmtLoad(p.delta),unit});
  let lead;
  if(s.lead&&(s.lead.kind==="record"||!beginner)){
    const loaded=+s.lead.load>0;
    lead={kind:s.lead.kind,kicker:t(s.lead.kind==="record"?"summary.card.new_record":"summary.card.most_improved"),
      title:liftDisplayName(s.lead.name,s.lead.liftKey),
      figure:loaded?fmtLoad(s.lead.load):performedRepsText(fmt(s.lead.reps),partialCount(s.lead)),unit:loaded?unit:tp(s.lead.reps,"rep"),
      strong:loaded?`${performedRepsText(fmt(s.lead.reps),partialCount(s.lead))} ${tp(s.lead.reps,"rep")}`:"",accent:s.lead.pr?over(s.lead.pr):""}}
  else lead={kind:"milestone",kicker:t(beginner?"share.card.starting":"share.card.showing_up"),title:day,
    figure:fmt(sessions),unit:tp(sessions,"workout"),
    strong:week?t("share.card.week_line",{done:fmt(week.done),planned:fmt(week.planned)}):`${fmt(s.liftGroups.length)} ${tp(s.liftGroups.length,"exercise")}`,
    accent:progress?t("share.card.lift_since",{lift:progress.name,delta:progress.delta,unit,since:progress.span}):""};
  const pool=[
    records?{key:"records",label:t("summary.tile.records"),value:fmt(records),unit:"",accent:true}:null,
    s.minutes!=null?{key:"time",label:t("share.stat.time"),value:fmt(s.minutes),unit:t("share.stat.min")}:null,
    {key:"exercises",label:t("share.stat.exercises"),value:fmt(s.liftGroups.length),unit:""},
    {key:"sets",label:t("summary.tile.sets"),value:fmt(workSets),unit:""},
    week?{key:"week",label:t("share.stat.week"),value:`${fmt(week.done)}/${fmt(week.planned)}`,unit:"",accent:!records}:null].filter(Boolean);
  const plain=pool.filter(stat=>stat.key!=="records"&&stat.key!=="week");
  return{day,date,unit,lead,progress,sessions,
    stats:pool.slice(0,4),
    row:[...plain,...pool.filter(stat=>!plain.includes(stat))].slice(0,3),
    lifts:s.liftGroups.map(group=>{
      const top=group.bestSet||group.sets.reduce((a,b)=>+b.load>+a.load||(sameLoad(b.load,a.load)&&+b.reps>+a.reps)?b:a);
      return{name:liftDisplayName(group.name,group.liftKey),best:shareSetText(top,unit),record:!!group.pr}}),
    more:n=>t("share.card.more",{n:fmt(n)})}}
/** The templates this session can fill, in the sheet's order. */
const shareTemplates=model=>TauriferShareCards.TEMPLATES.filter(template=>template!=="progress"||model.progress);
/** A card's accessible name: the template, then what it says. */
function shareCardLabel(model,template){
  const L=model.lead,name=t(SHARE_TEMPLATE_KEYS[template]);
  const what=template==="progress"?`${model.progress.name}, ${model.progress.delta} ${model.progress.unit}, ${model.progress.span}`
    :template==="hero"||template==="badge"?[L.kicker,L.title,`${L.figure} ${L.unit}`,L.strong].filter(Boolean).join(", ")
    :`${model.day}, ${model.date}`;
  return t("share.card_label",{template:name,what})}

/* -- The finish screen's row: the Highlight and Numbers cards, drawn by the same renderer. -- */
function summaryCardsHtml(s){
  const model=shareCardModel(s);
  return `<div class="sum-cards">${SHARE_FINISH_TEMPLATES.map(template=>
    `<figure class="sharecard" data-template="${template}" aria-label="${esc(shareCardLabel(model,template))}">`+
    `<canvas class="sharecard__img" width="1080" height="1080" aria-hidden="true"></canvas></figure>`).join("")}</div>`+
    `<p class="sum-cards__hint">${esc(t("share.hint"))}</p>`}
async function paintSummaryCards(s){
  if(!window.TauriferShareCards)return;
  await TauriferShareCards.ready();
  const mark=await loadShareMark(),model=shareCardModel(s);
  if(host.sessionSummaryCurrent()!==s)return;
  for(const figure of $$("#sessionSummary .sum-cards .sharecard")){
    const out=TauriferShareCards.render(model,{template:figure.dataset.template,size:"square",ground:"dark",mark});
    figure.setAttribute("aria-label",shareCardLabel(model,figure.dataset.template));
    const canvas=figure.querySelector("canvas");
    if(out&&canvas)canvas.getContext("2d").drawImage(out.canvas,0,0)}}
/** The template in view in the finish screen's row: the Highlight when the row is at its start. */
function shareCardInView(){
  const row=$("#sessionSummary .sum-cards"),cards=row?[...row.querySelectorAll(".sharecard")]:[];
  if(!cards.length)return "hero";
  const left=row.getBoundingClientRect().left;
  return cards.reduce((a,b)=>Math.abs(b.getBoundingClientRect().left-left)<Math.abs(a.getBoundingClientRect().left-left)?b:a).dataset.template}

/* -- The sheet -- */
const shareCanFiles=()=>{try{return typeof navigator.share==="function"&&navigator.canShare?.({files:[new File([""],"t.png",{type:"image/png"})]})===true}catch{return false}};
const shareTemplate=st=>st.templates[st.index];
/** The ground a template draws: the lifter's choice when the template offers it, else dark. */
const shareGroundFor=(st,template)=>TauriferShareCards.OFFERS[template].includes(st.ground)&&(st.ground!=="photo"||st.photo)?st.ground:"dark";
const shareEditKey=(st,template)=>`${template}-${st.size}`;
const shareEditsFor=(st,template)=>st.edits[shareEditKey(st,template)]||SHARE_EDIT_DEFAULT;
function shareFileName(st,template){return `taurifer-${st.summary.date}-${template}-${st.size}.png`}
/** Decodes the chosen picture, upright and scaled to fit SHARE_PHOTO_EDGE. Resolves null when it can't be read. */
async function decodeSharePhoto(file){
  let source=null;
  try{source=await createImageBitmap(file,{imageOrientation:"from-image"})}
  catch{source=await new Promise(resolve=>{const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{URL.revokeObjectURL(url);resolve(img)};img.onerror=()=>{URL.revokeObjectURL(url);resolve(null)};img.src=url})}
  const w=source?.naturalWidth||source?.width,h=source?.naturalHeight||source?.height;
  if(!w||!h)return null;
  const r=Math.min(1,SHARE_PHOTO_EDGE/Math.max(w,h));
  if(r===1)return source;
  const canvas=document.createElement("canvas");canvas.width=Math.round(w*r);canvas.height=Math.round(h*r);
  canvas.getContext("2d").drawImage(source,0,0,canvas.width,canvas.height);
  source.close?.();
  return canvas}
function releaseSharePhoto(st){
  if(st?.photo){st.photo.close?.();if(st.photo.width!=null&&st.photo.getContext){st.photo.width=0;st.photo.height=0}st.photo=null}
  if(st?.thumb)st.thumb=""}
function pickSharePhoto(){const input=$("#sharePhotoInput");if(input&&shareSheet){input.value="";input.click()}}
function loadShareMark(){
  if(shareMarkImage)return Promise.resolve(shareMarkImage);
  return new Promise(resolve=>{const img=new Image();img.onload=()=>{shareMarkImage=img;resolve(img)};img.onerror=()=>resolve(null);img.src=SHARE_MARK_SRC})}
function renderShareCard(st,template,edits=shareEditsFor(st,template)){
  const ground=shareGroundFor(st,template);
  return TauriferShareCards.render(st.model,{template,size:st.size,ground,photo:ground==="photo"?st.photo:null,mark:st.mark,
    shade:edits.shade,offset:edits.offset,scale:edits.scale})}
/** The preview's size: what the sheet's stage leaves, in the format's shape. */
function shareSlideBox(st){
  const stage=$("#shareCardSheet .sharesheet__stage"),rail=$("#shareRail");
  // The name and dots under the row keep their measured height; the rail's own 16px padding is the rest.
  const below=($("#shareTemplateName")?.offsetHeight||22)+($("#shareDots")?.offsetHeight||16)+40;
  const room=Math.max(120,(stage?.clientHeight||420)-below),width=(rail?.clientWidth||360)-72;
  const h=st.size==="story"?Math.min(room,width*16/9):Math.min(room,width);
  return st.size==="story"?[Math.round(h*9/16),Math.round(h)]:[Math.round(h),Math.round(h)]}
/** Draws every card into the row, then makes the file for the one in view. */
function paintShareRow(){
  const st=shareSheet,rail=$("#shareRail");if(!st||!rail)return;
  // The controls take their space first, so the cards are sized to what is left.
  syncShareControls(st);
  const[w,h]=shareSlideBox(st);
  rail.style.setProperty("--slide-w",`${w}px`);rail.style.setProperty("--slide-h",`${h}px`);
  rail.replaceChildren(...st.templates.map((template,i)=>{
    const out=renderShareCard(st,template),figure=document.createElement("figure");
    figure.className="sharesheet__slide"+(i===st.index?" is-current":"")+(shareGroundFor(st,template)==="clear"?" is-clear":"");
    figure.dataset.template=template;
    figure.setAttribute("role","group");figure.setAttribute("aria-roledescription",t("share.slide"));
    figure.setAttribute("aria-label",shareCardLabel(st.model,template));
    if(out){out.canvas.setAttribute("aria-hidden","true");figure.append(out.canvas)}
    st.drawn[template]=out?.drawn||null;
    return figure}));
  rail.scrollLeft=st.index*(w+16);
  syncShareControls(st);
  makeShareFile()}
function syncShareControls(st){
  const template=shareTemplate(st),ground=shareGroundFor(st,template);
  const name=$("#shareTemplateName");if(name)name.textContent=t(SHARE_TEMPLATE_KEYS[template]);
  const dots=$("#shareDots");if(dots)dots.innerHTML=st.templates.map((_,i)=>`<i${i===st.index?' class="is-on"':""}></i>`).join("");
  $$("#shareRail .sharesheet__slide").forEach((slide,i)=>slide.classList.toggle("is-current",i===st.index));
  const size=$("#shareCardSize");if(size)size.value=st.size;
  const edit=$("#shareCardEdit"),drawn=st.drawn[template];
  if(edit)edit.hidden=!(drawn?.hit||ground==="photo");
  const grounds=$("#shareGrounds"),focused=document.activeElement?.closest?.("#shareGrounds [data-ground]")?.dataset.ground;
  if(grounds){
    const offered=SHARE_GROUND_ORDER.filter(g=>TauriferShareCards.OFFERS[template].includes(g));
    grounds.innerHTML=offered.map(g=>{
      const on=g===ground,photo=g==="photo";
      const label=photo?t(!st.photo?"share.add_photo":on?"share.change_photo":"share.ground_photo"):t(SHARE_GROUND_KEYS[g]);
      const swatch=photo&&st.thumb?`<span class="sharesheet__swatch is-photo" style="background-image:url(${st.thumb})">${on?'<span class="sharesheet__cam" aria-hidden="true"><span class="icon-mask icon-mask--camera"></span></span>':""}</span>`
        :photo?`<span class="sharesheet__swatch is-add"><span class="icon-mask icon-mask--camera" aria-hidden="true"></span></span>`
        :`<span class="sharesheet__swatch is-${g}"></span>`;
      return `<button type="button" class="sharesheet__ground" role="radio" data-ground="${g}" aria-checked="${on}" tabindex="${on?0:-1}">${swatch}<span>${esc(label)}</span></button>`}).join("");
    // Rebuilding the swatches keeps the keyboard where it was.
    if(focused)grounds.querySelector(`[data-ground="${focused}"]`)?.focus({preventScroll:true})}
  const records=$("#shareRecords"),recordRow=$("#shareRecordRow");
  const showRecords=st.summary.prs.length>=2&&["hero","badge"].includes(template);
  if(recordRow)recordRow.hidden=!showRecords;
  if(records){
    const focusedRecord=document.activeElement?.closest?.("#shareRecords [data-record]")?.dataset.record;
    records.innerHTML=showRecords?st.summary.prs.map((pr,i)=>{
      const on=i===(st.summary.leadIndex||0);
      return `<button type="button" class="pchip ${on?"is-active":""}" role="radio" data-record="${i}" aria-checked="${on}" tabindex="${on?0:-1}">${on?'<span class="icon-mask icon-mask--check icon-mask--sm" aria-hidden="true"></span>':""}${esc(liftDisplayName(pr.name,pr.liftKey))}</button>`}).join(""):"";
    if(focusedRecord)records.querySelector(`[data-record="${focusedRecord}"]`)?.focus({preventScroll:true})}
  const note=$("#shareCardSheet .sharesheet__note");if(note)note.textContent=t(ground==="photo"?"share.photo_note":"share.note");
  window.RepForgeMotion?.syncNativeControls?.($("#shareCardSheet"))}
/** Everything the card in view is drawn from. Share and Save hand over the file only while it matches. */
const shareViewKey=st=>{const template=shareTemplate(st);
  return JSON.stringify([template,st.size,shareGroundFor(st,template),st.photoSerial,st.summary.leadIndex||0,shareEditsFor(st,template)])};
function syncShareAvailability(st){
  const ready=!!st.file&&st.fileKey===shareViewKey(st);
  const share=$("#shareCardShare"),save=$("#shareCardSave");
  if(share)share.disabled=!ready;if(save)save.disabled=!ready}
/** Makes the PNG for the card in view. Any newer view wins over a slower older encode, and until the file matches
 *  the card in view Share and Save wait: they never hand over a different card. */
async function makeShareFile(){
  const st=shareSheet;if(!st)return;
  const token=++st.token,template=shareTemplate(st),key=shareViewKey(st);
  syncShareAvailability(st);
  const canvas=$$("#shareRail .sharesheet__slide")[st.index]?.querySelector("canvas");
  if(!canvas)return;
  const blob=await TauriferShareCards.toBlob(canvas);
  if(shareSheet!==st||token!==st.token||key!==shareViewKey(st)||!blob)return;
  if(st.url)URL.revokeObjectURL(st.url);
  st.url=URL.createObjectURL(blob);
  st.file=new File([blob],shareFileName(st,template),{type:"image/png"});
  st.fileTemplate=template;st.fileKey=key;st.bytes=blob.size;
  syncShareAvailability(st)}
function openShareSheet(opener,{summary:given=null,origin="summary"}={}){
  const s=given||host.sessionSummaryCurrent(),sheet=$("#shareCardSheet"),scrim=$("#shareCardScrim");
  if(!s||!sheet||!window.TauriferShareCards)return;
  const model=shareCardModel(s),templates=shareTemplates(model);
  const first=origin==="summary"?shareCardInView():"hero";
  shareSheet={summary:s,origin,model,templates,index:Math.max(0,templates.indexOf(first)),size:"story",ground:"dark",
    edits:{},drawn:{},token:0,photoToken:0,photoSerial:0,url:"",file:null,fileKey:"",photo:null,thumb:"",mark:null,editor:null};
  // Without file sharing (desktop Firefox, some web views) the image is saved instead: Save leads.
  const canShare=shareCanFiles(),share=$("#shareCardShare"),save=$("#shareCardSave");
  if(share){share.hidden=!canShare;share.classList.toggle("hidden",!canShare)}
  if(save){save.classList.toggle("btn--cta",!canShare);save.classList.toggle("btn--noarrow",!canShare);save.classList.toggle("btn--steel",canShare)}
  syncShareAvailability(shareSheet);
  document.body.classList.add("is-sheet-open");
  // The summary steps aside while the sheet is up and comes back when it closes.
  openModal(sheet,{handoff:true,initialFocus:$("#shareCardClose"),returnFocus:opener,
    onEscape:()=>shareSheet?.editor?closeShareEditor(false):closeShareSheet(),scrim,delayHide:reducedMotion()?0:280});
  // The finish screen stays in view under the sheet, out of reach, as a sheet's page does.
  const summary=origin==="summary"?$("#sessionSummary"):null;
  if(summary){summary.hidden=false;summary.classList.remove("hidden");summary.classList.add("is-under-sheet");summary.inert=true}
  const st=shareSheet;
  $("#shareRail")?.setAttribute("aria-roledescription",t("share.carousel"));
  requestAnimationFrame(()=>{sheet.classList.add("is-open");scrim?.classList.add("is-open")});
  Promise.all([TauriferShareCards.ready(),loadShareMark()]).then(([,mark])=>{
    if(shareSheet!==st)return;
    st.mark=mark;paintShareRow()})}
function closeShareSheet(){
  const sheet=$("#shareCardSheet"),st=shareSheet;
  if(!sheet||!st)return Promise.resolve(false);
  if(st.editor)closeShareEditor(false);
  shareSheet=null;
  releaseSharePhoto(st);
  const input=$("#sharePhotoInput");if(input)input.value="";
  const rail=$("#shareRail");if(rail)rail.replaceChildren();
  const summary=$("#sessionSummary");
  return closeModal(sheet).then(()=>{
    // From History the sheet closes back to the session's page, focus on its Share.
    if(st.origin==="history"){if(st.url)setTimeout(()=>URL.revokeObjectURL(st.url),60000);return}
    if(summary){summary.inert=false;summary.classList.remove("is-under-sheet")}
    if(st.url)setTimeout(()=>URL.revokeObjectURL(st.url),60000);
    if(host.sessionSummaryCurrent()!==st.summary){if(summary&&!host.activeModal()){summary.hidden=true;summary.classList.add("hidden")}return}
    afterModalSettles(()=>{openModal($("#sessionSummary"),{initialFocus:()=>$("#sumShare"),onEscape:()=>closeSessionSummary()})})})}
function shareCardSave(){
  const st=shareSheet;if(!st?.url)return;
  const a=document.createElement("a");a.href=st.url;a.download=st.file.name;a.hidden=true;
  document.body.append(a);a.click();a.remove();
  toast(t("share.saved"))}
function shareCardShare(){
  const st=shareSheet;if(!st?.file)return;
  const data={files:[st.file]};
  if(!(navigator.canShare?.(data)))return shareCardSave();
  // The lifter closing the system sheet is not an error.
  return navigator.share(data).catch(()=>{})}

/* -- The editor: the card in view, adjusted inside the sheet. One finger moves, two pinch; Cancel discards. -- */
function openShareEditor(){
  const st=shareSheet;if(!st||st.editor)return;
  const template=shareTemplate(st),ground=shareGroundFor(st,template),hit=st.drawn[template]?.hit||null;
  // Over a photo every card offers Darken photo: the full-bleed cards' scrim, the stickers' light dim.
  st.editor={template,edits:structuredClone(shareEditsFor(st,template)),hit,shade:ground==="photo",pointers:new Map(),gesture:null,raf:0};
  const ed=$("#shareEditor"),frame=$("#shareEditFrame");
  frame.classList.toggle("is-clear",ground==="clear");frame.classList.toggle("is-fixed",!hit);
  frame.dataset.ratio=st.size;
  $("#shareEditHint").textContent=t(!hit?"share.edit_fixed":hit.axis==="xy"?"share.edit_hint_move":"share.edit_hint_y");
  const sizeRow=$("#shareEditSizeRow");if(sizeRow){sizeRow.hidden=!hit;sizeRow.classList.toggle("hidden",!hit)}
  if(hit){const range=$("#shareEditSize");range.min=hit.range[0];range.max=hit.range[1]}
  const shadeRow=$("#shareEditShadeRow");if(shadeRow){shadeRow.hidden=!st.editor.shade;shadeRow.classList.toggle("hidden",!st.editor.shade)}
  ed.hidden=false;ed.classList.remove("hidden");
  // The sheet under the editor is out of reach until it closes, and, once the editor covers it, out of the Tab loop.
  const under=$$("#shareCardSheet > :not(#shareEditor)");
  under.forEach(el=>{el.inert=true});
  st.editor.cover=setTimeout(()=>{if(shareSheet?.editor)under.forEach(el=>{el.style.visibility="hidden"})},reducedMotion()?0:340);
  // The card fills the stage the tools leave, in its format's shape.
  const stage=ed.querySelector(".sharedit__stage"),ratio=st.size==="story"?9/16:1;
  const h=Math.min(stage.clientHeight-46,(stage.clientWidth-40)/ratio);
  Object.assign(frame.style,{width:`${Math.round(h*ratio)}px`,height:`${Math.round(h)}px`});
  requestAnimationFrame(()=>{ed.classList.add("is-open");paintShareEditor();$("#shareEditDone")?.focus({preventScroll:true})})}
function closeShareEditor(commit){
  const st=shareSheet,ed=$("#shareEditor");if(!st?.editor)return;
  const{template,edits}=st.editor;
  cancelAnimationFrame(st.editor.raf);clearTimeout(st.editor.cover);
  st.editor=null;
  ed.classList.remove("is-open");ed.hidden=true;ed.classList.add("hidden");
  $("#shareEditFrame")?.replaceChildren();
  $$("#shareCardSheet > :not(#shareEditor)").forEach(el=>{el.inert=false;el.style.visibility=""});
  if(commit){st.edits[shareEditKey(st,template)]=edits;paintShareRow()}
  $("#shareCardEdit")?.focus({preventScroll:true})}
function paintShareEditor(){
  const st=shareSheet,ed=st?.editor,frame=$("#shareEditFrame");if(!ed||!frame)return;
  const out=renderShareCard(st,ed.template,ed.edits);if(!out)return;
  // The stored offset follows where the renderer put the content, so a drag past an edge leaves no dead zone.
  if(out.drawn.hit){ed.edits.offset={...out.drawn.hit.offset};ed.hit=out.drawn.hit}
  out.canvas.setAttribute("aria-hidden","true");
  const box=frame.querySelector(".sharedit__box")||Object.assign(document.createElement("div"),{className:"sharedit__box"});
  frame.replaceChildren(out.canvas,box);
  if(ed.hit){
    const k=frame.clientWidth/out.canvas.width,h=ed.hit,left=Math.max(1,h.x*k-5),top=Math.max(1,h.y*k-5);
    Object.assign(box.style,{left:`${left}px`,top:`${top}px`,width:`${Math.min(frame.clientWidth-1,(h.x+h.w)*k+5)-left}px`,height:`${Math.min(frame.clientHeight-1,(h.y+h.h)*k+5)-top}px`})}
  const range=$("#shareEditSize");if(range)range.value=String(ed.edits.scale);
  const shade=$("#shareEditShade");if(shade)shade.setAttribute("aria-checked",String(ed.edits.shade!==false));
  const reset=$("#shareEditReset");
  if(reset)reset.disabled=ed.edits.scale===1&&ed.edits.shade!==false&&!ed.edits.offset.x&&!ed.edits.offset.y}
function scheduleShareEditor(){const ed=shareSheet?.editor;if(ed&&!ed.raf)ed.raf=requestAnimationFrame(()=>{if(shareSheet?.editor===ed){ed.raf=0;paintShareEditor()}})}
function startShareGesture(ed){
  const frame=$("#shareEditFrame"),canvas=frame.querySelector("canvas"),points=[...ed.pointers.values()];
  ed.gesture=points.length>=2?{kind:"pinch",d0:Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y)||1,s0:ed.edits.scale}
    :{kind:"move",x0:points[0].x,y0:points[0].y,base:{...ed.edits.offset},k:canvas.width/frame.clientWidth}}
function bindShareEditor(){
  const frame=$("#shareEditFrame");if(!frame)return;
  const releaseCapture=pointerId=>{
    try{if(frame.hasPointerCapture?.(pointerId))frame.releasePointerCapture(pointerId)}catch{}};
  frame.addEventListener("pointerdown",event=>{
    const ed=shareSheet?.editor;if(!ed?.hit||event.button!==0)return;
    event.preventDefault();
    try{frame.setPointerCapture?.(event.pointerId)}catch{}
    if(!ed.pointers.size)ed.gestureSnapshot=structuredClone(ed.edits);
    ed.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    frame.classList.add("is-active");startShareGesture(ed)});
  frame.addEventListener("pointermove",event=>{
    const ed=shareSheet?.editor;if(!ed?.gesture||!ed.pointers.has(event.pointerId))return;
    ed.pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    const points=[...ed.pointers.values()],g=ed.gesture,[lo,hi]=ed.hit.range;
    if(g.kind==="pinch"&&points.length>=2)ed.edits.scale=Math.max(lo,Math.min(hi,g.s0*Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y)/g.d0));
    else if(g.kind==="move")ed.edits.offset={x:ed.hit.axis==="xy"?g.base.x+(event.clientX-g.x0)*g.k:0,y:g.base.y+(event.clientY-g.y0)*g.k};
    scheduleShareEditor()});
  frame.addEventListener("pointerup",event=>{
    releaseCapture(event.pointerId);
    const ed=shareSheet?.editor;if(!ed||!ed.pointers.delete(event.pointerId))return;
    if(ed.pointers.size)startShareGesture(ed);
    else{ed.gesture=null;ed.gestureSnapshot=null;frame.classList.remove("is-active")}});
  frame.addEventListener("pointercancel",event=>{
    releaseCapture(event.pointerId);
    const ed=shareSheet?.editor;if(!ed||!ed.pointers.has(event.pointerId))return;
    const snap=ed.gestureSnapshot;
    ed.pointers.clear();ed.gesture=null;ed.gestureSnapshot=null;frame.classList.remove("is-active");
    if(snap){ed.edits=snap;paintShareEditor()}});
  frame.addEventListener("lostpointercapture",event=>{
    const ed=shareSheet?.editor;if(!ed||!ed.pointers.has(event.pointerId))return;
    ed.pointers.clear();ed.gesture=null;ed.gestureSnapshot=null;frame.classList.remove("is-active")});
  $("#shareEditSize")?.addEventListener("input",event=>{const ed=shareSheet?.editor;if(!ed)return;ed.edits.scale=+event.target.value;scheduleShareEditor()});
  $("#shareEditShade")?.addEventListener("click",()=>{const ed=shareSheet?.editor;if(!ed)return;ed.edits.shade=ed.edits.shade===false;paintShareEditor()});
  $("#shareEditReset")?.addEventListener("click",()=>{const ed=shareSheet?.editor;if(!ed)return;ed.edits=structuredClone(SHARE_EDIT_DEFAULT);paintShareEditor()});
  $("#shareEditCancel")?.addEventListener("click",()=>closeShareEditor(false));
  $("#shareEditDone")?.addEventListener("click",()=>closeShareEditor(true))}
function bindShareSheet(){
  const on=(id,fn)=>{const el=$(id);if(el)el.onclick=fn};
  on("#shareCardClose",()=>closeShareSheet());on("#shareCardScrim",()=>closeShareSheet());
  on("#shareCardShare",()=>shareCardShare());on("#shareCardSave",()=>shareCardSave());
  on("#shareCardEdit",()=>openShareEditor());
  $("#shareCardSize")?.addEventListener("change",event=>{
    const st=shareSheet;if(!st)return;st.size=event.target.value==="square"?"square":"story";paintShareRow()});
  const rail=$("#shareRail");
  if(rail){
    let settle=0;
    rail.addEventListener("scroll",()=>{
      const st=shareSheet;if(!st)return;
      const slide=rail.querySelector(".sharesheet__slide"),step=(slide?.offsetWidth||1)+16,i=Math.round(rail.scrollLeft/step);
      // A new card in view voids any encode still running for the last one.
      if(i!==st.index&&i>=0&&i<st.templates.length){st.index=i;st.token++;syncShareControls(st);syncShareAvailability(st)}
      clearTimeout(settle);settle=setTimeout(()=>{if(shareSheet===st&&st.fileKey!==shareViewKey(st))makeShareFile()},120)},{passive:true});
    // The keyboard moves through the cards as a swipe does: arrows, Home and End.
    rail.addEventListener("keydown",event=>{
      const st=shareSheet;if(!st)return;
      const last=st.templates.length-1,to={ArrowRight:st.index+1,ArrowLeft:st.index-1,Home:0,End:last}[event.key];
      if(to===undefined)return;
      event.preventDefault();
      const slide=rail.querySelector(".sharesheet__slide");
      rail.scrollTo({left:Math.max(0,Math.min(last,to))*((slide?.offsetWidth||0)+16),behavior:reducedMotion()?"auto":"smooth"})});
    // A tap on a neighbouring card brings it into view.
    rail.addEventListener("click",event=>{
      const st=shareSheet,slide=event.target.closest(".sharesheet__slide");if(!st||!slide)return;
      const i=[...rail.children].indexOf(slide);
      if(i!==st.index)rail.scrollTo({left:i*(slide.offsetWidth+16),behavior:reducedMotion()?"auto":"smooth"})})}
  $("#shareRecords")?.addEventListener("keydown",event=>{
    const buttons=$$("#shareRecords [data-record]"),i=buttons.indexOf(document.activeElement);
    const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[event.key];
    if(i<0||!step)return;
    event.preventDefault();buttons[(i+step+buttons.length)%buttons.length].focus()});
  $("#shareRecords")?.addEventListener("click",event=>{
    const st=shareSheet,button=event.target.closest("[data-record]");if(!st||!button)return;
    const index=Number(button.dataset.record);if(!st.summary.prs[index])return;
    st.summary.leadIndex=index;
    st.summary.lead=summaryLeadCard(st.summary.prs,st.summary.liftGroups,index);
    st.model=shareCardModel(st.summary);
    paintShareRow();paintSummaryCards(st.summary)});
  $("#shareGrounds")?.addEventListener("keydown",event=>{
    const buttons=$$("#shareGrounds [data-ground]"),i=buttons.indexOf(document.activeElement);
    const step={ArrowRight:1,ArrowDown:1,ArrowLeft:-1,ArrowUp:-1}[event.key];
    if(i<0||!step)return;
    event.preventDefault();buttons[(i+step+buttons.length)%buttons.length].focus()});
  $("#shareGrounds")?.addEventListener("click",event=>{
    const st=shareSheet,button=event.target.closest(".sharesheet__ground");if(!st||!button)return;
    const ground=button.dataset.ground,current=shareGroundFor(st,shareTemplate(st));
    // Photo with no picture yet, or tapped again, goes to the picker inside the same tap.
    if(ground==="photo"&&(!st.photo||current==="photo")){st.photoToken++;pickSharePhoto();return}
    // An explicit choice wins over a photo still being decoded.
    st.photoToken++;st.ground=ground;paintShareRow()});
  const input=$("#sharePhotoInput");
  if(input)input.addEventListener("change",async()=>{
    const st=shareSheet,file=input.files?.[0];
    input.value="";
    if(!st||!file)return;
    const token=++st.photoToken,photo=await decodeSharePhoto(file);
    if(shareSheet!==st||token!==st.photoToken){releaseSharePhoto({photo});return}
    if(!photo)return toast(t("share.photo_error"),{placement:"top"});
    releaseSharePhoto(st);st.photo=photo;st.photoSerial++;
    const thumb=document.createElement("canvas"),r=96/Math.min(photo.width,photo.height);
    thumb.width=thumb.height=96;thumb.getContext("2d").drawImage(photo,(96-photo.width*r)/2,(96-photo.height*r)/2,photo.width*r,photo.height*r);
    st.thumb=thumb.toDataURL("image/jpeg",0.8);
    st.ground="photo";paintShareRow()});
  bindShareEditor()}
window.__repforgeShareSheet={state:()=>{
  const st=shareSheet;if(!st)return null;
  const template=shareTemplate(st);
  return{template,templates:[...st.templates],index:st.index,size:st.size,ground:shareGroundFor(st,template),lead:st.model.lead.kind,
    stats:st.model.stats.map(stat=>stat.key),row:st.model.row.map(stat=>stat.key),progress:!!st.model.progress,
    edits:structuredClone(st.edits),drawn:st.drawn[template]||null,fileTemplate:st.fileTemplate||null,
    file:st.file?{name:st.file.name,type:st.file.type,size:st.file.size}:null,
    photo:st.photo?{width:st.photo.width,height:st.photo.height}:null,
    editor:st.editor?{template:st.editor.template,edits:structuredClone(st.editor.edits),hit:st.editor.hit,shade:st.editor.shade}:null,
    shareDisabled:!!$("#shareCardShare")?.disabled,saveDisabled:!!$("#shareCardSave")?.disabled}}};
    return { openShareSheet, summaryCardsHtml, paintSummaryCards, mount: bindShareSheet };
  }

  root.TauriferShareCards = Object.freeze({ ready, render, toBlob, SIZES, TEMPLATES, GROUNDS, OFFERS, create });
})(typeof window !== "undefined" ? window : globalThis);
