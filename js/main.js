(() => {
  'use strict';

  const RC = window.RuangCitra;
  const {
    DEFAULT_W, DEFAULT_H, state, $, SAMPLES,
    generateSampleData, loadFileToImageData, bindInspector
  } = RC;

  function renderActiveTab() {
    if (state.activeTab === 'color') RC.renderColorTab();
    else if (state.activeTab === 'pixel') RC.renderPixelTab();
    else if (state.activeTab === 'hist') RC.renderHistTab();
    else if (state.activeTab === 'geom') RC.renderGeomTab();
    else if (state.activeTab === 'enhance') RC.renderEnhanceTab();
    else if (state.activeTab === 'compress') RC.renderCompressTab();
  }

  function updateSourceMeta() {
    $('sourceMeta').textContent = `Sumber: ${state.srcName} · ${state.srcW} × ${state.srcH} px (${(state.srcW * state.srcH).toLocaleString('id-ID')} piksel)`;
  }

  function initSampleButtons() {
    const container = $('sampleButtons');
    container.innerHTML = '';
    SAMPLES.forEach(s => {
      const btn = document.createElement('button');
      btn.className = 'sample-btn' + (s.id === state.sampleId ? ' active' : '');
      btn.dataset.id = s.id;

      const thumb = document.createElement('canvas');
      thumb.width = 68;
      thumb.height = 52;
      thumb.className = 'sample-thumb';
      s.draw(thumb.getContext('2d'), thumb.width, thumb.height);

      const txt = document.createElement('span');
      txt.textContent = s.name;
      btn.appendChild(thumb);
      btn.appendChild(txt);

      btn.addEventListener('click', () => {
        state.sampleId = s.id;
        state.srcName = s.name;
        state.srcW = DEFAULT_W;
        state.srcH = DEFAULT_H;
        state.srcData = generateSampleData(s.id, DEFAULT_W, DEFAULT_H);
        document.querySelectorAll('.sample-btn').forEach(b => b.classList.toggle('active', b.dataset.id === s.id));
        updateSourceMeta();
        renderActiveTab();
      });
      container.appendChild(btn);
    });
  }

  function initGlobalEvents() {
    // Tab navigation
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeTab = btn.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === `panel-${state.activeTab}`));
        renderActiveTab();
      });
    });

    // Main source image upload
    $('uploadMain').addEventListener('change', e => {
      const file = e.target.files[0];
      if (!file) return;
      loadFileToImageData(file, 320, true, (imgData, name) => {
        state.srcData = imgData;
        state.srcW = imgData.width;
        state.srcH = imgData.height;
        state.srcName = name;
        state.sampleId = null;
        document.querySelectorAll('.sample-btn').forEach(b => b.classList.remove('active'));
        updateSourceMeta();
        renderActiveTab();
      });
    });

    // Hover pixel inspector for all image canvases
    const inspectors = [
      ['cvColorOrig', 'Konversi · Asli'],
      ['cvColorOut', 'Konversi · Hasil'],
      ['cvPxA', 'Operasi Piksel · A'],
      ['cvPxB', 'Operasi Piksel · B'],
      ['cvPxOut', 'Operasi Piksel · Hasil'],
      ['cvHistOrig', 'Histogram · Asli'],
      ['cvStretchOrig', 'Stretching · Asli'],
      ['cvStretchOut', 'Stretching · Hasil'],
      ['cvMatchOrig', 'Matching · Asli'],
      ['cvMatchRef', 'Matching · Referensi'],
      ['cvMatchOut', 'Matching · Hasil'],
      ['cvGeomOrig', 'Geometri · Asli'],
      ['cvGeomOut', 'Geometri · Hasil'],
      ['cvEnhOrig', 'Perbaikan · Asli'],
      ['cvEnhGamma', 'Perbaikan · Gamma'],
      ['cvEnhEq', 'Perbaikan · Equalization'],
      ['cvCompOrig', 'Pemampatan · Asli'],
      ['cvCompDct', 'Pemampatan · DCT'],
      ['cvCompRle', 'Pemampatan · RLE']
    ];
    inspectors.forEach(([id, label]) => bindInspector($(id), label));
  }

  // ---------- Bootstrap ----------
  state.srcData = generateSampleData('sample1', DEFAULT_W, DEFAULT_H);
  initSampleButtons();
  initGlobalEvents();
  RC.initColorEvents();
  RC.initPixelEvents();
  RC.initHistEvents();
  RC.initGeomEvents();
  RC.initEnhanceEvents();
  RC.initCompressEvents();
  updateSourceMeta();
  RC.renderColorTab();
})();