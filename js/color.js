(() => {
  'use strict';

  const RC = window.RuangCitra;
  const {
    state, $, rgbToGray, rgbToHsv, rgbToYCbCr,
    putImage, createImageData, downloadCanvas, renderStatsStrip
  } = RC;

  function renderColorTab() {
    const src = state.srcData;
    if (!src) return;
    const w = src.width, h = src.height, n = w * h;
    const out = createImageData(w, h);
    const s = src.data, d = out.data;
    const mode = state.colorMode;

    $('ctrlGrayMethod').style.display = (mode === 'gray' || mode === 'binary') ? '' : 'none';
    $('ctrlBinThresh').style.display = mode === 'binary' ? '' : 'none';
    $('ctrlHsvView').style.display = mode === 'hsv' ? '' : 'none';
    $('ctrlYcbcrView').style.display = mode === 'ycbcr' ? '' : 'none';

    const grayMethod = $('grayMethod').value;
    const thresh = Number($('colorBinT').value);
    $('valColorBinT').textContent = thresh;
    const hsvView = $('hsvView').value;
    const yccView = $('ycbcrView').value;

    const t0 = performance.now();
    let sumOut = 0, whiteCount = 0;
    let sumH = 0, sumS = 0, sumV = 0;
    let sumY = 0, sumCb = 0, sumCr = 0;

    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const r = s[p], g = s[p + 1], b = s[p + 2];
      if (mode === 'gray') {
        const gv = Math.round(rgbToGray(r, g, b, grayMethod));
        d[p] = d[p + 1] = d[p + 2] = gv;
        sumOut += gv;
      } else if (mode === 'binary') {
        const gv = rgbToGray(r, g, b, grayMethod);
        const bv = gv >= thresh ? 255 : 0;
        d[p] = d[p + 1] = d[p + 2] = bv;
        if (bv === 255) whiteCount++;
      } else if (mode === 'hsv') {
        const { h: hh, s: ss, v: vv } = rgbToHsv(r, g, b);
        const h255 = Math.round((hh / 360) * 255);
        const s255 = Math.round(ss * 255);
        const v255 = Math.round(vv * 255);
        sumH += hh; sumS += ss * 100; sumV += vv * 100;
        if (hsvView === 'composite') { d[p] = h255; d[p + 1] = s255; d[p + 2] = v255; }
        else if (hsvView === 'h') { d[p] = d[p + 1] = d[p + 2] = h255; }
        else if (hsvView === 's') { d[p] = d[p + 1] = d[p + 2] = s255; }
        else { d[p] = d[p + 1] = d[p + 2] = v255; }
      } else {
        const { y, cb, cr } = rgbToYCbCr(r, g, b);
        sumY += y; sumCb += cb; sumCr += cr;
        if (yccView === 'composite') { d[p] = Math.round(y); d[p + 1] = Math.round(cb); d[p + 2] = Math.round(cr); }
        else if (yccView === 'y') { d[p] = d[p + 1] = d[p + 2] = Math.round(y); }
        else if (yccView === 'cb') { d[p] = d[p + 1] = d[p + 2] = Math.round(cb); }
        else { d[p] = d[p + 1] = d[p + 2] = Math.round(cr); }
      }
      d[p + 3] = 255;
    }
    const elapsed = (performance.now() - t0).toFixed(2);

    putImage($('cvColorOrig'), src);
    putImage($('cvColorOut'), out);
    $('colorOrigSub').textContent = `${w} × ${h} px`;
    $('colorOutSub').textContent = `${elapsed} ms`;

    if (mode === 'gray') {
      $('colorOutTitle').textContent = 'Hasil Grayscale';
      renderStatsStrip($('colorStats'), [
        { k: 'Rata-rata Gray', v: (sumOut / n).toFixed(2) },
        { k: 'Total Piksel', v: n.toLocaleString('id-ID') },
        { k: 'Bit per Piksel', v: '8-bit (0–255)' },
        { k: 'Waktu Proses', v: `${elapsed} ms` }
      ]);
      $('colorFormulaTitle').textContent = 'Rumus Konversi RGB ke Grayscale';
      $('colorFormulaMath').textContent = grayMethod === 'avg'
        ? 'Y = (R + G + B) / 3'
        : grayMethod === 'bt709'
          ? 'Y = 0.2126·R + 0.7152·G + 0.0722·B'
          : 'Y = 0.299·R + 0.587·G + 0.114·B';
      $('colorFormulaDesc').textContent = 'Bobot hijau paling besar mengikuti sensitivitas mata manusia terhadap spektrum warna hijau.';
    } else if (mode === 'binary') {
      const pctW = (whiteCount / n) * 100;
      $('colorOutTitle').textContent = `Hasil Biner (T = ${thresh})`;
      renderStatsStrip($('colorStats'), [
        { k: 'Piksel Putih (1)', v: `${whiteCount.toLocaleString('id-ID')} (${pctW.toFixed(1)}%)` },
        { k: 'Piksel Hitam (0)', v: `${(n - whiteCount).toLocaleString('id-ID')} (${(100 - pctW).toFixed(1)}%)` },
        { k: 'Ambang (T)', v: String(thresh) },
        { k: 'Waktu Proses', v: `${elapsed} ms` }
      ]);
      $('colorFormulaTitle').textContent = 'Rumus Konversi RGB ke Biner (Thresholding)';
      $('colorFormulaMath').textContent = `g(x,y) = 255 jika Y(x,y) ≥ ${thresh}, selain itu 0`;
      $('colorFormulaDesc').textContent = 'Citra dikonversi ke skala keabuan terlebih dahulu lalu dipisahkan menjadi objek (putih) dan latar belakang (hitam).';
    } else if (mode === 'hsv') {
      $('colorOutTitle').textContent = 'Hasil HSV';
      renderStatsStrip($('colorStats'), [
        { k: 'Rata-rata Hue', v: `${(sumH / n).toFixed(1)}°` },
        { k: 'Rata-rata Sat', v: `${(sumS / n).toFixed(1)}%` },
        { k: 'Rata-rata Val', v: `${(sumV / n).toFixed(1)}%` },
        { k: 'Waktu Proses', v: `${elapsed} ms` }
      ]);
      $('colorFormulaTitle').textContent = 'Rumus Konversi RGB ke HSV';
      $('colorFormulaMath').textContent = 'V = max(r,g,b)  |  S = Δ/V  |  H = 60° × ((g-b)/Δ mod 6, dst.)  dengan Δ = max - min';
      $('colorFormulaDesc').textContent = 'Memisahkan komponen warna murni (Hue), kejenuhan (Saturation), dan kecerahan (Value).';
    } else {
      $('colorOutTitle').textContent = 'Hasil YCbCr';
      renderStatsStrip($('colorStats'), [
        { k: 'Rata-rata Y', v: (sumY / n).toFixed(2) },
        { k: 'Rata-rata Cb', v: (sumCb / n).toFixed(2) },
        { k: 'Rata-rata Cr', v: (sumCr / n).toFixed(2) },
        { k: 'Waktu Proses', v: `${elapsed} ms` }
      ]);
      $('colorFormulaTitle').textContent = 'Rumus Konversi RGB ke YCbCr (ITU-R BT.601)';
      $('colorFormulaMath').textContent = 'Y = 0.299R + 0.587G + 0.114B  |  Cb = 128 - 0.169R - 0.331G + 0.5B  |  Cr = 128 + 0.5R - 0.419G - 0.081B';
      $('colorFormulaDesc').textContent = 'Memisahkan luminansi (Y) dari komponen krominansi biru (Cb) dan merah (Cr). Banyak dipakai pada standar video dan JPEG.';
    }
  }

  function initColorEvents() {
    document.querySelectorAll('#colorModes .mode-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.colorMode = btn.dataset.mode;
        document.querySelectorAll('#colorModes .mode-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderColorTab();
      });
    });

    ['grayMethod', 'colorBinT', 'hsvView', 'ycbcrView'].forEach(id => {
      $(id).addEventListener('input', renderColorTab);
    });

    $('btnDlColor').addEventListener('click', () => {
      downloadCanvas($('cvColorOut'), `ruangcitra-warna-${state.colorMode}.png`);
    });
  }

  RC.renderColorTab = renderColorTab;
  RC.initColorEvents = initColorEvents;
})();