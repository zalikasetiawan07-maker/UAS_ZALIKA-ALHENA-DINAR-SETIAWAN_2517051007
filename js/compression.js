(() => {
  'use strict';

  const RC = window.RuangCitra;
  const {
    state, $, clamp, rgbToGray, putImage, createImageData,
    formatBytes, calcMsePsnr
  } = RC;

  // JPEG Standard Luminance Quantization Matrix (Q50)
  const JPEG_Q50 = [
    16, 11, 10, 16, 24, 40, 51, 61,
    12, 12, 14, 19, 26, 58, 60, 55,
    14, 13, 16, 24, 40, 57, 69, 56,
    14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77,
    24, 35, 55, 64, 81, 104, 113, 92,
    49, 64, 78, 87, 103, 121, 120, 101,
    72, 92, 95, 98, 112, 100, 103, 99
  ];

  // Zig-zag order for 8x8 DCT
  const ZIGZAG = [
     0,  1,  8, 16,  9,  2,  3, 10,
    17, 24, 32, 25, 18, 11,  4,  5,
    12, 19, 26, 33, 40, 48, 41, 34,
    27, 20, 13,  6,  7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36,
    29, 22, 15, 23, 30, 37, 44, 51,
    58, 59, 52, 45, 38, 31, 39, 46,
    53, 60, 61, 54, 47, 55, 62, 63
  ];

  // Orthonormal DCT-II matrix C (8x8)
  const DCT_C = Array.from({ length: 8 }, (_, u) => {
    const a = u === 0 ? Math.sqrt(1 / 8) : Math.sqrt(2 / 8);
    return Array.from({ length: 8 }, (_, x) => a * Math.cos(((2 * x + 1) * u * Math.PI) / 16));
  });

  function getScaledQuantMatrix(quality) {
    const q = clamp(quality, 1, 100);
    const s = q < 50 ? 5000 / q : 200 - 2 * q;
    return JPEG_Q50.map(v => clamp(Math.floor((v * s + 50) / 100), 1, 255));
  }

  function forwardDCT8(block) {
    const tmp = new Float64Array(64);
    const out = new Float64Array(64);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        let sum = 0;
        for (let k = 0; k < 8; k++) sum += block[r * 8 + k] * DCT_C[c][k];
        tmp[r * 8 + c] = sum;
      }
    }
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        let sum = 0;
        for (let k = 0; k < 8; k++) sum += DCT_C[r][k] * tmp[k * 8 + c];
        out[r * 8 + c] = sum;
      }
    }
    return out;
  }

  function inverseDCT8(coeff) {
    const tmp = new Float64Array(64);
    const out = new Float64Array(64);
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        let sum = 0;
        for (let k = 0; k < 8; k++) sum += coeff[r * 8 + k] * DCT_C[k][c];
        tmp[r * 8 + c] = sum;
      }
    }
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        let sum = 0;
        for (let k = 0; k < 8; k++) sum += DCT_C[k][r] * tmp[k * 8 + c];
        out[r * 8 + c] = sum;
      }
    }
    return out;
  }

  function encodeRLE(arr) {
    const pairs = [];
    if (arr.length === 0) return pairs;
    let val = arr[0], run = 1;
    for (let i = 1; i < arr.length; i++) {
      if (arr[i] === val && run < 255) {
        run++;
      } else {
        pairs.push([val, run]);
        val = arr[i];
        run = 1;
      }
    }
    pairs.push([val, run]);
    return pairs;
  }

  function decodeRLE(pairs, totalLen) {
    const out = new Uint8ClampedArray(totalLen);
    let idx = 0;
    for (let i = 0; i < pairs.length; i++) {
      const [v, cnt] = pairs[i];
      for (let k = 0; k < cnt && idx < totalLen; k++) out[idx++] = v;
    }
    return out;
  }

  function drawBlockHighlight(canvas, bx, by) {
    const ctx = canvas.getContext('2d');
    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx * 8 + 0.5, by * 8 + 0.5, 7, 7);
  }

  function renderDctInspector() {
    if (!state.dctBlocks) return;
    const bx = clamp(state.dctSelBx, 0, state.dctBW - 1);
    const by = clamp(state.dctSelBy, 0, state.dctBH - 1);
    const blk = state.dctBlocks[by * state.dctBW + bx];
    $('dctBlockLabel').textContent = `Blok (${bx}, ${by}) · piksel x=${bx * 8}..${bx * 8 + 7}, y=${by * 8}..${by * 8 + 7}`;

    let zeros = 0, absErrSum = 0;
    $('matOrig8').innerHTML = Array.from(blk.orig).map(v => `<div>${v}</div>`).join('');
    $('matQuant8').innerHTML = Array.from(blk.quant).map((v, idx) => {
      if (v === 0) zeros++;
      const cls = idx === 0 ? 'dc' : (v === 0 ? 'zero' : '');
      return `<div class="${cls}">${v}</div>`;
    }).join('');
    $('matRecon8').innerHTML = Array.from(blk.recon).map((v, idx) => {
      absErrSum += Math.abs(v - blk.orig[idx]);
      return `<div>${v}</div>`;
    }).join('');

    $('dctBlockOrigStat').textContent = `DC: ${blk.quant[0]}`;
    $('dctBlockZeroStat').textContent = `${zeros}/64 nol`;
    $('dctBlockErrStat').textContent = `MAE: ${(absErrSum / 64).toFixed(2)}`;
  }

  function renderCompressTab() {
    const src = state.srcData;
    if (!src) return;
    const w = src.width, h = src.height;
    const bw = Math.floor(w / 8), bh = Math.floor(h / 8);
    const effW = bw * 8, effH = bh * 8;
    const effN = effW * effH;
    const Q = Number($('compDctQ').value);
    $('valDctQ').textContent = Q;
    const rleMode = $('rleQuantMode').value;

    const grayOrig = new Uint8ClampedArray(effN);
    for (let y = 0; y < effH; y++) {
      for (let x = 0; x < effW; x++) {
        const p = (y * w + x) * 4;
        grayOrig[y * effW + x] = Math.round(rgbToGray(src.data[p], src.data[p + 1], src.data[p + 2]));
      }
    }

    const qMat = getScaledQuantMatrix(Q);
    const grayDct = new Uint8ClampedArray(effN);
    const blocks = new Array(bw * bh);
    let nonZeroTotal = 0;
    let dctEstBits = 0;

    for (let by = 0; by < bh; by++) {
      for (let bx = 0; bx < bw; bx++) {
        const origBlk = new Uint8ClampedArray(64);
        const centered = new Float64Array(64);
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const v = grayOrig[(by * 8 + r) * effW + (bx * 8 + c)];
            origBlk[r * 8 + c] = v;
            centered[r * 8 + c] = v - 128;
          }
        }
        const coeff = forwardDCT8(centered);
        const quant = new Int32Array(64);
        const dequant = new Float64Array(64);

        for (let i = 0; i < 64; i++) {
          const qv = Math.round(coeff[i] / qMat[i]);
          quant[i] = qv;
          dequant[i] = qv * qMat[i];
          if (qv !== 0) nonZeroTotal++;
        }

        let lastNonZero = 0;
        for (let z = 63; z >= 0; z--) {
          if (quant[ZIGZAG[z]] !== 0) { lastNonZero = z; break; }
        }
        dctEstBits += 11;
        let zeroRun = 0;
        for (let z = 1; z <= lastNonZero; z++) {
          const v = quant[ZIGZAG[z]];
          if (v === 0) {
            zeroRun++;
            if (zeroRun === 16) { dctEstBits += 4; zeroRun = 0; }
          } else {
            const magBits = Math.max(1, Math.floor(Math.log2(Math.abs(v))) + 1);
            dctEstBits += 4 + magBits;
            zeroRun = 0;
          }
        }
        dctEstBits += 4;

        const reconFloat = inverseDCT8(dequant);
        const reconBlk = new Uint8ClampedArray(64);
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const rv = clamp(Math.round(reconFloat[r * 8 + c] + 128));
            reconBlk[r * 8 + c] = rv;
            grayDct[(by * 8 + r) * effW + (bx * 8 + c)] = rv;
          }
        }
        blocks[by * bw + bx] = { orig: origBlk, quant, recon: reconBlk };
      }
    }
    state.dctBlocks = blocks;
    state.dctBW = bw;
    state.dctBH = bh;
    state.dctSelBx = clamp(state.dctSelBx, 0, bw - 1);
    state.dctSelBy = clamp(state.dctSelBy, 0, bh - 1);

    const dctEstBytes = Math.ceil(dctEstBits / 8);

    const rleInput = new Uint8ClampedArray(effN);
    for (let i = 0; i < effN; i++) {
      const v = grayOrig[i];
      if (rleMode === 'lossless') rleInput[i] = v;
      else if (rleMode === 'step16') rleInput[i] = Math.min(240, Math.floor(v / 16) * 16);
      else rleInput[i] = v >= 128 ? 255 : 0;
    }
    const rlePairs = encodeRLE(rleInput);
    const grayRle = decodeRLE(rlePairs, effN);
    const rleBytes = rlePairs.length * 2;

    function toGrayImg(arr) {
      const img = createImageData(effW, effH);
      for (let i = 0; i < effN; i++) {
        const p = i * 4, v = arr[i];
        img.data[p] = img.data[p + 1] = img.data[p + 2] = v; img.data[p + 3] = 255;
      }
      return img;
    }

    putImage($('cvCompOrig'), toGrayImg(grayOrig));
    putImage($('cvCompDct'), toGrayImg(grayDct));
    putImage($('cvCompRle'), toGrayImg(grayRle));
    drawBlockHighlight($('cvCompOrig'), state.dctSelBx, state.dctSelBy);
    drawBlockHighlight($('cvCompDct'), state.dctSelBx, state.dctSelBy);

    const qDct = calcMsePsnr(grayOrig, grayDct);
    const qRle = calcMsePsnr(grayOrig, grayRle);

    const rawBytes = effN;
    const dctRatio = rawBytes / dctEstBytes;
    const dctSave = (1 - dctEstBytes / rawBytes) * 100;
    const rleRatio = rawBytes / rleBytes;
    const rleSave = (1 - rleBytes / rawBytes) * 100;
    const zeroPct = (1 - nonZeroTotal / effN) * 100;

    $('compRawSub').textContent = `${effW} × ${effH} · ${formatBytes(rawBytes)}`;
    $('compDctSub').textContent = `Q=${Q} · ${formatBytes(dctEstBytes)}`;
    $('compRleSub').textContent = `${rleMode === 'lossless' ? 'Lossless' : 'Simulasi'} · ${formatBytes(rleBytes)}`;

    $('compTableBody').innerHTML = `
      <tr><td>Ukuran Data</td><td class="num">${formatBytes(rawBytes)}</td><td class="highlight">${formatBytes(dctEstBytes)} (est. Zig-Zag)</td><td class="num">${formatBytes(rleBytes)}</td></tr>
      <tr><td>Rasio Pemampatan</td><td class="num">1.00 : 1</td><td class="highlight">${dctRatio.toFixed(2)} : 1</td><td class="num">${rleRatio.toFixed(2)} : 1</td></tr>
      <tr><td>Penghematan Ruang</td><td class="num">0.0%</td><td class="highlight">${dctSave.toFixed(1)}%</td><td class="num">${rleSave >= 0 ? rleSave.toFixed(1) + '%' : rleSave.toFixed(1) + '% (membesar)'}</td></tr>
      <tr><td>Detail Struktur</td><td class="num">${effN.toLocaleString('id-ID')} piksel</td><td class="num">${zeroPct.toFixed(1)}% koef. bernilai 0</td><td class="num">${rlePairs.length.toLocaleString('id-ID')} pasangan (v, run)</td></tr>
      <tr><td>MSE terhadap Asli</td><td class="num">0.00</td><td class="num">${qDct.mse.toFixed(2)}</td><td class="highlight">${qRle.mse.toFixed(2)}</td></tr>
      <tr><td>PSNR terhadap Asli</td><td class="num">&infin;</td><td class="num">${isFinite(qDct.psnr) ? qDct.psnr.toFixed(2) + ' dB' : '∞'}</td><td class="highlight">${isFinite(qRle.psnr) ? qRle.psnr.toFixed(2) + ' dB' : '∞ (Identik)'}</td></tr>
    `;

    const midY = Math.floor(effH / 2);
    const rowSlice = rleInput.subarray(midY * effW, (midY + 1) * effW);
    const rowPairs = encodeRLE(rowSlice);
    const rowBytes = rowPairs.length * 2;
    $('rleRowMeta').textContent = `y = ${midY} · ${effW} B raw → ${rowPairs.length} pasangan (${rowBytes} B)`;
    $('rleStream').innerHTML = rowPairs.map(([v, cnt]) =>
      `<span class="rle-token${cnt >= 10 ? ' long-run' : ''}">(${v}, ${cnt})</span>`
    ).join('');

    renderDctInspector();
  }

  function initCompressEvents() {
    ['compDctQ', 'rleQuantMode'].forEach(id => {
      $(id).addEventListener('input', renderCompressTab);
    });

    ['cvCompOrig', 'cvCompDct'].forEach(id => {
      $(id).addEventListener('click', e => {
        const cv = $(id);
        const rect = cv.getBoundingClientRect();
        const x = clamp(Math.floor(((e.clientX - rect.left) / rect.width) * cv.width), 0, cv.width - 1);
        const y = clamp(Math.floor(((e.clientY - rect.top) / rect.height) * cv.height), 0, cv.height - 1);
        state.dctSelBx = Math.floor(x / 8);
        state.dctSelBy = Math.floor(y / 8);
        renderCompressTab();
      });
    });
  }

  RC.renderCompressTab = renderCompressTab;
  RC.initCompressEvents = initCompressEvents;
})();