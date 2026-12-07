// Shared helpers for cut-scene mock-up frames (Canvas 2D stills).
// These are concept frames only; the game renders cut-scenes in Three.js (ADR 0002).
'use strict';

const W = 1920, H = 1080, BAR = 138; // 2.39:1 letterbox inside 16:9

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setup() {
  const c = document.getElementById('c');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  return g;
}

function stars(g, r, n, tint) {
  for (let i = 0; i < n; i++) {
    const x = r() * W, y = r() * H;
    const m = Math.pow(r(), 6);
    const a = 0.25 + m * 0.75;
    const rad = 0.4 + m * 1.6;
    g.fillStyle = tint ? tint(r, a) : `rgba(220,230,255,${a})`;
    g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    if (m > 0.55) glow(g, x, y, rad * 7, 'rgba(200,220,255,0.25)');
  }
}

function glow(g, x, y, r, color, mid) {
  const gr = g.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, color);
  if (mid) gr.addColorStop(mid[0], mid[1]);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.save(); g.globalCompositeOperation = 'lighter';
  g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.restore();
}

function nebula(g, r, blobs, colors) {
  g.save(); g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < blobs; i++) {
    const x = r() * W, y = r() * H, rad = 150 + r() * 500;
    const col = colors[Math.floor(r() * colors.length)];
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
  }
  g.restore();
}

function streak(g, x1, y1, x2, y2, w, color, core) {
  g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
  g.strokeStyle = color; g.lineWidth = w * 4; g.globalAlpha = 0.25;
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  g.globalAlpha = 1; g.lineWidth = w; g.strokeStyle = core || color;
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  g.restore();
}

function vignette(g, strength, color) {
  const gr = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 1.05);
  gr.addColorStop(0, 'rgba(0,0,0,0)');
  gr.addColorStop(1, color || `rgba(0,0,0,${strength})`);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
}

function grain(g, r, amount) {
  const img = g.getImageData(0, BAR, W, H - 2 * BAR);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amount;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, BAR);
}

function letterbox(g, tag, speaker, line, speakerColor) {
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, BAR); g.fillRect(0, H - BAR, W, BAR);
  g.font = '500 18px Bahnschrift, "Segoe UI", sans-serif';
  g.fillStyle = 'rgba(160,180,195,0.55)';
  g.textAlign = 'left';
  g.fillText(tag, 60, BAR - 20);
  g.textAlign = 'center';
  g.font = '600 20px Bahnschrift, "Segoe UI", sans-serif';
  g.fillStyle = speakerColor;
  g.fillText(speaker, W / 2, H - BAR + 52);
  g.font = '400 34px Bahnschrift, "Segoe UI", sans-serif';
  g.fillStyle = '#e8eef2';
  g.fillText(line, W / 2, H - BAR + 94);
  g.textAlign = 'left';
}

function lerp(a, b, t) { return a + (b - a) * t; }
