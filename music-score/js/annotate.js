/* ===== 악보 위 필기 (펜 · 형광펜 · 메모 · 지우개 · 실행취소) ===== */
(function () {
  'use strict';
  var MS = window.MS;

  var COLORS = ['#e5484d', '#2f6fed', '#111318', '#1f9d55'];
  var HL_COLORS = ['#ffd83b', '#7bd88f', '#ff9ecd', '#8ecbff'];

  function Annotator(opts) {
    this.scoreId = opts.scoreId;
    this.onChange = opts.onChange || function () {};
    this.notes = {};       /* pageIndex → {strokes:[]} */
    this.canvases = {};    /* pageIndex → canvas */
    this.history = {};     /* pageIndex → [strokes copies] */
    this.tool = 'pen';
    this.color = COLORS[0];
    this.size = 4;
    this.enabled = false;
    this.drawing = null;
    this._saveTimers = {};
    this._bound = null;
  }

  Annotator.prototype = {
    key: function (page) { return this.scoreId + '#' + page; },

    load: function () {
      var self = this;
      return MS.store.all('notes').then(function (list) {
        (list || []).forEach(function (n) {
          if (n.scoreId === self.scoreId) self.notes[n.page] = { strokes: n.strokes || [] };
        });
      }).catch(function () {});
    },

    getStrokes: function (page) {
      if (!this.notes[page]) this.notes[page] = { strokes: [] };
      return this.notes[page].strokes;
    },

    attach: function (page, canvas) {
      var self = this;
      this.canvases[page] = canvas;
      canvas.dataset.page = page;
      if (!this._bound) this._bindPointer();
      this.resize(page);
      this.redraw(page);
    },

    detachAll: function () {
      this.flushAll();
      this.canvases = {};
    },

    setEnabled: function (on) {
      this.enabled = !!on;
      if (!on) this.drawing = null;
    },

    resize: function (page) {
      var c = this.canvases[page];
      if (!c) return;
      var rect = c.getBoundingClientRect();
      if (!rect.width) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      var w = Math.round(rect.width * dpr), h = Math.round(rect.height * dpr);
      if (c.width !== w || c.height !== h) {
        c.width = w; c.height = h;
      }
      this.redraw(page);
    },

    resizeAll: function () {
      var self = this;
      Object.keys(this.canvases).forEach(function (p) { self.resize(+p); });
    },

    redraw: function (page) {
      var c = this.canvases[page];
      if (!c) return;
      var ctx = c.getContext('2d');
      var W = c.width, H = c.height;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);
      var strokes = this.getStrokes(page);
      for (var i = 0; i < strokes.length; i++) this._drawStroke(ctx, strokes[i], W, H);
      /* 그리는 중인 선 */
      if (this.drawing && this.drawing.page === page) this._drawStroke(ctx, this.drawing.stroke, W, H);
    },

    _drawStroke: function (ctx, s, W, H) {
      if (!s) return;
      if (s.type === 'text') {
        var fs = Math.max(10, (s.fs || 0.028) * W);
        ctx.save();
        ctx.font = '700 ' + fs + 'px "Noto Sans KR","Malgun Gothic",sans-serif';
        ctx.textBaseline = 'top';
        var pad = fs * 0.22;
        var tw = ctx.measureText(s.text).width;
        ctx.fillStyle = 'rgba(255,255,255,.82)';
        ctx.fillRect(s.x * W - pad, s.y * H - pad, tw + pad * 2, fs * 1.25);
        ctx.fillStyle = s.color;
        ctx.fillText(s.text, s.x * W, s.y * H);
        ctx.restore();
        return;
      }
      var pts = s.points || [];
      if (!pts.length) return;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      var base = Math.max(W, H);
      ctx.lineWidth = Math.max(1.2, (s.size || 3) * (base / 900));
      if (s.type === 'hl') {
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = 0.32;
        ctx.lineWidth = Math.max(6, (s.size || 4) * (base / 320));
      } else {
        ctx.strokeStyle = s.color;
        ctx.globalAlpha = 1;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0][0] * W, pts[0][1] * H);
      if (pts.length === 1) {
        ctx.lineTo(pts[0][0] * W + 0.6, pts[0][1] * H + 0.6);
      } else {
        for (var i = 1; i < pts.length; i++) {
          var mid = [(pts[i - 1][0] + pts[i][0]) / 2, (pts[i - 1][1] + pts[i][1]) / 2];
          ctx.quadraticCurveTo(pts[i - 1][0] * W, pts[i - 1][1] * H, mid[0] * W, mid[1] * H);
        }
        ctx.lineTo(pts[pts.length - 1][0] * W, pts[pts.length - 1][1] * H);
      }
      ctx.stroke();
      ctx.restore();
    },

    _norm: function (e, canvas) {
      var r = canvas.getBoundingClientRect();
      return [
        MS.clamp((e.clientX - r.left) / r.width, 0, 1),
        MS.clamp((e.clientY - r.top) / r.height, 0, 1)
      ];
    },

    _bindPointer: function () {
      var self = this;
      this._bound = function (e) {
        if (!self.enabled) return;
        var canvas = e.target.closest ? e.target.closest('.page-pen') : null;
        if (!canvas) return;
        var page = +canvas.dataset.page;
        if (e.type === 'pointerdown') {
          e.preventDefault();
          if (self.tool === 'text') { self._addText(page, self._norm(e, canvas)); return; }
          if (self.tool === 'erase') { self._erase(page, self._norm(e, canvas)); self._erasing = true; return; }
          try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
          var stroke = {
            type: self.tool,
            color: self.tool === 'hl' ? HL_COLORS[Math.max(0, COLORS.indexOf(self.color)) % HL_COLORS.length] : self.color,
            size: self.size,
            points: [self._norm(e, canvas)]
          };
          self.drawing = { page: page, stroke: stroke };
          self._pushHistory(page);
          self.redraw(page);
        } else if (e.type === 'pointermove') {
          if (self._erasing) { self._erase(page, self._norm(e, canvas)); return; }
          if (!self.drawing || self.drawing.page !== page) return;
          var n = self._norm(e, canvas);
          var pts = self.drawing.stroke.points;
          var last = pts[pts.length - 1];
          var dx = (n[0] - last[0]) * canvas.width, dy = (n[1] - last[1]) * canvas.height;
          if (dx * dx + dy * dy < 2.2) return;
          pts.push(n);
          self.redraw(page);
        } else if (e.type === 'pointerup' || e.type === 'pointercancel') {
          self._erasing = false;
          if (!self.drawing) return;
          if (self.drawing.page !== page) { self.drawing = null; return; }
          var s = self.drawing.stroke;
          self.drawing = null;
          self.getStrokes(page).push(s);
          self.redraw(page);
          self.save(page);
        }
      };
      var stage = document.getElementById('vwPages');
      this._stage = stage;
      ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].forEach(function (t) {
        stage.addEventListener(t, self._bound, { passive: false });
      });
    },

    destroy: function () {
      if (this._stage && this._bound) {
        var self = this;
        ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].forEach(function (t) {
          self._stage.removeEventListener(t, self._bound, { passive: false });
        });
      }
      this._bound = null;
      this._stage = null;
      this.enabled = false;
      this.canvases = {};
    },

    _addText: function (page, xy) {
      var self = this;
      MS.ui.prompt('악보에 남길 메모 (예: C → D, 여기서 브레이크)', '').then(function (txt) {
        if (!txt) return;
        self._pushHistory(page);
        self.getStrokes(page).push({
          type: 'text', color: self.color,
          x: MS.clamp(xy[0], 0, 0.9), y: MS.clamp(xy[1], 0, 0.94),
          text: txt, fs: self.size >= 6 ? 0.034 : 0.026
        });
        self.redraw(page);
        self.save(page);
      });
    },

    _erase: function (page, xy) {
      var strokes = this.getStrokes(page);
      if (!strokes.length) return;
      var changed = false;
      for (var i = strokes.length - 1; i >= 0; i--) {
        var s = strokes[i];
        var hit = false;
        if (s.type === 'text') {
          hit = Math.abs(s.x - xy[0]) < 0.09 && Math.abs(s.y - xy[1]) < 0.05;
        } else {
          for (var j = 0; j < s.points.length; j++) {
            var dx = s.points[j][0] - xy[0], dy = s.points[j][1] - xy[1];
            if (dx * dx + dy * dy < 0.00045) { hit = true; break; }
          }
        }
        if (hit) {
          this._pushHistory(page);
          strokes.splice(i, 1);
          changed = true;
          break;
        }
      }
      if (changed) {
        this.redraw(page);
        this.save(page);
      }
    },

    _pushHistory: function (page) {
      this.history[page] = this.history[page] || [];
      this.history[page].push(JSON.parse(JSON.stringify(this.getStrokes(page))));
      if (this.history[page].length > 40) this.history[page].shift();
    },

    undo: function () {
      var page = this.lastPage;
      if (page == null) return false;
      var h = this.history[page];
      if (!h || !h.length) return false;
      this.notes[page] = { strokes: h.pop() };
      this.redraw(page);
      this.save(page);
      return true;
    },

    clearPage: function (page) {
      if (page == null) return;
      if (!this.getStrokes(page).length) return;
      this._pushHistory(page);
      this.notes[page] = { strokes: [] };
      this.redraw(page);
      this.save(page);
    },

    save: function (page) {
      var self = this;
      clearTimeout(this._saveTimers[page]);
      this._saveTimers[page] = setTimeout(function () { self._write(page); }, 450);
      this.onChange(page);
    },

    _write: function (page) {
      var rec = {
        id: this.key(page),
        scoreId: this.scoreId,
        page: page,
        strokes: this.notes[page] ? this.notes[page].strokes : [],
        updatedAt: Date.now()
      };
      if (!rec.strokes.length) return MS.store.del('notes', rec.id).catch(function () {});
      return MS.store.put('notes', rec).catch(function () {});
    },

    flush: function (page) {
      clearTimeout(this._saveTimers[page]);
      return this._write(page);
    },

    flushAll: function () {
      var self = this;
      Object.keys(this._saveTimers).forEach(function (p) {
        clearTimeout(self._saveTimers[p]);
        self._write(+p);
      });
      this._saveTimers = {};
    },

    hasAny: function () {
      var any = false, self = this;
      Object.keys(this.notes).forEach(function (p) { if (self.getStrokes(+p).length) any = true; });
      return any;
    }
  };

  MS.Annotator = Annotator;
  MS.PEN_COLORS = COLORS;
})();
