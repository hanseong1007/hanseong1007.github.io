/* ===== 내 악보 라이브러리 ===== */
(function () {
  'use strict';
  var MS = window.MS, $ = MS.$;

  var state = { cat: 'all', q: '' };
  var scores = [];
  var loaded = false;

  function thumbMarkup(sc) {
    if (sc.thumb) return '<img src="' + sc.thumb + '" alt="">';
    return '<div class="noimg">🎼</div>';
  }

  function catLabel(c) { return c || '기타'; }

  function renderChips() {
    var counts = { all: scores.length, fav: 0, recent: 0 };
    MS.CATEGORIES.forEach(function (c) { counts[c] = 0; });
    var now = Date.now();
    scores.forEach(function (s) {
      if (s.favorite) counts.fav++;
      if (s.lastOpened && now - s.lastOpened < 1000 * 60 * 60 * 24 * 30) counts.recent++;
      counts[s.category] = (counts[s.category] || 0) + 1;
    });
    var items = [
      { k: 'all', t: '전체', n: counts.all },
      { k: 'fav', t: '⭐ 즐겨찾기', n: counts.fav },
      { k: 'recent', t: '🕘 최근', n: counts.recent }
    ].concat(MS.CATEGORIES.map(function (c) { return { k: c, t: c, n: counts[c] || 0 }; }));
    var box = $('#catChips');
    box.innerHTML = items.map(function (it) {
      return '<button class="chip' + (state.cat === it.k ? ' on' : '') + '" data-cat="' + MS.esc(it.k) + '">' +
        MS.esc(it.t) + '<span class="n">' + it.n + '</span></button>';
    }).join('');
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var list = scores.slice();
    if (state.cat === 'fav') list = list.filter(function (s) { return s.favorite; });
    else if (state.cat === 'recent') {
      list = list.filter(function (s) { return s.lastOpened; })
        .sort(function (a, b) { return (b.lastOpened || 0) - (a.lastOpened || 0); })
        .slice(0, 12);
    } else if (state.cat !== 'all') {
      list = list.filter(function (s) { return (s.category || '기타') === state.cat; });
    }
    if (q) {
      list = list.filter(function (s) {
        return ((s.title || '') + ' ' + (s.composer || '') + ' ' + (s.category || '')).toLowerCase().indexOf(q) >= 0;
      });
    }
    return list;
  }

  function render() {
    renderChips();
    var list = filtered();
    var grid = $('#scoreGrid');
    grid.innerHTML = list.map(function (s) {
      return '<article class="card" data-id="' + s.id + '">' +
        '<div class="thumb">' + thumbMarkup(s) +
        (s.favorite ? '<span class="fav">★</span>' : '') +
        '<span class="badge">' + (s.pageCount || 1) + '쪽</span>' +
        '</div>' +
        '<button class="card-menu" data-menu="' + s.id + '" aria-label="메뉴">⋯</button>' +
        '<div class="card-b"><h3>' + MS.esc(s.title || '제목 없는 악보') + '</h3>' +
        '<p>' + MS.esc([s.composer, catLabel(s.category)].filter(Boolean).join(' · ')) + '</p></div>' +
        '</article>';
    }).join('') +
      '<button class="card newcard" id="gridNew"><span>＋</span>악보 추가</button>';

    var empty = $('#libEmpty');
    empty.hidden = !(loaded && !scores.length && !state.q);
    if (loaded && scores.length && !list.length) {
      grid.innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="empty-i">🔍</div><b>찾는 악보가 없어요</b><p>다른 검색어나 분류로 찾아보세요.</p></div>' + grid.innerHTML;
    }
  }

  function refresh() {
    return Promise.all([MS.allScores(), MS.pos.all()]).then(function (res) {
      var list = res[0], pos = res[1] || {};
      list.forEach(function (s) {
        if (pos[s.id]) { s.lastPage = pos[s.id].p; s.lastOpened = pos[s.id].at; }
      });
      scores = list;
      loaded = true;
      render();
      if (MS.practice) MS.practice.renderByScore(scores);
      if (MS.setlist) MS.setlist.render();
    }).catch(function (e) {
      console.error(e);
      MS.toast('악보 목록을 불러오지 못했어요');
    });
  }

  /* ---------- 올리기 ---------- */
  function addFiles(files) {
    var arr = Array.prototype.slice.call(files || []);
    if (!arr.length) return;
    var pdfs = arr.filter(function (f) { return /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name); });
    var imgs = arr.filter(function (f) { return /^image\//.test(f.type); });
    var chain = Promise.resolve();
    var added = 0;

    pdfs.forEach(function (f) {
      chain = chain.then(function () {
        MS.toast('PDF 읽는 중… ' + f.name, 4000);
        return MS.pdf.inspect(f).then(function (info) {
          var score = {
            id: 'pdf-' + MS.uid(),
            title: f.name.replace(/\.pdf$/i, ''),
            composer: '',
            category: '기타',
            favorite: false,
            pdfBlob: f,
            pages: [],
            pageCount: info.pageCount,
            thumb: info.thumb,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            practiceMs: 0,
            bpm: 84, beatsPerBar: 4
          };
          return MS.saveScore(score).then(function () { added++; });
        }).catch(function (e) {
          console.error(e);
          MS.toast(f.name + ' 을(를) 읽지 못했어요');
        });
      });
    });

    if (imgs.length) {
      chain = chain.then(function () {
        MS.toast(imgs.length > 1 ? '사진 ' + imgs.length + '장을 한 곡으로 묶는 중…' : '사진 불러오는 중…', 4000);
        var blobs = [];
        var seq = Promise.resolve();
        imgs.forEach(function (f) {
          seq = seq.then(function () { return makePage(f).then(function (b) { blobs.push(b); }); });
        });
        return seq.then(function () {
          return MS.blobToDataURL(imgs[0]).then(function (first) {
            return makeThumb(first).then(function (thumb) {
              var name = imgs[0].name.replace(/\.[^.]+$/, '');
              var score = {
                id: 'img-' + MS.uid(),
                title: imgs.length > 1 ? name + ' 외 ' + (imgs.length - 1) + '장' : name,
                composer: '',
                category: '기타',
                favorite: false,
                pages: blobs.map(function (b) { return { type: 'image', blob: b }; }),
                pageCount: blobs.length,
                thumb: thumb,
                createdAt: Date.now(),
                updatedAt: Date.now(),
                practiceMs: 0,
                bpm: 84, beatsPerBar: 4
              };
              return MS.saveScore(score).then(function () { added++; });
            });
          });
        });
      });
    }

    chain.then(function () {
      refresh();
      if (added) MS.toast(added + '곡을 내 악보에 담았어요');
    }).catch(function (e) {
      console.error(e);
      MS.toast('올리지 못했어요: ' + (e.message || e));
    });
  }

  function makePage(file) {
    /* 너무 큰 사진은 줄여 저장 (기기 용량·속도) */
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        var maxW = 1700;
        var sc = Math.min(1, maxW / img.naturalWidth);
        var c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * sc);
        c.height = Math.round(img.naturalHeight * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { resolve(b || file); }, 'image/jpeg', 0.92);
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(file); };
      img.src = url;
    });
  }

  function makeThumb(dataUrl) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var w = 360, h = Math.round(img.naturalHeight * (w / img.naturalWidth));
        var c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d').drawImage(img, 0, 0, w, h);
        c.toBlob(function (b) { resolve(b ? b : ''); }, 'image/jpeg', 0.82);
      };
      img.onerror = function () { resolve(''); };
      img.src = dataUrl;
    }).then(function (blob) {
      return blob ? MS.blobToDataURL(blob) : '';
    });
  }

  /* ---------- 카드 메뉴 ---------- */
  function openMenu(id) {
    var sc = scores.filter(function (s) { return s.id === id; })[0];
    if (!sc) return;
    var html =
      '<div class="sheet-list">' +
      '<button class="sheet-item" data-act="open"><span class="si">📖</span>악보 열기</button>' +
      '<button class="sheet-item" data-act="fav"><span class="si">' + (sc.favorite ? '★' : '☆') + '</span>' + (sc.favorite ? '즐겨찾기에서 빼기' : '즐겨찾기에 담기') + '</button>' +
      '<button class="sheet-item" data-act="info"><span class="si">✏️</span>이름 · 분류 고치기</button>' +
      '<button class="sheet-item" data-act="setlist"><span class="si">📋</span>셋리스트에 담기</button>' +
      '<button class="sheet-item danger" data-act="delete"><span class="si">🗑</span>악보 지우기</button>' +
      '</div>';
    MS.ui.openSheet(sc.title || '악보', html, function (body) {
      body.addEventListener('click', function (e) {
        var b = e.target.closest('[data-act]');
        if (!b) return;
        var act = b.dataset.act;
        MS.ui.closeSheet();
        if (act === 'open') MS.viewer.open(sc.id);
        else if (act === 'fav') {
          sc.favorite = !sc.favorite;
          MS.saveScore(sc).then(refresh);
        } else if (act === 'info') editInfo(sc.id);
        else if (act === 'setlist') MS.setlist.pickToAdd(sc.id);
        else if (act === 'delete') remove(sc.id);
      });
    });
  }

  function editInfo(id) {
    MS.getScore(id).then(function (sc) {
      if (!sc) return;
      var cats = MS.CATEGORIES.map(function (c) {
        return '<option' + ((sc.category || '기타') === c ? ' selected' : '') + '>' + c + '</option>';
      }).join('');
      var html =
        '<label class="field"><span>곡 제목</span><input id="eiTitle" type="text" value="' + MS.esc(sc.title || '') + '"></label>' +
        '<label class="field"><span>작곡 · 편곡</span><input id="eiComposer" type="text" value="' + MS.esc(sc.composer || '') + '" placeholder="예) 찬송가 305장"></label>' +
        '<label class="field"><span>분류</span><select id="eiCat">' + cats + '</select></label>' +
        '<div class="tr-grid">' +
        '<label class="field"><span>조(key)</span><input id="eiKey" type="text" value="' + MS.esc(sc.key || '') + '" placeholder="예) G"></label>' +
        '<label class="field"><span>BPM</span><input id="eiBpm" type="number" min="30" max="240" value="' + (sc.bpm || 84) + '"></label>' +
        '<label class="field"><span>박자</span><select id="eiBeats"><option value="2"' + (sc.beatsPerBar === 2 ? ' selected' : '') + '>2/4</option><option value="3"' + (sc.beatsPerBar === 3 ? ' selected' : '') + '>3/4</option><option value="4"' + ((!sc.beatsPerBar || sc.beatsPerBar === 4) ? ' selected' : '') + '>4/4</option><option value="6"' + (sc.beatsPerBar === 6 ? ' selected' : '') + '>6/8</option></select></label>' +
        '</div>' +
        '<div class="btn-row" style="margin-top:14px"><button class="btn primary" id="eiSave">저장</button>' +
        '<button class="btn" id="eiAddList">셋리스트에 담기</button></div>';
      MS.ui.openSheet('악보 정보', html, function (body) {
        $('#eiSave').addEventListener('click', function () {
          sc.title = ($('#eiTitle').value || '').trim() || '제목 없는 악보';
          sc.composer = ($('#eiComposer').value || '').trim();
          sc.category = $('#eiCat').value;
          sc.key = ($('#eiKey').value || '').trim();
          sc.bpm = MS.clamp(+$('#eiBpm').value || 84, 30, 240);
          sc.beatsPerBar = +$('#eiBeats').value || 4;
          MS.saveScore(sc).then(function () {
            MS.ui.closeSheet();
            MS.toast('악보 정보를 저장했어요');
            refresh();
            if (MS.viewer.isOpen() && MS.viewer.current() && MS.viewer.current().id === sc.id) {
              var t = MS.viewer.current();
              t.title = sc.title; t.composer = sc.composer;
            }
          });
        });
        $('#eiAddList').addEventListener('click', function () {
          MS.ui.closeSheet();
          MS.setlist.pickToAdd(sc.id);
        });
      });
    });
  }

  function remove(id, after) {
    MS.getScore(id).then(function (sc) {
      if (!sc) return;
      MS.ui.confirm('“' + (sc.title || '이 악보') + '” 를 지울까요?\n필기까지 함께 지워집니다.', { danger: true, ok: '지우기' }).then(function (ok) {
        if (!ok) return;
        MS.store.del('scores', id).then(function () {
          return MS.store.all('notes').then(function (list) {
            return Promise.all((list || []).filter(function (n) { return n.scoreId === id; })
              .map(function (n) { return MS.store.del('notes', n.id); }));
          });
        }).then(function () {
          MS.toast('악보를 지웠어요');
          refresh();
          if (after) after();
        });
      });
    });
  }

  function bind() {
    $('#btnUpload').addEventListener('click', function () { $('#fileInput').click(); });
    $('#btnUpload2').addEventListener('click', function () { $('#fileInput').click(); });
    $('#fileInput').addEventListener('change', function (e) {
      addFiles(e.target.files);
      e.target.value = '';
    });

    $('#searchInput').addEventListener('input', function () {
      state.q = this.value;
      render();
    });
    $('#searchClear').addEventListener('click', function () {
      $('#searchInput').value = '';
      state.q = '';
      render();
      $('#searchInput').focus();
    });

    $('#catChips').addEventListener('click', function (e) {
      var b = e.target.closest('[data-cat]');
      if (!b) return;
      state.cat = b.dataset.cat;
      render();
    });

    $('#scoreGrid').addEventListener('click', function (e) {
      var menu = e.target.closest('[data-menu]');
      if (menu) { e.stopPropagation(); openMenu(menu.dataset.menu); return; }
      if (e.target.closest('#gridNew')) { $('#fileInput').click(); return; }
      var card = e.target.closest('.card[data-id]');
      if (card) {
        if (suppressClick) { suppressClick = false; return; }
        MS.viewer.open(card.dataset.id);
      }
    });

    /* 길게 누르면 메뉴 */
    var pressTimer = null, pressId = null, suppressClick = false;
    $('#scoreGrid').addEventListener('pointerdown', function (e) {
      var card = e.target.closest('.card[data-id]');
      if (!card) return;
      pressId = card.dataset.id;
      clearTimeout(pressTimer);
      pressTimer = setTimeout(function () {
        pressId = null;
        suppressClick = true;
        setTimeout(function () { suppressClick = false; }, 700);
        if (navigator.vibrate) { try { navigator.vibrate(12); } catch (err) {} }
        openMenu(card.dataset.id);
      }, 550);
    });
    ['pointerup', 'pointermove', 'pointercancel', 'scroll'].forEach(function (ev) {
      window.addEventListener(ev, function () { clearTimeout(pressTimer); }, { passive: true });
    });
  }

  MS.library = {
    bind: bind,
    refresh: refresh,
    editInfo: editInfo,
    remove: remove,
    addFiles: addFiles,
    all: function () { return scores; }
  };
})();
