(() => {
  'use strict';

  const RC = (window.RuangCitra = window.RuangCitra || {});

  RC.DEFAULT_W = 320;
  RC.DEFAULT_H = 240;

  // ---------- Global State ----------
  RC.state = {
    activeTab: 'color',
    srcW: RC.DEFAULT_W,
    srcH: RC.DEFAULT_H,
    srcData: null,
    srcName: 'Gradien & Bentuk',
    sampleId: 'sample1',
    uploadedB: null,
    uploadedRef: null,
    colorMode: 'gray',
    pixelCat: 'arith',
    histMode: 'analysis',
    flipH: false,
    flipV: false,
    dctSelBx: 19,
    dctSelBy: 14,
    dctBlocks: null,
    dctBW: 0,
    dctBH: 0
  };

  // ---------- DOM & Math Helpers ----------
  RC.$ = id => document.getElementById(id);

  RC.clamp = function (v, lo = 0, hi = 255) {
    return v < lo ? lo : v > hi ? hi : v;
  };

  RC.toHex = function (r, g, b) {
    return '#' + [r, g, b].map(v => RC.clamp(Math.round(v)).toString(16).padStart(2, '0')).join('').toUpperCase();
  };

  RC.formatBytes = function (bytes) {
    if (bytes < 1024) return `${bytes} B`;
    return `${(bytes / 1024).toFixed(2)} KB`;
  };

  // ---------- Color Space Conversions ----------
  RC.rgbToGray = function (r, g, b, method = 'bt601') {
    if (method === 'avg') return (r + g + b) / 3;
    if (method === 'bt709') return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return 0.299 * r + 0.587 * g + 0.114 * b;
  };

  RC.rgbToHsv = function (r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === rn) h = 60 * (((gn - bn) / d) % 6);
      else if (max === gn) h = 60 * ((bn - rn) / d + 2);
      else h = 60 * ((rn - gn) / d + 4);
    }
    if (h < 0) h += 360;
    const s = max === 0 ? 0 : d / max;
    const v = max;
    return { h, s, v };
  };

  RC.rgbToYCbCr = function (r, g, b) {
    const y = 0.299 * r + 0.587 * g + 0.114 * b;
    const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
    const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
    return { y: RC.clamp(y), cb: RC.clamp(cb), cr: RC.clamp(cr) };
  };

  RC.yCbCrToRgb = function (y, cb, cr) {
    const dcb = cb - 128, dcr = cr - 128;
    const r = RC.clamp(Math.round(y + 1.402 * dcr));
    const g = RC.clamp(Math.round(y - 0.344136 * dcb - 0.714136 * dcr));
    const b = RC.clamp(Math.round(y + 1.772 * dcb));
    return [r, g, b];
  };

  // ---------- Canvas & ImageData Helpers ----------
  RC.putImage = function (canvas, imgData) {
    canvas.width = imgData.width;
    canvas.height = imgData.height;
    canvas.getContext('2d').putImageData(imgData, 0, 0);
  };

  RC.createImageData = function (w, h) {
    return new ImageData(w, h);
  };

  RC.downloadCanvas = function (canvas, filename) {
    const a = document.createElement('a');
    a.download = filename;
    a.href = canvas.toDataURL('image/png');
    a.click();
  };

  RC.resizeImageData = function (src, tw, th) {
    const tmp = document.createElement('canvas');
    tmp.width = src.width;
    tmp.height = src.height;
    tmp.getContext('2d').putImageData(src, 0, 0);

    const out = document.createElement('canvas');
    out.width = tw;
    out.height = th;
    const octx = out.getContext('2d');
    octx.drawImage(tmp, 0, 0, tw, th);
    return octx.getImageData(0, 0, tw, th);
  };

  RC.loadFileToImageData = function (file, maxDim = 320, round8 = true, cb) {
    const reader = new FileReader();
    reader.onload = ev => {
      const img = new Image();
      img.onload = () => {
        let w = img.width, h = img.height;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        w = Math.max(64, Math.round(w * scale));
        h = Math.max(64, Math.round(h * scale));
        if (round8) {
          w = Math.max(64, Math.round(w / 8) * 8);
          h = Math.max(64, Math.round(h / 8) * 8);
        }
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        cb(ctx.getImageData(0, 0, w, h), file.name);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  };

  // ---------- Image Metrics & Histogram Data ----------
  RC.extractGray = function (imgData, method = 'bt601') {
    const d = imgData.data;
    const n = imgData.width * imgData.height;
    const out = new Uint8ClampedArray(n);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      out[i] = Math.round(RC.rgbToGray(d[p], d[p + 1], d[p + 2], method));
    }
    return out;
  };

  RC.buildHist = function (arr) {
    const h = new Uint32Array(256);
    for (let i = 0; i < arr.length; i++) h[RC.clamp(Math.round(arr[i]))]++;
    return h;
  };

  RC.buildCdfFromHist = function (hist, total) {
    const cdf = new Float64Array(256);
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist[i];
      cdf[i] = acc / total;
    }
    return cdf;
  };

  RC.calcGrayStats = function (grayArr) {
    const n = grayArr.length;
    const hist = new Uint32Array(256);
    let sum = 0, min = 255, max = 0;
    for (let i = 0; i < n; i++) {
      const v = RC.clamp(Math.round(grayArr[i]));
      hist[v]++;
      sum += v;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const mean = sum / n;
    let varSum = 0, entropy = 0;
    for (let i = 0; i < 256; i++) {
      const p = hist[i] / n;
      if (p > 0) entropy -= p * Math.log2(p);
      varSum += hist[i] * (i - mean) * (i - mean);
    }
    const std = Math.sqrt(varSum / n);
    return { n, hist, mean, std, min, max, entropy };
  };

  RC.calcMsePsnr = function (arrA, arrB) {
    const n = arrA.length;
    let sq = 0;
    for (let i = 0; i < n; i++) {
      const diff = arrA[i] - arrB[i];
      sq += diff * diff;
    }
    const mse = sq / n;
    const psnr = mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
    return { mse, psnr };
  };

  RC.renderStatsStrip = function (container, items) {
    container.innerHTML = items.map(
      it => `<div class="stat-item"><div class="stat-k">${it.k}</div><div class="stat-v">${it.v}</div></div>`
    ).join('');
  };

  // ---------- Built-in Procedural Samples (100% Offline) ----------
  RC.SAMPLES = [
    {
      id: 'sample1',
      name: 'Gradien & Bentuk',
      draw(ctx, w, h) {
        const bg = ctx.createLinearGradient(0, 0, w, h);
        bg.addColorStop(0, '#0f2547');
        bg.addColorStop(0.5, '#1e40af');
        bg.addColorStop(1, '#60a5fa');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        const rg = ctx.createRadialGradient(w * 0.72, h * 0.28, 6, w * 0.72, h * 0.28, 95);
        rg.addColorStop(0, '#fef08a');
        rg.addColorStop(0.45, '#f97316');
        rg.addColorStop(1, 'rgba(249,115,22,0)');
        ctx.fillStyle = rg;
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(w * 0.28, h * 0.44, 48, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#22c55e';
        ctx.fillRect(w * 0.45, h * 0.42, 74, 74);

        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.moveTo(w * 0.76, h * 0.40);
        ctx.lineTo(w * 0.90, h * 0.80);
        ctx.lineTo(w * 0.62, h * 0.80);
        ctx.closePath();
        ctx.fill();

        for (let x = 0; x < w; x++) {
          const v = Math.round((x / (w - 1)) * 255);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, h - 22, 1, 22);
        }
      }
    },
    {
      id: 'sample2',
      name: 'Pemandangan Mini',
      draw(ctx, w, h) {
        const sky = ctx.createLinearGradient(0, 0, 0, h * 0.62);
        sky.addColorStop(0, '#182436');
        sky.addColorStop(0.6, '#2d415c');
        sky.addColorStop(1, '#516984');
        ctx.fillStyle = sky;
        ctx.fillRect(0, 0, w, h * 0.62);

        ctx.fillStyle = '#8fa4bc';
        ctx.beginPath();
        ctx.arc(w * 0.75, h * 0.24, 24, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#283649';
        ctx.beginPath();
        ctx.moveTo(0, h * 0.62);
        ctx.lineTo(w * 0.22, h * 0.34);
        ctx.lineTo(w * 0.46, h * 0.56);
        ctx.lineTo(w * 0.68, h * 0.31);
        ctx.lineTo(w, h * 0.62);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#1e2c3a';
        ctx.beginPath();
        ctx.moveTo(0, h * 0.65);
        ctx.quadraticCurveTo(w * 0.28, h * 0.46, w * 0.58, h * 0.66);
        ctx.quadraticCurveTo(w * 0.85, h * 0.52, w, h * 0.68);
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fill();

        const water = ctx.createLinearGradient(0, h * 0.64, 0, h);
        water.addColorStop(0, '#2a3e54');
        water.addColorStop(1, '#141e2a');
        ctx.fillStyle = water;
        ctx.fillRect(0, h * 0.64, w, h * 0.36);

        ctx.fillStyle = 'rgba(148, 175, 205, 0.35)';
        for (let i = 0; i < 8; i++) {
          const y = h * 0.67 + i * 9;
          const rw = 50 - i * 4;
          ctx.fillRect(w * 0.75 - rw / 2 + (i % 2 ? 3 : -3), y, rw, 3);
        }

        ctx.fillStyle = '#15202b';
        ctx.fillRect(w * 0.16, h * 0.54, 42, 28);
        ctx.beginPath();
        ctx.moveTo(w * 0.14, h * 0.54);
        ctx.lineTo(w * 0.16 + 21, h * 0.44);
        ctx.lineTo(w * 0.16 + 48, h * 0.54);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#738da8';
        ctx.fillRect(w * 0.19, h * 0.58, 10, 10);
        ctx.fillRect(w * 0.24, h * 0.58, 10, 10);

        ctx.fillStyle = 'rgba(110, 134, 160, 0.2)';
        ctx.fillRect(18, 28, 100, 10);
        ctx.fillRect(130, 52, 85, 8);
      }
    },
    {
      id: 'sample3',
      name: 'Pola & Teks',
      draw(ctx, w, h) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, w, h);

        ctx.fillStyle = '#1d4ed8';
        ctx.fillRect(0, 0, w, 48);

        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(0, 48, w, 120);

        for (let y = 0; y < 3; y++) {
          for (let x = 0; x < 4; x++) {
            ctx.fillStyle = (x + y) % 2 === 0 ? '#0f172a' : '#3b82f6';
            ctx.fillRect(x * 80, 168 + y * 24, 80, 24);
          }
        }

        ctx.fillStyle = '#1e3a8a';
        ctx.fillRect(22, 70, 58, 76);
        ctx.fillStyle = '#60a5fa';
        ctx.fillRect(92, 70, 28, 76);

        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 20px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('RUANG CITRA 2026', w / 2, 24);

        ctx.fillStyle = '#0f172a';
        ctx.font = 'bold 28px sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText('PCD', 142, 98);
        ctx.font = 'bold 14px monospace';
        ctx.fillText('DCT · RLE · HIST', 142, 128);
      }
    }
  ];

  RC.generateSampleData = function (sampleId, w = RC.DEFAULT_W, h = RC.DEFAULT_H) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    const s = RC.SAMPLES.find(it => it.id === sampleId) || RC.SAMPLES[0];
    s.draw(ctx, w, h);
    return ctx.getImageData(0, 0, w, h);
  };

  // ---------- Pixel Inspector Binding ----------
  RC.bindInspector = function (canvas, label) {
    const { $, clamp, rgbToGray, rgbToHsv, rgbToYCbCr, toHex } = RC;
    canvas.addEventListener('mousemove', e => {
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const x = clamp(Math.floor(((e.clientX - rect.left) / rect.width) * canvas.width), 0, canvas.width - 1);
      const y = clamp(Math.floor(((e.clientY - rect.top) / rect.height) * canvas.height), 0, canvas.height - 1);
      const p = canvas.getContext('2d').getImageData(x, y, 1, 1).data;
      const r = p[0], g = p[1], b = p[2];
      const gray = Math.round(rgbToGray(r, g, b));
      const hsv = rgbToHsv(r, g, b);
      const ycc = rgbToYCbCr(r, g, b);

      $('inspLabel').textContent = label;
      $('inspSwatch').style.background = `rgb(${r},${g},${b})`;
      $('inspCoord').textContent = `(${x}, ${y})`;
      $('inspRGB').textContent = `${r}, ${g}, ${b}`;
      $('inspGray').textContent = `${gray}`;
      $('inspHSV').textContent = `${Math.round(hsv.h)}°, ${Math.round(hsv.s * 100)}%, ${Math.round(hsv.v * 100)}%`;
      $('inspYCbCr').textContent = `${Math.round(ycc.y)}, ${Math.round(ycc.cb)}, ${Math.round(ycc.cr)}`;
      $('inspHex').textContent = toHex(r, g, b);
    });
  };

  // ---------- Chart Helpers ----------
  RC.drawHistogram = function (canvas, series, opts = {}) {
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const padL = 42, padR = 12, padT = 14, padB = 26;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#090f1d';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const y = padT + (ph * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + pw, y);
      ctx.stroke();
    }

    let maxVal = 0;
    for (const s of series) {
      for (let i = 0; i < s.data.length; i++) {
        if (s.data[i] > maxVal) maxVal = s.data[i];
      }
    }
    if (maxVal === 0) maxVal = 1;

    const barW = pw / 256;
    for (const s of series) {
      if (s.type === 'bar') {
        ctx.fillStyle = s.color;
        for (let i = 0; i < 256; i++) {
          const bh = (s.data[i] / maxVal) * ph;
          ctx.fillRect(padL + i * barW, padT + ph - bh, Math.max(1, barW), bh);
        }
      } else {
        ctx.beginPath();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width || 1.6;
        for (let i = 0; i < 256; i++) {
          const x = padL + (i / 255) * pw;
          const y = padT + ph - (s.data[i] / maxVal) * ph;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        if (s.fill) {
          ctx.lineTo(padL + pw, padT + ph);
          ctx.lineTo(padL, padT + ph);
          ctx.closePath();
          ctx.fillStyle = s.fill;
          ctx.fill();
        }
      }
    }

    if (opts.cdf) {
      ctx.beginPath();
      ctx.strokeStyle = '#93c5fd';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      for (let i = 0; i < 256; i++) {
        const x = padL + (i / 255) * pw;
        const y = padT + ph - opts.cdf[i] * ph;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + ph);
    ctx.lineTo(padL + pw, padT + ph);
    ctx.stroke();

    ctx.fillStyle = '#8ea0bb';
    ctx.font = '10px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'center';
    [0, 64, 128, 192, 255].forEach(tick => {
      const x = padL + (tick / 255) * pw;
      ctx.fillText(String(tick), x, H - 8);
    });

    ctx.textAlign = 'right';
    ctx.fillText(opts.normalized ? maxVal.toFixed(3) : Math.round(maxVal).toString(), padL - 5, padT + 8);
    ctx.fillText('0', padL - 5, padT + ph + 3);
  };

  RC.drawCurve = function (canvas, fn, labelText = '') {
    const ctx = canvas.getContext('2d');
    const W = canvas.width, H = canvas.height;
    const padL = 40, padR = 16, padT = 14, padB = 26;
    const pw = W - padL - padR;
    const ph = H - padT - padB;

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#090f1d';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
    for (let i = 0; i <= 4; i++) {
      const y = padT + (ph * i) / 4;
      const x = padL + (pw * i) / 4;
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + pw, y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, padT + ph); ctx.stroke();
    }

    ctx.strokeStyle = '#475569';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(padL, padT + ph);
    ctx.lineTo(padL + pw, padT);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#60a5fa';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let r = 0; r <= 255; r++) {
      const s = RC.clamp(fn(r), 0, 255);
      const x = padL + (r / 255) * pw;
      const y = padT + ph - (s / 255) * ph;
      if (r === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + ph);
    ctx.lineTo(padL + pw, padT + ph);
    ctx.stroke();

    ctx.fillStyle = '#8ea0bb';
    ctx.font = '10px ui-monospace, Consolas, monospace';
    ctx.textAlign = 'center';
    [0, 64, 128, 192, 255].forEach(t => {
      ctx.fillText(String(t), padL + (t / 255) * pw, H - 8);
    });
    ctx.textAlign = 'right';
    ctx.fillText('255', padL - 5, padT + 8);
    ctx.fillText('0', padL - 5, padT + ph + 3);

    if (labelText) {
      ctx.fillStyle = '#93c5fd';
      ctx.textAlign = 'left';
      ctx.fillText(labelText, padL + 8, padT + 14);
    }
  };
})();