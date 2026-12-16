/* ══════════════════════════════════════════════════════════════════
   케어허브 — AI 두뇌 (무료 규칙 기반 + 선택 Gemini)
   · 특이사항 태그·메모 → 업무수행일지 / 급여제공기록지 / 계획서·결과평가 / 낙상·욕창 위험도 초안
   · 말로 한 바이탈 문장 → 구조화(혈압·맥박·체온·식사·배변·수면 …)
   · 설정에 Gemini 키를 넣으면 문장을 더 자연스럽게 다듬습니다(없어도 모든 기능 동작).
   ══════════════════════════════════════════════════════════════════ */
window.CareAI = (function () {
  'use strict';

  /* ───────── 특이사항 태그 ───────── */
  const TAGS = [
    { id: 'meal_down', label: '식사량 감소', emoji: '🍚', area: 'meal', level: '악화', service: 'diet', care: '식사 도움', need: '식사도움', needDetail: '식사량 확인 및 식사 보조',
      reason: '식사량이 평소보다 줄고 입맛이 없다고 하심.', detail: '입맛을 돋우는 반찬 위주로 차려 드리고 천천히 드시도록 곁에서 도움.', goal: '하루 2/3 이상 식사하도록 식사량을 관찰하고 입맛에 맞는 반찬을 제공한다.' },
    { id: 'meal_good', label: '식사 잘함', emoji: '🍚', area: 'meal', level: '유지', service: 'diet', care: '식사 확인', need: '식사도움', needDetail: '균형 잡힌 식사 제공 및 식사량 확인',
      reason: '한 끼 식사를 남김없이 드시어 식사 상태가 양호함.', detail: '균형 잡힌 식사를 제공하고 식사량을 확인함.', goal: '현재의 양호한 식사 상태를 유지한다.' },
    { id: 'walk_unstable', label: '보행 불안정', emoji: '🚶', area: 'physical', level: '악화', service: 'care', care: '이동 도움', need: '이동도움(실내)', needDetail: '보행 시 곁에서 부축',
      reason: '걸음이 느려지고 비틀거려 이동 시 부축이 필요함.', detail: '이동 시 곁에서 부축하고 넘어지지 않도록 주의 깊게 살폼.', goal: '부축을 받으며 안전하게 실내 이동을 유지한다.' },
    { id: 'fall_risk', label: '낙상 위험', emoji: '⚠️', area: 'physical', level: '악화', service: 'care', care: '낙상 예방', need: '이동도움(실내)', needDetail: '낙상 예방 및 보행 지원',
      reason: '낙상 위험이 높아 보행 시 세심한 주의가 필요함.', detail: '주변 장애물을 치우고 보행 시 항상 곁에서 지켜봄.', goal: '낙상 없이 안전하게 이동할 수 있도록 환경을 정리하고 부축한다.' },
    { id: 'bath', label: '목욕 지원', emoji: '🛁', area: 'daily', level: '유지', service: 'care', care: '목욕 지원', need: '목욕·개인위생', needDetail: '목욕 시 안전하게 지원',
      reason: '목욕 시 미끄럼 주의하며 전반적인 신체 청결을 도움.', detail: '목욕 전후 체온을 살피고 미끄럼 방지를 하며 안전하게 도움.', goal: '주 1회 이상 안전하게 목욕·개인위생을 지원한다.' },
    { id: 'toilet', label: '배변 도움', emoji: '🚻', area: 'daily', level: '유지', service: 'care', care: '배변 도움', need: '화장실 이용하기', needDetail: '화장실 이동 및 배설 후 정리 도움',
      reason: '화장실 이동과 배변 후 정리를 도움.', detail: '화장실 이용 시 곁에서 지켜보고 배변 상태를 확인함.', goal: '화장실 이용 시 부축을 받아 안전하게 배변할 수 있도록 돕는다.' },
    { id: 'bp_up', label: '혈압 상승', emoji: '🩺', area: 'physical', level: '악화', service: 'nursing', care: '혈압 관찰', need: '혈압·건강 확인', needDetail: '혈압 측정 및 안정 관찰',
      reason: '혈압이 평소보다 높게 측정되어 관찰이 필요함.', detail: '안정을 취한 뒤 혈압을 재측정하고 호흡·안색을 살폼.', goal: '혈압을 규칙적으로 측정하고 140/90mmHg 이상 시 보호자·의료진에게 알린다.' },
    { id: 'bp_ok', label: '혈압 정상', emoji: '🩺', area: 'physical', level: '유지', service: 'nursing', care: '혈압 확인', need: '혈압·건강 확인', needDetail: '정기 혈압·맥박 확인',
      reason: '혈압·맥박이 정상 범위로 안정적임.', detail: '혈압과 맥박을 측정하여 건강 상태를 확인함.', goal: '주 1회 이상 혈압·맥박을 측정하여 건강 상태를 확인한다.' },
    { id: 'med', label: '투약 도움', emoji: '💊', area: 'physical', level: '유지', service: 'nursing', care: '투약 도움', need: '투약 확인', needDetail: '복약 시간에 맞춰 복용 도움',
      reason: '정해진 시간에 약 복용을 잊지 않도록 챙겨 드림.', detail: '복약 시간에 맞춰 약을 드리도록 도움.', goal: '복약 시간을 지켜 빠짐없이 복용할 수 있도록 돕는다.' },
    { id: 'cog_join', label: '인지활동 참여', emoji: '🧩', area: 'cognitive', level: '호전', service: 'care', care: '인지활동', need: '인지활동 지원', needDetail: '인지활동 프로그램 참여',
      reason: '인지활동 프로그램에 적극적으로 참여하시며 즐거워하심.', detail: '색칠·퍼즐 등 인지활동을 함께하며 대화를 나눔.', goal: '주 2회 이상 인지활동 프로그램에 참여해 인지 기능을 유지한다.' },
    { id: 'cog_refuse', label: '인지활동 거부', emoji: '🧩', area: 'cognitive', level: '악화', service: 'care', care: '인지활동', need: '인지활동 지원', needDetail: '부담 없는 인지·정서 활동',
      reason: '인지활동을 권유했으나 피곤함을 호소하며 거부하심.', detail: '무리하지 않고 좋아하는 음악을 들으며 편안히 쉬도록 도움.', goal: '부담스럽지 않은 수준의 인지·정서 활동을 꾸준히 제공한다.' },
    { id: 'sleep_bad', label: '수면 부족', emoji: '🌙', area: 'daily', level: '악화', service: 'care', care: '수면 지원', need: '수면 지원', needDetail: '낮 활동 및 수면 환경 조성',
      reason: '밤에 잠을 깊이 못 자고 낮 시간 피로를 호소하심.', detail: '낮 시간 가벼운 활동을 돕고 수면 환경을 조용하게 유지함.', goal: '낮 시간 활동을 늘리고 잠자리 환경을 조용하게 유지해 수면을 돕는다.' },
    { id: 'mood_low', label: '기분 저하', emoji: '😔', area: 'cognitive', level: '악화', service: 'care', care: '정서 지원', need: '정서 지원·말벗', needDetail: '대화 및 정서적 지지',
      reason: '말수가 줄고 표정이 어두워지며 기운이 없어 보임.', detail: '옆에서 이야기를 나누고 좋아하는 일을 함께하며 위로함.', goal: '정서적 지지와 말벗을 제공해 기분 상태를 살핀다.' },
    { id: 'pain', label: '통증 호소', emoji: '🤕', area: 'physical', level: '악화', service: 'therapy', care: '통증 관찰', need: '통증 관리·관절운동', needDetail: '통증 부위 관찰 및 가벼운 관절운동',
      reason: '무릎·허리 등에 통증을 호소하며 움직임을 힘들어하심.', detail: '편안한 자세를 잡아 드리고 통증 부위를 살핌.', goal: '통증을 호소하지 않도록 편안한 자세를 돕고 가벼운 관절운동을 한다.' },
    { id: 'cough', label: '기침·호흡기', emoji: '😷', area: 'physical', level: '악화', service: 'nursing', care: '호흡기 관찰', need: '호흡기 관찰', needDetail: '체온 확인 및 호흡 상태 관찰',
      reason: '기침과 가래 증상이 있어 호흡 상태를 주의 깊게 살폼.', detail: '체온을 확인하고 따뜻한 물을 드리며 호흡 상태를 관찰함.', goal: '호흡기 증상이 악화되지 않도록 체온·호흡을 관찰한다.' },
    { id: 'skin', label: '욕창 위험', emoji: '🩹', area: 'physical', level: '악화', service: 'care', care: '피부 관찰', need: '피부·욕창 관리', needDetail: '피부 상태 확인 및 체위변경',
      reason: '오래 앉아 계시거나 피부가 붉어져 주의가 필요함.', detail: '체위를 바꾸어 주고 피부가 붉어진 곳이 없는지 확인함.', goal: '피부가 붉어진 곳 없이 유지되도록 체위변경과 피부 관찰을 한다.' },
    { id: 'position', label: '체위변경', emoji: '🛏️', area: 'physical', level: '유지', service: 'care', care: '체위변경', need: '체위변경', needDetail: '2시간 간격 체위변경',
      reason: '장시간 같은 자세를 피하도록 규칙적으로 체위를 바꿔 드림.', detail: '2시간 간격으로 체위를 변경하고 피부 상태를 확인함.', goal: '2시간 간격으로 체위를 변경해 욕창을 예방한다.' },
    { id: 'walk_out', label: '산책·외출', emoji: '☀️', area: 'physical', level: '호전', service: 'therapy', care: '여가 활동', need: '여가·산책 지원', needDetail: '안전한 산책 및 외출 동행',
      reason: '산책을 함께하며 기운이 좋아지고 표정이 밝아지심.', detail: '안전하게 부축하며 가까운 산책로를 함께 걸음.', goal: '주 2회 이상 안전하게 산책·외출을 함께한다.' },
    { id: 'water', label: '물 섭취 권장', emoji: '💧', area: 'meal', level: '유지', service: 'diet', care: '수분 섭취', need: '수분 섭취 도움', needDetail: '따뜻한 물 자주 권하기',
      reason: '수분 섭취가 부족해 보여 물을 자주 드리도록 도움.', detail: '따뜻한 물을 자주 권하여 수분을 보충해 드림.', goal: '하루 4잔 이상 물을 마실 수 있도록 자주 권한다.' },
    { id: 'consult', label: '보호자 상담', emoji: '📞', area: 'cognitive', level: '유지', service: 'care', care: '보호자 상담', need: '', needDetail: '',
      reason: '보호자와 어르신의 최근 상태에 대해 전화 상담을 진행함.', detail: '식사·수면·이동 상태를 보호자께 안내함.', goal: '' }
  ];
  const AREAS = [
    { key: 'meal', label: '식사·영양', fallback: '식사는 평소와 같이 규칙적으로 하시며 특별한 변화가 없음.' },
    { key: 'physical', label: '신체기능', fallback: '특별한 통증 없이 평소처럼 이동하며 신체 기능이 유지됨.' },
    { key: 'daily', label: '일상생활', fallback: '세면·배설·수면 등 일상생활을 큰 불편 없이 유지하심.' },
    { key: 'cognitive', label: '인지·행동·가족', fallback: '시간과 장소를 잘 알아보시며 정서 상태가 안정적으로 유지됨.' }
  ];
  const DOMAINS = [
    { key: 'care', label: '요양 (신체활동지원)', icon: '🤲' },
    { key: 'nursing', label: '간호', icon: '🩺' },
    { key: 'diet', label: '식단', icon: '🍚' },
    { key: 'therapy', label: '물리치료', icon: '🦵' }
  ];
  const LEVELS = ['유지', '호전', '악화'];

  function tag(id) { return TAGS.find(t => t.id === id) || null; }
  function tagLabel(id) { const t = tag(id); return t ? t.label : id; }
  function areaLabel(k) { const a = AREAS.find(x => x.key === k); return a ? a.label : k; }

  /* ───────── 업무수행일지 초안 ───────── */
  function generateJournal(o) {
    const o2 = o || {};
    const picked = (o2.tags || []).map(tag).filter(Boolean);
    const memo = String(o2.memo || '').trim();

    const areas = AREAS.map(a => {
      const rel = picked.filter(t => t.area === a.key);
      let level = '유지';
      if (rel.some(t => t.level === '악화')) level = '악화';
      else if (rel.some(t => t.level === '호전')) level = '호전';
      const reason = rel.length ? rel.map(t => t.reason).join(' ') : a.fallback;
      return { key: a.key, label: a.label, level: level, reason: reason };
    });

    const services = { care: [], nursing: [], diet: [], therapy: [] };
    const seen = {};
    picked.forEach(t => {
      if (!t.care) return;
      const list = services[t.service] || (services[t.service] = []);
      if (seen[t.service + t.care]) return;
      seen[t.service + t.care] = true;
      list.push({ item: t.care, detail: t.detail });
    });
    if (!services.care.length) services.care.push({ item: '일상생활 지원', detail: '세면·식사·이동 등 일상생활 전반을 곁에서 도움.' });
    if (!services.diet.length) services.diet.push({ item: '식사 제공', detail: '식사량을 확인하며 규칙적으로 식사를 제공함.' });

    const cog = picked.filter(t => t.id === 'cog_join' || t.id === 'cog_refuse');
    let program = '좋아하는 노래 듣기와 대화 나누기 등 편안한 여가 활동을 함께함.';
    if (cog.some(t => t.id === 'cog_join')) program = '색칠·퍼즐 등 인지활동 프로그램에 함께 참여하시며 즐거워하심.';
    else if (cog.some(t => t.id === 'cog_refuse')) program = '피곤함을 호소하시어 무리하지 않고 좋아하는 음악을 들으며 쉬도록 도움.';

    let consult = '보호자와 유선 상담 진행 — 특이사항 없이 안정적으로 지내고 계심을 안내함.';
    if (picked.some(t => t.id === 'consult')) consult = '보호자와 전화 상담을 진행하여 최근 식사·수면·이동 상태와 특이사항을 안내하고, 변화가 있을 시 즉시 연락드리기로 함.';

    const plan = picked.some(t => t.level === '악화')
      ? '악화된 부분을 중심으로 급여를 유지하며, 다음 방문 시 변화를 재확인하고 필요 시 보호자 및 담당 사회복지사에게 알림.'
      : '현재의 급여 제공을 유지하며, 작은 변화도 놓치지 않도록 관찰하고 기록함.';

    const labels = picked.map(t => t.label);
    const summary = (o2.residentName || '수급자') + ' 어르신의 돌봄 기록 — ' + (labels.length ? '특이사항: ' + labels.join(', ') : '특이사항 없음')
      + (memo ? ' · 메모: ' + memo : '');

    return {
      v: 1,
      residentId: o2.residentId || '', date: o2.date || '', time: o2.time || '',
      staffId: o2.staffId || '', staffName: o2.staffName || '',
      serviceType: o2.serviceType || '', tags: (o2.tags || []).slice(), memo: memo,
      areas: areas, services: services, program: program, consult: consult, plan: plan, summary: summary,
      draft: true
    };
  }

  /* ───────── 급여제공기록지 (요양·간호·식단·물리치료) ───────── */
  const RECORD_ITEMS = [
    { domain: 'care', key: 'wash', item: '세면·구강 청결 도움' },
    { domain: 'care', key: 'meal', item: '식사 도움' },
    { domain: 'care', key: 'move', item: '이동 도움(실내)' },
    { domain: 'care', key: 'toilet', item: '화장실 이용·배설 도움' },
    { domain: 'care', key: 'bath', item: '목욕·개인위생 지원' },
    { domain: 'care', key: 'position', item: '체위변경' },
    { domain: 'nursing', key: 'bp', item: '혈압·맥박 측정' },
    { domain: 'nursing', key: 'temp', item: '체온 확인' },
    { domain: 'nursing', key: 'med', item: '투약 도움' },
    { domain: 'nursing', key: 'skin', item: '피부(욕창) 상태 확인' },
    { domain: 'diet', key: 'serve', item: '식사 제공·식사량 확인' },
    { domain: 'diet', key: 'water', item: '수분 섭취 권장' },
    { domain: 'therapy', key: 'joint', item: '관절운동·스트레칭' },
    { domain: 'therapy', key: 'walk', item: '보행·이동 훈련' }
  ];

  function generateCareRecord(o) {
    const o2 = o || {};
    const log = o2.log || null;
    const tids = (log && log.tags) || o2.tags || [];
    const picked = tids.map(tag).filter(Boolean);
    const has = id => picked.some(t => t.id === id);
    const vit = o2.vital || null;

    const detailOf = (key) => {
      const byTag = (id) => { const t = picked.find(x => x.id === id); return t ? t.detail : ''; };
      switch (key) {
        case 'wash': return '세면·구강 청결을 도움.';
        case 'meal': return has('meal_down') || has('meal_good') ? (picked.find(t => t.area === 'meal' && t.service === 'diet' && t.care !== '수분 섭취') || { detail: '식사 시 곁에서 도움.' }).detail : '식사 시 곁에서 도움.';
        case 'move': return byTag('walk_unstable') || byTag('fall_risk') || '실내 이동 시 곁에서 부축함.';
        case 'toilet': return byTag('toilet') || '화장실 이용 시 곁에서 지켜봄.';
        case 'bath': return byTag('bath') || '목욕·개인위생을 안전하게 도움.';
        case 'position': return byTag('position') || byTag('skin') || '규칙적으로 체위를 변경함.';
        case 'bp': return byTag('bp_up') || byTag('bp_ok') || (vit && vit.bpS ? ('혈압 ' + vit.bpS + '/' + vit.bpD + 'mmHg, 맥박 ' + (vit.pulse || '-') + '회/분 측정.') : '혈압·맥박을 측정함.');
        case 'temp': return (vit && vit.temp ? ('체온 ' + vit.temp + '℃ 확인. ') : '') + (byTag('cough') || '체온을 확인함.');
        case 'med': return byTag('med') || '복약 시간에 맞춰 약을 드리도록 도움.';
        case 'skin': return byTag('skin') || '피부 상태를 확인하고 붉어진 곳이 없는지 살핌.';
        case 'serve': return detailOfMeal(picked, vit);
        case 'water': return byTag('water') || '따뜻한 물을 자주 권함.';
        case 'joint': return byTag('pain') || byTag('walk_out') || '가벼운 관절운동과 스트레칭을 함께함.';
        case 'walk': return byTag('walk_out') || byTag('walk_unstable') || '보행·이동 훈련을 함께함.';
        default: return '';
      }
    };
    function detailOfMeal(pk, v) {
      if (has('meal_down')) return '식사량 감소 — 식사 시 곁에서 도우며 섭취량을 확인함.';
      if (has('meal_good')) return '식사를 남김없이 드시어 식사량 양호.';
      if (v && v.meal) return '식사량 ' + v.meal + ' 섭취 확인.';
      return '식사를 제공하고 식사량을 확인함.';
    }

    const provided = {};
    const base = { wash: 1, meal: 1, move: 1, serve: 1 };
    Object.keys(base).forEach(k => { provided[k] = true; });
    if (has('bath')) provided.bath = true;
    if (has('toilet')) provided.toilet = true;
    if (has('position') || has('skin')) provided.position = true;
    if (has('bp_up') || has('bp_ok') || (vit && vit.bpS)) provided.bp = true;
    if (has('cough') || (vit && vit.temp)) { provided.temp = true; }
    if (has('med')) provided.med = true;
    if (has('skin')) provided.skin = true;
    if (has('water')) provided.water = true;
    if (has('pain') || has('walk_out')) provided.joint = true;
    if (has('walk_out')) provided.walk = true;

    const rows = RECORD_ITEMS.map(it => ({
      domain: it.domain, key: it.key, item: it.item,
      provided: !!provided[it.key],
      detail: provided[it.key] ? detailOf(it.key) : ''
    }));
    return {
      v: 1, residentId: o2.residentId || '', date: o2.date || '', staffId: o2.staffId || '', staffName: o2.staffName || '',
      serviceType: o2.serviceType || '', rows: rows, memo: (log && log.memo) || o2.memo || ''
    };
  }

  /* ───────── 급여제공계획서 · 결과평가 초안 ───────── */
  function generatePlanDraft(resident, history) {
    const logs = (history && history.logs) || [];
    const risks = (history && history.risks) || [];
    const memo = (resident && resident.memo) || '';
    const counts = {};
    logs.slice(0, 12).forEach(l => (l.tags || []).forEach(id => { counts[id] = (counts[id] || 0) + 1; }));
    const sorted = Object.keys(counts).sort((a, b) => counts[b] - counts[a]).map(tag).filter(Boolean);
    let pick = sorted.filter(t => t.need).slice(0, 5);
    if (!pick.length) pick = [tag('meal_good'), tag('bp_ok')].filter(Boolean);
    const needs = pick.map(t => ({ area: t.service === 'nursing' ? '건강관리' : t.service === 'therapy' ? '신체활동지원' : t.service === 'diet' ? '영양·식사' : '신체활동지원', item: t.need, detail: t.needDetail, tagId: t.id }));
    if (memo && !needs.some(n => n.item === '정서 지원·말벗')) {
      // 메모가 있으면 상담 항목을 한 줄 더한다
      needs.push({ area: '상담·정서', item: '상담 및 정서 지원', detail: memo.slice(0, 60), tagId: 'consult' });
    }
    const goals = pick.map(t => t.goal).filter(Boolean);
    if (memo) goals.push('변화된 특이사항(' + memo.slice(0, 40) + ')을 집중 관찰하고 보호자와 소통한다.');
    const riskNote = risks[0] ? ('위험도 평가 결과(' + risks[0].date + ') 낙상 ' + (risks[0].fall && risks[0].fall.level || '-') + ' · 욕창 ' + (risks[0].bedsore && risks[0].bedsore.level || '-') + '에 맞추어 안전을 우선하여 제공한다.') : '';
    const gradeLb = window.Care ? Care.gradeLabel(resident) : '';
    const summary = ((resident && resident.name) || '수급자') + ' 어르신은 ' + gradeLb + '으로, '
      + (pick.length ? pick.map(t => t.label).join('·') + ' 등의 상태가 관찰되어 이에 맞는 급여를 제공한다. ' : '현재 전반적으로 안정된 상태로 일상생활 유지를 위한 급여를 제공한다. ')
      + riskNote;
    const date = (history && history.date) || (window.Care ? Care.today() : new Date().toISOString().slice(0, 10));
    const periodTo = window.Care ? Care.shiftDate(date, 180) : date;
    const plan = {
      v: 1, residentId: (resident && resident.id) || '', date: date, periodFrom: date, periodTo: periodTo,
      reason: '1. 신규', needs: needs, goals: goals, summary: summary, status: '작성중',
      eval: null, upd: Date.now()
    };
    plan.eval = generateResultEval(plan, history);
    return plan;
  }

  function generateResultEval(plan, history) {
    const items = (plan.needs || []).map(n => {
      const t = tag(n.tagId);
      const rate = n.tagId === 'bp_up' || n.tagId === 'walk_unstable' || n.tagId === 'fall_risk' ? 85 : 90;
      return {
        item: n.item, need: n.detail || '',
        confirm: (t ? t.detail : '계획한 급여를 성실히 제공함.'),
        rate: rate
      };
    });
    const avg = items.length ? Math.round(items.reduce((s, i) => s + i.rate, 0) / items.length) : 90;
    const comment = '계획한 급여를 정기적으로 제공하였으며, 제공 내용을 확인한 결과 평균 달성률 ' + avg + '%로 '
      + (avg >= 90 ? '목표가 잘 유지되었음.' : '일부 항목의 지속적인 관리가 필요함.') + ' 앞으로도 수급자의 상태 변화를 관찰하며 계획을 유지·보완한다.';
    const date = history && history.date || (window.Care ? Care.today() : '');
    return { date: date, items: items, avg: avg, comment: comment };
  }

  /* ───────── 낙상 · 욕창(브래든) 위험도 평가 초안 ───────── */
  const BRADEN = [
    { key: 'sense', label: '감각 인지' }, { key: 'moist', label: '습기 노출' }, { key: 'active', label: '활동' },
    { key: 'mobility', label: '움직임' }, { key: 'nutrition', label: '영양 섭취' }, { key: 'friction', label: '마찰·전단' }
  ];
  const BRADEN_HINT = '각 항목 1~4점 (1점이 위험 높음 · 합계 19~23 낮음 / 15~18 중간 / 13~14 높음 / 12 이하 매우 높음)';

  function bedsoreLevel(total) {
    if (total >= 19) return '낮음'; if (total >= 15) return '중간 위험'; if (total >= 13) return '높음'; return '매우 높음';
  }
  function fallLevel(score) { return score >= 40 ? '높음' : score >= 20 ? '보통' : '낮음'; }

  function generateRiskDraft(resident, logs, vitals) {
    const lg = logs || []; const vt = vitals || [];
    const tids = []; lg.slice(0, 5).forEach(l => (l.tags || []).forEach(id => { if (tids.indexOf(id) < 0) tids.push(id); }));
    const has = id => tids.indexOf(id) >= 0;
    const age = window.Care ? Number(Care.ageOf(resident && resident.birth) || 0) : 0;
    const grade = resident && resident.grade;

    const fallFactors = [];
    const fallKeys = [];
    let score = 0;
    if (age >= 75) { fallFactors.push('연령 75세 이상 (+10)'); fallKeys.push('age'); score += 10; }
    if (grade === '1' || grade === '2' || grade === 'cognitive') { fallFactors.push('신체·인지 기능 저하 (+15)'); fallKeys.push('func'); score += 15; }
    if (has('walk_unstable') || has('fall_risk')) { fallFactors.push('보행 불안정·보조기구 필요 (+20)'); fallKeys.push('gait'); score += 20; }
    if (has('pain')) { fallFactors.push('통증·관절 질환 (+10)'); fallKeys.push('pain'); score += 10; }
    if (has('bp_up') || (vt[0] && vt[0].bpS >= 140)) { fallFactors.push('혈압 상승·어지럼 (+10)'); fallKeys.push('bp'); score += 10; }
    if (has('sleep_bad')) { fallFactors.push('수면 부족·수면제 복용 (+15)'); fallKeys.push('sleep'); score += 15; }
    if (has('mood_low') || has('cog_refuse')) { fallFactors.push('인지·정서 상태 저하 (+10)'); fallKeys.push('cog'); score += 10; }
    if (!fallFactors.length) fallFactors.push('특별한 위험 요인 없음');
    score = Math.min(100, score);
    const fl = fallLevel(score);

    const b = { sense: 4, moist: 3, active: 2, mobility: 2, nutrition: 3, friction: 2 };
    if (grade === '1' || grade === '2') { b.active = 1; b.mobility = 1; }
    if (has('meal_down')) b.nutrition = 2;
    if (has('skin') || has('position')) { b.friction = 2; b.moist = 2; }
    if (has('toilet')) b.moist = 2;
    if (has('walk_out')) { b.active = 3; b.mobility = 3; }
    const items = BRADEN.map(x => ({ key: x.key, label: x.label, score: b[x.key] }));
    const total = items.reduce((s, i) => s + i.score, 0);
    const bl = bedsoreLevel(total);

    const fallNote = fl === '낮음' ? '낙상 위험이 낮아 현재의 안전 관리를 유지한다.'
      : fl === '보통' ? '보행 시 곁에서 부축하고 주변 장애물을 정리하며, 어지럼 호소 시 즉시 앉히도록 한다.'
        : '항상 부축하거나 보조기구를 사용하고, 화장실·계단 이동 시 2인 이상 또는 세심한 관찰이 필요하다.';
    const bedsoreNote = bl === '낮음' ? '피부 상태 양호 — 규칙적인 관찰을 유지한다.'
      : '2시간 간격 체위변경과 피부 청결·건조 유지를 하고, 붉어진 부위가 있으면 즉시 보고한다.';
    const summary = (resident ? resident.name : '수급자') + ' 어르신 — 낙상 위험 ' + fl + '(' + score + '점) · 욕창 위험 ' + bl + '(' + total + '점). ' + fallNote + ' ' + bedsoreNote;
    const date = window.Care ? Care.today() : '';
    return {
      v: 1, residentId: (resident && resident.id) || '', date: date,
      fall: { score: score, level: fl, keys: fallKeys, factors: fallFactors, note: fallNote },
      bedsore: { total: total, level: bl, items: items, note: bedsoreNote },
      summary: summary, upd: Date.now()
    };
  }

  /* ───────── 말로 하는 바이탈 파싱 ───────── */
  function parseVitalText(text) {
    const raw = String(text || '').trim();
    const out = { bpS: null, bpD: null, pulse: null, temp: null, glucose: null, spo2: null, weight: null, meal: null, bowel: null, sleep: null, memo: raw };
    if (!raw) return out;
    let m;

    // 혈압 130/85, 혈압 130 85, 수축기 130 이완기 85
    if ((m = raw.match(/(?:혈압|수축기|최고)\s*(?:이|가|은|는)?\s*(\d{2,3})\s*(?:[/\/,·]|대|에서|에|하고|그리고|\s)\s*(?:이완기|최저|확장기)?\s*(\d{2,3})/))) {
      out.bpS = Number(m[1]); out.bpD = Number(m[2]);
    } else if ((m = raw.match(/(\d{2,3})\s*[/\/]\s*(\d{2,3})/))) {
      const a = Number(m[1]), b = Number(m[2]);
      if (a >= 70 && a <= 260 && b >= 40 && b <= 160) { out.bpS = a; out.bpD = b; }
    } else if ((m = raw.match(/혈압[^0-9]{0,8}(\d{2,3})/))) {
      out.bpS = Number(m[1]);
    }
    if ((m = raw.match(/(?:맥박|심박수|심박|박동)\s*(?:이|가|은|는)?\s*(\d{2,3})/))) out.pulse = Number(m[1]);
    if ((m = raw.match(/체온\s*(?:이|가|은|는)?\s*(\d{2})\s*(?:도|\.|℃)?\s*(\d(?:\.\d)?)?\s*(?:도|℃)?/))) {
      const whole = Number(m[1]); const frac = m[2] ? Number('0.' + String(m[2]).replace('.', '')) : 0;
      const t = whole + frac; if (t >= 33 && t <= 43) out.temp = Math.round(t * 10) / 10;
    } else if ((m = raw.match(/(3[3-9](?:\.\d)?)\s*(?:도|℃)/))) {
      out.temp = Number(m[1]);
    }
    if ((m = raw.match(/혈당\s*(?:이|가|은|는)?\s*(\d{2,4})/))) out.glucose = Number(m[1]);
    if ((m = raw.match(/(?:산소\s*포화도|산소포화도|산소)\s*(?:이|가|은|는)?\s*(\d{2,3})/))) out.spo2 = Number(m[1]);
    if ((m = raw.match(/체중\s*(?:이|가|은|는)?\s*(\d{2,3}(?:\.\d)?)\s*(?:킬로|kg|키로)?/))) out.weight = Number(m[1]);

    if (/식사[^.。]{0,14}(전량|전부|다\s*드|잘\s*드|양호|완식)/.test(raw) || /(전량|완식)/.test(raw)) out.meal = '전량';
    else if (/식사[^.。]{0,14}(2\s*\/\s*3|삼분의\s*이)/.test(raw) || /2\s*\/\s*3/.test(raw)) out.meal = '2/3';
    else if (/식사[^.。]{0,14}(1\s*\/\s*2|절반|반\s*공기|반)/.test(raw) || /(절반|1\s*\/\s*2)/.test(raw)) out.meal = '1/2';
    else if (/식사[^.。]{0,14}(1\s*\/\s*3|삼분의\s*일)/.test(raw) || /1\s*\/\s*3/.test(raw)) out.meal = '1/3';
    else if (/식사[^.。]{0,14}(적|못\s*드|거의|안\s*드)/.test(raw) || /(식사량\s*감소|입맛이\s*없)/.test(raw)) out.meal = '적음';
    else if (/식사[^.。]{0,14}(안\s*드|없음|못\s*함)/.test(raw)) out.meal = '없음';

    if ((m = raw.match(/배변\s*(?:은|는|이|가|을)?\s*(정상|변비|설사|없음|기저귀|묽은)/))) out.bowel = m[1];
    else if (/변비/.test(raw)) out.bowel = '변비'; else if (/설사/.test(raw)) out.bowel = '설사';

    if ((m = raw.match(/수면\s*(?:은|는|이|가|을)?\s*(\d{1,2})(?:\.\d)?\s*(?:시간)?/))) out.sleep = Number(m[1]);
    else if ((m = raw.match(/(\d{1,2})\s*시간\s*(?:잠|수면|잤)/))) out.sleep = Number(m[1]);
    else if (/잠을\s*못|불면/.test(raw)) out.sleep = 0;
    return out;
  }

  /* ───────── 한 줄 메모에서 특이사항 태그 추천 ───────── */
  const INFER = [
    ['meal_down', /(입맛|식사량|못\s*드|적게|거의\s*안|밥을\s*못|식사를\s*못)/],
    ['meal_good', /(잘\s*드|다\s*드|완식|전량|식사\s*양호)/],
    ['walk_unstable', /(비틀|걸음|보행|휠체어|부축|휘청)/],
    ['fall_risk', /(넘어|낙상)/],
    ['bath', /(목욕|샤워)/],
    ['toilet', /(화장실|배변|대변|소변|기저귀)/],
    ['bp_up', /(혈압[^.]*?(높|올라|상승)|고혈압|어지)/],
    ['bp_ok', /(혈압[^.]*?(정상|좋|안정))/],
    ['med', /(투약|복약|약\s*(먹|드|챙))/],
    ['cog_join', /(인지활동|퍼즐|색칠|참여)/],
    ['cog_refuse', /(거부|싫어|안\s*하시)/],
    ['sleep_bad', /(잠을\s*못|불면|수면\s*부족|밤에\s*자주)/],
    ['mood_low', /(기분|우울|울적|말수가\s*줄|의기소침)/],
    ['pain', /(통증|아프|아파|아픈|무릎|허리)/],
    ['cough', /(기침|가래|콧물|호흡|열이)/],
    ['skin', /(욕창|피부|붉|발적)/],
    ['position', /(체위)/],
    ['walk_out', /(산책|외출|나들이|걸으)/],
    ['water', /(물\s*섭취|수분|물을)/],
    ['consult', /(보호자|상담|전화)/]
  ];
  function inferTags(text) {
    const t = String(text || '');
    const out = [];
    INFER.forEach(pair => { if (pair[1].test(t) && out.indexOf(pair[0]) < 0) out.push(pair[0]); });
    return out;
  }

  /* ───────── 바이탈 정상 범위 판정 ───────── */
  function vitalFlags(v) {
    const f = [];
    if (!v) return f;
    if (v.bpS >= 140 || v.bpD >= 90) f.push({ key: 'bp', level: 'err', text: '혈압 높음' });
    if (v.bpS && (v.bpS < 90 || (v.bpD && v.bpD < 60))) f.push({ key: 'bp', level: 'warn', text: '혈압 낮음' });
    if (v.pulse >= 100) f.push({ key: 'pulse', level: 'err', text: '맥박 빠름' });
    if (v.pulse && v.pulse < 60) f.push({ key: 'pulse', level: 'warn', text: '맥박 느림' });
    if (v.temp >= 37.5) f.push({ key: 'temp', level: 'err', text: '발열' });
    if (v.temp && v.temp < 35.5) f.push({ key: 'temp', level: 'warn', text: '저체온' });
    if (v.glucose >= 180) f.push({ key: 'glucose', level: 'err', text: '혈당 높음' });
    if (v.glucose && v.glucose < 70) f.push({ key: 'glucose', level: 'warn', text: '혈당 낮음' });
    if (v.spo2 && v.spo2 < 95) f.push({ key: 'spo2', level: 'err', text: '산소포화도 낮음' });
    return f;
  }

  /* ───────── 선택: Gemini 로 문장 다듬기 ───────── */
  function geminiKey() { return ((window.Care && Care.state.settings.geminiKey) || '').trim(); }
  function geminiAvailable() { return !!geminiKey(); }
  function geminiText(prompt) {
    const key = geminiKey();
    if (!key) return Promise.reject(new Error('Gemini 키가 설정되지 않았습니다'));
    const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
    function call(i) {
      return fetch('https://generativelanguage.googleapis.com/v1beta/models/' + models[i] + ':generateContent?key=' + encodeURIComponent(key), {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.4, maxOutputTokens: 900 } })
      }).then(r => r.json()).then(j => {
        if (j && j.error) throw new Error(j.error.message || 'Gemini 오류');
        const t = j && j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts
          && j.candidates[0].content.parts.map(p => p.text || '').join('').trim();
        if (!t) throw new Error('응답이 비었습니다');
        return t;
      }).catch(e => { if (i + 1 < models.length) return call(i + 1); throw e; });
    }
    return call(0);
  }

  return {
    TAGS, AREAS, DOMAINS, LEVELS, RECORD_ITEMS, BRADEN, BRADEN_HINT,
    tag, tagLabel, areaLabel,
    generateJournal, generateCareRecord, generatePlanDraft, generateResultEval, generateRiskDraft,
    fallLevel, bedsoreLevel, parseVitalText, inferTags, vitalFlags,
    geminiAvailable, geminiText
  };
})();
