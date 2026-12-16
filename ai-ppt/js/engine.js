/* ============================================================
   AI PPT 스튜디오 — engine.js
   · 무료 내장 스마트 엔진: 한국어 메모/키워드 → 발표 개요·슬라이드 구조
   · 레이아웃 변환(adaptLayout), 한 장 다시 만들기(rewriteSlide)
   · 선택형 AI(Gemini / OpenAI) — 키가 있을 때만. 실패하면 내장 엔진으로 대체
   ============================================================ */
(function (global) {
  'use strict';
  var AP = global.AP;

  var STYLES = {
    proposal: { name: '제안서', theme: 'navy', tagline: '함께 성장할 파트너가 되겠습니다' },
    report: { name: '보고서', theme: 'emerald', tagline: '현황과 성과, 앞으로의 계획을 정리했습니다' },
    keynote: { name: '키노트', theme: 'purple', tagline: '오늘 꼭 기억할 한 가지 이야기' },
    church: { name: '교회·교육', theme: 'gold', tagline: '함께한 한 해를 감사하며 나눕니다' },
    sns: { name: 'SNS 카드뉴스', theme: 'paper', tagline: '한눈에 보는 짧고 굵은 정리' }
  };

  var LAYOUTS = [
    { id: 'cover', name: '표지', icon: '🎬' },
    { id: 'toc', name: '목차', icon: '📑' },
    { id: 'summary', name: '핵심요약', icon: '📌' },
    { id: 'compare', name: '2단 비교', icon: '⚖️' },
    { id: 'cards', name: '3열 카드', icon: '🃏' },
    { id: 'table', name: '표', icon: '📊' },
    { id: 'timeline', name: '타임라인', icon: '🛣️' },
    { id: 'bullets', name: '핵심 포인트', icon: '▸' },
    { id: 'closing', name: '마무리', icon: '🙏' }
  ];
  var LAYOUT_NAME = {};
  LAYOUTS.forEach(function (l) { LAYOUT_NAME[l.id] = l.name; });

  var EXAMPLES = {
    kdw: {
      topic: '경덕농수산 신규 거래처 납품 제안',
      audience: '식자재 유통·급식 거래처 담당자 · 신규 납품 제안',
      style: 'proposal', count: 8, ratio: '16:9',
      notes: '순천 해룡면 산지에서 당일 수확하고 당일 출고합니다.\n기존 거래는 중간 유통 단계가 많아 신선도가 떨어지고 발주 확인에 전화가 오갑니다.\n거래처 발주를 모바일로 간편하게 넣고 납품 현황을 바로 확인할 수 있습니다.\n정산 내역을 투명하게 공유해 마감이 빨라집니다.\n샘플 납품 후 정식 공급으로 확대합니다.\n첫 상담 → 샘플 → 정기 공급 → 품목 확대 순서로 진행합니다.\n신선도 향상, 발주·정산 시간 절약, 안정적인 물량 확보가 기대됩니다.'
    },
    church: {
      topic: '덕신교회 성탄절·연말 감사 보고',
      audience: '덕신교회 성도와 교육부서 교사 · 한 해 감사 나눔',
      style: 'church', count: 7, ratio: '16:9',
      notes: '2026년 한 해 동안 예배와 말씀 안에서 함께 성장했습니다.\n성탄 축하 예배로 아이들과 함께 기쁨을 나눴습니다.\n유치부와 교육부서에서 아이들이 말씀 안에 자라났습니다.\n성도님들의 봉사와 헌신으로 모든 사역이 채워졌습니다.\n내년에는 다음 세대와 가정 사역에 더 힘쓰고 싶습니다.\n아이들의 신앙이 가정에서 이어지도록 기도합니다.'
    },
    ai: {
      topic: 'AI 업무 자동화 소개',
      audience: '팀 동료 · 반복 업무 줄이기',
      style: 'keynote', count: 7, ratio: '16:9',
      notes: '매일 반복하는 문서 정리와 자료 입력에 시간이 많이 듭니다.\nAI에게 맡기면 초안을 몇 분 만에 만들 수 있습니다.\n먼저 작은 일 하나를 자동화해 보는 것이 중요합니다.\n자료 정리, 일정 정리, 보고서 초안 세 가지부터 시작해 봅니다.\n작은 성공을 기록하면 팀 전체로 자연스럽게 퍼집니다.'
    }
  };

  var STOP = { '그리고': 1, '하지만': 1, '그래서': 1, '또는': 1, '대한': 1, '위해': 1, '통해': 1, '있습니다': 1, '합니다': 1, '됩니다': 1, '있는': 1, '이런': 1, '그런': 1, '저런': 1, '우리': 1, '여러': 1, '각각': 1, '매우': 1, '것': 1, '등': 1, '및': 1, '때': 1, '후': 1, '전': 1, '수': 1, '더': 1, '이': 1, '가': 1, '은': 1, '는': 1, '을': 1, '를': 1, '의': 1, '에': 1, '로': 1, '으로': 1, '와': 1, '과': 1, '도': 1, '만': 1, '있다': 1, '한다': 1, '된다': 1, '하는': 1, '있는': 1, '같은': 1, '위한': 1, '통한': 1 };

  function stripParticle(w) {
    return String(w).replace(/(에서는|에게서|으로부터|까지도|부터|까지|에서|에게|으로|라고|이라는|한다는|들의|들은|들이|들을|이다|이며|이고|에도|에선|와|과|은|는|이|가|을|를|의|에|로|도|만|나|거나)$/, '') || String(w);
  }

  function keywords(text, n) {
    var words = String(text || '').split(/[\s,.;:!?()\[\]{}"'“”‘’·•\-–—\/\\|]+/).filter(Boolean);
    var count = {};
    words.forEach(function (w) {
      var k = stripParticle(w).replace(/[^0-9A-Za-z가-힣%]/g, '');
      if (k.length < 2 || STOP[k]) return;
      if (/^[0-9.%]+$/.test(k)) return;
      count[k] = (count[k] || 0) + 1;
    });
    return Object.keys(count).sort(function (a, b) { return (count[b] - count[a]) || (b.length - a.length); }).slice(0, n || 6);
  }

  function clip(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    if (s.length <= n) return s;
    var cut = s.slice(0, n);
    var sp = Math.max(cut.lastIndexOf(' '), cut.lastIndexOf(','), cut.lastIndexOf('·'), cut.lastIndexOf('→'));
    if (sp > n * 0.55) cut = cut.slice(0, sp);
    return cut.replace(/[\s,·→\-–—:：]+$/, '') + '…';
  }

  function cleanTopic(s) { return String(s || '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[.。]+$/, ''); }
  function topicCore(topic) {
    var t = cleanTopic(topic);
    var out = t.replace(/\s*(제안서|보고서|발표자료|발표문|발표|소개서|소개|자료|PPT|피피티|프레젠테이션|기획안)\s*$/i, '').trim();
    if (out.length < 2) out = t;
    return clip(out, 26);
  }

  /* "제목: 설명" 꼴이면 나눠 준다 */
  function pointParts(p) {
    p = String(p == null ? '' : p).trim();
    if (!p) return { h: '', b: '' };
    var m = /^(.{1,26}?)\s*[:：]\s+(.+)$/.exec(p);
    if (m) return { h: m[1].trim(), b: m[2].trim() };
    m = /^(.{1,26}?)\s+(?:—|-|·)\s+(.+)$/.exec(p);
    if (m && m[2].length > 4) return { h: m[1].trim(), b: m[2].trim() };
    return { h: p, b: '' };
  }
  function joinPoint(h, b) { h = String(h || '').trim(); b = String(b || '').trim(); return b ? (h ? h + ': ' + b : b) : h; }
  function shortHead(p) {
    p = String(p || '').trim();
    var x = pointParts(p);
    if (x.b) return x;
    if (p.length <= 16) return { h: p, b: '' };
    var cut = -1;
    var marks = [', ', ' — ', ' - ', '·', ': '];
    for (var i = 0; i < marks.length; i++) { var j = p.indexOf(marks[i]); if (j >= 5 && j <= 22) { cut = j; break; } }
    if (cut > 0) return { h: p.slice(0, cut).trim(), b: p.slice(cut + 1).replace(/^[\s·:\-—]+/, '').trim() };
    /* 띄어쓰기 기준 16자 부근 */
    var mid = p.slice(0, 19), sp = mid.lastIndexOf(' ');
    if (sp >= 8) return { h: p.slice(0, sp).trim(), b: p.slice(sp + 1).trim() };
    return { h: clip(p, 16), b: '' };
  }

  /* ---------- 메모 파싱 ---------- */
  function splitSentences(line) {
    var out = [];
    var buf = '';
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      buf += ch;
      if ((ch === '.' || ch === '?' || ch === '!' || ch === '。') && (i + 1 >= line.length || /[\s"”’)]/.test(line[i + 1]))) {
        if (buf.trim()) out.push(buf.trim());
        buf = '';
      }
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }
  function parseNotes(notes) {
    var raw = String(notes || '').replace(/\r/g, '');
    var lines = raw.split('\n').map(function (l) { return l.replace(/^\s*(?:[-*•·▪◦●○■□▶▷◆◇>#]+|\d+[.)]\s|[①-⑩]\s?)\s*/, '').replace(/\s+/g, ' ').trim(); }).filter(Boolean);
    var sections = [], cur = null, all = [];
    lines.forEach(function (ln, i) {
      var isHeading = false;
      if (ln.length <= 30 && !/[.!?。]$/.test(ln) && !/[다요음까죠]$/.test(ln.slice(-1))) isHeading = true;
      if (/^\[.+\]$/.test(ln) || /^#{1,3}\s/.test(ln)) isHeading = true;
      if (isHeading) {
        var h = ln.replace(/^\[|\]$/g, '').replace(/^#{1,3}\s*/, '').trim();
        if (sections.length && sections[sections.length - 1].h === null && !sections[sections.length - 1].lines.length) {
          sections[sections.length - 1].h = h;
        } else { cur = { h: h, lines: [] }; sections.push(cur); }
        return;
      }
      var sents = splitSentences(ln);
      if (!cur) { cur = { h: null, lines: [] }; sections.push(cur); }
      sents.forEach(function (s) { cur.lines.push(s); all.push(s); });
    });
    sections = sections.filter(function (s) { return (s.lines && s.lines.length) || (s.h && s.lines.length >= 0 && s.h); }).filter(function (s) { return s.lines.length > 0 || s.h; });
    /* 문장이 하나도 없는 머리만 남은 구역은 버린다 */
    sections = sections.filter(function (s) { return s.lines.length > 0 || (s.h && false); });
    return { sections: sections, sentences: all };
  }

  /* ---------- 장르별 기본 틀 ---------- */
  var TEMPLATES = {
    proposal: [
      { title: '현황과 기회', layout: 'summary', want: ['현황', '현재', '시장', '변화', '성장', '트렌드', '기회', '배경'],
        points: ['왜 지금 ‘{core}’인가', '고객이 기대하는 가치는 신뢰와 속도', '지금 준비해야 할 이유와 우리의 강점'] },
      { title: '기존 방식 vs 제안 방식', layout: 'compare', want: ['기존', '문제', '불편', '전화', '떨어', '어렵', '비교', '반면', '달리', '중간'],
        compare: { lt: '기존 방식', li: ['중간 단계가 많아 신선도가 떨어짐', '발주·납품 확인을 전화로 주고받음', '정산 내역 확인에 시간이 걸림'], rt: '제안 방식', ri: ['산지 직출고로 신선도와 리드타임 개선', '모바일 발주·납품 현황 즉시 확인', '정산 자료를 투명하게 자동 정리'] } },
      { title: '핵심 제안 3가지', layout: 'cards', want: ['제안', '제공', '지원', '모바일', '투명', '정산', '품질', '서비스', '발주'],
        cards: [{ h: '신선한 산지 직송', b: '산지에서 당일 수확·선별해 빠르게 공급합니다.' }, { h: '간편한 모바일 발주', b: '주문부터 납품 확인까지 한 화면에서 처리합니다.' }, { h: '투명한 정산', b: '거래 내역을 투명하게 공유해 마감 부담을 줄입니다.' }] },
      { title: '추진 일정', layout: 'timeline', want: ['일정', '단계', '순서', '먼저', '그다음', '상담', '확대', '계획', '진행'],
        steps: [{ k: '1단계', h: '상담', b: '품목·물량·납품 조건 확인' }, { k: '2단계', h: '샘플 납품', b: '소량 테스트로 품질 확인' }, { k: '3단계', h: '정식 공급', b: '정기 발주·납품·정산 시작' }, { k: '4단계', h: '확대', b: '품목 확대와 정기 보고' }] },
      { title: '기대 효과', layout: 'summary', want: ['기대', '효과', '절약', '상승', '만족', '개선', '안정', '확보', '빨라', '향상', '줄'],
        points: ['‘{core}’의 기대 효과 — 고객 만족도 상승', '발주·정산에 드는 시간이 줄어듭니다', '안정적인 물량과 품질을 확보합니다', '투명한 거래로 신뢰를 쌓습니다'] },
      { title: '품목·공급 계획', layout: 'table', want: ['품목', '규격', '단가', '물량', '산지'],
        table: { head: ['구분', '공급 기준', '비고'], rows: [['엽채·근채류', '당일 수확·선별 출고', '산지 직송'], ['가공·절단 품목', '요청 규격에 맞춰 가공', '주문 후 작업'], ['정기 납품', '발주 일정에 맞춘 배송', '주 1~3회 조정']] } }
    ],
    report: [
      { title: '추진 개요', layout: 'summary', want: ['개요', '목표', '배경', '기간', '범위', '추진', '한 해', '올해'],
        points: ['‘{core}’의 추진 배경과 목표', '진행 기간과 대상 범위', '핵심 지표와 성과 기준'] },
      { title: '주요 성과', layout: 'cards', want: ['성과', '결과', '달성', '향상', '증가', '완료', '우수', '성장'],
        cards: [{ h: '목표 달성', b: '‘{core}’의 핵심 목표를 계획대로 달성했습니다.' }, { h: '현장 개선', b: '반복 업무를 줄이고 처리 속도를 높였습니다.' }, { h: '다음 단계', b: '성과를 바탕으로 확대 적용을 준비합니다.' }] },
      { title: '향후 계획', layout: 'timeline', want: ['향후', '계획', '일정', '다음', '단계', '분기', '월', '내년', '비전'],
        steps: [{ k: '1분기', h: '기반 정리', b: '현황 점검과 우선순위 확정' }, { k: '2분기', h: '시범 적용', b: '핵심 기능 시범 운영' }, { k: '3분기', h: '확대', b: '적용 범위 확대와 교육' }, { k: '4분기', h: '정착', b: '성과 점검 및 제도화' }] },
      { title: '현황 데이터', layout: 'table', want: ['데이터', '수치', '통계', '비율', '건수', '금액', '매출', '실적', '%', '명'],
        table: { head: ['구분', '내용', '비고'], rows: [['계획', '목표 대비 진행률', '정상 추진'], ['성과', '주요 지표 변화', '전년 대비 개선'], ['과제', '남은 개선 사항', '후속 조치 필요']] } },
      { title: '문제점과 개선 방향', layout: 'compare', want: ['문제', '개선', '한계', '어려', '과제', '보완', '부족'],
        compare: { lt: '현재 문제', li: ['반복 업무와 수작업으로 시간이 소모됨', '자료가 흩어져 현황 파악이 느림', '확인 절차가 많아 의사결정이 지연됨'], rt: '개선 방향', ri: ['자동화로 반복 업무 축소', '한 화면에서 자료를 통합 관리', '권한과 절차를 간단하게 정리'] } }
    ],
    keynote: [
      { title: '왜 지금인가', layout: 'summary', want: ['왜', '지금', '변화', '시대', '중요', '반복', '시간'],
        points: ['변화는 이미 시작되었습니다', '‘{core}’, 미룰수록 비용은 커집니다', '작게 시작해 빠르게 검증합니다'] },
      { title: '핵심 메시지 3가지', layout: 'cards', want: ['핵심', '메시지', '중요', '포인트', '원칙', '가치', '먼저', '작은'],
        cards: [{ h: '한 가지에 집중', b: '모든 것을 바꾸지 말고 가장 중요한 하나부터.' }, { h: '작게 시작하기', b: '작은 성공을 빠르게 만들고 확인합니다.' }, { h: '함께 가기', b: '혼자 빠르게보다 함께 오래 갑니다.' }] },
      { title: '변화의 순간', layout: 'timeline', want: ['과정', '흐름', '성장', '기록', '단계'],
        steps: [{ k: 'BEFORE', h: '불편을 느끼다', b: '반복되는 문제를 인식' }, { k: 'NOW', h: '작게 시도하다', b: '작은 자동화·습관부터' }, { k: 'NEXT', h: '성과를 확인하다', b: '짜릿한 변화를 경험' }, { k: 'BEYOND', h: '함께 확장하다', b: '주변으로 자연스럽게 확산' }] },
      { title: '우리가 할 일', layout: 'bullets', want: ['할 일', '행동', '실천', '우리', '준비', '방법'],
        points: ['지금 바로 시작할 한 가지 정하기', '매주 짧은 점검으로 꾸준히 이어 가기', '성과를 기록하고 함께 나누기'] }
    ],
    church: [
      { title: '한 해를 돌아보며', layout: 'summary', want: ['한 해', '돌아', '지나', '회고', '마무리', '함께 성장'],
        points: ['‘{core}’의 한 해, 은혜 가운데 지나왔습니다', '크고 작은 사역을 함께 세워 주셨습니다', '남은 날도 감사로 채워 갑니다'] },
      { title: '감사 나눔', layout: 'cards', want: ['감사', '나눔', '봉사', '헌신', '사랑', '섬김', '예배', '말씀'],
        cards: [{ h: '예배와 말씀', b: '함께 모여 예배하며 말씀 안에 뿌리내렸습니다.' }, { h: '다음 세대', b: '유치부·교육부서 아이들이 자라났습니다.' }, { h: '섬김과 나눔', b: '보이지 않는 곳에서 수고해 주셨습니다.' }] },
      { title: '사역 발자취', layout: 'timeline', want: ['행사', '축제', '성탄', '수련회', '부서', '계획'],
        steps: [{ k: '봄', h: '새 출발', b: '부서 조직과 계획 수립' }, { k: '여름', h: '함께 성장', b: '여름 사역·수련회' }, { k: '가을', h: '열매', b: '감사 축제와 나눔' }, { k: '겨울', h: '성탄', b: '성탄 축하와 감사' }] },
      { title: '내년을 위한 기도제목', layout: 'bullets', want: ['기도', '제목', '내년', '소원', '비전', '목표', '가정'],
        points: ['다음 세대가 말씀 안에서 자라도록', '우리 가정과 공동체에 평안이 가득하도록', '섬기는 손길을 더해 주시도록'] }
    ],
    sns: [
      { title: '한눈에 보기', layout: 'summary', want: ['요약', '핵심', '정리', '한눈', '소개'],
        points: ['‘{core}’ 한눈에 정리했습니다', '놓치면 아쉬운 포인트만 골랐어요', '끝까지 보고 저장해 두세요'] },
      { title: '포인트 3', layout: 'cards', want: ['포인트', '팁', '방법', '장점', '이유', '중요'],
        cards: [{ h: '첫 번째 포인트', b: '가장 중요한 한 가지를 짚어 드려요.' }, { h: '두 번째 포인트', b: '바로 써먹을 수 있는 방법입니다.' }, { h: '세 번째 포인트', b: '오래 기억에 남는 핵심 정리!' }] },
      { title: '이렇게 해 보세요', layout: 'timeline', want: ['방법', '순서', '단계', '해보', '실천', '시작'],
        steps: [{ k: 'STEP 1', h: '알아보기', b: '내 상황에 맞는지 확인' }, { k: 'STEP 2', h: '작게 시작', b: '한 가지부터 바로 해보기' }, { k: 'STEP 3', h: '기록하기', b: '결과를 남겨 변화 확인' }, { k: 'STEP 4', h: '공유하기', b: '주변과 함께 나누기' }] },
      { title: '저장해 두세요', layout: 'bullets', want: ['저장', '공유', '정리', '활용'],
        points: ['마음에 남는 한 가지를 기억해 주세요', '저장해 두고 필요할 때 다시 보세요', '주변에 공유해 함께 누려요'] }
    ]
  };

  var EXTRAS = {
    proposal: [
      { title: '도입 체크리스트', layout: 'bullets', points: ['납품 품목과 규격을 먼저 확정합니다', '희망 납품 요일·시간을 정합니다', '정산 주기와 담당자를 맞춥니다', '첫 한 달은 소량으로 함께 점검합니다'] },
      { title: '예상 조건', layout: 'table', table: { head: ['항목', '내용', '비고'], rows: [['샘플 납품', '소량 테스트', '협의'], ['정기 납품', '발주 일정에 맞춘 배송', '물량별 협의'], ['정산', '월 단위 정산', '내역 투명 공유']] } },
      { title: '자주 묻는 질문', layout: 'summary', points: ['최소 주문량: 샘플부터 시작 가능', '납품 시간: 오전 배송 기준 협의', '품질 문제: 당일 교환·보완'] }
    ],
    report: [
      { title: '세부 일정', layout: 'timeline', steps: [{ k: '1단계', h: '준비', b: '자료 정리와 기준 확정' }, { k: '2단계', h: '실행', b: '담당별 과제 추진' }, { k: '3단계', h: '점검', b: '중간 점검과 보완' }, { k: '4단계', h: '마무리', b: '결과 보고와 공유' }] },
      { title: '예산·자원', layout: 'table', table: { head: ['항목', '내용', '비고'], rows: [['인력', '담당별 역할 분담', '내부 인력'], ['예산', '필요 예산과 집행 계획', '협의'], ['일정', '분기별 마일스톤', '점검']] } },
      { title: '함께 나눌 점', layout: 'bullets', points: ['잘된 점과 아쉬운 점을 솔직하게 공유합니다', '다음에는 더 나은 방법을 함께 찾습니다', '협조해 주신 모든 분께 감사드립니다'] }
    ],
    keynote: [
      { title: '한 줄 요약', layout: 'summary', points: ['크게 바꾸지 않아도 괜찮습니다', '오늘 한 가지를 정해 바로 시작해 봅니다', '작은 변화가 오래 남습니다'] },
      { title: '자주 묻는 질문', layout: 'table', table: { head: ['질문', '답변'], rows: [['시간이 얼마나 걸리나요?', '작게 시작하면 1주면 충분합니다'], ['무엇부터 하나요?', '가장 반복되는 일 하나부터'], ['혼자 해도 되나요?', '작은 기록과 공유로 충분합니다']] } }
    ],
    church: [
      { title: '함께 나눌 이야기', layout: 'summary', points: ['가장 감사했던 순간을 한 가지씩 나눠 봅니다', '아이들의 성장 중 기억에 남는 일을 나눕니다', '내년에 함께 기도할 제목을 적어 봅니다'] },
      { title: '사역 돌아보기', layout: 'table', table: { head: ['부서·사역', '나눔', '감사'], rows: [['예배·찬양', '함께 예배하며 말씀 안에서', '감사'], ['유치부·교육부서', '아이들의 신앙 성장', '감사'], ['섬김·봉사', '보이지 않는 수고', '감사']] } }
    ],
    sns: [
      { title: '자주 묻는 질문', layout: 'table', table: { head: ['질문', '답변'], rows: [['누구에게 좋나요?', '처음 시작하는 분에게 좋아요'], ['어떻게 시작하나요?', '오늘 한 가지부터'], ['더 알고 싶다면?', '저장 후 이웃에게 공유']] } },
      { title: '한 줄 정리', layout: 'summary', points: ['핵심은 한 가지에 집중하는 것', '작게 시작해서 꾸준히 이어 가기', '기록하고 나누면 오래 남습니다'] }
    ]
  };

  var ROT = {
    summary: ['cards', 'bullets', 'compare'], bullets: ['summary', 'cards', 'compare'], compare: ['cards', 'summary', 'bullets'],
    cards: ['timeline', 'summary', 'bullets'], table: ['cards', 'summary', 'bullets'], timeline: ['compare', 'cards', 'summary'],
    toc: ['bullets'], cover: ['cover'], closing: ['closing']
  };

  function fillVars(s, ctx) {
    if (typeof s !== 'string') return s;
    return s.replace(/\{topic\}/g, ctx.topic || '').replace(/\{core\}/g, ctx.core || ctx.topic || '').replace(/\{aud\}/g, ctx.aud || '')
      .replace(/\{kw(\d)\}/g, function (m, n) { return (ctx.kws && ctx.kws[Number(n) - 1]) || (ctx.core || ctx.topic || ''); });
  }
  function fillObj(o, ctx) {
    if (typeof o === 'string') return fillVars(o, ctx);
    if (Array.isArray(o)) return o.map(function (x) { return fillObj(x, ctx); });
    if (o && typeof o === 'object') { var r = {}; Object.keys(o).forEach(function (k) { r[k] = fillObj(o[k], ctx); }); return r; }
    return o;
  }

  function eyebrowFor(ctx) { return (STYLES[ctx.style] ? STYLES[ctx.style].name : '발표') + ' · ' + AP.todayLabel(); }
  function closingTitle(style) {
    return ({ proposal: '함께 시작해 보시겠어요?', report: '이상으로 보고를 마칩니다', keynote: '감사합니다', church: '함께 기도하며 마칩니다', sns: '저장하고 공유해 주세요' })[style] || '감사합니다';
  }
  function closingSub(style) {
    return ({ proposal: '샘플 납품부터 부담 없이 시작할 수 있습니다', report: '질문과 논의를 환영합니다', keynote: '오늘의 한 가지를 기억해 주세요', church: '우리 모두에게 평안이 함께하시길 바랍니다', sns: '도움이 되었다면 저장·공유해 주세요' })[style] || '';
  }
  function closingPoints(style) {
    return ({
      proposal: ['샘플 납품부터 부담 없이', '담당자와 편하게 상담해 주세요'],
      report: ['질문과 논의를 환영합니다', '세부 자료는 따로 공유드립니다'],
      keynote: ['오늘의 한 가지를 기억해 주세요'],
      church: ['함께 기도하며 나아갑니다', '평안이 함께하시길'],
      sns: ['저장 · 공유 환영', '댓글로 의견을 남겨 주세요']
    })[style] || ['감사합니다'];
  }

  function hasCompare(s) { return !!(s.compare && (s.compare.li.length || s.compare.ri.length || s.compare.lt || s.compare.rt)); }
  function hasTable(s) { return !!(s.table && (s.table.head.length || s.table.rows.length)); }

  /* 포인트에서 레이아웃별 칸을 채운다 */
  function adaptLayout(slide, layout, ctx, opts) {
    ctx = ctx || {}; opts = opts || {};
    if (AP.LAYOUT_IDS.indexOf(layout) < 0) layout = 'bullets';
    slide.layout = layout;
    var pts = (slide.points || []).map(function (x) { return String(x == null ? '' : x).trim(); }).filter(Boolean);

    if (layout === 'cover') {
      if (!slide.title) slide.title = ctx.topic || '발표 주제를 적어 주세요';
      if (!slide.subtitle) slide.subtitle = ctx.aud || (STYLES[ctx.style] ? STYLES[ctx.style].tagline : '');
      if (!slide.eyebrow) slide.eyebrow = eyebrowFor(ctx);
      return slide;
    }
    if (layout === 'closing') {
      if (!slide.title) slide.title = closingTitle(ctx.style);
      if (!slide.subtitle) slide.subtitle = closingSub(ctx.style);
      if (!slide.eyebrow) slide.eyebrow = 'THANK YOU';
      if (!pts.length) pts = closingPoints(ctx.style);
      slide.points = pts;
      return slide;
    }
    if (layout === 'toc') {
      if (!slide.title) slide.title = '목차';
      if (!pts.length && ctx.titles) pts = ctx.titles.slice();
      slide.points = pts.length ? pts : ['발표 내용 1', '발표 내용 2', '발표 내용 3'];
      return slide;
    }
    if (layout === 'summary' || layout === 'bullets') {
      slide.points = pts.length ? pts : ['핵심 내용을 여기에 적어 주세요'];
      return slide;
    }
    if (layout === 'compare') {
      if (!hasCompare(slide)) {
        var li = [], ri = [];
        if (pts.length >= 2) {
          var half = Math.ceil(pts.length / 2);
          li = pts.slice(0, half); ri = pts.slice(half);
        } else if (pts.length === 1) { li = pts.slice(); ri = []; }
        slide.compare = { lt: slide.compare.lt || '현재 · 아쉬운 점', li: li, rt: slide.compare.rt || '개선 · 제안', ri: ri.length ? ri : ['여기에 개선 방향을 적어 주세요'] };
      }
      return slide;
    }
    if (layout === 'cards') {
      if (!slide.cards || !slide.cards.length) {
        slide.cards = pts.slice(0, 4).map(function (p) {
          var sh = shortHead(p);
          return { h: sh.h, b: sh.b || '' };
        }).filter(function (c) { return c.h; });
        if (!slide.cards.length) slide.cards = [{ h: '핵심 포인트', b: '내용을 입력해 주세요' }];
      }
      return slide;
    }
    if (layout === 'table') {
      if (!hasTable(slide)) {
        var rows = pts.slice(0, 6).map(function (p) {
          var pipe = p.split(/\s*[|｜\t]\s*/);
          if (pipe.length > 1) return pipe;
          var pp = pointParts(p);
          if (pp.b) return [pp.h, pp.b];
          var sh = shortHead(p);
          return [sh.h, sh.b || p];
        });
        if (!rows.length) rows = [['항목 1', '내용을 입력해 주세요']];
        var cols = 2;
        rows.forEach(function (r) { cols = Math.max(cols, Math.min(3, r.length)); });
        var head = cols >= 3 ? ['구분', '내용', '비고'] : ['구분', '내용'];
        rows = rows.map(function (r) { var c = r.slice(0, cols); while (c.length < cols) c.push(''); return c; });
        slide.table = { head: head, rows: rows };
      }
      return slide;
    }
    if (layout === 'timeline') {
      if (!slide.steps || !slide.steps.length) {
        slide.steps = pts.slice(0, 5).map(function (p, i) {
          var k = '', rest = p;
          var m = /^((?:STEP\s*\d+)|(?:\d+\s*(?:단계|분기|월|주차|차시))|(?:[1-4]\s*분기)|(?:BEFORE|NOW|NEXT|BEYOND))\s*[.:：\-]?\s*(.+)$/i.exec(p);
          if (m) { k = m[1]; rest = m[2]; }
          var pp = pointParts(rest);
          if (!pp.b) { var sh = shortHead(rest); pp = { h: sh.h, b: sh.b || '' }; }
          return { k: k || AP.pad(i + 1), h: pp.h, b: pp.b || '' };
        }).filter(function (s) { return s.h; });
        if (!slide.steps.length) slide.steps = [{ k: '01', h: '첫 단계', b: '내용을 입력해 주세요' }];
      }
      return slide;
    }
    return slide;
  }

  /* 레이아웃 칸 → 개요의 핵심 포인트(텍스트 줄) */
  function pointsFromLayout(slide) {
    if (!slide) return [];
    var l = slide.layout;
    if (l === 'compare') return (slide.compare.li || []).concat(slide.compare.ri || []).filter(Boolean);
    if (l === 'cards') return (slide.cards || []).map(function (c) { return joinPoint(c.h, c.b); }).filter(Boolean);
    if (l === 'table') return (slide.table.rows || []).map(function (r) { return r.join(' | '); }).filter(function (s) { return s.replace(/\s|\|/g, ''); });
    if (l === 'timeline') return (slide.steps || []).map(function (s) { return ((s.k ? s.k + ' ' : '') + s.h + (s.b ? ': ' + s.b : '')).trim(); }).filter(Boolean);
    return slide.points || [];
  }

  function clearLayoutFields(slide, layout) {
    if (layout === 'compare') slide.compare = { lt: '', li: [], rt: '', ri: [] };
    else if (layout === 'cards') slide.cards = [];
    else if (layout === 'table') slide.table = { head: [], rows: [] };
    else if (layout === 'timeline') slide.steps = [];
  }

  /* 기본 틀 한 칸을 변수·구조까지 갖춘 슬라이드로 만든다 */
  function fillTemplateSection(sec, ctx) {
    var s = AP.normalizeSlide(fillObj(JSON.parse(JSON.stringify(sec)), ctx));
    s.id = AP.uid('sl');
    if (!s.points || !s.points.length) s.points = pointsFromLayout(s);
    if (!s.points.length) s.points = [s.title];
    return s;
  }

  /* 메모 문장을 이 틀에 붙일지 판단해서 붙인다. 붙인 문장 배열을 돌려준다. */
  function applyMatches(s, ms) {
    if (!ms || !ms.length) return [];
    var mp = ms.map(function (x) { return clip(x, 78); }).slice(0, 5);
    var l = s.layout, i;
    if (l === 'summary' || l === 'bullets' || l === 'toc' || l === 'closing') {
      var out = mp.slice(0, 4);
      if (out.length < 2) s.points.forEach(function (b) { if (out.length < 3) out.push(b); });
      s.points = out; return ms;
    }
    if (l === 'cards') {
      var structured = mp.filter(function (p) { return !!pointParts(p).b; });
      if (structured.length >= 2) {
        var cards = structured.slice(0, 4).map(function (p) { var x = pointParts(p); return { h: x.h, b: x.b }; });
        while (cards.length < 3 && s.cards.length > cards.length) cards.push(s.cards[cards.length]);
        s.cards = cards; return ms;
      }
      return [];
    }
    if (l === 'compare') {
      if (ms.length >= 4) {
        var half = Math.ceil(mp.length / 2);
        s.compare.li = mp.slice(0, half); s.compare.ri = mp.slice(half);
        return ms;
      }
      return [];
    }
    if (l === 'table') {
      var struct = ms.filter(function (p) { return p.indexOf('|') >= 0 || p.indexOf('｜') >= 0 || !!pointParts(p).b; });
      if (struct.length) {
        var smp = struct.map(function (x) { return clip(x, 78); }).slice(0, 5);
        var rows = smp.map(function (p) {
          var pipe = p.split(/\s*[|｜\t]\s*/);
          if (pipe.length > 1) return pipe;
          var pp = pointParts(p); return [pp.h, pp.b];
        });
        var cols = 2; rows.forEach(function (r) { cols = Math.max(cols, Math.min(3, r.length)); });
        rows = rows.map(function (r) { r = r.slice(0, cols); while (r.length < cols) r.push(''); return r; });
        s.table = { head: cols >= 3 ? ['구분', '내용', '비고'] : ['구분', '내용'], rows: rows };
        return struct;
      }
      return [];
    }
    if (l === 'timeline') {
      var stepRe = /^((?:STEP\s*\d+)|(?:\d+\s*(?:단계|분기|월|주차))|(?:[1-4]\s*분기)|(?:BEFORE|NOW|NEXT|BEYOND))\s*[.:：\-]?\s*(.+)$/i;
      var hasStep = mp.some(function (p) { return stepRe.test(p); });
      if (ms.length >= 2 && hasStep) {
        s.steps = mp.slice(0, 5).map(function (p, k) {
          var key = '', rest = p, m = stepRe.exec(p);
          if (m) { key = m[1]; rest = m[2]; }
          var x = pointParts(rest);
          if (!x.b) { var sh = shortHead(rest); x = { h: sh.h, b: sh.b || '' }; }
          return { k: key || AP.pad(k + 1), h: x.h, b: x.b || '' };
        });
        return ms;
      }
      return [];
    }
    return [];
  }

  function matchedIdxs(sentences, want, used) {
    var kw = (want || []).map(function (w) { return String(w).toLowerCase(); });
    var out = [];
    for (var i = 0; i < sentences.length; i++) {
      if (used[i]) continue;
      var t = sentences[i].toLowerCase();
      for (var j = 0; j < kw.length; j++) {
        if (kw[j] && t.indexOf(kw[j]) >= 0) { out.push(i); break; }
      }
    }
    return out;
  }

  function layoutForTitle(title, points) {
    title = String(title || '');
    if (/비교|차이|vs|VS|전\s*후|장단점|대안/.test(title)) return 'compare';
    if (/일정|단계|과정|로드맵|순서|타임라인|추진|계획/.test(title)) return 'timeline';
    if (/표|품목|단가|현황|데이터|통계|예산|내역|비용|명세|지표|항목/.test(title)) return 'table';
    if (/제안|핵심|전략|특징|장점|효과|포인트|성과|3가지|세 가지|주요/.test(title)) return 'cards';
    if (points && points.length >= 4) return 'summary';
    return 'bullets';
  }

  function noteSlideFromSection(sec, ctx) {
    var title = clip(sec.h || shortHead(sec.lines[0] || '').h || '핵심 내용', 30);
    var pts = sec.lines.slice(0, 5).map(function (x) { return clip(x, 78); });
    var layout = layoutForTitle(title, pts);
    var sl = AP.normalizeSlide({ id: AP.uid('sl'), layout: layout, title: title, points: pts, _painted: false });
    if (layout !== 'summary' && layout !== 'bullets') adaptLayout(sl, layout, ctx);
    else sl.points = pts.length ? pts : [title];
    return sl;
  }

  function buildExtras(style, ctx) {
    return (EXTRAS[style] || []).map(function (sec) { return fillTemplateSection(sec, ctx); });
  }

  /* ---------- 무료 스마트 개요 ---------- */
  function smartOutline(meta) {
    meta = Object.assign(AP.emptyDeckMeta(), meta || {});
    var N = AP.clamp(meta.count, 5, 15);
    var style = STYLES[meta.style] ? meta.style : 'proposal';
    var topic = cleanTopic(meta.topic) || '발표 주제';
    var ctx = { topic: topic, core: topicCore(topic), aud: String(meta.audience || '').trim(), kws: keywords((meta.notes || '') + ' ' + topic, 6), style: style };
    var parsed = parseNotes(meta.notes);
    var sentences = parsed.sentences;
    var used = sentences.map(function () { return false; });
    var tpl = TEMPLATES[style];

    var hasToc = N >= 7;
    var slots = N - 2 - (hasToc ? 1 : 0);

    /* 1) 템플릿 칸마다 메모 문장을 키워드로 붙여 본다 (붙일 만한 것만 소비) */
    var tplSlides = tpl.map(function (sec) {
      var idxs = matchedIdxs(sentences, sec.want || [], used);
      var s = fillTemplateSection(sec, ctx);
      var consumed = applyMatches(s, idxs.map(function (i) { return sentences[i]; }));
      if (consumed && consumed.length) {
        var cset = {}; consumed.forEach(function (x) { cset[x] = 1; });
        idxs.forEach(function (i) { if (cset[sentences[i]]) used[i] = true; });
      }
      s._tpl = true;
      return s;
    });

    var headed = parsed.sections.some(function (s) { return !!s.h; });
    var contents = [];

    if (headed) {
      /* 사용자가 머리말로 나눈 메모 → 그 구조를 우선 존중 */
      parsed.sections.forEach(function (sec) {
        if (!sec.lines.length) return;
        contents.push(noteSlideFromSection(sec, ctx));
      });
      /* 슬롯이 남으면 템플릿에서 (겹치지 않는 것) 채운다 */
      var usedTitles = contents.map(function (s) { return s.title; });
      for (var i = 0; i < tplSlides.length && contents.length < slots; i++) {
        var ts = tplSlides[i];
        var dup = usedTitles.some(function (t) { return t === ts.title; });
        if (!dup) { contents.push(ts); usedTitles.push(ts.title); }
      }
    } else {
      tplSlides.forEach(function (s) { contents.push(s); });
      /* 템플릿에 붙지 않은 메모 문장 → 자리가 있으면 장을 만들고, 없으면 요약·포인트 장에 덧붙인다 */
      var left = [];
      sentences.forEach(function (s, i) { if (!used[i]) left.push(s); });
      while (left.length && contents.length < slots) {
        var group = left.splice(0, 3);
        contents.push(noteSlideFromSection({ h: shortHead(group[0]).h, lines: group }, ctx));
      }
      if (left.length) {
        var target = contents.filter(function (s) { return s.layout === 'summary' || s.layout === 'bullets'; }).pop();
        if (target) {
          left.forEach(function (l) {
            if (target.points.length >= 5) return;
            var c = clip(l, 78);
            if (target.points.indexOf(c) < 0) target.points.push(c);
          });
        }
      }
    }

    /* 슬롯 수에 맞춘다 */
    contents = contents.slice(0, slots);
    if (contents.length < slots) {
      var extras = buildExtras(style, ctx);
      var ei = 0;
      while (contents.length < slots) {
        var ex = extras[ei % extras.length];
        var copy = AP.normalizeSlide(JSON.parse(JSON.stringify(ex)));
        copy.id = AP.uid('sl');
        if (ei >= extras.length) copy.title = copy.title + ' ' + (Math.floor(ei / extras.length) + 1);
        contents.push(copy);
        ei++;
      }
    }

    /* 표지·목차·마무리 */
    var slides = [];
    var cover = AP.normalizeSlide({
      id: AP.uid('sl'), layout: 'cover', eyebrow: eyebrowFor(ctx), title: topic,
      subtitle: ctx.aud || (STYLES[style] ? STYLES[style].tagline : ''), footer: meta.brandName || '',
      points: []
    });
    slides.push(cover);
    if (hasToc) {
      slides.push(AP.normalizeSlide({ id: AP.uid('sl'), layout: 'toc', title: '목차', points: contents.map(function (s) { return s.title; }) }));
      slides[slides.length - 1]._tocAuto = true;
    }
    contents.forEach(function (s) { slides.push(s); });
    var closing = AP.normalizeSlide({
      id: AP.uid('sl'), layout: 'closing', eyebrow: 'THANK YOU', title: closingTitle(style),
      subtitle: closingSub(style), points: closingPoints(style)
    });
    slides.push(closing);

    slides.forEach(function (s, i) { s._painted = true; if (i === 0) s.layout = 'cover'; if (i === slides.length - 1) s.layout = 'closing'; });
    return slides.slice(0, N);
  }

  function buildDeck(meta) {
    meta = Object.assign(AP.emptyDeckMeta(), meta || {});
    meta.topic = cleanTopic(meta.topic) || '발표 주제';
    meta.count = AP.clamp(meta.count, 5, 15);
    var style = STYLES[meta.style] ? meta.style : 'proposal';
    var slides = smartOutline(meta);
    var now = Date.now();
    var deck = AP.normalizeDeck({
      id: AP.uid('dk'), title: meta.topic, createdAt: now, updatedAt: now, meta: meta, theme: STYLES[style].theme,
      custom: { brand: '', bg: '', font: '' }, slides: slides, step: 2
    });
    return deck;
  }

  /* 개요 → 디자인(칸 채우기) */
  function composeDeck(deck) {
    if (!deck) return;
    var ctx = {
      topic: deck.meta.topic, core: topicCore(deck.meta.topic), aud: deck.meta.audience, style: deck.meta.style,
      kws: keywords((deck.meta.notes || '') + ' ' + deck.meta.topic, 6)
    };
    var titles = deck.slides.filter(function (s) { return ['cover', 'toc', 'closing'].indexOf(s.layout) < 0; }).map(function (s) { return s.title; });
    ctx.titles = titles;
    deck.slides.forEach(function (s, i) {
      if (s.layout === 'toc' && s._tocAuto) {
        s.points = titles.slice();
      }
      if (!s._painted || s._pointsDirty) {
        if (s._pointsDirty) clearLayoutFields(s, s.layout);
        var c2 = Object.assign({}, ctx, { index: i, topic: deck.meta.topic });
        adaptLayout(s, s.layout, c2);
        s._painted = true; delete s._pointsDirty;
      }
    });
    if (!deck.theme) deck.theme = (STYLES[deck.meta.style] || STYLES.proposal).theme;
    deck.step = 3;
    deck.updatedAt = Date.now();
  }

  /* ---------- 한 장 다시 만들기 ---------- */
  function variantPool(style, layout, ctx) {
    var all = (TEMPLATES[style] || []).concat(EXTRAS[style] || []);
    return all.filter(function (s) { return s.layout === layout; });
  }
  function rewriteSlide(deck, slide, opts) {
    opts = opts || {};
    var style = STYLES[deck.meta.style] ? deck.meta.style : 'proposal';
    var ctx = { topic: deck.meta.topic, core: topicCore(deck.meta.topic), aud: deck.meta.audience, style: style, kws: keywords((deck.meta.notes || '') + ' ' + deck.meta.topic, 6) };
    var seed = (Number(slide._seed) || 0) + 1;
    slide._seed = seed;
    var fromLayout = slide.layout;
    var toLayout = opts.layout || fromLayout;

    if (opts.rewrite) {
      /* 내용 새로 쓰기: 메모에서 이 장 제목과 맞는 문장을 다시 골라 온다 */
      var kws = keywords(slide.title, 4).concat(keywords(deck.meta.notes, 8)).filter(Boolean);
      var parsed = parseNotes(deck.meta.notes);
      var cand = parsed.sentences.filter(function (s) { return keywords(slide.title, 6).some(function (k) { return s.indexOf(k) >= 0; }); });
      if (slide.title) cand = cand.filter(function (s) { return s.indexOf(slide.title) < 0; });
      var pool = variantPool(style, toLayout === 'cover' || toLayout === 'closing' ? toLayout : toLayout, ctx);
      if (!pool.length) {
        var allPool = (TEMPLATES[style] || []).concat(EXTRAS[style] || []);
        pool = allPool.filter(function (s) { return toLayout === 'summary' || toLayout === 'bullets' ? (s.layout === 'summary' || s.layout === 'bullets') : s.layout === toLayout; });
      }
      var picked = pool.length ? pool[(seed - 1) % pool.length] : null;
      var title = slide.title, subtitle = slide.subtitle, eyebrow = slide.eyebrow;

      if (slide.layout === 'cover') {
        var subs = [ctx.aud, STYLES[style].tagline, '주제에 집중한 짧고 선명한 발표'].filter(Boolean);
        slide.subtitle = subs[seed % subs.length];
        slide.title = title || ctx.topic;
        slide._painted = true;
        return slide;
      }
      if (slide.layout === 'closing') {
        var tits = [closingTitle(style), '감사합니다', '함께해 주셔서 감사합니다'];
        var subs2 = [closingSub(style), '질문과 의견을 편하게 나눠 주세요', '오늘의 이야기가 도움이 되었길 바랍니다'];
        slide.title = tits[seed % tits.length];
        slide.subtitle = subs2[seed % subs2.length];
        slide.eyebrow = seed % 2 ? 'THANK YOU' : 'CLOSING';
        slide.points = closingPoints(style);
        slide._painted = true;
        return slide;
      }
      /* 메모에서 고른 문장이 2개 이상이고 요약/포인트형이면 그 문장으로 교체 */
      if (cand.length >= 2 && (toLayout === 'summary' || toLayout === 'bullets') && seed % 2 === 1) {
        var rotated = cand.slice(seed % cand.length).concat(cand.slice(0, seed % cand.length)).slice(0, 4).map(function (x) { return clip(x, 78); });
        slide.layout = toLayout; slide.title = title; slide.points = rotated; slide._painted = true; delete slide._pointsDirty;
        return slide;
      }
      if (picked) {
        var fresh = fillTemplateSection(picked, ctx);
        slide.layout = toLayout;
        slide.title = title || fresh.title;
        if (toLayout === 'toc') { slide.points = fresh.points; return slide; }
        slide.points = fresh.points; slide.cards = fresh.cards; slide.compare = fresh.compare; slide.table = fresh.table; slide.steps = fresh.steps;
        if (opts.rewriteTitle && fresh.title) slide.title = fresh.title;
        adaptLayout(slide, toLayout, ctx);
        slide._painted = true; delete slide._pointsDirty;
        return slide;
      }
    }

    /* 레이아웃 전환 */
    if (toLayout !== fromLayout) {
      var keepPts = pointsFromLayout(slide);
      if (keepPts && keepPts.length) slide.points = keepPts;
      clearLayoutFields(slide, toLayout);
      adaptLayout(slide, toLayout, ctx);
    }
    slide._painted = true; delete slide._pointsDirty;
    return slide;
  }

  /* ---------- 선택형 AI ---------- */
  function getSettings() {
    var s = AP.readJSON(AP.LS.settings, null) || {};
    s.ai = Object.assign({ provider: 'gemini', key: '', model: '', enabled: false }, s.ai || {});
    return s;
  }
  function saveSettings(s) { AP.writeJSON(AP.LS.settings, s); }
  function aiReady() { var a = getSettings().ai; return !!(a.enabled && String(a.key || '').trim()); }

  function parseJsonLoose(t) {
    if (!t) throw new Error('빈 응답');
    if (typeof t === 'object') return t;
    var s = String(t).trim();
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try { return JSON.parse(s); } catch (e) {
      var a = s.indexOf('{'), b = s.lastIndexOf('}');
      if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
      throw new Error('AI 응답을 JSON으로 읽지 못했습니다');
    }
  }

  async function aiCall(prompt) {
    var ai = getSettings().ai;
    var key = String(ai.key || '').trim();
    if (!key) throw new Error('AI 키가 없습니다');
    if (ai.provider === 'openai') {
      var r = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
        body: JSON.stringify({
          model: String(ai.model || '').trim() || 'gpt-4o-mini',
          temperature: 0.7,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: '당신은 한국어 발표자료 전문가입니다. 반드시 요청한 JSON 객체 하나만 출력합니다.' },
            { role: 'user', content: prompt }
          ]
        })
      });
      if (!r.ok) throw new Error('OpenAI 오류 ' + r.status + (r.status === 401 ? ' (키를 확인해 주세요)' : ''));
      var j = await r.json();
      var t = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      return parseJsonLoose(t);
    }
    var model = String(ai.model || '').trim() || 'gemini-2.5-flash';
    var url = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);
    var r2 = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.7, responseMimeType: 'application/json' }
      })
    });
    if (!r2.ok) throw new Error('Gemini 오류 ' + r2.status + (r2.status === 400 || r2.status === 403 ? ' (키·모델을 확인해 주세요)' : ''));
    var j2 = await r2.json();
    var parts = (j2.candidates && j2.candidates[0] && j2.candidates[0].content && j2.candidates[0].content.parts) || [];
    var t2 = parts.map(function (p) { return p.text || ''; }).join('');
    return parseJsonLoose(t2);
  }

  var AI_SCHEMA_NOTE =
    '출력 형식(JSON 객체 하나): {"slides":[{"layout":"cover|toc|summary|compare|cards|table|timeline|bullets|closing","title":"","subtitle":"","eyebrow":"","points":[""],"compare":{"lt":"","li":[""],"rt":"","ri":[""]},"cards":[{"h":"","b":""}],"table":{"head":[""],"rows":[[""]]},"steps":[{"k":"","h":"","b":""}]}]}\n' +
    '규칙: 슬라이드 수를 정확히 지킨다. 첫 장은 cover, 마지막 장은 closing, 7장 이상이면 두 번째는 toc(목차, points 에 각 장 제목). ' +
    'content 장의 layout 은 summary(핵심요약 3~4개), compare(2단 비교), cards(3열 카드 3개), table(표 2~3열 3~5행), timeline(타임라인 3~4단계), bullets(핵심 포인트 3~4개) 중에서 내용에 맞게 고른다. ' +
    'points 는 2~4개, 각 문장은 40자 안팎의 짧은 한국어. 표·카드·타임라인·비교 장은 해당 칸(compare/cards/table/steps)을 채운다. JSON 외의 말은 쓰지 않는다.';

  async function aiOutline(meta) {
    meta = Object.assign(AP.emptyDeckMeta(), meta || {});
    var N = AP.clamp(meta.count, 5, 15);
    var styleName = (STYLES[meta.style] || STYLES.proposal).name;
    var prompt = '한국어 발표 슬라이드 개요를 만들어 주세요.\n' +
      '발표 주제: ' + cleanTopic(meta.topic) + '\n' +
      '대상/목적: ' + (meta.audience || '일반 청중') + '\n' +
      '용도 스타일: ' + styleName + '\n' +
      '슬라이드 수: 정확히 ' + N + '장\n' +
      '원문 메모/자료:\n' + (meta.notes || '(없음 — 주제에 맞게 알맞은 내용으로 구성)') + '\n\n' + AI_SCHEMA_NOTE;
    var j = await aiCall(prompt);
    var arr = (j && (j.slides || j.slide)) || null;
    if (!Array.isArray(arr) || !arr.length) throw new Error('AI 응답에 slides 가 없습니다');
    var ctx = { topic: cleanTopic(meta.topic), core: topicCore(meta.topic), aud: meta.audience, style: meta.style, kws: keywords((meta.notes || '') + ' ' + meta.topic, 6) };
    var slides = arr.slice(0, N).map(function (raw, i) {
      var s = AP.normalizeSlide(Object.assign({ id: AP.uid('sl') }, raw || {}));
      if (i === 0) s.layout = 'cover';
      if (i === arr.length - 1 && arr.length > 1) s.layout = 'closing';
      if (!s.points.length) s.points = pointsFromLayout(s);
      adaptLayout(s, s.layout, ctx);
      s._painted = true;
      return s;
    });
    /* 자리 채우기 */
    while (slides.length < N) {
      slides.splice(slides.length - 1, 0, AP.normalizeSlide({ id: AP.uid('sl'), layout: 'bullets', title: '추가 내용', points: ['내용을 입력해 주세요'] }));
    }
    return slides;
  }

  async function aiRewriteSlide(deck, slide, layout) {
    var prompt = '아래 발표의 한 장만 다시 써 주세요.\n발표 주제: ' + deck.meta.topic + '\n대상/목적: ' + (deck.meta.audience || '') + '\n용도 스타일: ' + (STYLES[deck.meta.style] || STYLES.proposal).name + '\n' +
      '지금 장: 제목="' + slide.title + '", 레이아웃="' + (layout || slide.layout) + '"\n원문 메모:\n' + (deck.meta.notes || '(없음)') + '\n\n' +
      '같은 주제·제목에 어울리게, 다른 표현과 관점으로 한 장을 새로 구성해 주세요. 레이아웃은 "' + (layout || slide.layout) + '" 로.' +
      '{"slides":[ ...한 장... ]} 형식의 JSON 하나만 출력하세요.\n' + AI_SCHEMA_NOTE;
    var j = await aiCall(prompt);
    var arr = (j && (j.slides || j.slide)) || (Array.isArray(j) ? j : null);
    if (!arr || !arr.length) throw new Error('AI 응답에 장이 없습니다');
    if (!Array.isArray(arr)) arr = [arr];
    var ctx = { topic: deck.meta.topic, core: topicCore(deck.meta.topic), aud: deck.meta.audience, style: deck.meta.style, kws: keywords((deck.meta.notes || '') + ' ' + deck.meta.topic, 6) };
    var want = layout || slide.layout;
    var same = arr.filter(function (x) { return x && x.layout === want; });
    var chosen = same[0] || arr[0];
    var fresh = AP.normalizeSlide(Object.assign({ id: slide.id }, chosen));
    if (layout) fresh.layout = layout;
    if (!fresh.title) fresh.title = slide.title;
    if (!fresh.points.length) fresh.points = pointsFromLayout(fresh);
    if (!fresh.points.length || !fresh.points.some(function (p) { return String(p || '').trim(); })) throw new Error('AI가 빈 장을 보냈습니다');
    adaptLayout(fresh, fresh.layout, ctx);
    fresh._painted = true;
    return fresh;
  }

  global.AP.Engine = {
    STYLES: STYLES, LAYOUTS: LAYOUTS, LAYOUT_NAME: LAYOUT_NAME, EXAMPLES: EXAMPLES, TEMPLATES: TEMPLATES,
    keywords: keywords, clip: clip, parseNotes: parseNotes, pointParts: pointParts, joinPoint: joinPoint, shortHead: shortHead,
    topicCore: topicCore, cleanTopic: cleanTopic, layoutForTitle: layoutForTitle,
    smartOutline: smartOutline, buildDeck: buildDeck, composeDeck: composeDeck, adaptLayout: adaptLayout, clearLayoutFields: clearLayoutFields,
    pointsFromLayout: pointsFromLayout, rewriteSlide: rewriteSlide, eyebrowFor: eyebrowFor,
    closingTitle: closingTitle, closingSub: closingSub, closingPoints: closingPoints,
    getSettings: getSettings, saveSettings: saveSettings, aiReady: aiReady, aiCall: aiCall, aiOutline: aiOutline, aiRewriteSlide: aiRewriteSlide
  };
})(window);
