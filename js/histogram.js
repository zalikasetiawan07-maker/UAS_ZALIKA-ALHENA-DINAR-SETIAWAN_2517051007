(() => {
  'use strict';

  const RC = window.RuangCitra;
  const {
    state, $, clamp, rgbToYCbCr, yCbCrToRgb, putImage, createImageData,
    downloadCanvas, calcGrayStats, extractGray, renderStatsStrip,
    buildHist, buildCdfFromHist, generateSampleData, resizeImageData,
    loadFileToImageData, drawHistogram
  } = RC;

  function buildLutStretch(hist, total, clipPct) {
    const lowCount = total * (clipPct / 100);
    const highCount = total * (1 - clipPct / 100);
    let acc = 0, rmin = 0, rmax = 255;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= lowCount) { rmin = i; break; }
    }
    acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      if (acc >= highCount) { rmax = i; break; }
    }
    if (rmax <= rmin) rmax = rmin + 1;
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      lut[i] = clamp(Math.round(((i - rmin) / (rmax - rmin)) * 255));
    }
    return { lut, rmin, rmax };
  }

  function buildLutMatch(srcCdf, tgtCdf) {
    const lut = new Uint8ClampedArray(256);
    let j = 0;
    for (let i = 0; i < 256; i++) {
      while (j < 255 && tgtCdf[j] < srcCdf[i]) j++;
      if (j > 0 && Math.abs(tgtCdf[j - 1] - srcCdf[i]) < Math.abs(tgtCdf[j] - srcCdf[i])) {
        lut[i] = j - 1;
      } else {
        lut[i] = j;
      }
    }
    return lut;
  }

  function syntheticTargetHist(kind) {
    const h = new Float64Array(256);
    let sum = 0;
    for (let i = 0; i < 256; i++) {
      let v = 0;
      if (kind === 'bright') v = Math.exp(-Math.pow((i - 205) / 38, 2));
      else if (kind === 'dark') v = Math.exp(-Math.pow((i - 52) / 38, 2));
      else if (kind === 'gaussian') v = Math.exp(-Math.pow((i - 128) / 34, 2));
      else {
        v = Math.exp(-Math.pow((i - 40) / 28, 2)) + Math.exp(-Math.pow((i - 215) / 28, 2));
      }
      h[i] = v;
      sum += v;
    }
    return { hist: h, total: sum };
  }

  function renderHistTab() {
    const src = state.srcData;
    if (!src) return;
    const w = src.width, h = src.height, n = w * h;
    const mode = state.histMode;

    $('histAnalysisView').style.display = mode === 'analysis' ? 'flex' : 'none';
    $('histStretchView').style.display = mode === 'stretch' ? 'flex' : 'none';
    $('histMatchView').style.display = mode === 'match' ? 'flex' : 'none';

    if (mode === 'analysis') {
      putImage($('cvHistOrig'), src);
      $('histImgSub').textContent = `${w} × ${h} px`;
      const type = $('histType').value;
      const showCdf = $('histShowCdf').checked;
      const gray = extractGray(src);
      const gs = calcGrayStats(gray);
      const cdf = showCdf ? buildCdfFromHist(gs.hist, n) : null;

      if (type === 'gray') {
        $('histChartTitle').textContent = 'Histogram Grayscale';
        drawHistogram($('cvHistChart'), [{ type: 'bar', data: gs.hist, color: 'rgba(59,130,246,0.85)' }], { cdf });
        $('histFormulaTitle').textContent = 'Histogram Grayscale';
        $('histFormulaMath').textContent = 'h(rₖ) = nₖ   dengan rₖ ∈ {0, 1, …, 255}';
        $('histFormulaDesc').textContent = 'Menghitung frekuensi kemunculan setiap tingkat keabuan di seluruh piksel citra.';
      } else if (type === 'norm') {
        $('histChartTitle').textContent = 'Histogram Normalisasi p(rₖ)';
        const norm = new Float64Array(256);
        for (let i = 0; i < 256; i++) norm[i] = gs.hist[i] / n;
        drawHistogram($('cvHistChart'), [{ type: 'bar', data: norm, color: 'rgba(96,165,250,0.85)' }], { normalized: true, cdf });
        $('histFormulaTitle').textContent = 'Histogram Normalisasi (PDF)';
        $('histFormulaMath').textContent = 'p(rₖ) = nₖ / N   sehingga Σ p(rₖ) = 1';
        $('histFormulaDesc').textContent = 'Membagi jumlah kemunculan tiap intensitas dengan total piksel N sehingga distribusi independen terhadap resolusi.';
      } else {
        $('histChartTitle').textContent = 'Histogram RGB';
        const hR = new Uint32Array(256), hG = new Uint32Array(256), hB = new Uint32Array(256);
        for (let i = 0; i < n; i++) {
          const p = i * 4;
          hR[src.data[p]]++; hG[src.data[p + 1]]++; hB[src.data[p + 2]]++;
        }
        drawHistogram($('cvHistChart'), [
          { type: 'line', data: hR, color: '#f87171', fill: 'rgba(248,113,113,0.16)', width: 1.6 },
          { type: 'line', data: hG, color: '#4ade80', fill: 'rgba(74,222,128,0.16)', width: 1.6 },
          { type: 'line', data: hB, color: '#60a5fa', fill: 'rgba(96,165,250,0.2)', width: 1.8 }
        ], { cdf });
        $('histFormulaTitle').textContent = 'Histogram RGB';
        $('histFormulaMath').textContent = 'h_R(k), h_G(k), h_B(k) dihitung terpisah untuk setiap kanal warna';
        $('histFormulaDesc').textContent = 'Memperlihatkan dominasi dan pergeseran distribusi merah, hijau, serta biru pada citra.';
      }
      renderStatsStrip($('histStats'), [
        { k: 'Total Piksel (N)', v: n.toLocaleString('id-ID') },
        { k: 'Mean Intensitas', v: gs.mean.toFixed(2) },
        { k: 'Standar Deviasi', v: gs.std.toFixed(2) },
        { k: 'Min – Max', v: `${gs.min} – ${gs.max}` },
        { k: 'Entropi (bit)', v: gs.entropy.toFixed(3) }
      ]);
    } else if (mode === 'stretch') {
      const chMode = $('stretchMode').value;
      const clipPct = Number($('stretchClip').value);
      $('valStretchClip').textContent = `${clipPct}% – ${100 - clipPct}%`;
      const out = createImageData(w, h);
      const s = src.data, d = out.data;

      const gBefore = extractGray(src);
      const stBefore = calcGrayStats(gBefore);

      if (chMode === 'rgb') {
        const hR = new Uint32Array(256), hG = new Uint32Array(256), hB = new Uint32Array(256);
        for (let i = 0; i < n; i++) {
          hR[s[i * 4]]++; hG[s[i * 4 + 1]]++; hB[s[i * 4 + 2]]++;
        }
        const lR = buildLutStretch(hR, n, clipPct).lut;
        const lG = buildLutStretch(hG, n, clipPct).lut;
        const lB = buildLutStretch(hB, n, clipPct).lut;
        for (let i = 0; i < n; i++) {
          const p = i * 4;
          d[p] = lR[s[p]]; d[p + 1] = lG[s[p + 1]]; d[p + 2] = lB[s[p + 2]]; d[p + 3] = 255;
        }
      } else if (chMode === 'gray') {
        const { lut } = buildLutStretch(stBefore.hist, n, clipPct);
        for (let i = 0; i < n; i++) {
          const p = i * 4;
          const v = lut[gBefore[i]];
          d[p] = d[p + 1] = d[p + 2] = v; d[p + 3] = 255;
        }
      } else {
        const ys = new Uint8ClampedArray(n), cbs = new Float32Array(n), crs = new Float32Array(n);
        for (let i = 0; i < n; i++) {
          const p = i * 4;
          const ycc = rgbToYCbCr(s[p], s[p + 1], s[p + 2]);
          ys[i] = Math.round(ycc.y); cbs[i] = ycc.cb; crs[i] = ycc.cr;
        }
        const { lut } = buildLutStretch(buildHist(ys), n, clipPct);
        for (let i = 0; i < n; i++) {
          const [r, g, b] = yCbCrToRgb(lut[ys[i]], cbs[i], crs[i]);
          const p = i * 4;
          d[p] = r; d[p + 1] = g; d[p + 2] = b; d[p + 3] = 255;
        }
      }

      const gAfter = extractGray(out);
      const stAfter = calcGrayStats(gAfter);
      putImage($('cvStretchOrig'), src);
      putImage($('cvStretchOut'), out);
      $('stretchOrigRange').textContent = `Rentang: ${stBefore.min}–${stBefore.max}`;
      $('stretchOutRange').textContent = `Rentang: ${stAfter.min}–${stAfter.max}`;
      drawHistogram($('cvStretchHistBefore'), [{ type: 'bar', data: stBefore.hist, color: 'rgba(148,163,184,0.75)' }]);
      drawHistogram($('cvStretchHistAfter'), [{ type: 'bar', data: stAfter.hist, color: 'rgba(59,130,246,0.9)' }]);
      renderStatsStrip($('stretchStats'), [
        { k: 'Std Dev Sebelum', v: stBefore.std.toFixed(2) },
        { k: 'Std Dev Sesudah', v: stAfter.std.toFixed(2) },
        { k: 'Dynamic Range Awal', v: `${stBefore.max - stBefore.min}` },
        { k: 'Dynamic Range Akhir', v: `${stAfter.max - stAfter.min}` }
      ]);
      $('histFormulaTitle').textContent = 'Histogram Stretching (Linear Contrast Stretching)';
      $('histFormulaMath').textContent = 's = ((r - r_min) / (r_max - r_min)) × 255';
      $('histFormulaDesc').textContent = 'Merentangkan rentang intensitas citra secara linear agar mengisi penuh skala 0–255 tanpa merusak urutan relatif.';
    } else {
      const targetKind = $('matchTarget').value;
      const chMode = $('matchChannel').value;
      const out = createImageData(w, h);
      const s = src.data, d = out.data;

      let refImg = null;
      if (targetKind === 'sample1') refImg = generateSampleData('sample1', w, h);
      else if (targetKind === 'sample2') refImg = generateSampleData('sample2', w, h);
      else if (targetKind === 'upload' && state.uploadedRef) refImg = resizeImageData(state.uploadedRef, w, h);

      if (refImg) {
        putImage($('cvMatchRef'), refImg);
      } else {
        const c = $('cvMatchRef');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d');
        const syn = syntheticTargetHist(targetKind);
        const ramp = createImageData(w, h);
        let maxH = 0;
        for (let i = 0; i < 256; i++) if (syn.hist[i] > maxH) maxH = syn.hist[i];
        for (let x = 0; x < w; x++) {
          const rVal = Math.round((x / (w - 1)) * 255);
          const barH = (syn.hist[rVal] / maxH) * h;
          for (let y = 0; y < h; y++) {
            const p = (y * w + x) * 4;
            if (h - y <= barH) {
              ramp.data[p] = 59; ramp.data[p + 1] = 130; ramp.data[p + 2] = 246;
            } else {
              const bg = Math.round(rVal * 0.2);
              ramp.data[p] = bg; ramp.data[p + 1] = bg + 6; ramp.data[p + 2] = bg + 16;
            }
            ramp.data[p + 3] = 255;
          }
        }
        ctx.putImageData(ramp, 0, 0);
      }

      const gOrig = extractGray(src);
      const stOrig = calcGrayStats(gOrig);
      let tgtHistGray, tgtTotalGray;
      if (refImg) {
        const gRef = extractGray(refImg);
        tgtHistGray = buildHist(gRef);
        tgtTotalGray = gRef.length;
      } else {
        const syn = syntheticTargetHist(targetKind);
        tgtHistGray = syn.hist;
        tgtTotalGray = syn.total;
      }
      const srcCdfGray = buildCdfFromHist(stOrig.hist, n);
      const tgtCdfGray = buildCdfFromHist(tgtHistGray, tgtTotalGray);

      if (chMode === 'rgb' && refImg) {
        const hRs = new Uint32Array(256), hGs = new Uint32Array(256), hBs = new Uint32Array(256);
        const hRt = new Uint32Array(256), hGt = new Uint32Array(256), hBt = new Uint32Array(256);
        for (let i = 0; i < n; i++) {
          const p = i * 4;
          hRs[s[p]]++; hGs[s[p + 1]]++; hBs[s[p + 2]]++;
          hRt[refImg.data[p]]++; hGt[refImg.data[p + 1]]++; hBt[refImg.data[p + 2]]++;
        }
        const lR = buildLutMatch(buildCdfFromHist(hRs, n), buildCdfFromHist(hRt, n));
        const lG = buildLutMatch(buildCdfFromHist(hGs, n), buildCdfFromHist(hGt, n));
        const lB = buildLutMatch(buildCdfFromHist(hBs, n), buildCdfFromHist(hBt, n));
        for (let i = 0; i < n; i++) {
          const p = i * 4;
          d[p] = lR[s[p]]; d[p + 1] = lG[s[p + 1]]; d[p + 2] = lB[s[p + 2]]; d[p + 3] = 255;
        }
      } else {
        const lut = buildLutMatch(srcCdfGray, tgtCdfGray);
        for (let i = 0; i < n; i++) {
          const p = i * 4;
          if (chMode === 'rgb') {
            d[p] = lut[s[p]]; d[p + 1] = lut[s[p + 1]]; d[p + 2] = lut[s[p + 2]];
          } else {
            const v = lut[gOrig[i]];
            d[p] = d[p + 1] = d[p + 2] = v;
          }
          d[p + 3] = 255;
        }
      }

      const gOut = extractGray(out);
      const stOut = calcGrayStats(gOut);
      putImage($('cvMatchOrig'), src);
      putImage($('cvMatchOut'), out);

      drawHistogram($('cvMatchHistOrig'), [{ type: 'bar', data: stOrig.hist, color: 'rgba(148,163,184,0.75)' }], { cdf: srcCdfGray });
      drawHistogram($('cvMatchHistRef'), [{ type: 'bar', data: tgtHistGray, color: 'rgba(96,165,250,0.8)' }], { cdf: tgtCdfGray });
      drawHistogram($('cvMatchHistOut'), [{ type: 'bar', data: stOut.hist, color: 'rgba(59,130,246,0.9)' }], { cdf: buildCdfFromHist(stOut.hist, n) });

      renderStatsStrip($('matchStats'), [
        { k: 'Mean Asal', v: stOrig.mean.toFixed(2) },
        { k: 'Mean Hasil', v: stOut.mean.toFixed(2) },
        { k: 'Std Dev Asal', v: stOrig.std.toFixed(2) },
        { k: 'Std Dev Hasil', v: stOut.std.toFixed(2) }
      ]);
      $('histFormulaTitle').textContent = 'Histogram Matching (Specification)';
      $('histFormulaMath').textContent = 's = argmin_z | CDF_target(z) - CDF_asal(r) |';
      $('histFormulaDesc').textContent = 'Memetakan nilai intensitas citra asal sehingga fungsi distribusi kumulatifnya (garis putus-putus) mengikuti distribusi referensi.';
    }
  }

  function initHistEvents() {
    document.querySelectorAll('#histModes .mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.histMode = btn.dataset.mode;
        document.querySelectorAll('#histModes .mode-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderHistTab();
      });
    });

    ['histType', 'histShowCdf', 'stretchMode', 'stretchClip', 'matchTarget', 'matchChannel'].forEach(id => {
      $(id).addEventListener('input', renderHistTab);
    });

    $('uploadRef').addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      loadFileToImageData(file, 320, true, imgData => {
        state.uploadedRef = imgData;
        $('optMatchUpload').disabled = false;
        $('matchTarget').value = 'upload';
        renderHistTab();
      });
    });

    $('btnDlStretch').addEventListener('click', () => {
      downloadCanvas($('cvStretchOut'), 'ruangcitra-histogram-stretching.png');
    });

    $('btnDlMatch').addEventListener('click', () => {
      downloadCanvas($('cvMatchOut'), 'ruangcitra-histogram-matching.png');
    });
  }

  RC.renderHistTab = renderHistTab;
  RC.initHistEvents = initHistEvents;
})();