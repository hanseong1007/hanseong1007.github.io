/* 공통 도구 · 저장소 · 템플릿 */
(function () {
  const VS = window.VS = window.VS || {};

  VS.$ = (sel, root) => (root || document).querySelector(sel);
  VS.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  VS.esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  VS.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  VS.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  VS.fmtTime = function (sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  };
  VS.fmtDur = function (sec) {
    if (!isFinite(sec) || sec <= 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.round(sec % 60);
    return m > 0 ? m + '분 ' + String(s).padStart(2, '0') + '초' : s + '초';
  };
  VS.fmtBytes = function (n) {
    if (n > 1048576) return (n / 1048576).toFixed(1) + 'MB';
    if (n > 1024) return Math.round(n / 1024) + 'KB';
    return (n || 0) + 'B';
  };

  let toastTimer = null;
  VS.toast = function (msg, ms) {
    const el = VS.$('#toast');
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms || 2200);
  };

  VS.download = function (blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
  };

  /* ---------- 이름 입력 창 ---------- */
  VS.ask = function (title, def) {
    return new Promise((resolve) => {
      const modal = VS.$('#modal');
      const input = VS.$('#modalInput');
      const ok = VS.$('#modalOk');
      const cancel = VS.$('#modalCancel');
      VS.$('#modalTitle').textContent = title;
      input.value = def || '';
      modal.hidden = false;
      setTimeout(() => input.focus(), 50);
      const done = (val) => {
        modal.hidden = true;
        ok.onclick = cancel.onclick = input.onkeydown = null;
        resolve(val);
      };
      ok.onclick = () => done(input.value.trim() || null);
      cancel.onclick = () => done(null);
      input.onkeydown = (e) => {
        if (e.key === 'Enter') done(input.value.trim() || null);
        if (e.key === 'Escape') done(null);
      };
    });
  };

  /* ---------- IndexedDB ---------- */
  const DB_NAME = 'voice-studio';
  const DB_VER = 1;
  let dbp = null;

  function openDB() {
    if (dbp) return dbp;
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return dbp;
  }

  async function tx(store, mode, fn) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const s = t.objectStore(store);
      let out;
      try { out = fn(s); } catch (e) { reject(e); return; }
      t.oncomplete = () => resolve(out && out.__req ? out.__req.result : out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  VS.store = {
    get: (store, key) => tx(store, 'readonly', (s) => ({ __req: s.get(key) })),
    put: (store, val, key) => tx(store, 'readwrite', (s) => (key === undefined ? s.put(val) : s.put(val, key))),
    del: (store, key) => tx(store, 'readwrite', (s) => s.delete(key)),
    all: (store) => tx(store, 'readonly', (s) => ({ __req: s.getAll() }))
  };

  /* ---------- 템플릿 ---------- */
  VS.VOICES = [
    { id: 'ko-KR-SunHiNeural', name: '선희', gender: '여성', tag: '밝고 또렷' },
    { id: 'ko-KR-InJoonNeural', name: '인준', gender: '남성', tag: '차분한 해설' },
    { id: 'ko-KR-HyunsuMultilingualNeural', name: '현수', gender: '남성', tag: '부드러운 광고' }
  ];
  VS.voiceName = (id) => {
    const v = VS.VOICES.find((x) => x.id === id);
    return v ? v.name : '선희';
  };

  VS.TEMPLATES = [
    {
      id: 'church',
      icon: '⛪',
      name: '교회 주일 안내',
      desc: '예배 시작 전 안내 멘트',
      text: '주님의 이름으로 환영합니다. 지금부터 주일 예배를 시작하겠습니다.\n\n오늘은 대강절 둘째 주일입니다. 잠시 마음을 가다듬고 주님 앞에 나아가겠습니다.\n\n휴대전화는 소리 없는 모드로 바꿔 주시고, 예배에 함께해 주신 모든 분께 감사드립니다.'
    },
    {
      id: 'shorts',
      icon: '🎬',
      name: '유튜브 쇼츠 나레이션',
      desc: '15초 안에 끝나는 짧은 소개',
      text: '혹시 아직도 이걸 이렇게 쓰고 계신가요?\n\n30초만 끝까지 보시면, 오늘부터 훨씬 쉬워집니다.\n\n지금 바로 아래 링크를 확인해 보세요.'
    },
    {
      id: 'product',
      icon: '📦',
      name: '제품 소개',
      desc: '경덕농수산 상품 홍보',
      text: '매일 아침 바다에서 올라온 신선함, 경덕농수산이 그대로 전해 드립니다.\n\n선별부터 포장까지 손끝에서 꼼꼼하게, 오늘 주문하면 내일 아침 식탁에 오릅니다.\n\n가족과 함께하는 한 끼, 경덕농수산과 준비해 보세요.'
    },
    {
      id: 'memo',
      icon: '📝',
      name: '개인 메모 낭독',
      desc: '떠오른 생각을 소리로 남기기',
      text: '오늘 기억해야 할 것들.\n\n첫째, 아침 기도 시간을 지킬 것.\n둘째, 저녁에 은서에게 전화하기.\n셋째, 내일 발주서는 오전에 먼저 보낼 것.'
    },
    {
      id: 'thanks',
      icon: '💐',
      name: '감사 인사',
      desc: '축하·감사 자리에서 읽는 글',
      text: '먼 길 오셔서 함께해 주신 모든 분께 진심으로 감사드립니다.\n\n오늘 이 자리가 있기까지 조용히 도와주신 분들이 계셨습니다. 그 마음 잊지 않겠습니다.\n\n앞으로도 서로에게 힘이 되어 주는 사이로 남겠습니다. 감사합니다.'
    }
  ];
})();
