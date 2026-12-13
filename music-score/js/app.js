/* ===== 앱 시작 · 탭 · 설정 ===== */
(function () {
  'use strict';
  var MS = window.MS, $ = MS.$;
  var VERSION = '1.0.0';
  var current = 'library';
  var installPrompt = null;

  function go(name) {
    current = name;
    ['library', 'setlist', 'practice', 'tools'].forEach(function (n) {
      var v = $('#view-' + n);
      if (v) v.hidden = n !== name;
    });
    MS.$$('#tabbar button').forEach(function (b) { b.classList.toggle('on', b.dataset.tab === name); });
    var subs = {
      library: '내 악보 · 연주 · 연습',
      setlist: '예배·공연 순서를 한 번에',
      practice: '쌓이는 연습 기록',
      tools: '메트로놈 · 튜너 · 이조'
    };
    $('#hdrSub').textContent = subs[name] || '';
    if (name === 'practice') MS.practice.render();
    if (name === 'setlist') MS.setlist.render();
    var main = $('#main');
    if (main) main.scrollTop = 0;
  }

  function bindTabs() {
    $('#tabbar').addEventListener('click', function (e) {
      var b = e.target.closest('[data-tab]');
      if (b) go(b.dataset.tab);
    });
  }

  function openSettings() {
    var s = MS.settings();
    var html =
      '<label class="field"><span>기본 보기 방식</span><select id="stMode">' +
      '<option value="fit"' + (s.viewMode === 'fit' ? ' selected' : '') + '>한 쪽씩</option>' +
      '<option value="spread"' + (s.viewMode === 'spread' ? ' selected' : '') + '>두 쪽 펼쳐</option>' +
      '<option value="scroll"' + (s.viewMode === 'scroll' ? ' selected' : '') + '>세로 스크롤</option>' +
      '</select></label>' +
      '<label class="sheet-item" style="padding-left:0"><input type="checkbox" id="stWake"' + (s.wakeLock ? ' checked' : '') + '> 연주 중 화면 꺼지지 않게</label>' +
      '<label class="sheet-item" style="padding-left:0"><input type="checkbox" id="stInvert"' + (s.invert ? ' checked' : '') + '> 악보 색 반전(어두운 무대용)</label>' +
      '<label class="field"><span>하루 연습 목표</span><input id="stGoal" type="range" min="10" max="180" step="10" value="' + (s.goalMin || 30) + '"><output id="stGoalOut" style="font-size:12px;color:#f0b64b">' + (s.goalMin || 30) + '분</output></label>' +
      '<div class="sheet-list">' +
      '<button class="sheet-item" data-act="help"><span class="si">💡</span>사용법 보기</button>' +
      '<button class="sheet-item" data-act="install"><span class="si">📲</span>홈 화면에 앱으로 설치</button>' +
      '<button class="sheet-item" data-act="backup"><span class="si">⬇</span>백업 파일 저장</button>' +
      '<button class="sheet-item" data-act="restore"><span class="si">⬆</span>백업 불러오기</button>' +
      '</div>' +
      '<div class="about" id="stStorage">저장 공간 확인 중…</div>' +
      '<div class="about">마이뮤직 스코어 v' + VERSION + '<br>모든 악보·필기는 이 기기 브라우저 안에만 저장됩니다.</div>';
    MS.ui.openSheet('설정', html, function (body) {
      $('#stMode').addEventListener('change', function () { MS.saveSettings({ viewMode: this.value }); });
      $('#stWake').addEventListener('change', function () { MS.saveSettings({ wakeLock: this.checked }); });
      $('#stInvert').addEventListener('change', function () { MS.saveSettings({ invert: this.checked }); });
      $('#stGoal').addEventListener('input', function () {
        $('#stGoalOut').textContent = this.value + '분';
        MS.saveSettings({ goalMin: +this.value });
      });
      body.addEventListener('click', function (e) {
        var b = e.target.closest('[data-act]');
        if (!b) return;
        var act = b.dataset.act;
        if (act === 'help') { MS.ui.closeSheet(); MS.tools.openHelp(); }
        else if (act === 'backup') { MS.ui.closeSheet(); MS.practice.backup(); }
        else if (act === 'restore') { MS.ui.closeSheet(); $('#restoreInput').click(); }
        else if (act === 'install') { doInstall(); }
      });
      if (navigator.storage && navigator.storage.estimate) {
        navigator.storage.estimate().then(function (est) {
          var mb = Math.round((est.usage || 0) / 1048576 * 10) / 10;
          var qmb = Math.round((est.quota || 0) / 1048576);
          $('#stStorage').textContent = '이 기기 사용량 ' + mb + 'MB / 허용 ' + qmb + 'MB';
        }).catch(function () {});
      }
    });
  }

  function doInstall() {
    if (installPrompt) {
      installPrompt.prompt();
      installPrompt.userChoice.then(function () { installPrompt = null; }).catch(function () {});
      return;
    }
    var ua = navigator.userAgent;
    if (/iphone|ipad|ipod/i.test(ua)) {
      MS.toast('Safari 아래 공유 → “홈 화면에 추가”를 눌러 주세요', 4200);
    } else {
      MS.toast('브라우저 메뉴 → “앱 설치 / 홈 화면에 추가”를 눌러 주세요', 4200);
    }
  }

  function seed() {
    return MS.store.get('kv', 'seeded').then(function (rec) {
      if (rec && rec.v) return false;
      return MS.allScores().then(function (list) {
        if (list.length) { return MS.store.put('kv', { k: 'seeded', v: true }).then(function () { return false; }); }
        MS.toast('샘플 악보를 준비하는 중…', 5000);
        return MS.samples.build().then(function (scores) {
          var chain = Promise.resolve();
          scores.forEach(function (s) { chain = chain.then(function () { return MS.store.put('scores', s); }); });
          return chain.then(function () {
            return MS.store.put('kv', { k: 'seeded', v: true });
          }).then(function () { return true; });
        });
      });
    }).catch(function (e) {
      console.warn('seed', e);
      return false;
    });
  }

  function boot() {
    MS.library.bind();
    MS.setlist.bind();
    MS.practice.bind();
    MS.tools.bind();
    MS.viewer.bind();
    MS.scan.bind();
    bindTabs();
    $('#btnSettings').addEventListener('click', openSettings);

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      installPrompt = e;
    });

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('sw', e); });
      });
    }

    go('library');
    var qs = new URLSearchParams(location.search);
    if (qs.get('tab')) go(qs.get('tab'));
    if (qs.get('action') === 'scan') {
      setTimeout(function () { MS.toast('📷 “종이 악보 스캔” 을 눌러 사진을 찍어 주세요', 2600); }, 700);
    }
    MS.library.refresh().then(function () {
      return seed();
    }).then(function (made) {
      if (made) {
        MS.toast('샘플 악보 4곡을 담았어요. 바로 열어 보세요!', 2600);
        MS.library.refresh();
      }
    });

    window.addEventListener('pagehide', function () {
      if (MS.practice) MS.practice.end();
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden && MS.practice) MS.practice.pause();
    });
  }

  MS.app = { go: go, version: VERSION, openSettings: openSettings };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
