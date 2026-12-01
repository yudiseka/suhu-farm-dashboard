'use strict';

/**
 * Normalisasi & validasi layout lahan 3D Rencang Farm.
 * Catatan penting: ini adalah PENCATAAN spasial (Tahap 1), bukan data ukur.
 * Setiap plot wajib menyimpan status verified=false sampai diukur lapangan.
 */

const SHAPES = ['petak', 'lingkaran', 'kolam', 'kandang', 'jalur', 'polygon'];
const LINES = ['tanaman', 'ternak', 'ikan', 'infrastruktur', 'lain'];
const STATUSES = ['rencana', 'aktif', 'selesai', 'tidak_aktif'];

function num(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function txt(value, max = 120) {
  if (value === undefined || value === null) return '';
  return String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function normalizePlot(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = txt(raw.id, 60);
  const name = txt(raw.name, 80);
  if (!name) return null;

  // Titik-titik sudut dalam meter, relatif terhadap patok (0,0) lahan.
  let points = [];
  if (Array.isArray(raw.points)) {
    points = raw.points.slice(0, 40).map((p) => ({
      x: Math.round(num(p && p.x, 0, -500, 500) * 100) / 100,
      z: Math.round(num(p && p.z, 0, -500, 500) * 100) / 100
    }));
  }

  const shape = SHAPES.includes(raw.shape) ? raw.shape : 'petak';
  // Untuk bentuk simple, jika titik belum ada, pakai ukuran default.
  if (points.length < 3 && shape !== 'polygon') {
    const w = num(raw.width, 10, 0.5, 300);
    const d = num(raw.depth, 10, 0.5, 300);
    const pts = [
      { x: -w / 2, z: -d / 2 },
      { x: w / 2, z: -d / 2 },
      { x: w / 2, z: d / 2 },
      { x: -w / 2, z: d / 2 }
    ];
    if (shape === 'lingkaran' || shape === 'kolam') {
      // Kolam/kandang direpresentasikan sebagai bounding box; renderer yang bulatkan.
      points = pts;
    } else {
      points = pts;
    }
  }

  return {
    id: id || `plot-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    shape,
    line: LINES.includes(raw.line) ? raw.line : 'tanaman',
    status: STATUSES.includes(raw.status) ? raw.status : 'rencana',
    color: /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : null,
    verified: Boolean(raw.verified),
    // Ukuran/disimpan juga untuk keperluan hitung luas & tampilan panel.
    width: Math.round(num(raw.width, 10, 0.5, 300) * 100) / 100,
    depth: Math.round(num(raw.depth, 10, 0.5, 300) * 100) / 100,
    height: Math.round(num(raw.height, 0.3, 0, 30) * 100) / 100,
    points,
    note: txt(raw.note, 400),
    plan: txt(raw.plan, 400),
    structure: txt(raw.structure, 200),
    createdAt: raw.createdAt || new Date().toISOString()
  };
}

function normalizeLayout(raw) {
  const base = {
    version: 1,
    updatedAt: null,
    updatedBy: 'dashboard',
    plots: [],
    notes: '',
    source: 'rencana_belum_diukur' // berubah jadi 'diukur_lapangan' setelah verifikasi
  };
  if (!raw || typeof raw !== 'object') return base;
  const plots = Array.isArray(raw.plots)
    ? raw.plots.map(normalizePlot).filter(Boolean).slice(0, 200)
    : [];
  return {
    version: 1,
    updatedAt: raw.updatedAt || null,
    updatedBy: txt(raw.updatedBy, 40) || 'dashboard',
    plots,
    notes: txt(raw.notes, 1000),
    source: raw.source === 'diukur_lapangan' ? 'diukur_lapangan' : 'rencana_belum_diukur'
  };
}

// Luas polygon via shoelace, dalam m² (titik dalam meter).
function areaOf(plot) {
  const p = plot.points || [];
  if (p.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const j = (i + 1) % p.length;
    a += p[i].x * p[j].z - p[j].x * p[i].z;
  }
  return Math.abs(a) / 2;
}

module.exports = { normalizeLayout, normalizePlot, areaOf, SHAPES, LINES, STATUSES };
