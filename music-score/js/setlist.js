/* ===== 셋리스트 (콘티) ===== */
(function () {
  'use strict';
  var MS = window.MS, $ = MS.$;
  var KEY = 'setlists';
  var lists = [];
  var loaded = false;

  function load(force) {
    if (loaded && !force) return Promise.resolve(lists);
    return MS.store.get('kv', KEY).then(function (rec) {
      lists = (rec && rec.v) || [];
      loaded = true;
      return lists;
    }).catch(function () { lists = []; return lists; });
  }
  function save() {
    return MS.store.put('kv', { k: KEY, v: lists });
  }

  function scoreOf(id) {
    return (MS.library.all() || []).filter(function (s) { return s.id === id; })[0];
  }

  function render() {
    load().then(function () {
      var box = $('#setlistList');
      var valid = lists.map(function (l) {
        return {
          id: l.id, name: l.name, items: (l.items || []).filter(function (i) { return !!scoreOf(i); })
        };
      });
      box.innerHTML = valid.map(function (l, i) {
        var names = l.items.slice(0, 4).map(function (id) {
          var s = scoreOf(id);
          return '<span>' + MS.esc(s ? s.title : '') + '</span>';
        }).join('');
        if (l.items.length > 4) names += '<span>+' + (l.items.length - 4) + '</span>';
        return '<div class="sl-card" data-sl="' + l.id + '">' +
          '<div class="sl-hd"><span class="sl-i">📋</span><b>' + MS.esc(l.name) + '</b>' +
          '<span class="sl-n">' + l.items.length + '곡</span></div>' +
          '<div class="sl-items">' + (names || '<span>아직 담긴 곡이 없어요</span>') + '</div>' +
          '<div class="sl-acts">' +
          '<button class="btn small primary" data-play="' + l.id + '"' + (l.items.length ? '' : ' disabled style="opacity:.45"') + '>▶ 연주 시작</button>' +
          '<button class="btn small" data-edit="' + l.id + '">편집</button>' +
          '</div></div>';
      }).join('');
      $('#setlistEmpty').hidden = valid.length > 0;
      /* 사라진 악보는 목록에서 정리 (객체는 그대로 둔다) */
      var changed = false;
      lists.forEach(function (l) {
        var before = (l.items || []).length;
        l.items = (l.items || []).filter(function (id) { return !!scoreOf(id); });
        if (l.items.length !== before) changed = true;
      });
      if (changed) save();
    });
  }

  function create(name, items) {
    return load(true).then(function () {
      var l = { id: 'sl-' + MS.uid(), name: name || ('셋리스트 ' + (lists.length + 1)), items: (items || []).slice(), createdAt: Date.now() };
      lists.push(l);
      return save().then(function () { render(); return l; });
    });
  }

  function addTo(id, scoreId) {
    return load().then(function () {
      var l = lists.filter(function (x) { return x.id === id; })[0];
      if (!l) return false;
      l.items = l.items || [];
      if (l.items.indexOf(scoreId) < 0) l.items.push(scoreId);
      return save().then(function () { render(); return true; });
    });
  }

  function pickToAdd(scoreId) {
    load().then(function () {
      var html = '<div class="sheet-list">' +
        lists.map(function (l) {
          return '<button class="sheet-item" data-add="' + l.id + '"><span class="si">📋</span>' + MS.esc(l.name) +
            '<span style="margin-left:auto;color:#7f8da2;font-size:12px">' + (l.items || []).length + '곡</span></button>';
        }).join('') +
        '</div>' +
        '<button class="btn" id="slNew" style="width:100%;margin-top:12px">＋ 새 셋리스트 만들기</button>';
      MS.ui.openSheet('셋리스트에 담기', html, function (body) {
        body.addEventListener('click', function (e) {
          var b = e.target.closest('[data-add]');
          if (!b) return;
          var l = lists.filter(function (x) { return x.id === b.dataset.add; })[0];
          if (!l) return;
          if ((l.items || []).indexOf(scoreId) >= 0) { MS.toast('이미 담겨 있어요'); MS.ui.closeSheet(); return; }
          addTo(l.id, scoreId).then(function () {
            MS.ui.closeSheet();
            MS.toast('“' + l.name + '” 에 담았어요');
          });
        });
        $('#slNew').addEventListener('click', function () {
          MS.ui.prompt('새 셋리스트 이름', '주일 2부 예배').then(function (name) {
            if (name === null) return;
            create(name || undefined).then(function (l) {
              return addTo(l.id, scoreId).then(function () {
                MS.ui.closeSheet();
                MS.toast('“' + l.name + '” 을(를) 만들고 담았어요');
                MS.app.go('setlist');
              });
            });
          });
        });
      });
    });
  }

  function edit(id) {
    load().then(function () {
      var l = lists.filter(function (x) { return x.id === id; })[0];
      if (!l) return;
      function sheet() {
        var rows = (l.items || []).map(function (sid, i) {
          var s = scoreOf(sid);
          return '<div class="sl-row' + (s ? '' : ' gone') + '">' +
            '<span class="sl-num">' + (i + 1) + '</span>' +
            '<span class="sl-name">' + MS.esc(s ? s.title : '(지운 악보)') + '</span>' +
            '<button class="mini-b" data-up="' + i + '" aria-label="위로"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
            '<button class="mini-b" data-down="' + i + '" aria-label="아래로"' + (i === l.items.length - 1 ? ' disabled' : '') + '>↓</button>' +
            '<button class="mini-b del" data-del="' + i + '" aria-label="빼기">✕</button>' +
            '</div>';
        }).join('') || '<p class="scan-tip">아직 담긴 곡이 없어요. 아래에서 곡을 골라 보세요.</p>';
        var html =
          '<label class="field"><span>셋리스트 이름</span><input id="slName" type="text" value="' + MS.esc(l.name) + '"></label>' +
          '<div class="sl-edit-list">' + rows + '</div>' +
          '<div class="btn-row" style="margin-top:12px">' +
          '<button class="btn primary" id="slAddSong">＋ 곡 담기</button>' +
          '<button class="btn" id="slPlay">▶ 연주 시작</button>' +
          '<button class="btn danger" id="slDel">셋리스트 지우기</button>' +
          '</div>' +
          '<div class="tr-note">곡을 누르면 그 곡부터 바로 연주할 수 있어요. 연주 중 마지막 쪽에서 넘기면 다음 곡으로 이어집니다.</div>';
        MS.ui.openSheet('셋리스트 편집', html, function (body) {
          $('#slName').addEventListener('change', function () {
            l.name = (this.value || '').trim() || l.name;
            save().then(render);
          });
          body.addEventListener('click', function (e) {
            var up = e.target.closest('[data-up]'), down = e.target.closest('[data-down]'), del = e.target.closest('[data-del]');
            var row = e.target.closest('.sl-row');
            if (row && !up && !down && !del) {
              var idx = Array.prototype.indexOf.call(body.querySelectorAll('.sl-row'), row);
              MS.ui.closeSheet();
              play(id, idx);
              return;
            }
            if (up) {
              var i = +up.dataset.up;
              var t = l.items[i]; l.items[i] = l.items[i - 1]; l.items[i - 1] = t;
              save().then(function () { sheet(); render(); });
            } else if (down) {
              var j = +down.dataset.down;
              var t2 = l.items[j]; l.items[j] = l.items[j + 1]; l.items[j + 1] = t2;
              save().then(function () { sheet(); render(); });
            } else if (del) {
              l.items.splice(+del.dataset.del, 1);
              save().then(function () { sheet(); render(); });
            }
          });
          $('#slPlay').addEventListener('click', function () {
            MS.ui.closeSheet();
            play(id);
          });
          $('#slAddSong').addEventListener('click', function () { addSongs(l, sheet); });
          $('#slDel').addEventListener('click', function () {
            MS.ui.confirm('“' + l.name + '” 셋리스트를 지울까요? (악보는 그대로 남아요)', { danger: true, ok: '지우기' }).then(function (ok) {
              if (!ok) return;
              lists = lists.filter(function (x) { return x.id !== id; });
              save().then(function () {
                MS.ui.closeSheet();
                render();
                MS.toast('셋리스트를 지웠어요');
              });
            });
          });
        });
      }
      sheet();
    });
  }

  function addSongs(l, after) {
    var all = MS.library.all() || [];
    var html = '<div class="pick-list">' + all.map(function (s) {
      var has = (l.items || []).indexOf(s.id) >= 0;
      return '<button class="pick-item' + (has ? ' has' : '') + '" data-pick="' + s.id + '">' +
        '<span class="pick-th">' + (s.thumb ? '<img src="' + s.thumb + '" alt="">' : '🎼') + '</span>' +
        '<span class="pick-t"><b>' + MS.esc(s.title) + '</b><small>' + MS.esc(s.composer || s.category || '') + '</small></span>' +
        '<span class="pick-x">' + (has ? '✓' : '＋') + '</span></button>';
    }).join('') + '</div>' +
      '<button class="btn primary" id="pickDone" style="width:100%;margin-top:12px">완료</button>';
    MS.ui.openSheet('곡 담기', html, function (body) {
      body.addEventListener('click', function (e) {
        var b = e.target.closest('[data-pick]');
        if (!b) return;
        var id = b.dataset.pick;
        l.items = l.items || [];
        var k = l.items.indexOf(id);
        if (k >= 0) l.items.splice(k, 1); else l.items.push(id);
        b.classList.toggle('has');
        var x = b.querySelector('.pick-x');
        if (x) x.textContent = k >= 0 ? '＋' : '✓';
        save();
      });
      $('#pickDone').addEventListener('click', function () {
        MS.ui.closeSheet();
        save().then(function () { render(); if (after) after(); });
      });
    });
  }

  function play(id, startIndex) {
    load().then(function () {
      var l = lists.filter(function (x) { return x.id === id; })[0];
      if (!l) return;
      var ids = (l.items || []).filter(function (i) { return !!scoreOf(i); });
      if (!ids.length) { MS.toast('셋리스트에 담긴 곡이 없어요'); return; }
      var i = MS.clamp(startIndex || 0, 0, ids.length - 1);
      MS.viewer.open(ids[i], { queue: { name: l.name, ids: ids, index: i } });
    });
  }

  function bind() {
    $('#btnNewSetlist').addEventListener('click', function () {
      MS.ui.prompt('새 셋리스트 이름', '주일 2부 예배').then(function (name) {
        if (name === null) return;
        create(name).then(function () { MS.toast('셋리스트를 만들었어요'); });
      });
    });
    $('#setlistList').addEventListener('click', function (e) {
      var p = e.target.closest('[data-play]');
      if (p) { play(p.dataset.play); return; }
      var ed = e.target.closest('[data-edit]');
      if (ed) { edit(ed.dataset.edit); return; }
      var card = e.target.closest('[data-sl]');
      if (card) edit(card.dataset.sl);
    });
  }

  MS.setlist = {
    bind: bind,
    render: render,
    load: load,
    pickToAdd: pickToAdd,
    edit: edit,
    play: play,
    create: create
  };
})();
