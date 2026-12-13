/* ===== 종이 악보 스캔 (카메라 · 보정 · 여러 장 묶기) ===== */
(function () {
  'use strict';
  var MS = window.MS, $ = MS.$;

  var items = [];       /* {src: dataURL, rot: 0|90|180|270, out: blob, outUrl} */
  var filter = 'scan';
  var busy = false;

  function loadImage(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = reject;
      img.src = dataUrl;
    });
  }

  function processOne(item) {
    return loadImage(item.src).then(function (img) {
      var rot = item.rot || 0;
      var maxW = 1500;
      var sw = img.naturalWidth, sh = img.naturalHeight;
      var scale = Math.min(1, maxW / sw);
      var w = Math.round(sw * scale), h = Math.round(sh * scale);
      var c = document.createElement('canvas');
      if (rot === 90 || rot === 270) { c.width = h; c.height = w; } else { c.width = w; c.height = h; }
      var ctx = c.getContext('2d');
      ctx.save();
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate(rot * Math.PI / 180);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();

      if (filter !== 'none') {
        var id = ctx.getImageData(0, 0, c.width, c.height);
        var d = id.data, n = d.length / 4;
        var hist = new Uint32Array(256);
        var gray = new Uint8ClampedArray(n);
        for (var i = 0, p = 0; i < d.length; i += 4, p++) {
          var g = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0;
          gray[p] = g;
          hist[g]++;
        }
        /* 2% ~ 98% 구간을 흰색~검정으로 늘린다 */
        var lo = 0, hi = 255, acc = 0, cut = n * 0.02;
        for (var v = 0; v < 256; v++) { acc += hist[v]; if (acc >= cut) { lo = v; break; } }
        acc = 0;
        for (var v2 = 255; v2 >= 0; v2--) { acc += hist[v2]; if (acc >= cut) { hi = v2; break; } }
        if (hi - lo < 30) { lo = Math.max(0, lo - 20); hi = Math.min(255, hi + 20); }
        var span = Math.max(1, hi - lo);
        for (var q = 0, j = 0; q < gray.length; q++, j += 4) {
          var t = (gray[q] - lo) / span;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          var out;
          if (filter === 'scan') {
            /* 종이 바탕은 흰색으로, 글자는 진하게 */
            out = t < 0.55 ? t * 120 : 255 - (1 - t) * 255 * 0.98;
            out = Math.min(255, Math.max(0, out));
            if (t > 0.86) out = 255;
          } else {
            out = t * 255;
          }
          d[j] = d[j + 1] = d[j + 2] = out;
          d[j + 3] = 255;
        }
        ctx.putImageData(id, 0, 0);
      }
      return new Promise(function (resolve) {
        if (c.toBlob) c.toBlob(function (b) { resolve(b); }, 'image/jpeg', 0.88);
        else resolve(MS.dataURLToBlob(c.toDataURL('image/jpeg', 0.88)));
      });
    });
  }

  function render() {
    var grid = $('#scanGrid');
    if (!grid) return;
    grid.innerHTML = items.map(function (it, i) {
      return '<div class="scan-item" data-i="' + i + '">' +
        (it.outUrl ? '<img src="' + it.outUrl + '" alt="">' : '<div class="noimg">…</div>') +
        '<button class="rm" data-rm="' + i + '" aria-label="빼기">✕</button>' +
        '<button class="rot" data-rot="' + i + '" aria-label="돌리기">⟳</button>' +
        '<span class="no">' + (i + 1) + '장</span></div>';
    }).join('') || '<p class="scan-tip">아직 사진이 없어요. “사진 더 찍기”를 눌러 주세요.</p>';
  }

  function reprocess() {
    if (!items.length) { render(); return Promise.resolve(); }
    busy = true;
    var chain = Promise.resolve();
    items.forEach(function (it) {
      chain = chain.then(function () {
        return processOne(it).then(function (b) {
          if (it.outUrl) URL.revokeObjectURL(it.outUrl);
          it.out = b;
          it.outUrl = URL.createObjectURL(b);
        }).catch(function (e) { console.warn(e); });
      });
    });
    return chain.then(function () {
      busy = false;
      render();
    });
  }

  function addFiles(files) {
    var arr = Array.prototype.slice.call(files || []);
    if (!arr.length) return;
    var chain = Promise.resolve();
    arr.forEach(function (f) {
      chain = chain.then(function () {
        if (!/^image\//.test(f.type)) return;
        return MS.blobToDataURL(f).then(function (url) {
          items.push({ src: url, rot: 0, out: null, outUrl: '' });
        });
      });
    });
    chain.then(function () {
      if (!$('#scanTitle').value) {
        var d = new Date();
        $('#scanTitle').value = '스캔 악보 ' + (d.getMonth() + 1) + '/' + d.getDate();
      }
      $('#scanSheet').hidden = false;
      render();
      return reprocess();
    });
  }

  function reset() {
    items.forEach(function (it) { if (it.outUrl) URL.revokeObjectURL(it.outUrl); });
    items = [];
    filter = 'scan';
    MS.$$('#scanSheet .scan-filter .chip').forEach(function (c) { c.classList.toggle('on', c.dataset.filter === 'scan'); });
    $('#scanGrid').innerHTML = '';
    $('#scanTitle').value = '';
    $('#scanSheet').hidden = true;
  }

  function save() {
    if (busy) { MS.toast('사진을 보정하는 중이에요'); return; }
    if (!items.length) { MS.toast('먼저 사진을 찍어 주세요'); return; }
    var title = ($('#scanTitle').value || '').trim() || '스캔 악보';
    var cat = $('#scanCat').value || '기타';
    var blobs = items.map(function (it) { return it.out; }).filter(Boolean);
    if (!blobs.length) { MS.toast('저장할 사진이 없어요'); return; }
    MS.toast('저장하는 중…');
    makeThumb(blobs[0]).then(function (tb) { return MS.blobToDataURL(tb); }).then(function (thumb) {
      var score = {
        id: 'sc-' + MS.uid(),
        title: title,
        composer: '종이 악보 스캔',
        category: cat,
        favorite: false,
        pages: blobs.map(function (b) { return { type: 'image', blob: b }; }),
        pageCount: blobs.length,
        thumb: thumb,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        practiceMs: 0,
        bpm: 84, beatsPerBar: 4
      };
      return MS.saveScore(score).then(function () {
        reset();
        MS.toast(blobs.length + '쪽 스캔 악보를 저장했어요');
        if (MS.library) MS.library.refresh();
      });
    }).catch(function (e) {
      console.error(e);
      MS.toast('저장하지 못했어요: ' + (e.message || e));
    });
  }

  function makeThumb(blob) {
    return new Promise(function (resolve) {
      var img = new Image();
      var url = URL.createObjectURL(blob);
      img.onload = function () {
        var w = 360, h = Math.round(img.naturalHeight * (w / img.naturalWidth));
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { resolve(b); }, 'image/jpeg', 0.82);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(blob); };
      img.src = url;
    });
  }

  function bind() {
    $('#btnScan').addEventListener('click', function () { $('#cameraInput').click(); });
    $('#cameraInput').addEventListener('change', function (e) {
      addFiles(e.target.files);
      e.target.value = '';
    });
    $('#scanMore').addEventListener('click', function () { $('#cameraInput').click(); });
    $('#scanClose').addEventListener('click', function () {
      if (items.length) {
        MS.ui.confirm('스캔한 사진을 버리고 닫을까요?', { danger: true, ok: '버리기' }).then(function (ok) {
          if (ok) reset();
        });
      } else reset();
    });
    $('#scanSave').addEventListener('click', save);

    $('#scanGrid').addEventListener('click', function (e) {
      var rm = e.target.closest('[data-rm]');
      if (rm) {
        var i = +rm.dataset.rm;
        if (items[i] && items[i].outUrl) URL.revokeObjectURL(items[i].outUrl);
        items.splice(i, 1);
        render();
        return;
      }
      var rot = e.target.closest('[data-rot]');
      if (rot) {
        var k = +rot.dataset.rot;
        if (items[k]) {
          items[k].rot = (items[k].rot + 90) % 360;
          reprocess();
        }
      }
    });

    MS.$$('#scanSheet .scan-filter .chip').forEach(function (chip) {
      chip.addEventListener('click', function () {
        MS.$$('#scanSheet .scan-filter .chip').forEach(function (c) { c.classList.remove('on'); });
        chip.classList.add('on');
        filter = chip.dataset.filter;
        reprocess();
      });
    });
  }

  MS.scan = { bind: bind, reset: reset };
})();
