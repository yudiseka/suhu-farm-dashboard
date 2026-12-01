/* =========================================================================
 * PETA LAHAN 3D — Rencang Farm
 * Tahap 1: pencatatan spasial (bukan sensor/otomasi).
 * Semua angka di sini adalah RENCANA/BELUM DIUKUR sampai diverifikasi lapangan.
 * ========================================================================= */
'use strict';

// Diekspos eksplisit ke window agar bisa dipanggil dari index.html (window.Peta3D)
// dan skrip lain. const/let di top-level script tidak otomatis jadi properti window.
window.Peta3D = (() => {
  let scene, camera, renderer, controls, grid, raycaster, pointer;
  let plotGroup, selectionRing, ghost;
  let container, canvasWrap, animFrame;
  let layout = null;
  let selectedId = null;
  let mode = 'select'; // select | add | move
  let navMode = 'rotate'; // rotate | pan (arah klik kiri kamera)
  let addShape = 'petak';
  let dragging = null;
  let dragOffset = { x: 0, z: 0 };
  let initialized = false;

  const LINE_COLORS = {
    tanaman: 0x2f9e44,
    ternak: 0xe8590c,
    ikan: 0x1c7ed6,
    infrastruktur: 0x868e96,
    lain: 0x7048e8
  };
  const SHAPE_LABEL = {
    petak: 'Petak / bedengan',
    lingkaran: 'Lingkaran',
    kolam: 'Kolam (oval)',
    kandang: 'Kandang',
    jalur: 'Jalur / jalan',
    polygon: 'Poligon bebas'
  };

  function fmt(n) { return Number(n || 0).toFixed(2); }

  // Luas polygon (shoelace) dari array {x,z} meter.
  function areaOfPoints(points) {
    if (!points || points.length < 3) return 0;
    let a = 0;
    for (let i = 0; i < points.length; i++) {
      const j = (i + 1) % points.length;
      a += points[i].x * points[j].z - points[j].x * points[i].z;
    }
    return Math.abs(a) / 2;
  }

  function defaultPoints(shape, width, depth) {
    const w = width || 10, d = depth || 10;
    if (shape === 'jalur') {
      return [
        { x: -w / 2, z: -Math.min(1, d / 2) },
        { x: w / 2, z: -Math.min(1, d / 2) },
        { x: w / 2, z: Math.min(1, d / 2) },
        { x: -w / 2, z: Math.min(1, d / 2) }
      ];
    }
    return [
      { x: -w / 2, z: -d / 2 }, { x: w / 2, z: -d / 2 },
      { x: w / 2, z: d / 2 }, { x: -w / 2, z: d / 2 }
    ];
  }

  function centroid(points) {
    if (!points || !points.length) return { x: 0, z: 0 };
    let sx = 0, sz = 0;
    points.forEach(p => { sx += p.x; sz += p.z; });
    return { x: sx / points.length, z: sz / points.length };
  }

  function translate(points, dx, dz) {
    return points.map(p => ({ x: p.x + dx, z: p.z + dz }));
  }

  // ---------- inisialisasi three.js ----------
  function init() {
    if (initialized) return;
    container = document.getElementById('peta3dCanvas');
    if (!container || typeof THREE === 'undefined') return;

    const w = container.clientWidth || 800;
    const h = container.clientHeight || 520;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xeaf6f7);
    scene.fog = new THREE.Fog(0xeaf6f7, 120, 320);

    camera = new THREE.PerspectiveCamera(50, w / h, 0.1, 1000);
    camera.position.set(38, 42, 52);

    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2.08; // tidak bisa melihat dari bawah tanah
    controls.minDistance = 8;
    controls.maxDistance = 220;
    controls.target.set(0, 0, 0);

    // Navigasi eksplisit: klik kiri = putar, kanan = geser, wheel = zoom.
    // Bisa diubah lewat tombol "Putar"/"Geser" di kanvas (setNavMode).
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.PAN
    };
    // Sentuh: 1 jari = putar, 2 jari = geser + zoom (pinch)
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN
    };
    // Cegah menu kanan browser saat geser dengan tombol kanan
    renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

    scene.add(new THREE.HemisphereLight(0xffffff, 0x9fb8ad, 0.95));
    const sun = new THREE.DirectionalLight(0xfff6e5, 0.85);
    sun.position.set(40, 70, 30);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.left = -120; sun.shadow.camera.right = 120;
    sun.shadow.camera.top = 120; sun.shadow.camera.bottom = -120;
    scene.add(sun);

    // Bidang tanah
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ color: 0xdfeadf, roughness: 1 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    ground.name = 'ground';
    scene.add(ground);

    grid = new THREE.GridHelper(400, 80, 0x9dc9b8, 0xc3ded4);
    grid.position.y = 0.01;
    scene.add(grid);

    // Sumbu / patok 0,0
    const axes = new THREE.AxesHelper(6);
    axes.position.y = 0.05;
    scene.add(axes);

    plotGroup = new THREE.Group();
    scene.add(plotGroup);

    // Cincin seleksi
    selectionRing = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 0.78, 32),
      new THREE.MeshBasicMaterial({ color: 0x0d9488, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
    );
    selectionRing.rotation.x = -Math.PI / 2;
    selectionRing.position.y = 0.15;
    selectionRing.visible = false;
    scene.add(selectionRing);

    // Hantom preview saat mode tambah
    ghost = new THREE.Mesh(
      new THREE.BoxGeometry(1, 0.2, 1),
      new THREE.MeshBasicMaterial({ color: 0x0d9488, transparent: true, opacity: 0.4, wireframe: true })
    );
    ghost.visible = false;
    scene.add(ghost);

    raycaster = new THREE.Raycaster();
    pointer = new THREE.Vector2();

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('resize', onResize);

    initialized = true;
    animate();
  }

  function onResize() {
    if (!container || !renderer || !camera) return;
    const w = container.clientWidth, h = container.clientHeight;
    if (!w || !h) return;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  function animate() {
    animFrame = requestAnimationFrame(animate);
    controls.update();
    renderer.render(scene, camera);
  }

  // ---------- konversi plot -> mesh ----------
  function meshForPlot(plot) {
    const pts = (plot.points && plot.points.length >= 3)
      ? plot.points : defaultPoints(plot.shape, plot.width, plot.depth);
    const c = centroid(pts);
    let geometry;

    if (plot.shape === 'lingkaran' || plot.shape === 'kolam') {
      const rx = Math.max(0.5, (plot.width || 10) / 2);
      const rz = Math.max(0.5, (plot.depth || 10) / 2);
      geometry = new THREE.CylinderGeometry(rx, rx, 0.35, 40, 1);
      geometry.scale(1, 1, rz / rx);
    } else if (plot.shape === 'kandang') {
      geometry = new THREE.BoxGeometry(Math.max(0.5, plot.width || 10), 0.5, Math.max(0.5, plot.depth || 10));
    } else {
      // Bangun polygon dari titik (XZ), beri tinggi sesuai plot.height
      const shape2 = new THREE.Shape();
      pts.forEach((p, i) => {
        const x = p.x - c.x, z = p.z - c.z;
        if (i === 0) shape2.moveTo(x, -z); else shape2.lineTo(x, -z);
      });
      shape2.closePath();
      const h = Math.max(0.05, plot.height || 0.3);
      geometry = new THREE.ExtrudeGeometry(shape2, { depth: h, bevelEnabled: false });
      geometry.rotateX(Math.PI / 2);
      geometry.translate(0, h, 0);
    }

    const color = plot.color
      ? parseInt(plot.color.replace('#', ''), 16)
      : (LINE_COLORS[plot.line] || 0x2f9e44);
    const mat = new THREE.MeshStandardMaterial({
      color, roughness: 0.85, metalness: 0.02,
      transparent: plot.status === 'rencana', opacity: plot.status === 'rencana' ? 0.72 : 1
    });
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(c.x, 0, c.z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.plotId = plot.id;

    // Garis tepi
    const edgeGeo = new THREE.EdgesGeometry(geometry, 20);
    const edge = new THREE.LineSegments(edgeGeo, new THREE.LineBasicMaterial({ color: 0x1b4332, transparent: true, opacity: 0.55 }));
    edge.position.copy(mesh.position);
    mesh.userData.edge = edge;
    return mesh;
  }

  function clearPlots() {
    if (!plotGroup) return;
    while (plotGroup.children.length) {
      const m = plotGroup.children.pop();
      if (m.geometry) m.geometry.dispose();
      if (m.material) m.material.dispose();
      if (m.userData && m.userData.edge) {
        if (m.userData.edge.geometry) m.userData.edge.geometry.dispose();
        if (m.userData.edge.material) m.userData.edge.material.dispose();
      }
    }
  }

  function renderPlots() {
    if (!layout || !plotGroup) return;
    clearPlots();
    layout.plots.forEach(p => {
      const mesh = meshForPlot(p);
      plotGroup.add(mesh);
      if (mesh.userData.edge) plotGroup.add(mesh.userData.edge);
    });
    highlightSelection();
  }

  function highlightSelection() {
    if (!selectionRing) return;
    const p = getSelected();
    if (!p || !p.points || !p.points.length) { selectionRing.visible = false; return; }
    const c = centroid(p.points);
    const span = Math.max(p.width || 4, p.depth || 4);
    selectionRing.scale.setScalar(Math.max(0.8, span / 2 + 1));
    selectionRing.position.set(c.x, 0.18, c.z);
    selectionRing.visible = true;
  }

  // ---------- interaksi mouse ----------
  function setPointer(e) {
    const r = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
  }

  function groundPoint(e) {
    setPointer(e);
    const hits = raycaster.intersectObjects(scene.children, true);
    const g = hits.find(h => h.object.name === 'ground');
    return g ? g.point : null;
  }

  function onPointerDown(e) {
    if (e.button !== 0) return;
    const gp = groundPoint(e);
    if (!gp) return;

    if (mode === 'add') {
      addPlotAt(gp.x, gp.z);
      return;
    }
    if (mode === 'move') {
      const hit = pickPlot(e);
      if (hit) {
        selectedId = hit;
        const p = getSelected();
        const c = centroid(p.points);
        dragOffset = { x: gp.x - c.x, z: gp.z - c.z };
        dragging = hit;
        // Klik kiri sudah null di mode 'move'; matikan sementara juga
        // wheel/kanan agar tidak bentrok saat menarik plot (dipulihkan di onPointerUp).
        controls.enabled = false;
        syncSidebar();
      }
      return;
    }
    // select
    const hit = pickPlot(e);
    selectedId = hit || null;
    syncSidebar();
    highlightSelection();
  }

  function onPointerMove(e) {
    if (mode === 'move' && dragging) {
      const gp = groundPoint(e);
      if (!gp) return;
      const p = getSelected();
      if (!p) return;
      const nc = { x: gp.x - dragOffset.x, z: gp.z - dragOffset.z };
      const c = centroid(p.points);
      p.points = translate(p.points, nc.x - c.x, nc.z - c.z);
      renderPlots();
      return;
    }
    if (mode === 'add') {
      const gp = groundPoint(e);
      if (!gp) return;
      const w = parseFloat(document.getElementById('petaInputLebar')?.value) || 10;
      const d = parseFloat(document.getElementById('petaInputPanjang')?.value) || 10;
      ghost.scale.set(w, 1, d);
      ghost.position.set(Math.round(gp.x), 0.12, Math.round(gp.z));
      ghost.visible = true;
    } else {
      ghost.visible = false;
    }
  }

  function onPointerUp() {
    if (dragging) {
      dragging = null;
      controls.enabled = true; // pulihkan setelah drag plot selesai
      // Kembalikan kontrol kiri sesuai mode navigasi aktif
      controls.mouseButtons.LEFT = navMode === 'pan' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      controls.touches.ONE = (mode === 'move' || mode === 'add')
        ? null : (navMode === 'pan' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE);
      // Tandai perlu simpan
      markDirty(true);
      syncSidebar();
    }
  }

  function onDoubleClick(e) {
    const hit = pickPlot(e);
    if (hit) { selectPlot(hit); openEditor(); }
  }

  function pickPlot(e) {
    setPointer(e);
    const meshes = plotGroup.children.filter(c => c.userData && c.userData.plotId);
    const hits = raycaster.intersectObjects(meshes, false);
    return hits.length ? hits[0].object.userData.plotId : null;
  }

  // ---------- CRUD ----------
  function addPlotAt(x, z) {
    const name = (document.getElementById('petaInputNama')?.value || '').trim();
    if (!name) { alert('Isi nama plot dulu.'); return; }
    const w = Math.max(0.5, parseFloat(document.getElementById('petaInputLebar')?.value) || 10);
    const d = Math.max(0.5, parseFloat(document.getElementById('petaInputPanjang')?.value) || 10);
    const pts = translate(defaultPoints(addShape, w, d), Math.round(x), Math.round(z));
    const plot = {
      id: 'plot-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      name, shape: addShape,
      line: document.getElementById('petaInputLini')?.value || 'tanaman',
      status: 'rencana', verified: false,
      width: w, depth: d, height: 0.3,
      points: pts,
      note: '', plan: '', structure: '',
      createdAt: new Date().toISOString()
    };
    layout.plots.push(plot);
    selectedId = plot.id;
    document.getElementById('petaInputNama').value = '';
    renderPlots();
    renderSidebar();
    markDirty(true);
    updateStats();
  }

  function getSelected() {
    return layout && selectedId ? layout.plots.find(p => p.id === selectedId) : null;
  }

  function selectPlot(id) { selectedId = id; syncSidebar(); highlightSelection(); }

  function deleteSelected() {
    if (!selectedId) return;
    if (!confirm('Hapus plot ini dari rencana?')) return;
    layout.plots = layout.plots.filter(p => p.id !== selectedId);
    selectedId = null;
    ghost.visible = false;
    renderPlots(); renderSidebar(); updateStats(); markDirty(true);
  }

  // ---------- panel samping ----------
  function renderSidebar() {
    const list = document.getElementById('petaPlotList');
    const countEl = document.getElementById('petaPlotCount');
    if (countEl && layout) countEl.textContent = `(${layout.plots.length})`;
    if (!list || !layout) return;
    if (!layout.plots.length) {
      list.innerHTML = '<div class="text-xs text-slate-500 p-3 text-center">Belum ada plot. Pilih bentuk, isi nama & ukuran, lalu klik di kanvas untuk membuat plot pertama.</div>';
      return;
    }
    list.innerHTML = layout.plots.map(p => {
      const a = areaOfPoints(p.points);
      const color = p.color || '#' + (LINE_COLORS[p.line] || 0x2f9e44).toString(16).padStart(6, '0');
      return `<button onclick="Peta3D.selectPlot('${p.id}')" class="plot-item w-full text-left p-2.5 rounded-xl border transition ${p.id === selectedId ? 'border-teal-500 bg-teal-50' : 'border-slate-200 bg-white hover:border-teal-300'}" data-id="${p.id}">
        <div class="flex items-center gap-2">
          <span class="w-3 h-3 rounded-sm shrink-0" style="background:${color}"></span>
          <span class="text-xs font-semibold text-slate-800 truncate flex-1">${escapeHtml(p.name)}</span>
          ${p.verified ? '<span class="text-[9px] bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full">terukur</span>' : '<span class="text-[9px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded-full">rencana</span>'}
        </div>
        <div class="text-[10px] text-slate-500 mt-1 pl-5">${SHAPE_LABEL[p.shape] || p.shape} · ${fmt(a)} m²</div>
      </button>`;
    }).join('');
  }

  function syncSidebar() {
    document.querySelectorAll('.plot-item').forEach(el => {
      const on = el.dataset.id === selectedId;
      el.classList.toggle('border-teal-500', on);
      el.classList.toggle('bg-teal-50', on);
      el.classList.toggle('border-slate-200', !on);
    });
    const info = document.getElementById('petaSelectedInfo');
    const p = getSelected();
    if (!info) return;
    if (!p) {
      info.innerHTML = '<span class="text-slate-400">Klik plot di kanvas untuk memilih.</span>';
      return;
    }
    const a = areaOfPoints(p.points);
    info.innerHTML = `<div class="space-y-1">
      <div class="flex items-center justify-between"><span class="font-semibold text-slate-800">${escapeHtml(p.name)}</span><span class="text-[10px] px-1.5 py-0.5 rounded-full ${p.verified ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}">${p.verified ? 'Terverifikasi' : 'Belum diukur'}</span></div>
      <div class="text-[11px] text-slate-600">Luas hitung: <strong>${fmt(a)} m²</strong> · ${SHAPE_LABEL[p.shape] || p.shape} · ${p.line}</div>
      ${p.structure ? `<div class="text-[11px] text-slate-600">Struktur: ${escapeHtml(p.structure)}</div>` : ''}
      ${p.plan ? `<div class="text-[11px] text-slate-600">Rencana: ${escapeHtml(p.plan)}</div>` : ''}
      ${p.note ? `<div class="text-[11px] text-slate-500 italic">${escapeHtml(p.note)}</div>` : ''}
    </div>`;
  }

  function openEditor() {
    const p = getSelected();
    if (!p) { alert('Pilih plot dulu.'); return; }
    document.getElementById('editPlotId').value = p.id;
    document.getElementById('editNama').value = p.name;
    document.getElementById('editBentuk').value = p.shape;
    document.getElementById('editLini').value = p.line;
    document.getElementById('editStatus').value = p.status;
    document.getElementById('editLebar').value = p.width;
    document.getElementById('editPanjang').value = p.depth;
    document.getElementById('editTinggi').value = p.height || 0.3;
    document.getElementById('editStruktur').value = p.structure || '';
    document.getElementById('editRencana').value = p.plan || '';
    document.getElementById('editCatatan').value = p.note || '';
    document.getElementById('editVerified').checked = !!p.verified;
    const modal = document.getElementById('editPlotModal');
    modal.classList.remove('hidden'); modal.classList.add('flex');
  }

  function closeEditor() {
    const modal = document.getElementById('editPlotModal');
    modal.classList.add('hidden'); modal.classList.remove('flex');
  }

  function saveEditor() {
    const p = getSelected();
    if (!p) return;
    const patch = {
      name: document.getElementById('editNama').value.trim(),
      shape: document.getElementById('editBentuk').value,
      line: document.getElementById('editLini').value,
      status: document.getElementById('editStatus').value,
      width: parseFloat(document.getElementById('editLebar').value),
      depth: parseFloat(document.getElementById('editPanjang').value),
      height: parseFloat(document.getElementById('editTinggi').value),
      structure: document.getElementById('editStruktur').value.trim(),
      plan: document.getElementById('editRencana').value.trim(),
      note: document.getElementById('editCatatan').value.trim(),
      verified: document.getElementById('editVerified').checked
    };
    if (!patch.name) { alert('Nama wajib diisi.'); return; }
    Object.assign(p, patch);
    // Update titik untuk bentuk non-polygon bila ukuran berubah
    if (p.shape !== 'polygon' && p.points && p.points.length >= 3) {
      const c = centroid(p.points);
      p.points = translate(defaultPoints(p.shape, p.width, p.depth), c.x, c.z);
    }
    closeEditor();
    renderPlots(); renderSidebar(); syncSidebar(); updateStats(); markDirty(true);
  }

  function setMode(m) {
    mode = m;
    // Saat memindah plot: klik kiri dipakai untuk menarik plot, jadi matikan
    // sementara kontrol kiri. Tombol kanan (geser) + wheel (zoom) tetap aktif.
    if (controls) {
      controls.mouseButtons.LEFT = m === 'move' ? null : (navMode === 'pan' ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE);
      // Di mobile: mode 'add'/'move' memakai satu jari untuk tap/drag plot.
      // Matikan gesture satu jari OrbitControls supaya tidak memutar kamera.
      // Zoom & geser kamera tetap tersedia lewat gesture dua jari.
      controls.touches.ONE = (m === 'move' || m === 'add')
        ? null
        : (navMode === 'pan' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE);
    }
    ghost.visible = false;
    document.querySelectorAll('.peta-mode-btn').forEach(b => {
      const on = b.dataset.mode === m;
      b.classList.toggle('bg-teal-600', on);
      b.classList.toggle('text-white', on);
      b.classList.toggle('bg-slate-100', !on);
      b.classList.toggle('text-slate-700', !on);
    });
    const hint = document.getElementById('petaHint');
    if (hint) {
      hint.textContent = m === 'add'
        ? 'Klik pada lahan untuk menaruh plot baru.'
        : m === 'move'
          ? 'Tarik plot untuk memindahkannya. Klik dulu, lalu geser.'
          : 'Klik plot untuk memilih. Klik dua kali untuk mengedit.';
    }
  }

  function updateStats() {
    const el = document.getElementById('petaStats');
    if (!el || !layout) return;
    const total = layout.plots.reduce((s, p) => s + areaOfPoints(p.points), 0);
    const verified = layout.plots.filter(p => p.verified).length;
    el.innerHTML = `<div class="flex flex-wrap gap-4 text-[11px] text-slate-600">
      <span>Total plot: <strong class="text-slate-900">${layout.plots.length}</strong></span>
      <span>Total luas hitung: <strong class="text-slate-900">${fmt(total)} m²</strong></span>
      <span>Terverifikasi: <strong class="${verified ? 'text-emerald-700' : 'text-amber-700'}">${verified}/${layout.plots.length}</strong></span>
    </div>`;
  }

  let dirty = false;
  function markDirty(v) {
    dirty = v;
    const b = document.getElementById('petaSaveBtn');
    if (b) {
      b.textContent = v ? 'Simpan Layout •' : 'Tersimpan';
      b.classList.toggle('bg-amber-500', v);
      b.classList.toggle('bg-teal-600', !v);
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ---------- API / state ----------
  function setLayout(data) {
    layout = data && data.layout ? data.layout : { plots: [], notes: '', source: 'rencana_belum_diukur' };
    initialized || init();
    onResize();
    renderPlots(); renderSidebar(); syncSidebar(); updateStats();
    updateSourcePill();
  }

  function updateSourcePill() {
    const el = document.getElementById('petaSourcePill');
    if (!el || !layout) return;
    const measured = layout.source === 'diukur_lapangan';
    el.textContent = measured ? 'Sumber: diukur lapangan' : 'Sumber: rencana, belum diukur';
    el.className = 'px-3 py-1 rounded-full text-xs font-semibold border ' +
      (measured ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200');
  }

  async function save() {
    if (!layout) return;
    markDirty(false);
    if (typeof queueApi === 'function') {
      const res = await queueApi({ action: 'layout.save', layout });
      if (res && res.ok) {
        if (window.toast) toast('Layout tersimpan.');
      } else {
        markDirty(true);
        alert('Gagal menyimpan layout: ' + ((res && res.reason) || 'tidak diketahui'));
      }
    } else {
      markDirty(true);
      alert('Kunci API belum tersedia.');
    }
  }

  async function setSource(source) {
    if (!layout) return;
    layout.source = source;
    updateSourcePill();
    if (typeof queueApi === 'function') {
      const res = await queueApi({ action: 'layout.source', source });
      if (!res || !res.ok) alert('Gagal mengubah status sumber.');
    }
  }

  function focusPlot(id) {
    const p = layout.plots.find(x => x.id === id);
    if (!p || !camera) return;
    const c = centroid(p.points);
    controls.target.set(c.x, 0, c.z);
    camera.position.set(c.x + 24, 26, c.z + 30);
    selectedId = id;
    syncSidebar(); highlightSelection();
  }

  function zoomBy(factor) {
    if (!camera || !controls) return;
    const offset = camera.position.clone().sub(controls.target);
    const dist = offset.length();
    const next = Math.min(controls.maxDistance, Math.max(controls.minDistance, dist * factor));
    camera.position.copy(controls.target).add(offset.normalize().multiplyScalar(next));
    controls.update();
  }

  // 'rotate' = klik kiri memutar kamera; 'pan' = klik kiri menggeser kamera.
  // Tombol kanan tetap geser, wheel tetap zoom, apa pun mode-nya.
  function setNavMode(next) {
    if (!controls || !['rotate', 'pan'].includes(next)) return;
    navMode = next;
    const pan = navMode === 'pan';
    const active = (mode === 'move' || mode === 'add') ? null : (pan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE);
    controls.mouseButtons.LEFT = active;
    controls.touches.ONE = (mode === 'move' || mode === 'add')
      ? null : (pan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE);
    document.querySelectorAll('.peta-nav-btn').forEach(b => {
      const on = b.dataset.nav === navMode;
      b.classList.toggle('bg-teal-600', on);
      b.classList.toggle('text-white', on);
      b.classList.toggle('bg-slate-100', !on);
      b.classList.toggle('text-slate-600', !on);
    });
  }

  function resetView() {
    if (!camera) return;
    camera.position.set(38, 42, 52);
    controls.target.set(0, 0, 0);
    controls.update();
  }

  function onShow() {
    init();
    setTimeout(() => { onResize(); renderPlots(); }, 80);
  }

  return {
    init, onShow, setLayout, setMode, renderPlots, renderSidebar, syncSidebar,
    selectPlot, openEditor, closeEditor, saveEditor, deleteSelected,
    updateStats, markDirty, save, setSource, focusPlot, resetView,
    zoomIn: () => zoomBy(0.8),
    zoomOut: () => zoomBy(1.25),
    setNavMode,
    getView: () => ({
      dist: camera ? camera.position.distanceTo(controls.target) : null,
      leftBtn: controls ? controls.mouseButtons.LEFT : null,
      enabled: controls ? controls.enabled : null
    }),
    addShape: (v) => { addShape = v; },
    getLayout: () => layout,
    isDirty: () => dirty
  };
})();
