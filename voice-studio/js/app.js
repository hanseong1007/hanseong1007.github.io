/* 화면 조작 — 대본 · 녹음 · 믹싱 · 보관함 */
(function () {
  const VS = window.VS;
  const $ = VS.$;

  const state = {
    tab: 'script',
    script: '',
    paras: [],
    results: null,
    baseVoice: 'ko-KR-SunHiNeural',
    rate: 0,
    pitch: 0,
    rec: { blob: null, raw: null, out: null },
    fx: { preset: 'none', tone: 0, speed: 1, normalize: true, trim: true },
    mix: {
      voice: null, voiceLabel: '아직 없음',
      bgm: null, bgmKind: 'piano', bgmCustom: false,
      voiceVol: 1, bgmVol: 0.28, fadeIn: 1.2, fadeOut: 2, duck: true
    },
    project: { id: null, name: '새 프로젝트' },
    busy: false,
    preview: null
  };

  /* ---------------- 공통 ---------------- */
  function setTab(name) {
    state.tab = name;
    VS.$$('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    ['script', 'record', 'mix', 'shelf'].forEach((t) => {
      const v = $('#view-' + t);
      if (v) v.hidden = t !== name;
    });
    if (name === 'shelf') renderProjects();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function engineChip(kind, text) {
    const el = $('#engineChip');
    el.className = 'chip-state ' + (kind || '');
    el.textContent = text;
  }

  function stampName(ext) {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return '보이스스튜디오_' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + '.' + ext;
  }

  function rateStr(v) { return (v >= 0 ? '+' : '') + v + '%'; }
  function pitchStr(v) { return (v >= 0 ? '+' : '') + v + 'Hz'; }

  /* ---------------- 템플릿 · 프리셋 ---------------- */
  function renderTemplates() {
    const chips = $('#templateChips');
    chips.innerHTML = VS.TEMPLATES.map((t) =>
      '<button class="chip" data-tpl="' + t.id + '">' + t.icon + ' ' + VS.esc(t.name) + '</button>').join('');
    const list = $('#templateList');
    list.innerHTML = VS.TEMPLATES.map((t) =>
      '<div class="template" data-tpl="' + t.id + '"><b>' + t.icon + ' ' + VS.esc(t.name) + '</b><p>' + VS.esc(t.desc) + '</p></div>').join('');
    chips.onclick = (e) => {
      const b = e.target.closest('[data-tpl]');
      if (b) applyTemplate(b.dataset.tpl);
    };
    list.onclick = (e) => {
      const b = e.target.closest('[data-tpl]');
      if (b) applyTemplate(b.dataset.tpl);
    };
  }

  function applyTemplate(id) {
    const t = VS.TEMPLATES.find((x) => x.id === id);
    if (!t) return;
    state.script = t.text;
    $('#scriptInput').value = t.text;
    updateCount();
    syncParasFromScript();
    setTab('script');
    VS.toast('템플릿을 불러왔어요: ' + t.name);
    autosave();
  }

  function renderPresets() {
    const wrap = $('#presetChips');
    wrap.innerHTML = Object.keys(VS.audio.PRESETS).map((k) => {
      const p = VS.audio.PRESETS[k];
      return '<button class="chip' + (k === state.fx.preset ? ' on' : '') + '" data-preset="' + k + '">' + VS.esc(p.label) + '</button>';
    }).join('');
    wrap.onclick = (e) => {
      const b = e.target.closest('[data-preset]');
      if (!b) return;
      state.fx.preset = b.dataset.preset;
      renderPresets();
    };
  }

  function renderBgmChips() {
    const wrap = $('#bgmChips');
    wrap.innerHTML = VS.bgm.KINDS.map((k) =>
      '<button class="chip' + (!state.mix.bgmCustom && k.id === state.mix.bgmKind ? ' on' : '') + '" data-bgm="' + k.id + '">' + VS.esc(k.name) + '</button>').join('');
    wrap.onclick = async (e) => {
      const b = e.target.closest('[data-bgm]');
      if (!b) return;
      state.mix.bgmKind = b.dataset.bgm;
      state.mix.bgmCustom = false;
      renderBgmChips();
      const info = VS.bgm.KINDS.find((k) => k.id === state.mix.bgmKind);
      $('#bgmInfo').textContent = info ? info.name : '배경음';
      $('#bgmFileInfo').textContent = '';
      VS.toast('배경음 준비 중…');
      state.mix.bgm = await VS.bgm.make(state.mix.bgmKind);
      VS.toast('배경음 준비 완료');
    };
  }

  /* ---------------- 대본 ---------------- */
  function updateCount() {
    const n = ($('#scriptInput').value || '').length;
    $('#scriptCount').textContent = n.toLocaleString('ko-KR') + '자';
  }

  function syncParasFromScript() {
    const texts = VS.tts.paragraphsOf(state.script);
    const prev = state.paras;
    state.paras = texts.map((t, i) => ({
      text: t,
      voice: (prev[i] && prev[i].text === t) ? prev[i].voice : null
    }));
  }

  function paraAudio(pi) {
    const p = state.results && state.results[pi];
    if (!p) return null;
    return VS.audio.concat(p.chunks.filter((c) => c.buffer).map((c) => c.buffer), 0.24);
  }

  function renderParaList() {
    const card = $('#parasCard');
    if (!state.results || !state.results.length) { card.hidden = true; return; }
    card.hidden = false;
    $('#paraList').innerHTML = state.results.map((p, i) => {
      const buf = paraAudio(i);
      const dur = buf ? buf.duration : 0;
      const opts = VS.VOICES.map((v) =>
        '<option value="' + v.id + '"' + (v.id === (p.voice || state.baseVoice) ? ' selected' : '') + '>' + v.name + ' · ' + v.gender + '</option>').join('');
      return '<div class="para" data-i="' + i + '">'
        + '<div class="para-top"><span class="para-no">문단 ' + (i + 1) + '</span>'
        + '<select data-voice="' + i + '">' + opts + '</select>'
        + '<span class="dur">' + (dur ? VS.fmtDur(dur) : '–') + '</span></div>'
        + '<div class="para-text">' + VS.esc(p.text) + '</div>'
        + '<div class="row tight"><button class="btn tiny" data-play="' + i + '">▶ 듣기</button>'
        + '<button class="btn tiny" data-save="' + i + '">⬇ MP3</button></div>'
        + '</div>';
    }).join('');

    const list = $('#paraList');
    list.onclick = (e) => {
      const play = e.target.closest('[data-play]');
      if (play) {
        const i = Number(play.dataset.play);
        const buf = paraAudio(i);
        if (buf) VS.audio.playBuffer(VS.audio.normalize(buf, 0.93), $('#player'));
        return;
      }
      const save = e.target.closest('[data-save]');
      if (save) {
        const i = Number(save.dataset.save);
        const p = state.results[i];
        if (p.chunks.length === 1 && p.chunks[0].blob) {
          VS.download(p.chunks[0].blob, '문단' + (i + 1) + '_' + VS.voiceName(p.voice) + '.mp3');
        } else {
          const buf = paraAudio(i);
          if (buf) VS.download(VS.audio.toWav(VS.audio.normalize(buf, 0.93)), '문단' + (i + 1) + '_' + VS.voiceName(p.voice) + '.wav');
        }
        return;
      }
    };
    list.onchange = async (e) => {
      const sel = e.target.closest('[data-voice]');
      if (!sel) return;
      const i = Number(sel.dataset.voice);
      const voice = sel.value;
      state.paras[i] = state.paras[i] || { text: state.results[i].text, voice: null };
      state.paras[i].voice = voice;
      if (state.results[i]) state.results[i].voice = voice;
      await regeneratePara(i);
    };
  }

  async function regeneratePara(i) {
    if (!state.results || !state.results[i]) return;
    const p = state.results[i];
    const voice = state.paras[i] && state.paras[i].voice ? state.paras[i].voice : state.baseVoice;
    VS.toast(VS.voiceName(voice) + ' 성우로 다시 만드는 중…');
    try {
      const chunks = [];
      for (const text of VS.tts.split(p.text)) {
        const r = await VS.tts.synth(text, { voice: voice, rate: rateStr(state.rate), pitch: pitchStr(state.pitch) });
        chunks.push({ text: text, blob: r.blob, buffer: r.buffer, engine: r.engine });
      }
      state.results[i] = { index: i, text: p.text, voice: voice, chunks: chunks };
      renderParaList();
    } catch (e) {
      VS.toast(e.message || '다시 만들지 못했어요');
    }
  }

  async function generate() {
    if (state.busy) return;
    const text = $('#scriptInput').value.trim();
    if (!text) { VS.toast('대본을 먼저 적어 주세요'); return; }
    state.script = $('#scriptInput').value;
    syncParasFromScript();
    if (!state.paras.length) { VS.toast('읽을 내용이 없어요'); return; }

    state.busy = true;
    const btn = $('#btnGenerate');
    btn.disabled = true;
    btn.textContent = '⏳ 만드는 중…';
    $('#genProgress').hidden = false;
    $('#engineNote').hidden = true;
    $('#genBar').style.width = '2%';
    $('#genLabel').textContent = '시작하는 중…';

    const paras = state.paras.map((p) => ({ text: p.text, voice: p.voice || state.baseVoice }));
    const t0 = Date.now();
    try {
      const results = await VS.tts.generate(paras, {
        voice: state.baseVoice, rate: rateStr(state.rate), pitch: pitchStr(state.pitch)
      }, (done, total, engine) => {
        const pct = Math.round((done / Math.max(1, total)) * 100);
        $('#genBar').style.width = pct + '%';
        $('#genLabel').textContent = done + ' / ' + total + ' 문장 만드는 중…';
        if (engine === 'google') {
          $('#engineNote').hidden = false;
          $('#engineNote').textContent = '지금은 Edge 신경망 음성이 막혀 구글 기본 음성으로 만들고 있어요. (한국어 여성 음성 1종)';
        }
      });
      state.results = results;
      renderParaList();
      const dur = VS.tts.duration(results, 0.24);
      const secs = ((Date.now() - t0) / 1000).toFixed(1);
      $('#genBar').style.width = '100%';
      $('#genLabel').textContent = '완료 · ' + VS.fmtDur(dur) + ' (' + secs + '초 걸림)';
      engineChip(results.engine === 'google' ? 'warn' : 'ok', results.engine === 'google' ? '기본 음성 모드' : 'AI 성우 연결됨');
      const merged = VS.tts.merge(results, 0.24);
      if (merged) VS.audio.playBuffer(VS.audio.normalize(merged, 0.93), $('#player'));
      VS.toast('AI 성우 음성이 완성됐어요');
      autosave();
    } catch (e) {
      $('#genLabel').textContent = '실패: ' + (e.message || '알 수 없는 오류');
      $('#genBar').style.width = '100%';
      VS.toast(e.message || 'AI 성우를 부르지 못했어요');
    } finally {
      state.busy = false;
      btn.disabled = false;
      btn.textContent = '🔊 AI 성우로 만들기';
      setTimeout(() => { $('#genProgress').hidden = true; }, 2600);
    }
  }

  /* ---------------- 보정 ---------------- */
  function showRecPlayer(buffer) {
    const blob = VS.audio.toWav(buffer);
    const url = URL.createObjectURL(blob);
    $('#recAudio').src = url;
    $('#recPlayer').hidden = false;
  }

  function showFxPlayer(buffer) {
    const blob = VS.audio.toWav(buffer);
    $('#fxAudio').src = URL.createObjectURL(blob);
    $('#fxPlayer').hidden = false;
  }

  async function useRecording(input) {
    const blobs = (Array.isArray(input) ? input : [input]).filter(Boolean);
    if (!blobs.length) throw new Error('소리가 비어 있어요');
    const bufs = [];
    for (const b of blobs) {
      try { bufs.push(await VS.audio.decode(b)); } catch (e) { /* 못 읽는 조각은 건너뛴다 */ }
    }
    if (!bufs.length) throw new Error('녹음을 읽지 못했어요');
    let buf = bufs.length === 1 ? bufs[0] : VS.audio.concat(bufs, 0.18, bufs[0].sampleRate);
    // 크롬 녹음 파일은 길이 정보가 없어 빈 꼬리가 붙는 경우가 있다 → 앞뒤 무음 정리
    try { buf = VS.audio.trimEdges(buf); } catch (e) {}
    state.rec.blob = blobs.length === 1 ? blobs[0] : new Blob(blobs, { type: blobs[0].type || 'audio/webm' });
    state.rec.raw = buf;
    state.rec.out = null;
    showRecPlayer(buf);
    $('#editInfo').textContent = '보정을 눌러 다듬어 보세요';
    $('#fxPlayer').hidden = true;
    VS.toast('녹음 완료 · ' + VS.fmtDur(buf.duration));
  }

  /* ---------------- 믹싱 ---------------- */
  function useVoiceForMix(buffer, label) {
    state.mix.voice = buffer;
    state.mix.voiceLabel = label;
    $('#mixVoiceInfo').textContent = label + ' · ' + VS.fmtDur(buffer.duration);
    setTab('mix');
    VS.toast('목소리를 가져왔어요: ' + label);
  }

  function mixOptions() {
    return {
      voiceVol: state.mix.voiceVol,
      bgmVol: state.mix.bgmVol,
      fadeIn: state.mix.fadeIn,
      fadeOut: state.mix.fadeOut,
      duck: state.mix.duck
    };
  }

  async function ensureBgm() {
    if (state.mix.bgm) return state.mix.bgm;
    state.mix.bgm = await VS.bgm.make(state.mix.bgmKind);
    return state.mix.bgm;
  }

  async function playMix() {
    if (!state.mix.voice) { VS.toast('먼저 목소리를 가져와 주세요'); return; }
    stopMix();
    try {
      const bgm = await ensureBgm();
      state.preview = VS.audio.previewMix(state.mix.voice, bgm, mixOptions());
      VS.toast('미리듣기 ' + VS.fmtDur(state.preview.duration));
    } catch (e) {
      VS.toast('재생하지 못했어요: ' + (e.message || ''));
    }
  }

  function stopMix() {
    if (state.preview) { state.preview.stop(); state.preview = null; }
  }

  async function exportMix() {
    if (!state.mix.voice) { VS.toast('먼저 목소리를 가져와 주세요'); return; }
    VS.toast('완성본을 만드는 중…');
    try {
      const bgm = await ensureBgm();
      const out = await VS.audio.mix(state.mix.voice, bgm, mixOptions());
      VS.download(VS.audio.toWav(out), stampName('wav'));
      VS.toast('완성본을 저장했어요 · ' + VS.fmtDur(out.duration));
    } catch (e) {
      VS.toast('저장하지 못했어요: ' + (e.message || ''));
    }
  }

  /* ---------------- 프로젝트 ---------------- */
  async function saveProject() {
    const name = await VS.ask('프로젝트 이름', state.project.name === '새 프로젝트' ? (state.script.slice(0, 18) || '내 보이스 작업') : state.project.name);
    if (!name) return;
    const id = state.project.id || VS.uid();
    const project = {
      id: id,
      name: name,
      updated: Date.now(),
      script: state.script,
      baseVoice: state.baseVoice,
      rate: state.rate,
      pitch: state.pitch,
      paras: state.paras.map((p) => ({ text: p.text, voice: p.voice })),
      fx: { preset: state.fx.preset, tone: state.fx.tone, speed: state.fx.speed, normalize: state.fx.normalize, trim: state.fx.trim },
      mix: { bgmKind: state.mix.bgmKind, voiceVol: state.mix.voiceVol, bgmVol: state.mix.bgmVol, fadeIn: state.mix.fadeIn, fadeOut: state.mix.fadeOut, duck: state.mix.duck },
      recBlob: state.rec.blob || null
    };
    try {
      await VS.store.put('projects', project);
      state.project = { id: id, name: name };
      VS.toast('저장했어요: ' + name);
      renderProjects();
    } catch (e) {
      VS.toast('저장하지 못했어요: ' + (e.message || ''));
    }
  }

  async function renderProjects() {
    const list = $('#projectList');
    try {
      const all = (await VS.store.all('projects')) || [];
      all.sort((a, b) => b.updated - a.updated);
      if (!all.length) {
        list.innerHTML = '<p class="note">아직 저장한 프로젝트가 없어요. 위의 <b>지금 작업 저장</b>을 눌러 보세요.</p>';
        return;
      }
      list.innerHTML = all.map((p) => {
        const d = new Date(p.updated);
        const sub = d.toLocaleDateString('ko-KR') + ' ' + d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })
          + ' · ' + (p.script || '').length.toLocaleString('ko-KR') + '자' + (p.recBlob ? ' · 녹음 있음' : '');
        return '<div class="project" data-id="' + p.id + '">'
          + '<div class="p-main"><div class="p-name">' + VS.esc(p.name) + '</div><div class="p-sub">' + VS.esc(sub) + '</div></div>'
          + '<div class="p-btns"><button class="btn tiny" data-open="' + p.id + '">열기</button>'
          + '<button class="btn tiny ghost" data-del="' + p.id + '">삭제</button></div></div>';
      }).join('');
      list.onclick = async (e) => {
        const open = e.target.closest('[data-open]');
        if (open) { await openProject(open.dataset.open); return; }
        const del = e.target.closest('[data-del]');
        if (del) {
          const ok = await VS.ask('프로젝트를 지울까요? 지우려면 이름을 그대로 입력하세요', '');
          if (ok === null) return;
          await VS.store.del('projects', del.dataset.del);
          VS.toast('지웠어요');
          renderProjects();
        }
      };
    } catch (e) {
      list.innerHTML = '<p class="note">목록을 읽지 못했어요: ' + VS.esc(e.message || '') + '</p>';
    }
  }

  async function openProject(id) {
    const p = await VS.store.get('projects', id);
    if (!p) return;
    state.project = { id: p.id, name: p.name };
    state.script = p.script || '';
    $('#scriptInput').value = state.script;
    updateCount();
    state.baseVoice = p.baseVoice || 'ko-KR-SunHiNeural';
    $('#baseVoice').value = state.baseVoice;
    state.rate = p.rate || 0; $('#rateRange').value = state.rate; $('#rateVal').textContent = state.rate === 0 ? '보통' : rateStr(state.rate);
    state.pitch = p.pitch || 0; $('#pitchRange').value = state.pitch; $('#pitchVal').textContent = pitchStr(state.pitch);
    state.paras = (p.paras && p.paras.length) ? p.paras : VS.tts.paragraphsOf(state.script).map((t) => ({ text: t, voice: null }));
    if (p.fx) {
      state.fx.preset = p.fx.preset || 'none';
      state.fx.tone = p.fx.tone || 0;
      state.fx.speed = p.fx.speed || 1;
      state.fx.normalize = p.fx.normalize !== false;
      state.fx.trim = p.fx.trim !== false;
      renderPresets();
      $('#toneRange').value = state.fx.tone;
      $('#speedRange').value = Math.round(state.fx.speed * 100);
      $('#optNormalize').checked = state.fx.normalize;
      $('#optTrim').checked = state.fx.trim;
      updateFxLabels();
    }
    if (p.mix) {
      state.mix.bgmKind = p.mix.bgmKind || 'piano';
      state.mix.voiceVol = p.mix.voiceVol == null ? 1 : p.mix.voiceVol;
      state.mix.bgmVol = p.mix.bgmVol == null ? 0.28 : p.mix.bgmVol;
      state.mix.fadeIn = p.mix.fadeIn == null ? 1.2 : p.mix.fadeIn;
      state.mix.fadeOut = p.mix.fadeOut == null ? 2 : p.mix.fadeOut;
      state.mix.duck = p.mix.duck !== false;
      renderBgmChips();
      syncMixInputs();
    }
    if (p.recBlob) {
      try { await useRecording(p.recBlob); } catch (e) {}
    }
    $('#prompterInfo').textContent = '대본을 불러오면 여기에 크게 떠요';
    VS.rec.setPrompt(state.script);
    state.results = null;
    renderParaList();
    setTab('script');
    VS.toast('불러왔어요: ' + p.name);
  }

  function syncMixInputs() {
    $('#voiceVol').value = Math.round(state.mix.voiceVol * 100);
    $('#voiceVolVal').textContent = Math.round(state.mix.voiceVol * 100) + '%';
    $('#bgmVol').value = Math.round(state.mix.bgmVol * 100);
    $('#bgmVolVal').textContent = Math.round(state.mix.bgmVol * 100) + '%';
    $('#fadeIn').value = state.mix.fadeIn;
    $('#fadeInVal').textContent = state.mix.fadeIn.toFixed(1) + '초';
    $('#fadeOut').value = state.mix.fadeOut;
    $('#fadeOutVal').textContent = state.mix.fadeOut.toFixed(1) + '초';
    $('#optDuck').checked = state.mix.duck;
    const info = VS.bgm.KINDS.find((k) => k.id === state.mix.bgmKind);
    $('#bgmInfo').textContent = state.mix.bgmCustom ? '내 음악' : (info ? info.name : '배경음');
  }

  function updateFxLabels() {
    const tone = state.fx.tone;
    $('#toneVal').textContent = tone === 0 ? '보통' : tone < 0 ? '어둡게 ' + Math.abs(tone) + '%' : '밝게 ' + tone + '%';
    $('#speedVal').textContent = state.fx.speed.toFixed(2) + '×';
  }

  /* ---------------- 자동 저장 ---------------- */
  let autoTimer = 0;
  function autosave() {
    clearTimeout(autoTimer);
    autoTimer = setTimeout(async () => {
      try {
        await VS.store.put('kv', {
          script: state.script,
          baseVoice: state.baseVoice,
          rate: state.rate,
          pitch: state.pitch,
          paras: state.paras.map((p) => ({ text: p.text, voice: p.voice })),
          savedAt: Date.now()
        }, 'autosave');
      } catch (e) {}
    }, 900);
  }

  async function restoreAutosave() {
    try {
      const s = await VS.store.get('kv', 'autosave');
      if (!s || !s.script) return;
      state.script = s.script;
      state.baseVoice = s.baseVoice || state.baseVoice;
      state.rate = s.rate || 0;
      state.pitch = s.pitch || 0;
      $('#scriptInput').value = s.script;
      $('#baseVoice').value = state.baseVoice;
      $('#rateRange').value = state.rate;
      $('#pitchRange').value = state.pitch;
      $('#rateVal').textContent = state.rate === 0 ? '보통' : rateStr(state.rate);
      $('#pitchVal').textContent = pitchStr(state.pitch);
      state.paras = (s.paras && s.paras.length) ? s.paras : VS.tts.paragraphsOf(s.script).map((t) => ({ text: t, voice: null }));
      updateCount();
      VS.rec.setPrompt(state.script);
    } catch (e) {}
  }

  /* ---------------- 이벤트 연결 ---------------- */
  function bind() {
    $('#tabs').onclick = (e) => {
      const b = e.target.closest('.tab');
      if (b) setTab(b.dataset.tab);
    };

    $('#scriptInput').addEventListener('input', (e) => {
      state.script = e.target.value;
      updateCount();
      syncParasFromScript();
      autosave();
    });

    $('#baseVoice').onchange = (e) => {
      state.baseVoice = e.target.value;
      if (state.paras.length) state.paras.forEach((p) => { if (!p.voice) p.voice = null; });
      autosave();
    };
    $('#rateRange').oninput = (e) => {
      state.rate = Number(e.target.value);
      $('#rateVal').textContent = state.rate === 0 ? '보통' : rateStr(state.rate);
      autosave();
    };
    $('#pitchRange').oninput = (e) => {
      state.pitch = Number(e.target.value);
      $('#pitchVal').textContent = pitchStr(state.pitch);
      autosave();
    };

    $('#btnGenerate').onclick = generate;
    $('#btnStopAudio').onclick = () => {
      const p = $('#player');
      p.pause();
      VS.$$('#paraList audio, #recAudio, #fxAudio').forEach((a) => a.pause());
      stopMix();
      VS.toast('멈췄어요');
    };

    $('#btnAllSame').onclick = async () => {
      if (!state.results) return;
      state.paras.forEach((p) => { p.voice = state.baseVoice; });
      for (let i = 0; i < state.results.length; i++) {
        if (state.results[i].voice !== state.baseVoice) await regeneratePara(i);
      }
      renderParaList();
    };

    $('#btnDownloadWav').onclick = () => {
      if (!state.results) return;
      const buf = VS.tts.merge(state.results, 0.24);
      if (!buf) return;
      VS.download(VS.audio.toWav(VS.audio.normalize(buf, 0.93)), stampName('wav'));
      VS.toast('전체 음성을 WAV로 저장했어요');
    };

    $('#btnDownloadSrt').onclick = () => {
      if (!state.results) return;
      const srt = VS.tts.srt(state.results, 0.24);
      VS.download(new Blob([srt], { type: 'text/plain;charset=utf-8' }), stampName('srt'));
      VS.toast('자막 파일을 저장했어요');
    };

    $('#btnSendToMix').onclick = () => {
      if (!state.results) return;
      const buf = VS.tts.merge(state.results, 0.24);
      if (!buf) return;
      useVoiceForMix(buf, 'AI 성우 (' + VS.voiceName(state.results[0].voice) + (state.results.length > 1 ? ' 외' : '') + ')');
    };

    /* --- 녹음 --- */
    VS.rec.setCallbacks({
      onTick: (sec) => { $('#recTimer').textContent = VS.fmtTime(sec); },
      onLevel: (lv) => { $('#recMeter').style.width = Math.round(lv * 100) + '%'; },
      onState: (s) => {
        const btn = $('#btnRec');
        if (s === 'rec') {
          btn.classList.add('on');
          btn.innerHTML = '<span class="dot"></span> 녹음 중';
          $('#btnRecPause').disabled = false;
          $('#btnRecPause').textContent = '⏸ 일시정지';
          $('#btnRecStop').disabled = false;
          $('#recNote').textContent = '녹음 중… 프롬프터가 대본을 따라 내려갑니다.';
        } else if (s === 'paused') {
          btn.classList.add('on');
          btn.innerHTML = '<span class="dot"></span> 일시정지됨';
          $('#btnRecPause').textContent = '▶ 이어서';
        } else {
          btn.classList.remove('on');
          btn.innerHTML = '<span class="dot"></span> 녹음 시작';
          $('#btnRecPause').disabled = true;
          $('#btnRecStop').disabled = true;
          $('#btnRecPause').textContent = '⏸ 일시정지';
        }
      }
    });

    $('#btnRec').onclick = async () => {
      if (VS.rec.isBusy()) return;
      try {
        const input = $('#scriptInput').value.trim();
        if (input) VS.rec.setPrompt(input);
        VS.rec.resetScroll();
        await VS.rec.start();
        VS.rec.startScroll();
      } catch (e) {
        $('#recNote').textContent = '마이크를 열지 못했어요: ' + (e.message || '권한을 확인해 주세요');
        VS.toast('마이크 권한을 허용해 주세요');
      }
    };

    $('#btnRecPause').onclick = () => {
      if (VS.rec.state() === 'rec') { VS.rec.pause(); VS.rec.stopScroll(); }
      else if (VS.rec.state() === 'paused') { VS.rec.resume(); VS.rec.startScroll(); }
    };

    $('#btnRecStop').onclick = async () => {
      VS.rec.stopScroll();
      const blobs = await VS.rec.stop();
      if (!blobs || !blobs.length) { VS.toast('녹음된 소리가 없어요'); return; }
      try { await useRecording(blobs); } catch (e) { VS.toast(e.message || '녹음을 읽지 못했어요'); }
    };

    $('#btnRecRetake').onclick = async () => {
      state.rec = { blob: null, raw: null, out: null };
      $('#recPlayer').hidden = true;
      $('#fxPlayer').hidden = true;
      $('#recTimer').textContent = '00:00';
      VS.rec.resetScroll();
      VS.toast('다시 녹음할 준비가 됐어요');
    };

    $('#btnRecSave').onclick = () => {
      const buf = state.rec.out || state.rec.raw;
      if (!buf) return;
      VS.download(VS.audio.toWav(VS.audio.normalize(buf, 0.93)), stampName('wav'));
      VS.toast('녹음을 WAV로 저장했어요');
    };

    $('#btnRecToMix').onclick = () => {
      const buf = state.rec.out || state.rec.raw;
      if (!buf) { VS.toast('먼저 녹음해 주세요'); return; }
      useVoiceForMix(buf, '내 목소리 녹음');
    };

    $('#btnLoadScript').onclick = () => {
      const t = $('#scriptInput').value.trim();
      if (!t) { VS.toast('대본 탭에서 글을 먼저 적어 주세요'); setTab('script'); return; }
      VS.rec.setPrompt(t);
      VS.rec.resetScroll();
      VS.toast('프롬프터에 대본을 띄웠어요');
    };

    $('#scrollRange').oninput = (e) => {
      VS.rec.setSpeed(Number(e.target.value));
      $('#scrollVal').textContent = ['멈춤', '아주 느리게', '느리게', '보통', '보통+', '조금 빠르게', '빠르게', '더 빠르게', '아주 빠르게', '최고 속도', '최고+'][Number(e.target.value)] || '보통';
    };

    let fontPx = 32;
    $('#fontPlus').onclick = () => { fontPx = Math.min(64, fontPx + 4); VS.rec.setFont(fontPx); $('#fontVal').textContent = fontPx + 'px'; };
    $('#fontMinus').onclick = () => { fontPx = Math.max(18, fontPx - 4); VS.rec.setFont(fontPx); $('#fontVal').textContent = fontPx + 'px'; };

    /* --- 보정 --- */
    $('#toneRange').oninput = (e) => { state.fx.tone = Number(e.target.value); updateFxLabels(); };
    $('#speedRange').oninput = (e) => { state.fx.speed = Number(e.target.value) / 100; updateFxLabels(); };
    $('#optNormalize').onchange = (e) => { state.fx.normalize = e.target.checked; };
    $('#optTrim').onchange = (e) => { state.fx.trim = e.target.checked; };

    $('#btnApplyFx').onclick = async () => {
      const src = state.rec.raw;
      if (!src) { VS.toast('먼저 녹음하거나 오디오 파일을 열어 주세요'); return; }
      VS.toast('보정하는 중…');
      try {
        const out = await VS.audio.process(src, {
          preset: state.fx.preset, tone: state.fx.tone, speed: state.fx.speed,
          normalize: state.fx.normalize, trim: state.fx.trim
        });
        state.rec.out = out;
        showFxPlayer(out);
        $('#editInfo').textContent = '보정 완료 · ' + VS.fmtDur(out.duration);
        VS.toast('보정했어요 · ' + VS.fmtDur(out.duration));
      } catch (e) {
        VS.toast('보정하지 못했어요: ' + (e.message || ''));
      }
    };

    $('#btnResetFx').onclick = () => {
      if (!state.rec.raw) return;
      state.rec.out = null;
      showFxPlayer(state.rec.raw);
      $('#editInfo').textContent = '원본으로 되돌렸어요';
    };

    $('#btnLoadAudio').onclick = () => $('#fileAudio').click();
    $('#fileAudio').onchange = async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const buf = await VS.audio.decode(f);
        state.rec.blob = f;
        state.rec.raw = buf;
        state.rec.out = null;
        showRecPlayer(buf);
        $('#editInfo').textContent = f.name + ' · ' + VS.fmtDur(buf.duration);
        VS.toast('불러왔어요: ' + f.name);
      } catch (err) {
        VS.toast('이 파일은 열지 못했어요 (MP3·WAV·M4A)');
      }
    };

    $('#btnFxToMix').onclick = () => {
      const buf = state.rec.out || state.rec.raw;
      if (!buf) return;
      useVoiceForMix(buf, state.rec.out ? '보정한 내 목소리' : '내 목소리');
    };
    $('#btnFxSave').onclick = () => {
      const buf = state.rec.out || state.rec.raw;
      if (!buf) return;
      VS.download(VS.audio.toWav(VS.audio.normalize(buf, 0.93)), stampName('wav'));
      VS.toast('WAV로 저장했어요');
    };

    /* --- 믹싱 --- */
    $('#btnMixUseRec').onclick = () => {
      const buf = state.rec.out || state.rec.raw;
      if (!buf) { VS.toast('녹음이 아직 없어요'); return; }
      useVoiceForMix(buf, '내 목소리 녹음');
    };
    $('#btnMixUseTts').onclick = () => {
      if (!state.results) { VS.toast('AI 성우 음성을 먼저 만들어 주세요'); return; }
      const buf = VS.tts.merge(state.results, 0.24);
      if (buf) useVoiceForMix(buf, 'AI 성우');
    };
    $('#btnMixLoad').onclick = () => $('#fileBgm').click();
    $('#fileBgm').onchange = async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const buf = await VS.audio.decode(f);
        state.mix.bgm = buf;
        state.mix.bgmCustom = true;
        renderBgmChips();
        $('#bgmInfo').textContent = '내 음악';
        $('#bgmFileInfo').textContent = f.name + ' · ' + VS.fmtDur(buf.duration);
        VS.toast('배경음으로 올렸어요: ' + f.name);
      } catch (err) {
        VS.toast('이 파일은 열지 못했어요 (MP3·WAV·M4A)');
      }
    };

    $('#btnBgmPreview').onclick = async () => {
      try {
        const bgm = await ensureBgm();
        const ctx = VS.audio.ctx();
        stopMix();
        const src = ctx.createBufferSource();
        src.buffer = bgm;
        src.loop = true;
        const g = ctx.createGain();
        g.gain.value = 0.5;
        src.connect(g); g.connect(ctx.destination);
        src.start();
        setTimeout(() => { try { src.stop(); } catch (e) {} }, 6000);
        VS.toast('배경음을 6초 들려드려요');
      } catch (e) { VS.toast('배경음을 만들지 못했어요'); }
    };

    $('#voiceVol').oninput = (e) => {
      state.mix.voiceVol = Number(e.target.value) / 100;
      $('#voiceVolVal').textContent = e.target.value + '%';
    };
    $('#bgmVol').oninput = (e) => {
      state.mix.bgmVol = Number(e.target.value) / 100;
      $('#bgmVolVal').textContent = e.target.value + '%';
    };
    $('#fadeIn').oninput = (e) => {
      state.mix.fadeIn = Number(e.target.value);
      $('#fadeInVal').textContent = state.mix.fadeIn.toFixed(1) + '초';
    };
    $('#fadeOut').oninput = (e) => {
      state.mix.fadeOut = Number(e.target.value);
      $('#fadeOutVal').textContent = state.mix.fadeOut.toFixed(1) + '초';
    };
    $('#optDuck').onchange = (e) => { state.mix.duck = e.target.checked; };
    $('#btnMixPlay').onclick = playMix;
    $('#btnMixStop').onclick = () => { stopMix(); $('#player').pause(); VS.toast('멈췄어요'); };
    $('#btnMixExport').onclick = exportMix;

    /* --- 보관함 --- */
    $('#btnSaveProject').onclick = saveProject;
    $('#btnNewProject').onclick = async () => {
      if (!confirm('새 프로젝트를 시작할까요? 저장하지 않은 내용은 기기 자동저장에만 남습니다.')) return;
      state.project = { id: null, name: '새 프로젝트' };
      state.script = '';
      $('#scriptInput').value = '';
      state.paras = [];
      state.results = null;
      state.rec = { blob: null, raw: null, out: null };
      $('#recPlayer').hidden = true;
      $('#fxPlayer').hidden = true;
      $('#recTimer').textContent = '00:00';
      renderParaList();
      VS.rec.setPrompt('');
      updateCount();
      setTab('script');
      VS.toast('새 프로젝트를 시작했어요');
    };

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && VS.rec.state() === 'rec') VS.rec.pause();
    });
    window.addEventListener('beforeunload', (e) => {
      if (VS.rec.isBusy()) { e.preventDefault(); e.returnValue = ''; }
    });
  }

  /* ---------------- 시작 ---------------- */
  async function init() {
    const q = new URLSearchParams(location.search).get('tab');
    if (q && ['script', 'record', 'mix', 'shelf'].indexOf(q) >= 0) setTab(q);
    renderTemplates();
    renderPresets();
    renderBgmChips();
    bind();
    await restoreAutosave();
    updateFxLabels();
    syncMixInputs();

    engineChip('', '연결 확인 중…');
    try {
      const j = await VS.tts.probe();
      if (j && j.ok && j.engine === 'edge') {
        engineChip('ok', 'AI 성우 연결됨');
        $('#engineNote').hidden = true;
      } else if (j && j.ok) {
        engineChip('warn', '기본 음성 모드');
        $('#engineNote').hidden = false;
        $('#engineNote').textContent = '지금은 Edge 신경망 음성이 막혀 구글 기본 음성으로 대신 만들어요.';
      } else {
        engineChip('err', '연결 안 됨');
      }
    } catch (e) {
      engineChip('err', '연결 안 됨');
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  window.__vs = state;
  document.addEventListener('DOMContentLoaded', init);
})();
