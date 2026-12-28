(() => {
  'use strict';

  const RC = window.RuangCitra;
  const {
    state, $, clamp, rgbToGray, rgbToYCbCr, yCbCrToRgb, putImage,
    createImageData, calcGrayStats, extractGray, calcMsePsnr,
    buildHist, buildCdfFromHist, drawHistogram, drawCurve
  } = RC;

  function renderEnhanceTab() {
    const src = state.srcData;
    if (!src) return;
    const w = src.width, h = src.height, n = w * h;
    const gamma = Number($('enhGamma').value);
    const mode = $('enhMode').value;
    $('valGamma').textContent = gamma.toFixed(2);
    $('enhGammaSub').textContent = `γ = ${gamma.toFixed(2)}`;
    $('enhOrigSub').textContent = `${w} × ${h} px`;

    const s = src.data;
    const outGamma = createImageData(w, h);
    const outEq = createImageData(w, h);

    const gLut = new Uint8ClampedArray(256);
    for (let r = 0; r < 256; r++) gLut[r] = clamp(Math.round(255 * Math.pow(r / 255, gamma)));

    const tG0 = performance.now();
    if (mode === 'rgb') {
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        outGamma.data[p] = gLut[s[p]];
        outGamma.data[p + 1] = gLut[s[p + 1]];
        outGamma.data[p + 2] = gLut[s[p + 2]];
        outGamma.data[p + 3] = 255;
      }
    } else if (mode === 'gray') {
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        const v = gLut[Math.round(rgbToGray(s[p], s[p + 1], s[p + 2]))];
        outGamma.data[p] = outGamma.data[p + 1] = outGamma.data[p + 2] = v;
        outGamma.data[p + 3] = 255;
      }
    } else {
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        const ycc = rgbToYCbCr(s[p], s[p + 1], s[p + 2]);
        const [r, g, b] = yCbCrToRgb(gLut[Math.round(ycc.y)], ycc.cb, ycc.cr);
        outGamma.data[p] = r; outGamma.data[p + 1] = g; outGamma.data[p + 2] = b; outGamma.data[p + 3] = 255;
      }
    }
    const timeGamma = (performance.now() - tG0).toFixed(2);

    const tE0 = performance.now();
    if (mode === 'rgb') {
      const hR = new Uint32Array(256), hG = new Uint32Array(256), hB = new Uint32Array(256);
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        hR[s[p]]++; hG[s[p + 1]]++; hB[s[p + 2]]++;
      }
      const cR = buildCdfFromHist(hR, n), cG = buildCdfFromHist(hG, n), cB = buildCdfFromHist(hB, n);
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        outEq.data[p] = Math.round(cR[s[p]] * 255);
        outEq.data[p + 1] = Math.round(cG[s[p + 1]] * 255);
        outEq.data[p + 2] = Math.round(cB[s[p + 2]] * 255);
        outEq.data[p + 3] = 255;
      }
    } else if (mode === 'gray') {
      const gray = extractGray(src);
      const cdf = buildCdfFromHist(buildHist(gray), n);
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        const v = Math.round(cdf[gray[i]] * 255);
        outEq.data[p] = outEq.data[p + 1] = outEq.data[p + 2] = v;
        outEq.data[p + 3] = 255;
      }
    } else {
      const ys = new Uint8ClampedArray(n), cbs = new Float32Array(n), crs = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const p = i * 4;
        const ycc = rgbToYCbCr(s[p], s[p + 1], s[p + 2]);
        ys[i] = Math.round(ycc.y); cbs[i] = ycc.cb; crs[i] = ycc.cr;
      }
      const cdf = buildCdfFromHist(buildHist(ys), n);
      for (let i = 0; i < n; i++) {
        const [r, g, b] = yCbCrToRgb(Math.round(cdf[ys[i]] * 255), cbs[i], crs[i]);
        const p = i * 4;
        outEq.data[p] = r; outEq.data[p + 1] = g; outEq.data[p + 2] = b; outEq.data[p + 3] = 255;
      }
    }
    const timeEq = (performance.now() - tE0).toFixed(2);

    putImage($('cvEnhOrig'), src);
    putImage($('cvEnhGamma'), outGamma);
    putImage($('cvEnhEq'), outEq);

    drawCurve($('cvGammaCurve'), r => 255 * Math.pow(r / 255, gamma), `γ = ${gamma.toFixed(2)}`);
    const gOrig = extractGray(src);
    const gGamma = extractGray(outGamma);
    const gEq = extractGray(outEq);
    const sOrig = calcGrayStats(gOrig);
    const sGam = calcGrayStats(gGamma);
    const sEq = calcGrayStats(gEq);

    drawHistogram($('cvEnhHist'), [
      { type: 'line', data: sOrig.hist, color: 'rgba(148,163,184,0.85)', width: 1.5 },
      { type: 'line', data: sGam.hist, color: '#93c5fd', fill: 'rgba(147,197,253,0.12)', width: 1.8 },
      { type: 'line', data: sEq.hist, color: '#3b82f6', fill: 'rgba(59,130,246,0.16)', width: 1.8 }
    ]);

    const qGam = calcMsePsnr(gOrig, gGamma);
    const qEq = calcMsePsnr(gOrig, gEq);

    $('enhTableBody').innerHTML = `
      <tr><td>Mean Intensitas</td><td class="num">${sOrig.mean.toFixed(2)}</td><td class="num">${sGam.mean.toFixed(2)}</td><td class="num">${sEq.mean.toFixed(2)}</td></tr>
      <tr><td>Standar Deviasi (Kontras)</td><td class="num">${sOrig.std.toFixed(2)}</td><td class="num">${sGam.std.toFixed(2)}</td><td class="highlight">${sEq.std.toFixed(2)}</td></tr>
      <tr><td>Entropi Informasi (bit)</td><td class="num">${sOrig.entropy.toFixed(3)}</td><td class="num">${sGam.entropy.toFixed(3)}</td><td class="num">${sEq.entropy.toFixed(3)}</td></tr>
      <tr><td>Rentang Dinamis (Min–Max)</td><td class="num">${sOrig.min} – ${sOrig.max}</td><td class="num">${sGam.min} – ${sGam.max}</td><td class="num">${sEq.min} – ${sEq.max}</td></tr>
      <tr><td>MSE terhadap Asli</td><td class="num">0.00</td><td class="num">${qGam.mse.toFixed(2)}</td><td class="num">${qEq.mse.toFixed(2)}</td></tr>
      <tr><td>PSNR terhadap Asli</td><td class="num">&infin;</td><td class="num">${isFinite(qGam.psnr) ? qGam.psnr.toFixed(2) + ' dB' : '∞'}</td><td class="num">${isFinite(qEq.psnr) ? qEq.psnr.toFixed(2) + ' dB' : '∞'}</td></tr>
      <tr><td>Waktu Proses</td><td class="num">–</td><td class="num">${timeGamma} ms</td><td class="num">${timeEq} ms</td></tr>
    `;
  }

  function initEnhanceEvents() {
    ['enhGamma', 'enhMode'].forEach(id => {
      $(id).addEventListener('input', renderEnhanceTab);
    });
    $('btnGammaDark').addEventListener('click', () => { $('enhGamma').value = 0.5; renderEnhanceTab(); });
    $('btnGammaBright').addEventListener('click', () => { $('enhGamma').value = 1.8; renderEnhanceTab(); });
  }

  RC.renderEnhanceTab = renderEnhanceTab;
  RC.initEnhanceEvents = initEnhanceEvents;
})();