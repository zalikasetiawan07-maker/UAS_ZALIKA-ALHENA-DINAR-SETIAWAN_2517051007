(() => {
  'use strict';

  const RC = window.RuangCitra;
  const { state, $, putImage, createImageData, downloadCanvas } = RC;

  function matMul3(A, B) {
    const C = new Array(9).fill(0);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        C[r * 3 + c] =
          A[r * 3] * B[c] +
          A[r * 3 + 1] * B[3 + c] +
          A[r * 3 + 2] * B[6 + c];
      }
    }
    return C;
  }

  function invAffine3(M) {
    const a = M[0], b = M[1], tx = M[2];
    const c = M[3], d = M[4], ty = M[5];
    const det = a * d - b * c;
    if (Math.abs(det) < 1e-8) return null;
    const ia = d / det, ib = -b / det;
    const ic = -c / det, id = a / det;
    return [
      ia, ib, -(ia * tx + ib * ty),
      ic, id, -(ic * tx + id * ty),
      0, 0, 1
    ];
  }

  function renderGeomTab() {
    const src = state.srcData;
    if (!src) return;
    const w = src.width, h = src.height;
    const tx = Number($('geomTx').value);
    const ty = Number($('geomTy').value);
    const deg = Number($('geomRot').value);
    const sx = Number($('geomSx').value);
    const sy = Number($('geomSy').value);
    const interp = $('geomInterp').value;
    const fx = state.flipH ? -1 : 1;
    const fy = state.flipV ? -1 : 1;

    $('valTx').textContent = `${tx} px`;
    $('valTy').textContent = `${ty} px`;
    $('valRot').textContent = `${deg}°`;
    $('valSx').textContent = `${sx.toFixed(2)}×`;
    $('valSy').textContent = `${sy.toFixed(2)}×`;
    $('btnFlipH').classList.toggle('active', state.flipH && !state.flipV);
    $('btnFlipV').classList.toggle('active', !state.flipH && state.flipV);
    $('btnFlipHV').classList.toggle('active', state.flipH && state.flipV);

    const cx = w / 2, cy = h / 2;
    const rad = (deg * Math.PI) / 180;
    const cosT = Math.cos(rad), sinT = Math.sin(rad);

    const T_neg = [1, 0, -cx, 0, 1, -cy, 0, 0, 1];
    const F = [fx, 0, 0, 0, fy, 0, 0, 0, 1];
    const S = [sx, 0, 0, 0, sy, 0, 0, 0, 1];
    const R = [cosT, -sinT, 0, sinT, cosT, 0, 0, 0, 1];
    const T_pos = [1, 0, cx + tx, 0, 1, cy + ty, 0, 0, 1];

    const M = matMul3(T_pos, matMul3(R, matMul3(S, matMul3(F, T_neg))));
    const Minv = invAffine3(M);

    $('geomMatrix').innerHTML = M.map(v => `<div>${(Math.abs(v) < 0.0005 ? 0 : v).toFixed(3)}</div>`).join('');

    const out = createImageData(w, h);
    const s = src.data, d = out.data;

    const t0 = performance.now();
    if (Minv) {
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const ux = Minv[0] * x + Minv[1] * y + Minv[2];
          const uy = Minv[3] * x + Minv[4] * y + Minv[5];
          const p = (y * w + x) * 4;

          if (ux >= 0 && ux <= w - 1 && uy >= 0 && uy <= h - 1) {
            if (interp === 'nearest') {
              const rx = Math.round(ux), ry = Math.round(uy);
              const sp = (ry * w + rx) * 4;
              d[p] = s[sp]; d[p + 1] = s[sp + 1]; d[p + 2] = s[sp + 2]; d[p + 3] = 255;
            } else {
              const x0 = Math.floor(ux), y0 = Math.floor(uy);
              const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
              const dx = ux - x0, dy = uy - y0;
              const p00 = (y0 * w + x0) * 4;
              const p10 = (y0 * w + x1) * 4;
              const p01 = (y1 * w + x0) * 4;
              const p11 = (y1 * w + x1) * 4;
              for (let c = 0; c < 3; c++) {
                const top = s[p00 + c] * (1 - dx) + s[p10 + c] * dx;
                const bot = s[p01 + c] * (1 - dx) + s[p11 + c] * dx;
                d[p + c] = Math.round(top * (1 - dy) + bot * dy);
              }
              d[p + 3] = 255;
            }
          } else {
            d[p + 3] = 0;
          }
        }
      }
    }
    const elapsed = (performance.now() - t0).toFixed(2);
    putImage($('cvGeomOrig'), src);
    putImage($('cvGeomOut'), out);
    $('geomOrigSub').textContent = `${w} × ${h} px`;
    $('geomOutSub').textContent = `${interp === 'bilinear' ? 'Bilinear' : 'Nearest'} · ${elapsed} ms`;
  }

  function initGeomEvents() {
    $('geomSx').addEventListener('input', () => {
      if ($('geomLockScale').checked) $('geomSy').value = $('geomSx').value;
      renderGeomTab();
    });

    $('geomSy').addEventListener('input', () => {
      if ($('geomLockScale').checked) $('geomSx').value = $('geomSy').value;
      renderGeomTab();
    });

    ['geomTx', 'geomTy', 'geomRot', 'geomInterp'].forEach(id => {
      $(id).addEventListener('input', renderGeomTab);
    });

    $('btnFlipH').addEventListener('click', () => { state.flipH = !state.flipH; renderGeomTab(); });
    $('btnFlipV').addEventListener('click', () => { state.flipV = !state.flipV; renderGeomTab(); });
    $('btnFlipHV').addEventListener('click', () => {
      const both = state.flipH && state.flipV;
      state.flipH = !both; state.flipV = !both;
      renderGeomTab();
    });

    $('btnGeomReset').addEventListener('click', () => {
      $('geomTx').value = 0; $('geomTy').value = 0; $('geomRot').value = 0;
      $('geomSx').value = 1; $('geomSy').value = 1;
      state.flipH = false; state.flipV = false;
      renderGeomTab();
    });

    $('btnDlGeom').addEventListener('click', () => {
      downloadCanvas($('cvGeomOut'), 'ruangcitra-geometri.png');
    });
  }

  RC.renderGeomTab = renderGeomTab;
  RC.initGeomEvents = initGeomEvents;
})();