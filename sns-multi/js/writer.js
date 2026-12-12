/* ============================================================
   SNS 원소스 멀티유즈 — 문구 생성 엔진
   서버도 API 키도 쓰지 않고, 입력한 내용을 브라우저 안에서만
   채널별 문장으로 조립합니다. (자료는 기기 밖으로 나가지 않습니다)
   ============================================================ */
(function (global) {
  'use strict';

  /* ---------- 1. 프리셋 ---------- */

  var PRESETS = {
    shop: {
      key: 'shop',
      label: '상품·매장 홍보',
      icon: '🛍️',
      tags: ['#순천', '#신선식품', '#제철음식', '#집밥', '#맛있는거', '#주문환영', '#단골', '#선물추천', '#건강한한끼', '#오늘의추천'],
      hooks: {
        friendly: [
          '이번 주 준비한 {title}, 한번 보세요 ✨',
          '{title} 들어왔어요 — 사진부터 보고 가세요 📷',
          '오늘 손님들이 제일 많이 찾은 {title}이에요'
        ],
        formal: [
          '{title}, 정성껏 준비했습니다',
          '{title} 안내드립니다',
          '이번 주 추천 상품, {title}입니다'
        ],
        short: [
          '{title}',
          '{title} · 오늘 준비 완료',
          '이번 주 {title}'
        ]
      },
      lead: {
        friendly: '사진 보시면 아시겠지만 상태 좋게 준비했어요. 필요한 만큼 편하게 주문 주세요.',
        formal: '상태를 직접 확인하고 정성껏 준비하였습니다. 필요한 수량만큼 주문해 주시기 바랍니다.',
        short: '상태 좋게 준비했습니다.'
      },
      why: {
        friendly: '매일 직접 보고 들여오는 상품이라 상태에는 자신이 있어요. 받으신 뒤 보관 방법이 궁금하면 언제든 물어보세요.',
        formal: '매일 직접 확인한 상품만 취급합니다. 수령 후 보관 방법은 아래 안내를 참고해 주시기 바랍니다.',
        short: '매일 직접 확인한 상품만 취급합니다.'
      },
      close: {
        friendly: '어떤 상품이 궁금하세요? 댓글로 남겨 주시면 바로 알려드릴게요 😊',
        formal: '문의 사항은 댓글이나 아래 연락처로 남겨 주시기 바랍니다.',
        short: '문의·주문 환영합니다.'
      },
      cta: {
        friendly: '주문은 프로필 링크나 카톡으로 주세요 🛍️',
        formal: '주문 및 문의는 아래 연락처로 부탁드립니다.',
        short: '주문·문의는 아래로'
      },
      sections: ['이 상품, 어떤 점이 좋을까요', '가격과 주문 방법', '받으신 뒤 보관·활용 팁'],
      blogIntro: {
        friendly: '{title} 소식을 전해 드립니다. 사진과 함께 자세히 정리해 두었으니 천천히 보세요.',
        formal: '{title}에 대해 안내드립니다. 아래에서 자세한 내용을 확인하실 수 있습니다.',
        short: '{title} 정리했습니다.'
      },
      blogTip: {
        friendly: '받으신 뒤에는 냉장 보관하시고, 드실 만큼만 꺼내 구워 주세요. 남은 것은 한 번에 손질해 소분 냉동하면 오래 두고 드실 수 있어요.',
        formal: '수령 후에는 냉장 보관하시고, 드실 만큼만 꺼내 조리해 주시기 바랍니다. 남은 상품은 소분하여 냉동 보관하시면 좋습니다.',
        short: '냉장 보관, 드실 만큼만 꺼내 조리하세요.'
      },
      kakaoHead: {
        friendly: '이번 주 준비했어요 ✨',
        formal: '안내드립니다',
        short: ''
      }
    },

    church: {
      key: 'church',
      label: '교회·행사 안내',
      icon: '⛪',
      tags: ['#덕신교회', '#지역교회', '#주일예배', '#말씀', '#함께기도', '#공동체', '#환영합니다', '#은혜', '#교회소식', '#함께해요'],
      hooks: {
        friendly: [
          '이번 주 {title}, 함께 하실래요? ⛪',
          '{title} 소식이에요 — 처음 오셔도 편하게 오세요 😊',
          '{title}, 미리 자리 잡아 두세요'
        ],
        formal: [
          '{title}에 초대합니다',
          '{title} 안내드립니다',
          '{title}에 함께해 주시기 바랍니다'
        ],
        short: [
          '{title}',
          '{title} · 함께해요',
          '이번 주 {title} 안내'
        ]
      },
      lead: {
        friendly: '누구나 편하게 오실 수 있는 자리예요. 처음 오시는 분은 안내를 도와드릴게요.',
        formal: '누구나 참석하실 수 있으며, 처음 오시는 분께는 안내를 도와드립니다.',
        short: '누구나 참석 가능합니다.'
      },
      why: {
        friendly: '혼자 오셔도, 가족과 함께 오셔도 괜찮아요. 궁금한 점은 언제든 연락 주세요.',
        formal: '혼자 오시든 가족과 함께 오시든 환영합니다. 궁금한 사항은 교회로 연락 주시기 바랍니다.',
        short: '혼자 오셔도 환영합니다.'
      },
      close: {
        friendly: '오실 수 있으신가요? 댓글로 알려 주시면 자리를 준비해 둘게요 🙏',
        formal: '참석 여부는 댓글이나 교회로 알려 주시면 준비에 도움이 되겠습니다.',
        short: '참석 여부 댓글 부탁드립니다.'
      },
      cta: {
        friendly: '문의는 교회 사무실이나 카톡으로 주세요 🙏',
        formal: '문의는 교회 사무실로 연락 주시기 바랍니다.',
        short: '문의는 교회로'
      },
      sections: ['어떤 자리인가요', '일시와 장소', '처음 오시는 분께'],
      blogIntro: {
        friendly: '{title} 안내를 전해 드립니다. 처음 오시는 분도 부담 없이 오실 수 있도록 자세히 적어 두었어요.',
        formal: '{title}에 대해 안내드립니다. 아래 내용을 확인해 주시기 바랍니다.',
        short: '{title} 안내입니다.'
      },
      blogTip: {
        friendly: '처음 오시면 안내석에서 도와드려요. 주차는 교회 앞 주차장을 이용하시면 되고, 궁금한 점은 교회로 연락 주세요.',
        formal: '처음 방문하시는 분은 안내석에서 안내를 받으실 수 있습니다. 주차는 교회 주차장을 이용해 주시기 바랍니다.',
        short: '주차는 교회 앞 주차장 이용, 안내석에서 도와드립니다.'
      },
      kakaoHead: {
        friendly: '이번 주 소식이에요 🙏',
        formal: '안내드립니다',
        short: ''
      }
    },

    life: {
      key: 'life',
      label: '일반·일상 공유',
      icon: '📝',
      tags: ['#일상', '#기록', '#오늘', '#소소한행복', '#공유', '#추천', '#이야기', '#하루', '#감사', '#함께해요'],
      hooks: {
        friendly: [
          '요즘 제가 푹 빠진 {title} ✨',
          '{title} — 그냥 나눠 보고 싶어서요 😊',
          '오늘의 {title}, 기록해 둡니다'
        ],
        formal: [
          '{title}에 대해 나눕니다',
          '{title}, 기록으로 남깁니다',
          '{title} 이야기입니다'
        ],
        short: [
          '{title}',
          '{title} · 짧은 기록',
          '오늘은 {title}'
        ]
      },
      lead: {
        friendly: '별일 아닌데 한번 적어 두고 싶었어요. 궁금하신 분은 편하게 물어보세요.',
        formal: '잊지 않으려고 정리해 두었습니다. 궁금한 점은 편하게 물어보셔도 됩니다.',
        short: '짧게 남겨 둡니다.'
      },
      why: {
        friendly: '요즘처럼 바쁠 때 이런 소소한 게 제일 힘이 됩니다. 여러분의 오늘은 어떠셨나요?',
        formal: '바쁜 날일수록 작은 기록이 도움이 됩니다. 오늘 하루도 잘 보내셨기를 바랍니다.',
        short: '여러분의 오늘은 어떠셨나요?'
      },
      close: {
        friendly: '여러분은 요즘 어떤 걸 하고 계세요? 댓글로 알려 주세요 😊',
        formal: '여러분의 근황도 댓글로 남겨 주시면 반갑겠습니다.',
        short: '댓글로 알려 주세요.'
      },
      cta: {
        friendly: '자세한 내용은 아래 링크에 있어요 🔗',
        formal: '자세한 내용은 아래 링크를 참고해 주시기 바랍니다.',
        short: '아래 링크 참고'
      },
      sections: ['오늘의 기록', '조금 더 자세히', '마무리하며'],
      blogIntro: {
        friendly: '{title} 이야기를 적어 봅니다. 특별한 건 아니지만, 누군가에게는 도움이 되었으면 해서요.',
        formal: '{title}에 대해 정리해 두었습니다. 필요하신 분께 도움이 되었으면 합니다.',
        short: '{title} 기록입니다.'
      },
      blogTip: {
        friendly: '비슷하게 해 보신 분 있으면 댓글로 알려 주세요. 저도 더 해 보고 좋은 점은 다시 정리해 둘게요.',
        formal: '비슷한 경험이 있으시면 댓글로 나눠 주시기 바랍니다. 좋은 점은 다시 정리해 두겠습니다.',
        short: '경험 있으시면 댓글로 나눠 주세요.'
      },
      kakaoHead: {
        friendly: '이런 게 있었어요 😊',
        formal: '안내드립니다',
        short: ''
      }
    }
  };

  var TONES = {
    friendly: { key: 'friendly', label: '친근하게' },
    formal: { key: 'formal', label: '정중하게' },
    short: { key: 'short', label: '간결하게' }
  };

  /* ---------- 2. 예시 ---------- */

  var EXAMPLES = [
    {
      preset: 'shop',
      tone: 'friendly',
      title: '반건조 참조기 (500g, 2~3마리)',
      memo: '손질 없이 바로 구워 먹는 반건조 참조기\n짜지 않고 담백해서 아이들도 잘 먹어요\n가격: 1팩 12,000원 / 3팩 33,000원\n일시: 매일 오전 9시 ~ 오후 6시\n장소: 순천 조례동 경덕농수산 (택배 주문 가능)\n문의: 카카오톡 채널 @경덕농수산',
      link: 'https://kdw-portal.pages.dev/shop/'
    },
    {
      preset: 'church',
      tone: 'formal',
      title: '덕신교회 성탄 주일예배 · 어린이 성탄발표회',
      memo: '유치부·아동부 어린이들이 준비한 성탄발표회가 함께 있습니다\n처음 오시는 분도 환영합니다 (주차장 있음)\n일시: 12월 25일(금) 오전 11시\n장소: 덕신교회 본당\n문의: 교회 사무실',
      link: 'https://deoksin-church.pages.dev/'
    }
  ];

  /* ---------- 3. 도우미 ---------- */

  var STOP = '|그리고|하지만|그래서|정말|너무|아주|매우|많이|조금|우리|저희|여러분|이번|오늘|내일|모두|함께|위해|대한|있는|있어요|있습니다|없는|같은|이런|저런|다시|그냥|바로|제가|합니다|해요|하는|되는|드시|주세요|살펴|확인|가격|문의|일시|장소|안내|준비|가능|있어|입니|세요|부터|까지|에서|으로|하고|하면|하는|것이|수가|때문|때문에|정도|한번|계속|점점';

  function esc(s) { return String(s == null ? '' : s); }

  function one(s) {
    return esc(s).replace(/\s+/g, ' ').trim();
  }

  function trimLine(s) {
    return esc(s).replace(/^[\s\-·•*✔▪‣]+/, '').replace(/\s+/g, ' ').trim();
  }

  function fill(tpl, title) {
    return tpl.replace(/\{title\}/g, title);
  }

  function pick(arr, i) {
    if (!arr || !arr.length) return '';
    return arr[Math.abs(i) % arr.length];
  }

  function hasEmoji(tone) { return tone === 'friendly'; }

  /* ---------- 4. 원본 해석 ---------- */

  function analyze(src) {
    src = src || {};
    var preset = PRESETS[src.preset] ? src.preset : 'shop';
    var tone = TONES[src.tone] ? src.tone : 'friendly';
    var title = one(src.title);
    var memo = esc(src.memo);
    var link = one(src.link);

    var facts = { when: '', where: '', price: '', contact: '' };
    var feats = [];
    var lines = memo.split(/\r?\n/).map(trimLine).filter(Boolean);

    lines.forEach(function (line) {
      var m;
      if ((m = line.match(/^(일시|날짜|시간|언제|기간)\s*[:：\-]?\s*(.+)$/))) { facts.when = facts.when || m[2].trim(); return; }
      if ((m = line.match(/^(장소|위치|어디|오시는 ?길)\s*[:：\-]?\s*(.+)$/))) { facts.where = facts.where || m[2].trim(); return; }
      if ((m = line.match(/^(가격|금액|비용|판매가|할인|가격대)\s*[:：\-]?\s*(.+)$/))) { facts.price = facts.price || m[2].trim(); return; }
      if ((m = line.match(/^(문의|연락|연락처|전화|전화번호|카톡)\s*[:：\-]?\s*(.+)$/))) { facts.contact = facts.contact || m[2].trim(); return; }
      feats.push(line);
    });

    // 한 줄에 ' · ' 나 ' , ' 로 여러 특징을 적은 경우 나눠서 불릿으로 (붙어 있는 '유치부·아동부' 같은 말은 그대로 둔다)
    var expanded = [];
    feats.forEach(function (f) {
      var parts = null;
      if (f.length > 26 && /\s[·,]\s/.test(f)) {
        parts = f.split(/\s*[·,]\s*/).map(function (p) { return p.trim(); }).filter(Boolean);
        if (parts.length > 1 && parts.every(function (p) { return p.length >= 5; })) {
          parts.forEach(function (p) { expanded.push(p); });
          return;
        }
      }
      expanded.push(f);
    });
    feats = expanded.slice(0, 6);

    // 라벨 없이 적힌 날짜·전화번호도 건져 올린다
    if (!facts.when) {
      var w = memo.match(/(\d{1,2}\s*월\s*\d{1,2}\s*일[^\n,]{0,22}|\d{4}[.\-]\s?\d{1,2}[.\-]\s?\d{1,2}[^\n,]{0,16}|매주\s*[월화수목금토일][^\n,]{0,14}|(?:오전|오후)\s*\d{1,2}\s*시[^\n,]{0,10})/);
      if (w) facts.when = w[1].trim();
    }
    if (!facts.contact) {
      var p = memo.match(/(0\d{1,2}[-.\s]?\d{3,4}[-.\s]\d{4})/);
      if (p) facts.contact = p[1];
    }
    if (!facts.where) {
      var l = memo.match(/([가-힣]{2,10}(?:시|구|군|읍|면|동)\s?[^\n,]{0,18}(?:호|점|센터|교회|매장|가게))/);
      if (l) facts.where = l[1].trim();
    }

    return {
      preset: preset,
      tone: tone,
      title: title,
      memo: memo,
      link: link,
      feats: feats,
      facts: facts
    };
  }

  /* ---------- 5. 해시태그 ---------- */

  function keywordTags(a, want) {
    var p = PRESETS[a.preset];
    var seen = {};
    var tags = [];
    var raw = (a.title + ' ' + a.feats.join(' ')).replace(/[^가-힣a-zA-Z0-9\s]/g, ' ');
    var words = raw.split(/\s+/);

    function add(tag) {
      var k = tag.replace(/^#/, '').toLowerCase();
      if (!k || k.length < 2) return;
      if (seen[k]) return;
      seen[k] = 1;
      tags.push('#' + tag.replace(/^#/, ''));
    }

    words.forEach(function (w) {
      if (tags.length >= 4) return;
      if (w.length < 2 || w.length > 8) return;
      if (/\d/.test(w)) return;
      if (STOP.indexOf('|' + w + '|') >= 0) return;
      add(w);
    });

    p.tags.forEach(function (t) {
      if (tags.length < want) add(t);
    });

    return tags.slice(0, want);
  }

  /* ---------- 6. 사실 블록 ---------- */

  function factRows(a, tone, wantEmoji) {
    var f = a.facts;
    var rows = [];
    var e = function (x) { return wantEmoji ? x + ' ' : ''; };
    if (f.when) rows.push(e('🗓') + '일시: ' + f.when);
    if (f.where) rows.push(e('📍') + '장소: ' + f.where);
    if (f.price) rows.push(e('💰') + '가격: ' + f.price);
    if (f.contact) rows.push(e('☎️') + '문의: ' + f.contact);
    return rows;
  }

  function factsBlock(a, tone) {
    return factRows(a, tone, hasEmoji(tone)).join('\n');
  }

  function bulletLines(a, tone, max) {
    var mark = tone === 'short' ? '· ' : (hasEmoji(tone) ? '✔ ' : '· ');
    return a.feats.slice(0, max || 4).map(function (f) { return mark + f; }).join('\n');
  }

  /* ---------- 7. 채널별 문구 ---------- */

  function buildInstagram(a, seed) {
    var p = PRESETS[a.preset];
    var tone = a.tone;
    var parts = [];
    parts.push(fill(pick(p.hooks[tone], seed), a.title));
    if (a.feats.length) parts.push(bulletLines(a, tone, 4));
    if (a.facts.when || a.facts.where || a.facts.price) parts.push(factsBlock(a, tone));
    parts.push(p.close[tone]);
    if (a.link) parts.push('🔗 ' + a.link);
    var tags = keywordTags(a, 14);
    if (tags.length < 12) {
      PRESETS[a.preset].tags.forEach(function (t) {
        if (tags.length < 12 && tags.indexOf(t) < 0) tags.push(t);
      });
    }
    parts.push(tags.slice(0, 15).join(' '));
    return tidy(parts.join('\n\n'));
  }

  function buildFacebook(a, seed) {
    var p = PRESETS[a.preset];
    var tone = a.tone;
    var parts = [];
    parts.push(fill(pick(p.hooks[tone], seed + 1), a.title));
    parts.push(p.lead[tone]);
    if (a.feats.length) parts.push(bulletLines(a, tone, 4));
    var fb = factsBlock(a, tone);
    if (fb) parts.push(fb);
    parts.push(p.why[tone]);
    parts.push(p.close[tone]);
    if (a.link) parts.push('👉 ' + a.link);
    return tidy(parts.join('\n\n'));
  }

  function youtubeTitle(a, seed) {
    var suffix = {
      shop: ['오늘 준비한 상품 소개', '가격·주문 안내', '직접 보고 고르는 상품'],
      church: ['안내', '초대합니다', '이번 주 소식'],
      life: ['기록', '이야기', '오늘의 공유']
    };
    var base = a.title;
    var tail = pick(suffix[a.preset] || suffix.life, seed);
    var t = base.length + tail.length + 3 <= 40 ? base + ' | ' + tail : base;
    if (t.length > 40) t = t.slice(0, 39).replace(/[\s·,|]+$/, '') + '…';
    return t;
  }

  function buildYoutube(a, seed) {
    var p = PRESETS[a.preset];
    var tone = a.tone;
    var out = [];
    out.push(youtubeTitle(a, seed));
    out.push('===== 설명란 =====');
    out.push(fill(pick(p.hooks[tone], seed + 2), a.title));
    out.push('');
    if (a.feats.length) {
      out.push('■ 이런 점이 좋아요');
      out.push(a.feats.slice(0, 4).map(function (f) { return '- ' + f; }).join('\n'));
      out.push('');
    }
    var rows = factRows(a, tone, false);
    if (rows.length) {
      out.push('■ 안내');
      out.push(rows.map(function (r) { return '- ' + r; }).join('\n'));
      out.push('');
    }
    out.push('■ 더 보기');
    out.push(p.why[tone]);
    if (a.link) out.push('- 링크: ' + a.link);
    out.push('');
    out.push('===== 태그 =====');
    var tagWords = keywordTags(a, 10).map(function (t) { return t.replace(/^#/, ''); });
    out.push(tagWords.join(', '));
    return tidy(out.join('\n'));
  }

  function compactFacts(a) {
    var f = a.facts;
    var bits = [];
    if (f.when) bits.push('🗓 ' + f.when);
    if (f.where) bits.push('📍 ' + f.where);
    if (f.price) bits.push('💰 ' + f.price);
    return bits.join(' · ');
  }

  function buildThreads(a, seed) {
    var p = PRESETS[a.preset];
    var tone = a.tone;
    var lead = fill(pick(p.hooks[tone], seed + 1), a.title);

    function compose(useFeats, useWhy, useClose) {
      var out = [lead];
      if (useFeats && a.feats.length) {
        out.push(a.feats.slice(0, useFeats).map(function (f) { return '· ' + f; }).join('\n'));
      }
      var cf = compactFacts(a);
      if (cf) out.push(cf);
      if (useWhy) out.push(p.why[tone]);
      if (useClose) out.push(p.cta[tone]);
      if (a.link) out.push(a.link);
      return tidy(out.join('\n\n'));
    }

    var text = compose(3, false, true);
    if (text.length < 280) text = compose(4, true, true);
    if (text.length < 280) text = compose(4, true, true) + '\n\n' + p.close[tone];
    if (text.length > 500) {
      text = compose(2, false, false);
      if (text.length > 500) text = compose(1, false, false);
    }
    if (text.length > 500) {
      var keep = a.link ? '\n\n' + a.link : '';
      text = text.slice(0, 500 - keep.length - 1).replace(/\s+\S*$/, '') + '…' + keep;
    }
    return text;
  }

  function buildBlog(a, seed) {
    var p = PRESETS[a.preset];
    var tone = a.tone;
    var out = [];
    var title = a.title;
    out.push('제목: ' + title + ' (지금 바로 확인해 보세요)');
    out.push('');
    out.push(fill(p.blogIntro[tone], title));
    out.push('');

    // 1) 어떤 점이 좋은지
    out.push('■ ' + p.sections[0]);
    if (a.feats.length) {
      a.feats.slice(0, 4).forEach(function (f) {
        out.push('· ' + f);
      });
    } else {
      out.push('· ' + fill(pick(p.hooks[tone], seed + 2), title));
    }
    out.push(p.lead[tone]);
    out.push('');

    // 2) 일시·가격·장소
    out.push('■ ' + p.sections[1]);
    var rows = factRows(a, tone, false);
    if (rows.length) {
      rows.forEach(function (r) { out.push('· ' + r); });
    } else {
      out.push('· 자세한 일정과 조건은 아래 링크에서 확인하실 수 있습니다.');
    }
    out.push('');
    out.push(p.why[tone]);
    out.push('');

    // 3) 마무리
    out.push('■ ' + p.sections[2]);
    out.push(p.blogTip[tone]);
    out.push(p.close[tone]);
    if (a.link) {
      out.push('');
      out.push('🔗 ' + a.link);
    }
    out.push('');
    var tags = keywordTags(a, 10);
    out.push(tags.join(' '));
    return tidy(out.join('\n'));
  }

  function buildKakao(a, seed) {
    var p = PRESETS[a.preset];
    var tone = a.tone;
    var out = [];
    var head = p.kakaoHead[tone];
    out.push(p.icon + ' ' + a.title);
    if (head) out.push(head);
    out.push('');
    if (a.feats.length) {
      a.feats.slice(0, 3).forEach(function (f) { out.push('· ' + f); });
    }
    var f = a.facts;
    if (f.when) out.push('🗓 ' + f.when);
    if (f.where) out.push('📍 ' + f.where);
    if (f.price) out.push('💰 ' + f.price);
    if (f.contact) out.push('☎️ ' + f.contact);
    out.push('');
    if (a.link) out.push('🔗 ' + a.link);
    out.push(p.close[tone]);
    return tidy(out.join('\n'));
  }

  function tidy(s) {
    return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* ---------- 8. 묶음 ---------- */

  function build(src, seed) {
    var a = analyze(src);
    seed = seed || 0;
    var channels = [
      { id: 'ig', icon: '📸', label: '인스타그램', hint: '후킹 첫 줄 · 해시태그 12~15개', text: buildInstagram(a, seed) },
      { id: 'fb', icon: '📘', label: '페이스북', hint: '상세 설명 · 링크 · 소통형 마무리', text: buildFacebook(a, seed) },
      { id: 'yt', icon: '🎬', label: '유튜브·쇼츠', hint: '제목 40자 · 설명란 · 태그', text: buildYoutube(a, seed) },
      { id: 'th', icon: '🧵', label: '스레드 / X', hint: '짧은 임팩트 · 280~500자', text: buildThreads(a, seed) },
      { id: 'blog', icon: '🟢', label: '네이버 블로그', hint: '■ 소제목 구조 · 키워드 태그', text: buildBlog(a, seed) },
      { id: 'kakao', icon: '💬', label: '카카오톡 공유', hint: '단톡방에 바로 보내는 요약', text: buildKakao(a, seed) }
    ];
    return { analyzed: a, channels: channels };
  }

  global.SNSWriter = {
    PRESETS: PRESETS,
    TONES: TONES,
    EXAMPLES: EXAMPLES,
    analyze: analyze,
    build: build,
    keywordTags: keywordTags,
    youtubeTitle: youtubeTitle
  };
})(window);
