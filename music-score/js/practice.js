/* ===== 연습 타이머 · 스트릭 · 통계 · 백업 ===== */
(function () {
  'use strict';
  var MS = window.MS, $ = MS.$;
  var KEY = 'practice';
  var data = null;          /* {days:{},scores:{}} */
  var active = { id: null, startedAt: 0, timer: null, paused: false };

  function load() {
    if (data) return Promise.resolve(data);
    return MS.store.get('kv', KEY).then(function (rec) {
      data = (rec && rec.v) || { days: {}, scores: {} };
      data.days = data.days || {};
      data.scores = data.scores || {};
      return data;
    }).catch(function () { data = { days: {}, scores: {} }; return data; });
  }
  function save() { return MS.store.put('kv', { k: KEY, v: data }); }

  function add(sec) {
    if (!data || sec <= 0) return;
    var day = MS.dayKey();
    data.days[day] = (data.days[day] || 0) + sec;
    if (active.id) data.scores[active.id] = (data.scores[active.id] || 0) + sec;
  }

  function begin(scoreId) {
    return load().then(function () {
      end();
      active.id = scoreId;
      active.startedAt = Date.now();
      active.paused = false;
      clearInterval(active.timer);
      active.timer = setInterval(commit, 10000);
    });
  }

  function commit() {
    if (!active.id || active.paused) return;
    var now = Date.now();
    var sec = Math.round((now - active.startedAt) / 1000);
    if (sec < 3) return;
    active.startedAt = now;
    if (sec > 600) sec = 600;   /* 잠든 사이 과대 집계 방지 */
    add(sec);
    save();
  }

  function end() {
    if (!active.id) return;
    commit();
    clearInterval(active.timer);
    active.id = null;
    active.startedAt = 0;
    active.paused = false;
    save();
  }

  function pause() {
    if (!active.id || active.paused) return;
    commit();
    active.paused = true;
  }
  function resume() {
    if (!active.id || !active.paused) return;
    active.paused = false;
    active.startedAt = Date.now();
  }

  function timeText(sec) {
    sec = Math.round(sec || 0);
    if (sec < 60) return sec ? sec + '초' : '0분';
    return MS.minText(sec);
  }

  function streak(days) {
    var d = new Date();
    var n = 0;
    if (!days[MS.dayKey(d)]) d.setDate(d.getDate() - 1);
    while (days[MS.dayKey(d)] > 0) {
      n++;
      d.setDate(d.getDate() - 1);
      if (n > 3650) break;
    }
    return n;
  }

  function weekData(days) {
    var out = [];
    var today = new Date();
    var names = ['일', '월', '화', '수', '목', '금', '토'];
    for (var i = 6; i >= 0; i--) {
      var d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      var k = MS.dayKey(d);
      out.push({ key: k, label: names[d.getDay()], sec: days[k] || 0, today: i === 0 });
    }
    return out;
  }

  function renderByScore(scores) {
    if (!scores) return;
    if (!data) { load().then(function () { renderByScore(scores); }); return; }
    var box = $('#pByScore');
    if (!box) return;
    var byId = {};
    scores.forEach(function (s) { byId[s.id] = s; });
    var rows = Object.keys(data.scores || {}).map(function (id) {
      return { id: id, sec: data.scores[id] || 0, title: (byId[id] && byId[id].title) || '지운 악보' };
    }).filter(function (r) { return r.sec > 0 && byId[r.id]; })
      .sort(function (a, b) { return b.sec - a.sec; })
      .slice(0, 8);
    if (!rows.length) {
      box.innerHTML = '<p class="panel-p" style="margin:0">악보를 열어 연주하면 곡별 시간이 여기에 쌓여요.</p>';
      return;
    }
    var max = rows[0].sec || 1;
    box.innerHTML = rows.map(function (s) {
      var w = Math.max(4, Math.round((s.sec / max) * 100));
      return '<div class="bs-row"><span class="bs-t">' + MS.esc(s.title) + '</span>' +
        '<span class="bs-bar"><i style="width:' + w + '%"></i></span>' +
        '<span class="bs-v">' + timeText(s.sec) + '</span></div>';
    }).join('');
  }

  function render() {
    return load().then(function () {
      var days = data.days || {};
      var todaySec = days[MS.dayKey()] || 0;
      var week = weekData(days);
      var weekSec = week.reduce(function (a, d) { return a + d.sec; }, 0);
      $('#pToday').textContent = timeText(todaySec);
      $('#pStreak').textContent = streak(days) + '일';
      $('#pWeek').textContent = timeText(weekSec);

      var goal = MS.settings().goalMin || 30;
      $('#pGoalTxt').textContent = '목표 ' + goal + '분';
      $('#goalInput').value = goal;
      $('#goalOut').textContent = goal + '분';

      var weekMax = week.reduce(function (a, d) { return Math.max(a, d.sec); }, 0);
      var max = Math.max(weekMax, goal * 60 * 0.5, 300);   /* 작은 기록도 막대가 보이도록 */
      $('#pBars').innerHTML = week.map(function (d) {
        var h = Math.max(d.sec ? 8 : 3, Math.round((d.sec / max) * 84));
        var mins = d.sec ? (d.sec < 60 ? '<1' : Math.round(d.sec / 60)) : '';
        return '<div class="bar' + (d.today ? ' today' : '') + '">' +
          '<b>' + mins + '</b>' +
          '<i style="height:' + h + 'px"></i><span>' + d.label + '</span></div>';
      }).join('');

      var total = Object.keys(data.scores || {}).reduce(function (a, k) { return a + (data.scores[k] || 0); }, 0);
      $('#pTotal').textContent = total ? timeText(total) + ' 누적' : '';
      renderByScore(MS.library ? MS.library.all() : []);
    });
  }

  /* ---------- 백업 / 복원 ---------- */
  function backup() {
    MS.toast('백업 파일을 만드는 중…', 4000);
    var scores;
    return MS.allScores().then(function (list) {
      scores = list;
      return MS.store.all('notes');
    }).then(function (notes) {
      var chain = Promise.resolve();
      var out = [];
      scores.forEach(function (s) {
        chain = chain.then(function () {
          var rec = {
            id: s.id, title: s.title, composer: s.composer, category: s.category,
            favorite: !!s.favorite, sample: !!s.sample, pageCount: s.pageCount,
            thumb: s.thumb || '', bpm: s.bpm, beatsPerBar: s.beatsPerBar, key: s.key,
            practiceMs: s.practiceMs || 0, lastPage: s.lastPage || 0, lastOpened: s.lastOpened || 0,
            createdAt: s.createdAt, updatedAt: s.updatedAt, pages: []
          };
          var jobs = (s.pages || []).map(function (p) {
            if (p.blob) return MS.blobToDataURL(p.blob).then(function (d) { rec.pages.push({ type: p.type || 'image', data: d }); });
            rec.pages.push({ type: p.type });
            return Promise.resolve();
          });
          var pdfJob = s.pdfBlob ? MS.blobToDataURL(s.pdfBlob).then(function (d) { rec.pdf = d; }) : Promise.resolve();
          return Promise.all(jobs.concat([pdfJob])).then(function () { out.push(rec); });
        });
      });
      return chain.then(function () {
        return MS.store.all('kv');
      }).then(function (kv) {
        var payload = {
          app: 'music-score', v: 1, at: Date.now(),
          settings: MS.settings(),
          notes: (notes || []).filter(function (n) { return (n.strokes || []).length; }),
          kv: (kv || []).filter(function (r) { return r.k === 'setlists' || r.k === 'practice'; }),
          scores: out
        };
        var blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
        var d = new Date();
        var name = '마이뮤직-백업-' + d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2) + '.json';
        MS.download(name, blob);
        MS.toast(out.length + '곡 백업 파일을 저장했어요', 2600);
      });
    }).catch(function (e) {
      console.error(e);
      MS.toast('백업하지 못했어요: ' + (e.message || e));
    });
  }

  function restore(file) {
    return file.text().then(function (txt) {
      var j = JSON.parse(txt);
      if (!j || j.app !== 'music-score' || !Array.isArray(j.scores)) throw new Error('마이뮤직 백업 파일이 아니에요');
      return MS.ui.confirm('백업 ' + j.scores.length + '곡을 이 기기에 더할까요?\n같은 악보는 건너뜁니다.', { ok: '불러오기' }).then(function (ok) {
        if (!ok) return;
        var added = 0, skipped = 0;
        var chain = Promise.resolve();
        j.scores.forEach(function (r) {
          chain = chain.then(function () {
            return MS.getScore(r.id).then(function (exists) {
              if (exists) { skipped++; return; }
              var s = {
                id: r.id, title: r.title, composer: r.composer, category: r.category,
                favorite: r.favorite, sample: r.sample, pageCount: r.pageCount || (r.pages || []).length,
                thumb: r.thumb, bpm: r.bpm, beatsPerBar: r.beatsPerBar, key: r.key,
                practiceMs: r.practiceMs || 0, lastPage: r.lastPage || 0, lastOpened: r.lastOpened || 0,
                createdAt: r.createdAt || Date.now(), updatedAt: Date.now(),
                pages: []
              };
              if (r.pdf) s.pdfBlob = MS.dataURLToBlob(r.pdf);
              (r.pages || []).forEach(function (p) {
                s.pages.push(p.data ? { type: p.type || 'image', blob: MS.dataURLToBlob(p.data) } : { type: p.type || 'pdf' });
              });
              if (!s.pageCount) s.pageCount = s.pages.length || 1;
              return MS.saveScore(s).then(function () { added++; });
            });
          });
        });
        return chain.then(function () {
          var noteJobs = (j.notes || []).map(function (n) {
            return MS.store.get('notes', n.id).then(function (ex) {
              if (ex) return;
              return MS.store.put('notes', n);
            });
          });
          return Promise.all(noteJobs).then(function () {
            if (j.settings) MS.saveSettings(j.settings);
            /* 셋리스트·연습기록은 합친다 */
            var kvJobs = (j.kv || []).map(function (rec) {
              return MS.store.get('kv', rec.k).then(function (cur) {
                if (rec.k === 'setlists') {
                  var have = (cur && cur.v) || [];
                  var ids = have.map(function (x) { return x.id; });
                  (rec.v || []).forEach(function (l) { if (ids.indexOf(l.id) < 0) have.push(l); });
                  return MS.store.put('kv', { k: 'setlists', v: have });
                }
                if (rec.k === 'practice') {
                  var base = (cur && cur.v) || { days: {}, scores: {} };
                  var inc = rec.v || { days: {}, scores: {} };
                  Object.keys(inc.days || {}).forEach(function (d) {
                    base.days[d] = Math.max(base.days[d] || 0, inc.days[d]);
                  });
                  Object.keys(inc.scores || {}).forEach(function (s) {
                    base.scores[s] = Math.max(base.scores[s] || 0, inc.scores[s]);
                  });
                  data = null;
                  return MS.store.put('kv', { k: 'practice', v: base });
                }
              });
            });
            return Promise.all(kvJobs);
          });
        }).then(function () {
          MS.toast(added + '곡을 불러왔어요' + (skipped ? ' (' + skipped + '곡은 이미 있음)' : ''));
          if (MS.library) MS.library.refresh();
          if (MS.setlist) MS.setlist.render();
          render();
        });
      });
    }).catch(function (e) {
      console.error(e);
      MS.toast('불러오지 못했어요: ' + (e.message || e));
    });
  }

  function bind() {
    $('#goalInput').addEventListener('input', function () {
      $('#goalOut').textContent = this.value + '분';
    });
    $('#goalInput').addEventListener('change', function () {
      MS.saveSettings({ goalMin: +this.value });
      render();
    });
    $('#btnBackup').addEventListener('click', backup);
    $('#btnRestore').addEventListener('click', function () { $('#restoreInput').click(); });
    $('#restoreInput').addEventListener('change', function (e) {
      var f = e.target.files[0];
      e.target.value = '';
      if (f) restore(f);
    });
  }

  MS.practice = {
    bind: bind,
    begin: begin,
    end: end,
    pause: pause,
    resume: resume,
    render: render,
    renderByScore: renderByScore,
    backup: backup,
    restore: restore
  };
})();
