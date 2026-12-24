// What the app really draws. It paints its whole screen itself (CanvasKit), so the words behind a button say nothing about what a
// person can read of them. From on() on, every text the app lays out is noted: the width it needs, the width it gets and whether
// its end is cut off with "...", in which pieces it is coloured, and the rings of the charts. Nothing of the app is changed.
export function inkOf(frame) {
  const I = { texts: [], rings: [], on, clear() { I.texts.length = 0; I.rings.length = 0; }, find: (re) => I.texts.filter((p) => re.test(p.text)) };
  function on() {
    const K = frame.contentWindow.flutterCanvasKit; if (!K || !K.ParagraphBuilder || !K.Canvas) throw new Error("the app does not draw with CanvasKit any more, its texts cannot be measured");
    const PB = K.ParagraphBuilder; I.clear(); if (PB.__ink) { PB.__ink = I; return I; } PB.__ink = I;
    for (const name of ["MakeFromFontCollection", "MakeFromFontProvider", "Make"]) {
      const make = PB[name]; if (typeof make !== "function") continue;
      PB[name] = function (style, ...rest) {
        const b = make.call(PB, style, ...rest), p = { text: "", parts: [] }, open = [], add = b.addText, push = b.pushStyle, pop = b.pop, build = b.build;
        const look = () => { const s = open[open.length - 1] || {}; return `${s.color ? Array.from(s.color).map((v) => Math.round(v * 100)).join(",") : ""}/${s.fontStyle?.weight?.value ?? ""}`; };
        b.pushStyle = function (s) { open.push(s); return push.call(b, s); }; b.pop = function () { open.pop(); return pop.call(b); };
        b.addText = function (t) { p.text += t; p.parts.push({ t: String(t), look: look() }); return add.call(b, t); };
        b.build = function () {
          const g = build.call(b), lay = g.layout;
          g.layout = function (w) { const r = lay.call(g, w); try { PB.__ink.texts.push({ ...p, has: w, needs: g.getMaxIntrinsicWidth(), line: g.getLongestLine(), h: g.getHeight(), cut: g.didExceedMaxLines() }); if (PB.__ink.texts.length > 6000) PB.__ink.texts.splice(0, 3000); } catch { /* only for measuring */ } return r; };
          return g;
        };
        return b;
      };
    }
    const C = K.Canvas.prototype, arc = C.drawArc;
    C.drawArc = function (o, a, s, c, paint) { try { PB.__ink.rings.push({ d: o[2] - o[0], stroke: paint.getStrokeWidth() }); if (PB.__ink.rings.length > 400) PB.__ink.rings.splice(0, 200); } catch { /* only for measuring */ } return arc.apply(this, arguments); };
    return I;
  }
  return I;
}
