(() => {
  'use strict';

  const RC = window.RuangCitra;
  const {
    state, $, clamp, rgbToGray, putImage, createImageData,
    downloadCanvas, calcGrayStats, extractGray, renderStatsStrip,
    resizeImageData, loadFileToImageData, drawCurve
  } = RC;

  const PIXEL_OPS = {
    arith: [
      { id: 'add', name: 'Penjumlahan (A + B)' },
      { id: 'sub', name: 'Pengurangan (A - B)' },
      { id: 'mul', name: 'Perkalian (A × B)' },
      { id: 'div', name: 'Pembagian (A ÷ B)' }
    ],
    logic: [
      { id: 'and', name: 'AND (A ∧ B)' },
      { id: 'or', name: 'OR (A ∨ B)' },
      { id: 'not', name: 'NOT (¬A)' },
      { id: 'xor', name: 'XOR (A ⊕ B)' }
    ],
    intensity: [
      { id: 'bright', name: 'Brightness' },
      { id: 'contrast', name: 'Contrast' },
      { id: 'negative', name: 'Image Negative' }
    ],
    thresh: [
      { id: 'global', name: 'Global Thresholding' },
      { id: 'adaptive', name: 'Adaptive Thresholding (Mean)' }
    ]
  };

  function generateOperandB(kind, w, h) {
    if (kind === 'upload' && state.uploadedB) {
      return resizeImageData(state.uploadedB, w, h);
    }
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    if (kind === 'grad') {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#000000');
      g.addColorStop(0.5, '#3b82f6');
      g.addColorStop(1, '#ffffff');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    } else if (kind === 'circle') {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      const cx = w / 2, cy = h / 2, r = Math.min(w, h) * 0.44;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#404040';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.25, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'checker') {
      const sz = Math.max(16, Math.floor(Math.min(w, h) / 6));
      for (let y = 0; y < h; y += sz) {
        for (let x = 0; x < w; x += sz) {
          ctx.fillStyle = ((x / sz + y / sz) % 2 === 0) ? '#ffffff' : '#000000';
          ctx.fillRect(x, y, sz, sz);
        }
      }
    } else {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, Math.floor(w / 2), h);
    }
    return ctx.getImageData(0, 0, w, h);
  }

  function populatePixelOps() {
    const sel = $('pixelOp');
    sel.innerHTML = PIXEL_OPS[state.pixelCat]
      .map(o => `<option value="${o.id}">${o.name}</option>`)
      .join('');
  }

  function computeOtsu(grayArr) {
    const { hist, n } = calcGrayStats(grayArr);
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, maxVar = -1, bestT = 128;
    for (let t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      const wF = n - wB;
      if (wF === 0) break;
      sumB += t * hist[t];
      const mB = sumB / wB;
      const mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVar) {
        maxVar = between;
        bestT = t;
      }
    }
    return bestT;
  }

  function renderPixelTab() {
    const src = state.srcData;
    if (!src) return;
    const w = src.width, h = src.height, n = w * h;
    const cat = state.pixelCat;
    const op = $('pixelOp').value;

    const isBinaryOp = (cat === 'arith' || (cat === 'logic' && op !== 'not'));
    $('ctrlImgB').style.display = isBinaryOp ? '' : 'none';
    $('ctrlArithDiffMode').style.display = (cat === 'arith' && op === 'sub') ? '' : 'none';
    $('ctrlArithGain').style.display = (cat === 'arith' && (op === 'add' || op === 'mul')) ? '' : 'none';
    $('ctrlLogicMode').style.display = cat === 'logic' ? '' : 'none';
    $('ctrlLogicT').style.display = (cat === 'logic' && $('logicMode').value === 'binary') ? '' : 'none';
    $('ctrlBrightness').style.display = (cat === 'intensity' && op === 'bright') ? '' : 'none';
    $('ctrlContrast').style.display = (cat === 'intensity' && op === 'contrast') ? '' : 'none';
    $('ctrlGlobalT').style.display = (cat === 'thresh' && op === 'global') ? '' : 'none';
    $('btnOtsu').style.display = (cat === 'thresh' && op === 'global') ? '' : 'none';
    $('ctrlAdaptBlock').style.display = (cat === 'thresh' && op === 'adaptive') ? '' : 'none';
    $('ctrlAdaptC').style.display = (cat === 'thresh' && op === 'adaptive') ? '' : 'none';

    $('boxPxB').style.display = isBinaryOp ? '' : 'none';
    $('pixelCanvasGrid3').className = isBinaryOp ? 'canvas-grid-3' : 'canvas-grid-2';
    $('intensityCurveCard').style.display = cat === 'intensity' ? '' : 'none';

    const imgB = isBinaryOp ? generateOperandB($('imgBSelect').value, w, h) : null;
    const out = createImageData(w, h);
    const a = src.data, b = imgB ? imgB.data : null, d = out.data;

    const gain = Number($('arithGain').value);
    $('valArithGain').textContent = gain.toFixed(2);
    const logicMode = $('logicMode').value;
    const logicT = Number($('logicT').value);
    $('valLogicT').textContent = logicT;
    const brightVal = Number($('pxBrightness').value);
    $('valBrightness').textContent = brightVal >= 0 ? `+${brightVal}` : String(brightVal);
    const contVal = Number($('pxContrast').value);
    $('valContrast').textContent = contVal.toFixed(2);
    const globalT = Number($('pxGlobalT').value);
    $('valGlobalT').textContent = globalT;
    const adaptBlock = Number($('pxAdaptBlock').value);
    $('valAdaptBlock').textContent = `${adaptBlock}×${adaptBlock}`;
    const adaptC = Number($('pxAdaptC').value);
    $('valAdaptC').textContent = adaptC;

    const t0 = performance.now();
    let whitePx = 0;

    if (cat === 'arith') {
      const diffMode = $('arithDiffMode').value;
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        for (let c = 0; c < 3; c++) {
          const va = a[p + c], vb = b[p + c];
          let res = 0;
          if (op === 'add') res = clamp(Math.round(gain * (0.5 * va + 0.5 * vb)));
          else if (op === 'sub') res = diffMode === 'abs' ? Math.abs(va - vb) : clamp(va - vb);
          else if (op === 'mul') res = clamp(Math.round(((va * vb) / 255) * gain));
          else res = vb === 0 ? 255 : clamp(Math.round((va / vb) * 128));
          d[p + c] = res;
        }
        d[p + 3] = 255;
      }
    } else if (cat === 'logic') {
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        if (logicMode === 'binary') {
          const ga = rgbToGray(a[p], a[p + 1], a[p + 2]) >= logicT ? 1 : 0;
          const gb = b ? (rgbToGray(b[p], b[p + 1], b[p + 2]) >= logicT ? 1 : 0) : 0;
          let rbit = 0;
          if (op === 'and') rbit = ga & gb;
          else if (op === 'or') rbit = ga | gb;
          else if (op === 'not') rbit = ga ? 0 : 1;
          else rbit = ga ^ gb;
          const v = rbit ? 255 : 0;
          d[p] = d[p + 1] = d[p + 2] = v;
          if (rbit) whitePx++;
        } else {
          for (let c = 0; c < 3; c++) {
            const va = a[p + c], vb = b ? b[p + c] : 0;
            if (op === 'and') d[p + c] = va & vb;
            else if (op === 'or') d[p + c] = va | vb;
            else if (op === 'not') d[p + c] = 255 - va;
            else d[p + c] = va ^ vb;
          }
        }
        d[p + 3] = 255;
      }
    } else if (cat === 'intensity') {
      const mapFn = r => {
        if (op === 'bright') return clamp(Math.round(r + brightVal));
        if (op === 'contrast') return clamp(Math.round(contVal * (r - 128) + 128));
        return 255 - r;
      };
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        d[p] = mapFn(a[p]);
        d[p + 1] = mapFn(a[p + 1]);
        d[p + 2] = mapFn(a[p + 2]);
        d[p + 3] = 255;
      }
      const lbl = op === 'bright' ? `s = clip(r + ${brightVal})`
        : op === 'contrast' ? `s = clip(${contVal.toFixed(2)}(r - 128) + 128)`
          : 's = 255 - r';
      drawCurve($('cvIntensityCurve'), mapFn, lbl);
    } else if (cat === 'thresh') {
      const gray = extractGray(src);
      if (op === 'global') {
        for (let i = 0; i < n; i++) {
          const v = gray[i] >= globalT ? 255 : 0;
          const p = i * 4;
          d[p] = d[p + 1] = d[p + 2] = v;
          d[p + 3] = 255;
          if (v === 255) whitePx++;
        }
      } else {
        const iw = w + 1;
        const sat = new Float64Array(iw * (h + 1));
        for (let y = 0; y < h; y++) {
          let rowSum = 0;
          for (let x = 0; x < w; x++) {
            rowSum += gray[y * w + x];
            sat[(y + 1) * iw + (x + 1)] = sat[y * iw + (x + 1)] + rowSum;
          }
        }
        const half = Math.floor(adaptBlock / 2);
        for (let y = 0; y < h; y++) {
          const y0 = Math.max(0, y - half);
          const y1 = Math.min(h - 1, y + half);
          for (let x = 0; x < w; x++) {
            const x0 = Math.max(0, x - half);
            const x1 = Math.min(w - 1, x + half);
            const count = (x1 - x0 + 1) * (y1 - y0 + 1);
            const sum = sat[(y1 + 1) * iw + (x1 + 1)]
              - sat[y0 * iw + (x1 + 1)]
              - sat[(y1 + 1) * iw + x0]
              + sat[y0 * iw + x0];
            const mean = sum / count;
            const v = gray[y * w + x] >= (mean - adaptC) ? 255 : 0;
            const p = (y * w + x) * 4;
            d[p] = d[p + 1] = d[p + 2] = v;
            d[p + 3] = 255;
            if (v === 255) whitePx++;
          }
        }
      }
    }
    const elapsed = (performance.now() - t0).toFixed(2);

    putImage($('cvPxA'), src);
    if (isBinaryOp) putImage($('cvPxB'), imgB);
    putImage($('cvPxOut'), out);
    $('pxOutSub').textContent = `${elapsed} ms`;

    const outGrayStats = calcGrayStats(extractGray(out));
    const statsItems = [
      { k: 'Mean Output', v: outGrayStats.mean.toFixed(2) },
      { k: 'Std Dev Output', v: outGrayStats.std.toFixed(2) },
      { k: 'Min – Max', v: `${outGrayStats.min} – ${outGrayStats.max}` },
      { k: 'Waktu Proses', v: `${elapsed} ms` }
    ];
    if (cat === 'thresh' || (cat === 'logic' && logicMode === 'binary')) {
      statsItems.push({ k: 'Rasio Putih', v: `${((whitePx / n) * 100).toFixed(1)}%` });
    }
    renderStatsStrip($('pixelStats'), statsItems);

    const formulaInfo = {
      add: ['Penjumlahan Citra (Blending)', `g = clip(${gain.toFixed(2)} · (0.5·A + 0.5·B))`, 'Menggabungkan intensitas dua citra sekaligus dengan faktor skala kecerahan.'],
      sub: ['Pengurangan Citra', $('arithDiffMode').value === 'abs' ? 'g = |A - B|' : 'g = max(0, A - B)', 'Menonjolkan perbedaan atau perubahan antar dua citra.'],
      mul: ['Perkalian Citra', `g = clip(${gain.toFixed(2)} · (A × B) / 255)`, 'Berfungsi seperti masking gradasi atau modulasi kecerahan.'],
      div: ['Pembagian Citra', 'g = clip((A / max(1, B)) × 128)', 'Menghitung rasio relatif antar piksel dengan proteksi pembagian nol.'],
      and: ['Operasi Logika AND', logicMode === 'binary' ? 'g = (A_bin ∧ B_bin) × 255' : 'g = A & B (8-bit bitwise)', 'Mempertahankan irisan piksel bernilai 1 / bit sama-sama aktif.'],
      or: ['Operasi Logika OR', logicMode === 'binary' ? 'g = (A_bin ∨ B_bin) × 255' : 'g = A | B (8-bit bitwise)', 'Menggabungkan objek dari kedua citra masukan.'],
      not: ['Operasi Logika NOT', logicMode === 'binary' ? 'g = (¬A_bin) × 255' : 'g = 255 - A (komplemen bit)', 'Membalik setiap bit atau status biner hitam-putih.'],
      xor: ['Operasi Logika XOR', logicMode === 'binary' ? 'g = (A_bin ⊕ B_bin) × 255' : 'g = A ^ B (8-bit bitwise)', 'Menghasilkan nilai aktif hanya ketika kedua operan berbeda.'],
      bright: ['Operasi Brightness', `s = clip(r + (${brightVal}))`, 'Menggeser histogram secara horizontal tanpa mengubah bentuk kontrasnya.'],
      contrast: ['Operasi Contrast', `s = clip(${contVal.toFixed(2)} · (r - 128) + 128)`, 'Meregangkan atau memampatkan sebaran intensitas di sekitar titik tengah 128.'],
      negative: ['Image Negative', 's = 255 - r', 'Membalik intensitas sehingga detail pada area gelap menjadi terang.'],
      global: ['Global Thresholding', `g(x,y) = 255 jika Y(x,y) ≥ ${globalT}, selain itu 0`, 'Satu nilai ambang berlaku seragam untuk seluruh piksel. Metode Otsu memaksimalkan variansi antar kelas.'],
      adaptive: ['Adaptive Thresholding (Mean Lokal)', `g(x,y) = 255 jika Y(x,y) ≥ μ_${adaptBlock}×${adaptBlock}(x,y) - ${adaptC}`, 'Menghitung rata-rata lokal dengan Integral Image agar tahan terhadap pencahayaan tidak merata.']
    };
    const fi = formulaInfo[op];
    $('pixelFormulaTitle').textContent = fi[0];
    $('pixelFormulaMath').textContent = fi[1];
    $('pixelFormulaDesc').textContent = fi[2];
  }

  function initPixelEvents() {
    populatePixelOps();

    document.querySelectorAll('#pixelCats .mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.pixelCat = btn.dataset.cat;
        document.querySelectorAll('#pixelCats .mode-btn').forEach(b => b.classList.toggle('active', b === btn));
        populatePixelOps();
        renderPixelTab();
      });
    });

    [
      'pixelOp', 'imgBSelect', 'arithDiffMode', 'arithGain', 'logicMode', 'logicT',
      'pxBrightness', 'pxContrast', 'pxGlobalT', 'pxAdaptBlock', 'pxAdaptC'
    ].forEach(id => {
      $(id).addEventListener('input', renderPixelTab);
    });

    $('btnOtsu').addEventListener('click', () => {
      if (!state.srcData) return;
      $('pxGlobalT').value = computeOtsu(extractGray(state.srcData));
      renderPixelTab();
    });

    $('uploadB').addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      loadFileToImageData(file, 320, true, imgData => {
        state.uploadedB = imgData;
        $('optImgBUpload').disabled = false;
        $('imgBSelect').value = 'upload';
        renderPixelTab();
      });
    });

    $('btnDlPixel').addEventListener('click', () => {
      downloadCanvas($('cvPxOut'), `ruangcitra-piksel-${$('pixelOp').value}.png`);
    });
  }

  RC.renderPixelTab = renderPixelTab;
  RC.initPixelEvents = initPixelEvents;
})();