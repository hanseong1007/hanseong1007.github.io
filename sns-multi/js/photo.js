/* ============================================================
   SNS 원소스 멀티유즈 — 사진 비율 변환기 (Canvas)
   1:1 · 4:5 · 9:16 · 16:9 네 규격으로 잘라 담고, 필요하면 제목 자막을 얹습니다.
   파일은 서버로 올라가지 않고 브라우저 안에서만 처리됩니다.
   ============================================================ */
(function (global) {
  'use strict';

  var RATIOS = [
    { id: 'sq', label: '1:1', w: 1080, h: 1080, note: '인스타 피드 · 페이스북' },
    { id: 'p45', label: '4:5', w: 1080, h: 1350, note: '인스타 세로 · 스레드' },
    { id: 'story', label: '9:16', w: 1080, h: 1920, note: '릴스 · 쇼츠 · 스토리' },
    { id: 'wide', label: '16:9', w: 1920, h: 1080, note: '유튜브 썸네일 · 블로그' }
  ];

  function drawCover(ctx, img, w, h, scale) {
    var s = Math.max(w / img.naturalWidth, h / img.naturalHeight) * (scale || 1);
    var dw = img.naturalWidth * s;
    var dh = img.naturalHeight * s;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }

  function drawContain(ctx, img, w, h) {
    var s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    var dw = img.naturalWidth * s;
    var dh = img.naturalHeight * s;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* 자막: 아래쪽에 어두운 띠를 깔고 최대 3줄까지 */
  function drawCaption(ctx, text, w, h) {
    text = String(text || '').trim();
    if (!text) return;
    var fs = Math.round(Math.min(w * 0.052, h * 0.062));
    if (fs < 22) fs = 22;
    ctx.font = '800 ' + fs + 'px "Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    var maxW = w * 0.86;
    var words = text.split(/\s+/);
    var lines = [];
    var cur = '';
    for (var i = 0; i < words.length; i++) {
      var test = cur ? cur + ' ' + words[i] : words[i];
      if (ctx.measureText(test).width > maxW && cur) {
        lines.push(cur);
        cur = words[i];
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    if (lines.length > 3) {
      lines = lines.slice(0, 3);
      lines[2] = lines[2].replace(/.{2}$/, '…');
    }

    var lh = fs * 1.34;
    var padX = fs * 0.85;
    var padY = fs * 0.55;
    var boxH = lines.length * lh + padY * 2;
    var widest = 0;
    for (var m = 0; m < lines.length; m++) widest = Math.max(widest, ctx.measureText(lines[m]).width);
    var boxW = Math.max(w * 0.34, Math.min(w * 0.9, widest + padX * 2));
    var boxY = h - boxH - h * 0.055;

    var grad = ctx.createLinearGradient(0, boxY - h * 0.12, 0, h);
    grad.addColorStop(0, 'rgba(24,16,12,0)');
    grad.addColorStop(1, 'rgba(24,16,12,0.62)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, boxY - h * 0.12, w, h - boxY + h * 0.12);

    ctx.fillStyle = 'rgba(24,16,12,0.55)';
    roundRect(ctx, (w - boxW) / 2, boxY, boxW, boxH, fs * 0.5);
    ctx.fill();

    ctx.fillStyle = '#fff';
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = fs * 0.3;
    for (var j = 0; j < lines.length; j++) {
      ctx.fillText(lines[j], w / 2, boxY + padY + lh * (j + 0.5));
    }
    ctx.shadowBlur = 0;
    ctx.shadowColor = 'transparent';
  }

  /* 규격 하나로 그리기 */
  function render(img, ratio, opts) {
    opts = opts || {};
    var canvas = document.createElement('canvas');
    canvas.width = ratio.w;
    canvas.height = ratio.h;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff8f0';
    ctx.fillRect(0, 0, ratio.w, ratio.h);

    if (opts.mode === 'blur') {
      ctx.save();
      var canFilter = typeof ctx.filter === 'string';
      if (canFilter) ctx.filter = 'blur(' + Math.round(ratio.w * 0.035) + 'px)';
      drawCover(ctx, img, ratio.w, ratio.h, 1.12);
      ctx.restore();
      ctx.fillStyle = 'rgba(28,20,16,0.16)';
      ctx.fillRect(0, 0, ratio.w, ratio.h);
      if (!canFilter) {
        // filter 미지원 브라우저는 반투명 크림으로 대신한다
        ctx.fillStyle = 'rgba(255,248,240,0.55)';
        ctx.fillRect(0, 0, ratio.w, ratio.h);
      }
      drawContain(ctx, img, ratio.w, ratio.h);
    } else {
      drawCover(ctx, img, ratio.w, ratio.h, 1);
    }

    if (opts.caption) drawCaption(ctx, opts.caption, ratio.w, ratio.h);
    return canvas;
  }

  function fileName(ratio, ext) {
    return 'sns-' + ratio.label.replace(':', 'x') + '-' + ratio.w + 'x' + ratio.h + '.' + (ext || 'png');
  }

  function toBlob(canvas, cb) {
    if (canvas.toBlob) {
      canvas.toBlob(function (b) {
        if (b) return cb(b);
        cb(dataUrlToBlob(canvas.toDataURL('image/jpeg', 0.92)));
      }, 'image/jpeg', 0.92);
    } else {
      cb(dataUrlToBlob(canvas.toDataURL('image/jpeg', 0.92)));
    }
  }

  function dataUrlToBlob(url) {
    var parts = url.split(',');
    var mime = /data:([^;]+)/.exec(parts[0])[1];
    var bin = atob(parts[1]);
    var len = bin.length;
    var buf = new Uint8Array(len);
    for (var i = 0; i < len; i++) buf[i] = bin.charCodeAt(i);
    return new Blob([buf], { type: mime });
  }

  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1500);
  }

  /* ---------- ZIP (압축 없이 담기만 하는 최소 구현) ---------- */

  var CRC_TABLE = (function () {
    var t = [];
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function u16(v) { return [v & 255, (v >>> 8) & 255]; }
  function u32(v) { return [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]; }

  function zip(files, cb) {
    var entries = [];
    var pending = files.length;
    if (!pending) return cb(null);

    files.forEach(function (f, idx) {
      var fr = new FileReader();
      fr.onload = function () {
        entries[idx] = { name: f.name, data: new Uint8Array(fr.result), crc: 0 };
        entries[idx].crc = crc32(entries[idx].data);
        if (--pending === 0) cb(makeZip(entries));
      };
      fr.onerror = function () {
        if (--pending === 0) cb(makeZip(entries.filter(Boolean)));
      };
      fr.readAsArrayBuffer(f.blob);
    });
  }

  function makeZip(entries) {
    var now = new Date();
    var dosTime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() / 2)) & 0xFFFF;
    var dosDate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
    var chunks = [];
    var central = [];
    var offset = 0;
    var enc = new TextEncoder();

    entries.forEach(function (e) {
      if (!e) return;
      var nameBytes = enc.encode(e.name);
      var local = [].concat(
        u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate),
        u32(e.crc), u32(e.data.length), u32(e.data.length), u16(nameBytes.length), u16(0)
      );
      var head = new Uint8Array(local);
      chunks.push(head, nameBytes, e.data);
      central.push({ nameBytes: nameBytes, crc: e.crc, size: e.data.length, offset: offset });
      offset += head.length + nameBytes.length + e.data.length;
    });

    var cdStart = offset;
    var cdSize = 0;
    central.forEach(function (c) {
      var rec = [].concat(
        u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(dosTime), u16(dosDate),
        u32(c.crc), u32(c.size), u32(c.size), u16(c.nameBytes.length), u16(0), u16(0),
        u16(0), u16(0), u32(0), u32(c.offset)
      );
      var head = new Uint8Array(rec);
      chunks.push(head, c.nameBytes);
      cdSize += head.length + c.nameBytes.length;
    });

    var end = new Uint8Array([].concat(
      u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length),
      u32(cdSize), u32(cdStart), u16(0)
    ));
    chunks.push(end);

    return new Blob(chunks, { type: 'application/zip' });
  }

  global.SNSPhoto = {
    RATIOS: RATIOS,
    render: render,
    toBlob: toBlob,
    saveBlob: saveBlob,
    fileName: fileName,
    zip: zip
  };
})(window);
