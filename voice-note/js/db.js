/* ============================================================================
   db.js — 기기 저장소 (IndexedDB)
   notes : 녹음 문서 (id → { id, title, date, text, bookmarks, audio, ai, ... })
   media : 녹음 소리 ( 'audio:<id>' → Blob ) — 이 기기에만
   kv    : 작은 값
   ========================================================================== */
(function (g) {
  'use strict';
  var NAME = 'voicenote', VER = 1;
  var D = null, READY = null;

  function open() {
    if (READY) return READY;
    READY = new Promise(function (resolve) {
      var req;
      try { req = indexedDB.open(NAME, VER); } catch (e) { return resolve(null); }
      req.onupgradeneeded = function (e) {
        var d = e.target.result;
        ['notes', 'media', 'kv'].forEach(function (s) {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        });
      };
      req.onsuccess = function () { D = req.result; resolve(D); };
      req.onerror = function () { resolve(null); };
      req.onblocked = function () { resolve(null); };
    });
    return READY;
  }

  function get(store, key) {
    return open().then(function (d) {
      if (!d) return null;
      return new Promise(function (res) {
        var r = d.transaction(store, 'readonly').objectStore(store).get(key);
        r.onsuccess = function () { res(r.result === undefined ? null : r.result); };
        r.onerror = function () { res(null); };
      });
    }).catch(function () { return null; });
  }

  function put(store, key, val) {
    return open().then(function (d) {
      if (!d) return false;
      return new Promise(function (res) {
        var r = d.transaction(store, 'readwrite').objectStore(store).put(val, key);
        r.onsuccess = function () { res(true); };
        r.onerror = function () { res(false); };
      });
    }).catch(function () { return false; });
  }

  function del(store, key) {
    return open().then(function (d) {
      if (!d) return true;
      return new Promise(function (res) {
        var tx = d.transaction(store, 'readwrite');
        tx.objectStore(store).delete(key);
        tx.oncomplete = function () { res(true); };
        tx.onerror = function () { res(false); };
      });
    }).catch(function () { return false; });
  }

  function all(store) {
    return open().then(function (d) {
      if (!d) return [];
      return new Promise(function (res) {
        var r = d.transaction(store, 'readonly').objectStore(store).getAll();
        r.onsuccess = function () { res(r.result || []); };
        r.onerror = function () { res([]); };
      });
    }).catch(function () { return []; });
  }

  /* 저장 공간 상태(이 기기에 남는지) */
  function storage() {
    if (navigator.storage && navigator.storage.estimate) {
      return navigator.storage.estimate().catch(function () { return null; });
    }
    return Promise.resolve(null);
  }
  function persist() {
    if (navigator.storage && navigator.storage.persist) {
      return navigator.storage.persist().catch(function () { return false; });
    }
    return Promise.resolve(false);
  }

  g.DB = { get: get, put: put, del: del, all: all, open: open, storage: storage, persist: persist };
})(window);
