/* 보육일지 HWPX 내보내기
   ------------------------------------------------------------------
   원본 HWPX 템플릿(template/base.hwpx)을 그대로 열어,
   셀(<hp:tc>) 안의 문단(<hp:p>)만 값으로 바꿔 다시 압축한다.
   · 표 구조·행/열·병합·셀 크기·테두리·글꼴(charPr)·문단모양(paraPr)·머리말 등
     문서 속성은 손대지 않는다(바뀌는 것은 <hp:t> 안의 글자뿐).
   · 문단 하나 = 한 줄. 줄 수가 늘면 같은 모양의 문단을 복제해 넣는다.
   ------------------------------------------------------------------ */
const HP_NS = "http://www.hancom.co.kr/hwpml/2011/paragraph";

const HWPX_MAP = {
  /* 1쪽 표(0) */
  title: [0, 0, 0], period: [0, 0, 6],
  subject: [0, 1, 1], subSubject: [0, 2, 1], goal: [0, 3, 1],
  teacher1: [0, 2, 5], teacher2: [0, 2, 7], director: [0, 2, 9],
  days: [[0, 4, 1], [0, 4, 3], [0, 4, 5], [0, 4, 7], [0, 4, 9]],
  slots: [[0, 5, 1], [0, 6, 1], [0, 7, 1], [0, 8, 1], [0, 9, 1], [0, 11, 1], [0, 12, 1], [0, 13, 1], [0, 14, 1], [0, 15, 1]],
  outdoorDays: [[0, 10, 1], [0, 10, 3], [0, 10, 5], [0, 10, 7], [0, 10, 9]],
  /* 2쪽 표(1) */
  eval: [[1, 0, 2], [1, 1, 2], [1, 2, 2], [1, 3, 2], [1, 4, 2]],
  notes: [[1, 5, 1], [1, 5, 3], [1, 5, 5], [1, 5, 7], [1, 5, 9]]
};

function hwpxCellIndex(tbl, doc) {
  const idx = {};
  const trs = tbl.getElementsByTagNameNS(HP_NS, "tr");
  for (let i = 0; i < trs.length; i++) {
    const tcs = trs[i].children;
    for (let j = 0; j < tcs.length; j++) {
      const tc = tcs[j];
      if (tc.localName !== "tc") continue;
      const addr = tc.getElementsByTagNameNS(HP_NS, "cellAddr")[0];
      if (!addr) continue;
      idx[addr.getAttribute("rowAddr") + ":" + addr.getAttribute("colAddr")] = tc;
    }
  }
  return idx;
}

function hwpxSetCellText(tc, text, doc, idRef) {
  const sub = tc.getElementsByTagNameNS(HP_NS, "subList")[0];
  if (!sub) return;
  const paras = Array.prototype.slice.call(sub.children).filter((n) => n.localName === "p");
  if (!paras.length) return;
  const proto = paras[0].cloneNode(true);
  /* 기존 문단 비우기 */
  while (sub.firstChild) sub.removeChild(sub.firstChild);
  const lines = String(text == null ? "" : text).replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const p = proto.cloneNode(true);
    p.setAttribute("id", String(idRef.v++));
    /* 문단 안의 run 은 하나만 남기고, 그 안의 t 도 하나만 남긴다 */
    const runs = Array.prototype.slice.call(p.children).filter((n) => n.localName === "run");
    for (let r = 1; r < runs.length; r++) p.removeChild(runs[r]);
    let firstRun = runs[0];
    if (!firstRun) {
      firstRun = doc.createElementNS(HP_NS, "hp:run");
      p.appendChild(firstRun);
    }
    const ts = Array.prototype.slice.call(firstRun.children).filter((n) => n.localName === "t");
    for (let t = 1; t < ts.length; t++) firstRun.removeChild(ts[t]);
    let tnode = ts[0];
    if (!tnode) {
      tnode = doc.createElementNS(HP_NS, "hp:t");
      firstRun.appendChild(tnode);
    }
    tnode.textContent = lines[i];
    sub.appendChild(p);
  }
}

function hwpxApplyPayload(doc, payload) {
  const tbls = doc.getElementsByTagNameNS(HP_NS, "tbl");
  if (tbls.length < 2) throw new Error("템플릿 표를 찾지 못했습니다");
  const maps = [hwpxCellIndex(tbls[0], doc), hwpxCellIndex(tbls[1], doc)];
  const idRef = { v: 1000 };
  const set = (spec, text) => {
    const tc = maps[spec[0]][spec[1] + ":" + spec[2]];
    if (tc) hwpxSetCellText(tc, text, doc, idRef);
  };
  set(HWPX_MAP.period, payload.period);
  set(HWPX_MAP.subject, payload.subject);
  set(HWPX_MAP.subSubject, payload.subSubject);
  set(HWPX_MAP.goal, payload.goal);
  const t = payload.teachers || [];
  set(HWPX_MAP.teacher1, t[0] || "");
  set(HWPX_MAP.teacher2, t[1] || "");
  set(HWPX_MAP.director, t[2] || "");
  (payload.dayLabels || []).forEach((v, i) => { if (HWPX_MAP.days[i]) set(HWPX_MAP.days[i], v); });
  (payload.slots || []).forEach((v, i) => { if (HWPX_MAP.slots[i]) set(HWPX_MAP.slots[i], v); });
  (payload.outdoorDays || []).forEach((v, i) => { if (HWPX_MAP.outdoorDays[i]) set(HWPX_MAP.outdoorDays[i], v); });
  (payload.eval || []).forEach((v, i) => { if (HWPX_MAP.eval[i]) set(HWPX_MAP.eval[i], v); });
  (payload.notes || []).forEach((v, i) => { if (HWPX_MAP.notes[i]) set(HWPX_MAP.notes[i], v); });
}

async function hwpxBuild(payload) {
  const res = await fetch("template/base.hwpx", { cache: "force-cache" });
  if (!res.ok) throw new Error("템플릿을 불러오지 못했습니다 (" + res.status + ")");
  const buf = await res.arrayBuffer();
  const zip = await JSZip.loadAsync(buf);
  const xml = await zip.file("Contents/section0.xml").async("string");
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("템플릿 XML 을 읽지 못했습니다");
  hwpxApplyPayload(doc, payload);
  const out = new XMLSerializer().serializeToString(doc);
  zip.file("Contents/section0.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>' + out.replace(/^<\?xml[^>]*\?>\s*/, ""));
  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE", mimeType: "application/hwp+zip" });
  return blob;
}

async function hwpxDownload(payload, filename) {
  const blob = await hwpxBuild(payload);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename || ("보육일지_" + (payload.period || "").replace(/[^\d]/g, "").slice(0, 8) + ".hwpx");
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  return blob;
}
