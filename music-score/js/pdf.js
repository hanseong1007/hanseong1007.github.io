/* ===== PDF 악보 렌더링 (PDF.js) ===== */
(function () {
  'use strict';
  var MS = window.MS;
  var libPromise = null;

  function loadLib() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (libPromise) return libPromise;
    libPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'vendor/pdf.min.js';
      s.onload = function () {
        if (!window.pdfjsLib) { reject(new Error('PDF 기능을 불러오지 못했어요')); return; }
        try {
          window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
        } catch (e) {}
        resolve(window.pdfjsLib);
      };
      s.onerror = function () { reject(new Error('PDF 기능을 불러오지 못했어요')); };
      document.head.appendChild(s);
    });
    return libPromise;
  }

  function openDoc(blob) {
    return loadLib().then(function (lib) {
      return blob.arrayBuffer().then(function (buf) {
        var data = new Uint8Array(buf.slice(0));
        return lib.getDocument({ data: data, isEvalSupported: false, disableFontFace: false }).promise;
      });
    });
  }

  function renderPage(doc, pageNo, targetWidth) {
    return doc.getPage(pageNo).then(function (page) {
      var base = page.getViewport({ scale: 1 });
      var scale = MS.clamp((targetWidth || 1500) / base.width, 0.6, 3.2);
      var vp = page.getViewport({ scale: scale });
      var canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return page.render({ canvasContext: ctx, viewport: vp, background: '#ffffff' }).promise.then(function () {
        page.cleanup();
        return new Promise(function (resolve, reject) {
          if (canvas.toBlob) {
            canvas.toBlob(function (b) {
              if (!b) { reject(new Error('PDF 쪽을 그리지 못했어요')); return; }
              resolve({ blob: b, url: URL.createObjectURL(b), w: canvas.width, h: canvas.height });
            }, 'image/jpeg', 0.9);
          } else {
            var url = canvas.toDataURL('image/jpeg', 0.9);
            resolve({ blob: MS.dataURLToBlob(url), url: url, w: canvas.width, h: canvas.height });
          }
        });
      });
    });
  }

  MS.pdf = {
    loadLib: loadLib,
    /** 업로드 직후: 쪽 수 + 첫 쪽 미리보기 */
    inspect: function (blob) {
      return openDoc(blob).then(function (doc) {
        var n = doc.numPages;
        return renderPage(doc, 1, 420).then(function (r) {
          return MS.blobToDataURL(r.blob).then(function (thumb) {
            URL.revokeObjectURL(r.url);
            try { doc.destroy(); } catch (e) {}
            return { pageCount: n, thumb: thumb };
          });
        }).catch(function () {
          try { doc.destroy(); } catch (e) {}
          return { pageCount: n, thumb: '' };
        });
      });
    },
    /** 점 문서 열기 — 쪽마다 다시 열지 않도록 문서를 잡아 둔다 */
    open: function (blob, cacheSize) {
      var docP = openDoc(blob);
      var cache = new Map();
      return {
        pageCount: null,
        init: function () {
          return docP.then(function (d) {
            this.doc = d;
            this.pageCount = d.numPages;
            return d.numPages;
          }.bind(this));
        },
        page: function (n) {
          var self = this;
          if (cache.has(n)) return Promise.resolve(cache.get(n));
          return docP.then(function (d) {
            return renderPage(d, n, 1500).then(function (r) {
              cache.set(n, r);
              if (cacheSize && cache.size > cacheSize) {
                var first = cache.keys().next().value;
                if (first && first !== n) {
                  var old = cache.get(first);
                  if (old && old.url && old.url.indexOf('blob:') === 0) URL.revokeObjectURL(old.url);
                  cache.delete(first);
                }
              }
              return r;
            });
          });
        },
        close: function () {
          cache.forEach(function (v) { if (v.url && v.url.indexOf('blob:') === 0) URL.revokeObjectURL(v.url); });
          cache.clear();
          docP.then(function (d) { try { d.destroy(); } catch (e) {} }).catch(function () {});
        }
      };
    }
  };
})();
