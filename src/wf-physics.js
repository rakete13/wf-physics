/*! WF Physics v1.0.0 · Physik per Attribut für Webflow: fallen, steigen, abprallen, hinausfliegen · github.com/rakete13/wf-physics */
(() => {
  'use strict';
  if (window.WFPhysics) return;
  const VERSION = '1.0.0';
  /*@css*/

  const qs = new URLSearchParams(location.search);
  const DEBUG = qs.has('wfp-debug') || (window.WFPhysicsConfig && window.WFPhysicsConfig.debug);
  const issues = [];
  const issue = (el, msg) => {
    issues.push({ el, msg });
    if (DEBUG) console.warn('[WF Physics]', msg, el);
  };

  /* ------------------------------------------------------------------ */
  /* Physik-Engine (Prinzip Box2D-Lite): Boxen und Kreise, Kontakte mit
     Warm-Starting, iterative Impulse, Reibung, Abprallen, Drehung.
     Einheiten: Pixel und Sekunden. Y zeigt nach unten.                 */
  const Phys = (() => {
    const ALLOWED_PEN = 0.5; // px Überlappung, die geduldet wird (gegen Zittern)
    const BIAS = 0.2; // wie schnell Überlappungen aufgelöst werden
    const BOUNCE_MIN = 150; // px/s: langsamer prallt nichts ab (liegende Teile bekommen pro Schritt ~40 px/s Schwerkraft, die dürfen nicht hüpfen)

    const rot = (a) => {
      const c = Math.cos(a);
      const s = Math.sin(a);
      return { c, s };
    };
    // R * v
    const mulRV = (R, x, y) => [R.c * x - R.s * y, R.s * x + R.c * y];
    // R^T * v
    const mulRTV = (R, x, y) => [R.c * x + R.s * y, -R.s * x + R.c * y];

    let nextId = 1;
    const body = (o) => {
      const b = {
        id: nextId++,
        shape: o.shape || 'box', // 'box' | 'circle' | 'capsule'
        hw: o.hw || 10,
        hh: o.hh || 10,
        r: o.r || 10,
        x: o.x || 0,
        y: o.y || 0,
        a: o.a || 0,
        vx: o.vx || 0,
        vy: o.vy || 0,
        w: o.w || 0,
        friction: o.friction ?? 0.4,
        bounce: o.bounce ?? 0.2,
        static: !!o.static,
        noRotate: !!o.noRotate,
        data: o.data,
      };
      // Kern-Maße für die Kollision: Kapsel = Linie entlang der langen Seite + Radius
      if (b.shape === 'capsule') {
        const r = Math.min(b.hw, b.hh);
        b.cr = r;
        b.chw = b.hw - r;
        b.chh = b.hh - r;
      } else {
        b.cr = 0;
        b.chw = b.hw;
        b.chh = b.hh;
      }
      setMass(b, o.density ?? 1);
      return b;
    };
    const setMass = (b, density) => {
      if (b.static) {
        b.m = b.im = b.I = b.iI = 0;
        return;
      }
      // Masse aus Fläche: große Teile sind schwer. /1000, damit die Zahlen handlich bleiben
      const area = b.shape === 'circle' ? Math.PI * b.r * b.r : 4 * b.hw * b.hh;
      b.m = Math.max(1e-3, (area * density) / 1000);
      b.im = 1 / b.m;
      b.I = b.shape === 'circle' ? 0.5 * b.m * b.r * b.r : (b.m * (4 * b.hw * b.hw + 4 * b.hh * b.hh)) / 12;
      b.iI = b.noRotate ? 0 : 1 / b.I;
    };

    // Grobe Hülle: Radius des umschließenden Kreises
    const bound = (b) => (b.shape === 'circle' ? b.r : Math.hypot(b.hw, b.hh));

    /* ---------- Kollision Box–Box (SAT + Clipping, Box2D-Lite) ---------- */
    const clip = (vIn, nx, ny, off, edge) => {
      const out = [];
      const d0 = nx * vIn[0].x + ny * vIn[0].y - off;
      const d1 = nx * vIn[1].x + ny * vIn[1].y - off;
      if (d0 <= 0) out.push(vIn[0]);
      if (d1 <= 0) out.push(vIn[1]);
      if (d0 * d1 < 0) {
        const t = d0 / (d0 - d1);
        const p = {
          x: vIn[0].x + t * (vIn[1].x - vIn[0].x),
          y: vIn[0].y + t * (vIn[1].y - vIn[0].y),
        };
        if (d0 > 0) p.fp = Object.assign({}, vIn[0].fp, { in1: edge, in2: 0 });
        else p.fp = Object.assign({}, vIn[1].fp, { out1: edge, out2: 0 });
        out.push(p);
      }
      return out;
    };
    const incident = (hx, hy, px, py, R, nx, ny) => {
      const [lx, ly] = mulRTV(R, nx, ny);
      const n = [-lx, -ly];
      let c;
      if (Math.abs(n[0]) > Math.abs(n[1])) {
        c =
          n[0] > 0
            ? [
                { x: hx, y: -hy, fp: { in1: 0, out1: 0, in2: 3, out2: 4 } },
                { x: hx, y: hy, fp: { in1: 0, out1: 0, in2: 4, out2: 1 } },
              ]
            : [
                { x: -hx, y: hy, fp: { in1: 0, out1: 0, in2: 1, out2: 2 } },
                { x: -hx, y: -hy, fp: { in1: 0, out1: 0, in2: 2, out2: 3 } },
              ];
      } else {
        c =
          n[1] > 0
            ? [
                { x: hx, y: hy, fp: { in1: 0, out1: 0, in2: 4, out2: 1 } },
                { x: -hx, y: hy, fp: { in1: 0, out1: 0, in2: 1, out2: 2 } },
              ]
            : [
                { x: -hx, y: -hy, fp: { in1: 0, out1: 0, in2: 2, out2: 3 } },
                { x: hx, y: -hy, fp: { in1: 0, out1: 0, in2: 3, out2: 4 } },
              ];
      }
      return c.map((v) => {
        const [wx, wy] = mulRV(R, v.x, v.y);
        return { x: px + wx, y: py + wy, fp: v.fp };
      });
    };
    const fpKey = (fp, flip) =>
      flip ? fp.in2 | (fp.out2 << 4) | (fp.in1 << 8) | (fp.out1 << 12) : fp.in1 | (fp.out1 << 4) | (fp.in2 << 8) | (fp.out2 << 12);

    // Box–Box mit Radius: Kapseln sind „Boxen“ ohne Dicke plus Rundung (wie in Box2D)
    const boxBox = (A, B) => {
      const ra = A.cr || 0;
      const rb = B.cr || 0;
      const rs = ra + rb;
      const RA = rot(A.a);
      const RB = rot(B.a);
      const dpx = B.x - A.x;
      const dpy = B.y - A.y;
      const dA = mulRTV(RA, dpx, dpy);
      const dB = mulRTV(RB, dpx, dpy);
      // C = RA^T * RB
      const c11 = RA.c * RB.c + RA.s * RB.s;
      const c21 = -RA.s * RB.c + RA.c * RB.s;
      const c12 = -RA.c * RB.s + RA.s * RB.c;
      const c22 = RA.s * RB.s + RA.c * RB.c;
      const a11 = Math.abs(c11);
      const a12 = Math.abs(c12);
      const a21 = Math.abs(c21);
      const a22 = Math.abs(c22);
      const faX = Math.abs(dA[0]) - A.chw - (a11 * B.chw + a12 * B.chh);
      const faY = Math.abs(dA[1]) - A.chh - (a21 * B.chw + a22 * B.chh);
      if (faX > rs || faY > rs) return [];
      const fbX = Math.abs(dB[0]) - (a11 * A.chw + a21 * A.chh) - B.chw;
      const fbY = Math.abs(dB[1]) - (a12 * A.chw + a22 * A.chh) - B.chh;
      if (fbX > rs || fbY > rs) return [];

      const RT = 0.95;
      const AT = 0.01;
      let axis = 0;
      let sep = faX;
      let n = dA[0] > 0 ? [RA.c, RA.s] : [-RA.c, -RA.s];
      if (faY > RT * sep + AT * A.chh) {
        axis = 1;
        sep = faY;
        n = dA[1] > 0 ? [-RA.s, RA.c] : [RA.s, -RA.c];
      }
      if (fbX > RT * sep + AT * B.chw) {
        axis = 2;
        sep = fbX;
        n = dB[0] > 0 ? [RB.c, RB.s] : [-RB.c, -RB.s];
      }
      if (fbY > RT * sep + AT * B.chh) {
        axis = 3;
        sep = fbY;
        n = dB[1] > 0 ? [-RB.s, RB.c] : [RB.s, -RB.c];
      }

      let fn;
      let front;
      let sn;
      let negSide;
      let posSide;
      let negEdge;
      let posEdge;
      let inc;
      if (axis === 0) {
        fn = n;
        front = A.x * fn[0] + A.y * fn[1] + A.chw;
        sn = [-RA.s, RA.c];
        const side = A.x * sn[0] + A.y * sn[1];
        negSide = -side + A.chh;
        posSide = side + A.chh;
        negEdge = 3;
        posEdge = 1;
        inc = incident(B.chw, B.chh, B.x, B.y, RB, fn[0], fn[1]);
      } else if (axis === 1) {
        fn = n;
        front = A.x * fn[0] + A.y * fn[1] + A.chh;
        sn = [RA.c, RA.s];
        const side = A.x * sn[0] + A.y * sn[1];
        negSide = -side + A.chw;
        posSide = side + A.chw;
        negEdge = 2;
        posEdge = 4;
        inc = incident(B.chw, B.chh, B.x, B.y, RB, fn[0], fn[1]);
      } else if (axis === 2) {
        fn = [-n[0], -n[1]];
        front = B.x * fn[0] + B.y * fn[1] + B.chw;
        sn = [-RB.s, RB.c];
        const side = B.x * sn[0] + B.y * sn[1];
        negSide = -side + B.chh;
        posSide = side + B.chh;
        negEdge = 3;
        posEdge = 1;
        inc = incident(A.chw, A.chh, A.x, A.y, RA, fn[0], fn[1]);
      } else {
        fn = [-n[0], -n[1]];
        front = B.x * fn[0] + B.y * fn[1] + B.chh;
        sn = [RB.c, RB.s];
        const side = B.x * sn[0] + B.y * sn[1];
        negSide = -side + B.chw;
        posSide = side + B.chw;
        negEdge = 2;
        posEdge = 4;
        inc = incident(A.chw, A.chh, A.x, A.y, RA, fn[0], fn[1]);
      }
      const cp1 = clip(inc, -sn[0], -sn[1], negSide, negEdge);
      if (cp1.length < 2) return [];
      const cp2 = clip(cp1, sn[0], sn[1], posSide, posEdge);
      if (cp2.length < 2) return [];
      const out = [];
      for (let i = 0; i < 2; i++) {
        const s = fn[0] * cp2[i].x + fn[1] * cp2[i].y - front;
        if (s <= rs) {
          // Kontaktpunkt mittig zwischen den beiden Oberflächen
          const rRef = axis >= 2 ? rb : ra;
          const rInc = axis >= 2 ? ra : rb;
          const k = (s + rRef + rInc) / 2;
          out.push({
            sep: s - rs,
            nx: n[0],
            ny: n[1],
            px: cp2[i].x - k * fn[0],
            py: cp2[i].y - k * fn[1],
            key: fpKey(cp2[i].fp, axis >= 2),
          });
        }
      }
      return out;
    };

    /* ---------- Kollision mit Kreisen ---------- */
    const circleCircle = (A, B) => {
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const d = Math.hypot(dx, dy);
      const rs = A.r + B.r;
      if (d >= rs) return [];
      const nx = d > 1e-6 ? dx / d : 0;
      const ny = d > 1e-6 ? dy / d : 1;
      return [{ sep: d - rs, nx, ny, px: A.x + nx * A.r, py: A.y + ny * A.r, key: 1 }];
    };
    // Kreis C gegen Box X; Normale zeigt von C zu X
    const circleBoxRaw = (C, X) => {
      const R = rot(X.a);
      const [lx, ly] = mulRTV(R, C.x - X.x, C.y - X.y);
      const cx = Math.max(-X.hw, Math.min(X.hw, lx));
      const cy = Math.max(-X.hh, Math.min(X.hh, ly));
      let nlx;
      let nly;
      let dist;
      let qx = cx;
      let qy = cy;
      if (cx === lx && cy === ly) {
        // Mittelpunkt in der Box: an der nächsten Seite heraus
        const ex = X.hw - Math.abs(lx);
        const ey = X.hh - Math.abs(ly);
        if (ex < ey) {
          nlx = lx > 0 ? 1 : -1;
          nly = 0;
          qx = nlx * X.hw;
          dist = -ex;
        } else {
          nlx = 0;
          nly = ly > 0 ? 1 : -1;
          qy = nly * X.hh;
          dist = -ey;
        }
      } else {
        const dx = lx - cx;
        const dy = ly - cy;
        dist = Math.hypot(dx, dy);
        if (dist >= C.r) return [];
        nlx = dx / dist;
        nly = dy / dist;
      }
      // Normale von der Box zum Kreis (lokal) → Welt, dann umdrehen (Kreis → Box)
      const [nwx, nwy] = mulRV(R, nlx, nly);
      const [qwx, qwy] = mulRV(R, qx, qy);
      return [{ sep: dist - C.r, nx: -nwx, ny: -nwy, px: X.x + qwx, py: X.y + qwy, key: 2 }];
    };
    /* ---------- Kapseln (Pillen-Form: runde Tags, Buttons) ---------- */
    // Mittellinie der Kapsel: entlang der langen Seite, Radius = halbe kurze Seite
    const seg = (C) => {
      const R = rot(C.a);
      const along = C.hw >= C.hh;
      const L = Math.abs(C.hw - C.hh);
      const [dx, dy] = along ? [R.c * L, R.s * L] : [-R.s * L, R.c * L];
      return { x1: C.x - dx, y1: C.y - dy, x2: C.x + dx, y2: C.y + dy, r: Math.min(C.hw, C.hh) };
    };
    const closest = (px, py, s) => {
      const dx = s.x2 - s.x1;
      const dy = s.y2 - s.y1;
      const ll = dx * dx + dy * dy;
      const t = ll > 1e-9 ? Math.max(0, Math.min(1, ((px - s.x1) * dx + (py - s.y1) * dy) / ll)) : 0;
      return [s.x1 + t * dx, s.y1 + t * dy];
    };
    // Punkt (mit Radius pr) gegen Kapsel; Normale vom Punkt zur Kapsel
    const pointCap = (px, py, pr, s, key) => {
      const [qx, qy] = closest(px, py, s);
      let dx = qx - px;
      let dy = qy - py;
      const d = Math.hypot(dx, dy);
      const sep = d - pr - s.r;
      if (sep >= 0) return null;
      if (d > 1e-6) {
        dx /= d;
        dy /= d;
      } else {
        dx = 0;
        dy = 1;
      }
      return { sep, nx: dx, ny: dy, px: px + dx * pr, py: py + dy * pr, key };
    };
    const flipC = (cs) => cs.map((c) => Object.assign(c, { nx: -c.nx, ny: -c.ny }));
    // Kreis A gegen Kapsel B
    const circleCap = (A, B) => {
      const c = pointCap(A.x, A.y, A.r, seg(B), 16);
      return c ? [c] : [];
    };

    // Runde Enden einer Kapsel als Kreise gegen das andere Teil (fängt ab, was das
    // Clipping der Box-Methode an den Enden abschneidet)
    const capEnds = (A, B) => {
      const cands = [];
      const ends = (C, O, flip, k) => {
        if (C.shape !== 'capsule') return;
        const s = seg(C);
        [
          [s.x1, s.y1],
          [s.x2, s.y2],
        ].forEach(([x, y], i) => {
          const c = O.shape === 'capsule' ? pointCap(x, y, s.r, seg(O), k + i) : circleBoxRaw({ x, y, r: s.r }, O)[0];
          if (!c) return;
          c.key = k + i;
          cands.push(flip ? flipC([c])[0] : c);
        });
      };
      ends(A, B, false, 31);
      ends(B, A, true, 33);
      cands.sort((a, b) => a.sep - b.sep);
      const out = [];
      for (const c of cands) if (out.length < 2 && out.every((o) => Math.hypot(o.px - c.px, o.py - c.py) > 2)) out.push(c);
      return out;
    };
    const collide = (A, B) => {
      const sa = A.shape;
      const sb = B.shape;
      if (sa !== 'circle' && sb !== 'circle') {
        const cs = boxBox(A, B); // Box und Kapsel
        return cs.length || (sa !== 'capsule' && sb !== 'capsule') ? cs : capEnds(A, B);
      }
      if (sa === 'circle' && sb === 'circle') return circleCircle(A, B);
      if (sa === 'capsule') return flipC(circleCap(B, A));
      if (sb === 'capsule') return circleCap(A, B);
      if (sa === 'circle') return circleBoxRaw(A, B);
      return flipC(circleBoxRaw(B, A));
    };

    /* ---------- Welt ---------- */
    const world = (opt) => {
      const W = {
        bodies: [],
        arbiters: new Map(),
        gx: 0,
        gy: 0,
        air: 0,
        angDamp: 0.4,
        iterations: opt.iterations || 10,
      };
      W.add = (b) => (W.bodies.push(b), b);
      W.remove = (b) => {
        const i = W.bodies.indexOf(b);
        if (i >= 0) W.bodies.splice(i, 1);
        for (const k of W.arbiters.keys()) {
          const ar = W.arbiters.get(k);
          if (ar.a === b || ar.b === b) W.arbiters.delete(k);
        }
      };

      const broad = () => {
        const bs = W.bodies;
        const seen = new Set();
        for (let i = 0; i < bs.length; i++) {
          const A = bs[i];
          const rA = bound(A);
          for (let j = i + 1; j < bs.length; j++) {
            const B = bs[j];
            if (A.static && B.static) continue;
            // Wände sind lang: für sie keine Kreis-Hülle, sondern direkt testen
            if (!A.static && !B.static) {
              const rr = rA + bound(B);
              const dx = A.x - B.x;
              const dy = A.y - B.y;
              if (dx * dx + dy * dy > rr * rr) continue;
            }
            const [b1, b2] = A.id < B.id ? [A, B] : [B, A];
            const key = b1.id + ':' + b2.id;
            const cs = collide(b1, b2);
            if (cs.length) {
              seen.add(key);
              const old = W.arbiters.get(key);
              const fr = Math.sqrt(b1.friction * b2.friction);
              const bo = Math.max(b1.bounce, b2.bounce);
              if (old) {
                // Warm-Starting: Impulse gleicher Kontaktpunkte übernehmen
                cs.forEach((c) => {
                  const o = old.cs.find((x) => x.key === c.key);
                  c.Pn = o ? o.Pn : 0;
                  c.Pt = o ? o.Pt : 0;
                });
                old.cs = cs;
                old.fr = fr;
                old.bo = bo;
              } else {
                cs.forEach((c) => (c.Pn = c.Pt = 0));
                W.arbiters.set(key, { a: b1, b: b2, cs, fr, bo });
              }
            }
          }
        }
        for (const k of W.arbiters.keys()) if (!seen.has(k)) W.arbiters.delete(k);
      };

      const preStep = (ar, idt) => {
        const A = ar.a;
        const B = ar.b;
        for (const c of ar.cs) {
          const r1x = c.px - A.x;
          const r1y = c.py - A.y;
          const r2x = c.px - B.x;
          const r2y = c.py - B.y;
          const rn1 = r1x * c.nx + r1y * c.ny;
          const rn2 = r2x * c.nx + r2y * c.ny;
          const kN = A.im + B.im + A.iI * (r1x * r1x + r1y * r1y - rn1 * rn1) + B.iI * (r2x * r2x + r2y * r2y - rn2 * rn2);
          c.mN = 1 / kN;
          const tx = c.ny;
          const ty = -c.nx;
          const rt1 = r1x * tx + r1y * ty;
          const rt2 = r2x * tx + r2y * ty;
          const kT = A.im + B.im + A.iI * (r1x * r1x + r1y * r1y - rt1 * rt1) + B.iI * (r2x * r2x + r2y * r2y - rt2 * rt2);
          c.mT = 1 / kT;
          c.bias = -BIAS * idt * Math.min(0, c.sep + ALLOWED_PEN);
          // Abprallen: Anteil der Aufprallgeschwindigkeit (vor allen Impulsen gemessen) zurückgeben
          if (c.vn0 < -BOUNCE_MIN && ar.bo > 0) c.bias = Math.max(c.bias, -ar.bo * c.vn0);
          c.r1x = r1x;
          c.r1y = r1y;
          c.r2x = r2x;
          c.r2y = r2y;
          // Warm-Starting
          const Px = c.Pn * c.nx + c.Pt * tx;
          const Py = c.Pn * c.ny + c.Pt * ty;
          A.vx -= A.im * Px;
          A.vy -= A.im * Py;
          A.w -= A.iI * (r1x * Py - r1y * Px);
          B.vx += B.im * Px;
          B.vy += B.im * Py;
          B.w += B.iI * (r2x * Py - r2y * Px);
        }
      };

      const impulse = (ar) => {
        const A = ar.a;
        const B = ar.b;
        for (const c of ar.cs) {
          let dvx = B.vx - B.w * c.r2y - A.vx + A.w * c.r1y;
          let dvy = B.vy + B.w * c.r2x - A.vy - A.w * c.r1x;
          const vn = dvx * c.nx + dvy * c.ny;
          let dPn = c.mN * (-vn + c.bias);
          const Pn0 = c.Pn;
          c.Pn = Math.max(Pn0 + dPn, 0);
          dPn = c.Pn - Pn0;
          let Px = dPn * c.nx;
          let Py = dPn * c.ny;
          A.vx -= A.im * Px;
          A.vy -= A.im * Py;
          A.w -= A.iI * (c.r1x * Py - c.r1y * Px);
          B.vx += B.im * Px;
          B.vy += B.im * Py;
          B.w += B.iI * (c.r2x * Py - c.r2y * Px);

          dvx = B.vx - B.w * c.r2y - A.vx + A.w * c.r1y;
          dvy = B.vy + B.w * c.r2x - A.vy - A.w * c.r1x;
          const tx = c.ny;
          const ty = -c.nx;
          const vt = dvx * tx + dvy * ty;
          let dPt = c.mT * -vt;
          const maxPt = ar.fr * c.Pn;
          const Pt0 = c.Pt;
          c.Pt = Math.max(-maxPt, Math.min(Pt0 + dPt, maxPt));
          dPt = c.Pt - Pt0;
          Px = dPt * tx;
          Py = dPt * ty;
          A.vx -= A.im * Px;
          A.vy -= A.im * Py;
          A.w -= A.iI * (c.r1x * Py - c.r1y * Px);
          B.vx += B.im * Px;
          B.vy += B.im * Py;
          B.w += B.iI * (c.r2x * Py - c.r2y * Px);
        }
      };

      W.step = (dt) => {
        const idt = 1 / dt;
        broad();
        const damp = 1 / (1 + dt * W.air);
        for (const b of W.bodies) {
          if (b.static || b.held) continue;
          b.vx = (b.vx + dt * W.gx) * damp;
          b.vy = (b.vy + dt * W.gy) * damp;
          b.w *= 1 / (1 + dt * (W.air + W.angDamp)); // leichte Dreh-Dämpfung
        }
        const ars = [...W.arbiters.values()];
        // Aufprallgeschwindigkeit messen, bevor irgendein Impuls wirkt (sonst sieht ein
        // ruhender Stapel wegen der Stützkräfte wie ein Aufprall aus und hüpft)
        for (const ar of ars) {
          const A = ar.a;
          const B = ar.b;
          for (const c of ar.cs) {
            const dvx = B.vx - B.w * (c.py - B.y) - A.vx + A.w * (c.py - A.y);
            const dvy = B.vy + B.w * (c.px - B.x) - A.vy - A.w * (c.px - A.x);
            c.vn0 = dvx * c.nx + dvy * c.ny;
          }
        }
        for (const ar of ars) preStep(ar, idt);
        for (let i = 0; i < W.iterations; i++) for (const ar of ars) impulse(ar);
        for (const b of W.bodies) {
          if (b.static) continue;
          b.x += dt * b.vx;
          b.y += dt * b.vy;
          b.a += dt * b.w;
        }
      };
      // Bewegungsenergie (für „alles liegt still“)
      W.energy = () => {
        let e = 0;
        for (const b of W.bodies) if (!b.static) e = Math.max(e, b.vx * b.vx + b.vy * b.vy + b.w * b.w * 400);
        return e;
      };
      return W;
    };

    return { body, world, setMass };
  })();

  /* ------------------------------------------------------------------ */
  /* data-physics="fall": Kinder des Elements werden zu Körpern          */
  const PHYS_MODES = {
    // gravity: Richtung (1 runter, -1 hoch, 0 aus) · walls: welche Wände · spawn: woher
    fall: { g: 1, walls: 'lrb', spawn: 'top', bounce: 0.25, friction: 0.5, air: 0.05 },
    rise: { g: -1, walls: 'lrt', spawn: 'bottom', bounce: 0.25, friction: 0.5, air: 0.05 },
    bounce: { g: 0, walls: 'lrtb', spawn: 'inside', bounce: 1, friction: 0, air: 0 },
    'fly-out': { g: 0, walls: '', spawn: 'center', bounce: 0.5, friction: 0.2, air: 0 },
  };
  const physics = (el) => {
    if (el._wfp) el._wfp.destroy();
    const ds = el.dataset;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mode = (el.getAttribute('data-physics') || 'fall').trim().toLowerCase() || 'fall';
    const M = PHYS_MODES[mode];
    if (!M) {
      issue(el, `Modus "${mode}" unbekannt. Möglich: ${Object.keys(PHYS_MODES).join(', ')}.`);
      return;
    }
    const f = (v, d) => {
      const n = parseFloat(v);
      return isFinite(n) ? n : d;
    };
    const on = (v, d) => (v === undefined ? d : v !== 'false' && v !== '0');
    const mobile = matchMedia('(max-width: 767px)').matches;
    const opt = {
      gravity: f(ds.physicsGravity, 1) * 2400 * M.g,
      bounce: Math.min(1, Math.max(0, f(ds.physicsBounce, M.bounce))),
      friction: Math.max(0, f(ds.physicsFriction, M.friction)),
      air: Math.max(0, f(ds.physicsAir, M.air)),
      density: Math.max(0.05, f(ds.physicsDensity, 1)),
      speed: f(ds.physicsSpeed, mode === 'fly-out' ? 600 : 320),
      rotate: on(ds.physicsRotate, true),
      drag: on(ds.physicsDrag, false),
      loop: on(ds.physicsLoop, false),
      start: (ds.physicsStart || 'view').toLowerCase(),
      spawn: (ds.physicsSpawn || M.spawn).toLowerCase(),
      delay: f(ds.physicsDelay, 0),
      pause: f(ds.physicsPause, 2), // Loop: so lange liegt der Stapel, bevor er neu fällt
    };
    // Anzahl: Standard = alle Kinder; mehr → Kinder werden geklont. Auf dem Handy optional weniger
    const kids = [...el.children].filter((c) => !c.matches('script, style, template'));
    if (!kids.length) return issue(el, 'Im Element liegen keine Kinder, die fallen könnten.');
    let count = Math.round(f(mobile && ds.physicsCountMobile ? ds.physicsCountMobile : ds.physicsCount, kids.length));
    count = Math.max(1, Math.min(count, 300));
    const rate = f(ds.physicsRate, mode === 'fall' || mode === 'rise' ? Math.max(6, count / 1.5) : 0); // Teile pro Sekunde, 0 = alle auf einmal

    el.classList.add('wfp-world');
    const cs = getComputedStyle(el);
    if (cs.position === 'static') el.style.position = 'relative';

    // Körper-Elemente: Originale + Klone (Klone sind für Screenreader unsichtbar)
    const els = kids.slice(0, count);
    for (let i = kids.length; i < count; i++) {
      const c = kids[i % kids.length].cloneNode(true);
      c.removeAttribute('id');
      c.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
      c.setAttribute('aria-hidden', 'true');
      c.setAttribute('data-wfp-clone', '');
      c.querySelectorAll('a, button, input, select, textarea, [tabindex]').forEach((n) => n.setAttribute('tabindex', '-1'));
      el.appendChild(c);
      els.push(c);
    }
    kids.slice(count).forEach((k) => (k.style.display = 'none'));
    els.forEach((e) => e.classList.add('wfp-body'));
    if (el.clientHeight < 40) {
      issue(el, 'Das Element hat keine Höhe. Gib ihm eine feste Höhe (z. B. 100vh); vorerst 400px.');
      el.style.minHeight = '400px';
    }

    const W = Phys.world({});
    W.gy = opt.gravity;
    W.air = opt.air;
    if (mode === 'bounce') W.angDamp = 0;
    let width = el.clientWidth;
    let height = el.clientHeight;
    let walls = [];
    let floorOpen = false;
    const T = 400; // Wanddicke
    const buildWalls = () => {
      walls.forEach((w) => W.remove(w));
      walls = [];
      const big = Math.max(width, height) * 4 + 2000;
      const add = (x, y, hw, hh) => walls.push(W.add(Phys.body({ static: true, x, y, hw, hh, friction: opt.friction, bounce: opt.bounce })));
      const ws = M.walls;
      if (ws.includes('l')) add(-T, height / 2, T, big);
      if (ws.includes('r')) add(width + T, height / 2, T, big);
      if (ws.includes('b') && !floorOpen) add(width / 2, height + T, big, T);
      if (ws.includes('t') && !floorOpen) add(width / 2, -T, big, T);
    };

    // Messen: Größe und Form (Kreis, wenn rund und quadratisch)
    const measure = (e) => {
      const w = e.offsetWidth;
      const h = e.offsetHeight;
      const rs = getComputedStyle(e).borderTopLeftRadius || '0';
      const r = /%$/.test(rs) ? (parseFloat(rs) / 100) * Math.min(w, h) : parseFloat(rs) || 0;
      const round = r >= Math.min(w, h) / 2 - 1;
      // rund + quadratisch = Kreis, rund + länglich = Kapsel (Pille), sonst Rechteck
      const shape = round ? (Math.abs(w - h) <= 2 ? 'circle' : 'capsule') : 'box';
      return { w, h, shape };
    };
    const bodies = els.map((e) => {
      const s = measure(e);
      const b = Phys.body({
        shape: s.shape,
        hw: s.w / 2,
        hh: s.h / 2,
        r: s.w / 2,
        friction: opt.friction,
        bounce: opt.bounce,
        density: f(e.dataset.physicsDensity, opt.density),
        noRotate: !opt.rotate,
        data: { el: e, w: s.w, h: s.h, live: false },
      });
      return b;
    });

    const rnd = (a, b) => a + Math.random() * (b - a);
    const place = (b, i) => {
      const { w, h } = b.data;
      const ext = Math.max(w, h) / 2;
      const sp = opt.spawn;
      b.a = opt.rotate ? rnd(-0.4, 0.4) : 0;
      b.w = 0;
      b.vx = b.vy = 0;
      if (sp === 'top' || sp === 'bottom') {
        // freie Stelle am Rand suchen, damit nichts ineinander startet
        let x = rnd(ext, Math.max(ext, width - ext));
        for (let t = 0; t < 8; t++) {
          const busy = bodies.some((o) => o !== b && o.data.live && Math.abs(o.x - x) < ext + Math.max(o.data.w, o.data.h) / 2 && (sp === 'top' ? o.y < ext * 2 : o.y > height - ext * 2));
          if (!busy) break;
          x = rnd(ext, Math.max(ext, width - ext));
        }
        b.x = x;
        b.y = sp === 'top' ? -ext - 4 : height + ext + 4;
        if (!rate) b.y += (sp === 'top' ? -1 : 1) * i * (ext * 1.2 + 10);
        b.vy = (sp === 'top' ? 1 : -1) * rnd(0, 120);
      } else if (sp === 'center') {
        b.x = width / 2 + rnd(-20, 20);
        b.y = height / 2 + rnd(-20, 20);
      } else {
        b.x = rnd(ext, width - ext);
        b.y = rnd(ext, height - ext);
      }
      if (mode === 'bounce' || mode === 'fly-out') {
        const ang = rnd(0, Math.PI * 2);
        const v = opt.speed * rnd(0.6, 1.2);
        b.vx = Math.cos(ang) * v;
        b.vy = Math.sin(ang) * v;
        if (opt.rotate) b.w = rnd(-2, 2);
      }
    };
    const render = (b) => {
      const { el: e, w, h } = b.data;
      e.style.transform = `translate3d(${(b.x - w / 2).toFixed(2)}px,${(b.y - h / 2).toFixed(2)}px,0) rotate(${b.a.toFixed(4)}rad)`;
    };
    const hide = (b) => {
      b.data.el.style.visibility = 'hidden';
    };
    const spawn = (b, i) => {
      place(b, i);
      b.data.live = true;
      b.data.el.style.visibility = '';
      W.add(b);
      render(b);
    };
    bodies.forEach(hide);
    el.classList.add('wfp-ready');

    // Ohne Bewegung: Endzustand sofort zeigen
    const settleNow = () => {
      buildWalls();
      bodies.forEach((b, i) => {
        place(b, i);
        if (mode === 'bounce' || mode === 'fly-out') {
          b.vx = b.vy = b.w = 0;
          b.x = rnd(b.data.w / 2, width - b.data.w / 2);
          b.y = rnd(b.data.h / 2, height - b.data.h / 2);
        }
        b.data.live = true;
        b.data.el.style.visibility = '';
        W.add(b);
      });
      if (M.g) for (let i = 0; i < 900 && (i < 60 || W.energy() > 4); i++) W.step(1 / 60);
      bodies.forEach(render);
    };

    /* ---------- Schleife ---------- */
    let raf = 0;
    let last = 0;
    let acc = 0;
    let running = false;
    let started = false;
    let visible = false;
    let spawnAcc = 0;
    let spawned = 0;
    let quiet = 0;
    let loopWait = 0;
    let settled = 0; // Zeit, seit alle Teile erzeugt sind
    const DT = 1 / 60;
    const frame = (t) => {
      raf = 0;
      if (!running) return;
      const dt = Math.min(0.05, last ? (t - last) / 1000 : DT);
      last = t;
      // nach und nach erzeugen
      if (spawned < bodies.length) {
        if (!rate) while (spawned < bodies.length) spawn(bodies[spawned], spawned++);
        else {
          spawnAcc += dt * rate;
          while (spawnAcc >= 1 && spawned < bodies.length) {
            spawn(bodies[spawned], spawned++);
            spawnAcc -= 1;
          }
        }
      }
      acc += dt;
      while (acc >= DT) {
        if (drag.b) {
          // gegriffenes Teil folgt dem Finger, Tempo bleibt beim Loslassen erhalten
          const b = drag.b;
          b.vx = (drag.x - drag.ox - b.x) * 18;
          b.vy = (drag.y - drag.oy - b.y) * 18;
          b.w *= 0.8;
        }
        if (mode === 'bounce') {
          // Tempo halten: ohne Reibung verlieren die Teile sonst langsam Schwung
          for (const b of bodies) {
            if (!b.data.live || b.held) continue;
            const sp = Math.hypot(b.vx, b.vy);
            if (sp < 1) {
              const ang = rnd(0, Math.PI * 2);
              b.vx = Math.cos(ang);
              b.vy = Math.sin(ang);
              continue;
            }
            const k = 1 + ((opt.speed - sp) / sp) * Math.min(1, DT * 1.5);
            b.vx *= k;
            b.vy *= k;
          }
        }
        W.step(DT);
        acc -= DT;
      }
      // fly-out: draußen? weg bzw. neu
      if (mode === 'fly-out' || floorOpen) {
        for (const b of bodies) {
          if (!b.data.live) continue;
          const ext = Math.max(b.data.w, b.data.h);
          if (b.x < -ext || b.x > width + ext || b.y < -ext * 2 || b.y > height + ext * 2) {
            b.data.live = false;
            W.remove(b);
            hide(b);
            if (mode === 'fly-out' && opt.loop) setTimeout(() => running && spawn(b, 0), rnd(100, 1500));
          }
        }
        if (floorOpen && bodies.every((b) => !b.data.live)) {
          // Durchgang fertig: Boden schließen, von vorn
          floorOpen = false;
          settled = 0;
          buildWalls();
          spawned = 0;
          spawnAcc = 0;
        }
      }
      bodies.forEach((b) => b.data.live && render(b));

      // Ruhe erkennen: Schleife anhalten (spart Akku), bei fall/rise mit loop neu starten
      const idle = spawned >= bodies.length && !drag.b && mode !== 'bounce' && (W.energy() < 9 || (mode === 'fly-out' && bodies.every((b) => !b.data.live)));
      quiet = idle ? quiet + dt : 0;
      settled = spawned >= bodies.length && !floorOpen ? settled + dt : 0;
      // Loop: wenn alles liegt (spätestens nach 6 s, falls noch etwas langsam rollt)
      if (opt.loop && M.g && (quiet > 0.5 || settled > 6) && !floorOpen) {
        loopWait += dt;
        if (loopWait > opt.pause) {
          loopWait = 0;
          floorOpen = true;
          buildWalls();
          bodies.forEach((b) => (b.vy += M.g * 50));
        }
      } else loopWait = 0;
      if (quiet > 1 && !opt.loop) return stop();
      raf = requestAnimationFrame(frame);
    };
    const run = () => {
      if (running || !started || !visible || document.hidden) return;
      running = true;
      last = 0;
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      running = false;
      quiet = 0;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    };
    const wake = () => {
      quiet = 0;
      run();
    };
    const begin = () => {
      if (started) return;
      started = true;
      buildWalls();
      setTimeout(wake, opt.delay * 1000);
    };

    /* ---------- Greifen und werfen ---------- */
    const drag = { b: null, x: 0, y: 0, ox: 0, oy: 0, moved: false };
    const pt = (e) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const down = (e) => {
      const target = e.target.closest('.wfp-body');
      const b = target && bodies.find((o) => o.data.el === target);
      if (!b || !b.data.live) return;
      e.preventDefault();
      const [x, y] = pt(e);
      Object.assign(drag, { b, x, y, ox: x - b.x, oy: y - b.y, moved: false });
      b.held = true;
      target.setPointerCapture(e.pointerId);
      wake();
    };
    const move = (e) => {
      if (!drag.b) return;
      const [x, y] = pt(e);
      if (Math.abs(x - drag.x) + Math.abs(y - drag.y) > 3) drag.moved = true;
      drag.x = x;
      drag.y = y;
    };
    const up = () => {
      if (!drag.b) return;
      drag.b.held = false;
      drag.b = null;
    };
    // Klick auf einen Link nur, wenn nicht gezogen wurde
    const click = (e) => {
      if (drag.moved) {
        e.preventDefault();
        e.stopPropagation();
        drag.moved = false;
      }
    };
    if (opt.drag && !reduce) {
      el.classList.add('wfp-drag');
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointermove', move);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('click', click, true);
    }

    /* ---------- Start, Sichtbarkeit, Größe ---------- */
    const io = new IntersectionObserver(
      (es) => {
        visible = es[0].isIntersecting;
        if (visible && opt.start === 'view') begin();
        if (visible) run();
        else stop();
      },
      { threshold: opt.start === 'view' ? 0.25 : 0 }
    );
    const onVis = () => (document.hidden ? stop() : run());
    const ro = new ResizeObserver(() => {
      const nw = el.clientWidth;
      const nh = el.clientHeight;
      if (nw === width && nh === height) return;
      width = nw;
      height = nh;
      if (!started) return;
      buildWalls();
      // Teile, die jetzt draußen wären, wieder hineinschieben
      bodies.forEach((b) => {
        if (!b.data.live) return;
        b.x = Math.min(Math.max(b.x, b.data.w / 2), width - b.data.w / 2);
        if (M.walls.includes('b')) b.y = Math.min(b.y, height - b.data.h / 2);
        if (M.walls.includes('t')) b.y = Math.max(b.y, b.data.h / 2);
        render(b);
      });
      wake();
    });

    if (reduce) {
      settleNow();
    } else {
      io.observe(el);
      document.addEventListener('visibilitychange', onVis);
      ro.observe(el);
      if (opt.start === 'load') begin();
      if (opt.start === 'click') el.addEventListener('click', begin, { once: true });
    }

    const api = {
      el,
      world: W,
      bodies,
      play: () => (begin(), wake()),
      pause: stop,
      // alles neu: wieder einwerfen
      reset: () => {
        bodies.forEach((b) => {
          if (b.data.live) W.remove(b);
          b.data.live = false;
          hide(b);
        });
        floorOpen = false;
        buildWalls();
        spawned = 0;
        spawnAcc = 0;
        wake();
      },
      // kleiner Stoß in alle Richtungen
      shake: (power = 1) => {
        bodies.forEach((b) => {
          if (!b.data.live) return;
          b.vx += rnd(-1, 1) * 600 * power;
          b.vy += -M.g * rnd(300, 800) * power || rnd(-1, 1) * 600 * power;
          if (opt.rotate) b.w += rnd(-4, 4) * power;
        });
        wake();
      },
      destroy: () => {
        stop();
        io.disconnect();
        ro.disconnect();
        document.removeEventListener('visibilitychange', onVis);
        el.removeEventListener('pointerdown', down);
        el.removeEventListener('pointermove', move);
        el.removeEventListener('pointerup', up);
        el.removeEventListener('pointercancel', up);
        el.removeEventListener('click', click, true);
        el.querySelectorAll('[data-wfp-clone]').forEach((c) => c.remove());
        kids.forEach((k) => {
          k.classList.remove('wfp-body');
          k.style.transform = k.style.visibility = k.style.display = '';
        });
        el.classList.remove('wfp-world', 'wfp-ready', 'wfp-drag');
        delete el._wfp;
      },
    };
    el._wfp = api;
    return api;
  };

  // Start: erst messen, wenn die Schriften geladen sind (sonst stimmen die Größen von Text-Tags nicht)
  const init = (scope) => {
    const root = scope && scope.querySelectorAll ? scope : document;
    const els = [...root.querySelectorAll('[data-physics]')];
    if (root !== document && root.matches && root.matches('[data-physics]')) els.unshift(root);
    const go = () => {
      els.forEach((el) => {
        try {
          physics(el);
        } catch (e) {
          issue(el, 'Fehler: ' + e.message);
        }
      });
      if (DEBUG) console.info(`[WF Physics] v${VERSION}: ${els.length} Elemente, ${issues.length} Hinweise`);
    };
    (document.fonts ? document.fonts.ready : Promise.resolve()).then(go);
    return els.length;
  };

  window.WFPhysics = { version: VERSION, init, refresh: init, get: (el) => el && el._wfp, issues };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => init());
  else init();
})();
