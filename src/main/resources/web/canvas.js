// canvas.js: 回路図の表示と操作。部品の絵はサーバが描いた PNG を置き、配線は SVG で描く。
// 座標は Logisim の座標(格子 10)で、viewBox を動かしてパンとズームをする。

const GRID = 10;
const NS = 'http://www.w3.org/2000/svg';
const snap = (v) => Math.round(v / GRID) * GRID;
const key = (x, y) => `${x},${y}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function el(tag, attrs = {}) {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
}

function distToSeg(px, py, w) {
    const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((px - w.x1) * dx + (py - w.y1) * dy) / len2)) : 0;
    return Math.hypot(px - (w.x1 + t * dx), py - (w.y1 + t * dy));
}

/** 2 点を結ぶ配線を、水平と垂直の線分に分ける。hFirst なら水平を先に引く。 */
export function lPath(a, b, hFirst = true) {
    if (a.x === b.x || a.y === b.y) return [[a, b]];
    const m = hFirst ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
    return [[a, m], [m, b]];
}

export class CircuitView {
    /**
     * @param {HTMLElement} host
     * @param {object} o
     * @param {(ops:object[]) => Promise<any>} o.edit   編集の操作を送る
     * @param {(id:number) => void} o.poke              入力ピンを切り替える
     * @param {(id:number, kind:string, p:object) => void} o.pokeEvent  ボタンなどの部品を押す・動かす・離す
     * @param {(ids:number[], opt?:object) => void} o.onSelect
     * @param {(t:object) => void} o.onTool
     * @param {(p:{x:number,y:number}) => void} o.onCursor
     */
    constructor(host, o) {
        this.host = host;
        this.o = o;
        this.doc = { comps: [], wires: [] };
        this.view = { x: 0, y: 0, s: 2 };
        this.mode = 'edit';
        this.tool = { kind: 'select' };
        this.sel = new Set();
        this.cursor = { x: 0, y: 0 };
        this.hotEnd = null;
        this.wireFrom = null;
        this.drag = null;
        this.imgs = new Map();
        this.space = false;

        this.svg = el('svg', { class: 'sch', tabindex: '0' });
        const defs = el('defs');
        defs.innerHTML = `<pattern id="gdot" width="${GRID}" height="${GRID}" patternUnits="userSpaceOnUse"><circle class="gd" cx="0" cy="0" r="0.7"/></pattern>`;
        this.gridRect = el('rect', { fill: 'url(#gdot)' });
        this.gWires = el('g', { class: 'wires' });
        this.gComps = el('g', { class: 'comps' });
        this.gOver = el('g', { class: 'over' });
        this.svg.append(defs, this.gridRect, this.gWires, this.gComps, this.gOver);
        host.appendChild(this.svg);
        this.hint = document.createElement('div');
        this.hint.className = 'empty';
        this.hint.textContent = '左の「入力ピン」を押してから、ここを押すと置けます。ゲートと出力ピンも同じ手順で置き、端子からドラッグして配線します。';
        host.appendChild(this.hint);
        this.bind();
        new ResizeObserver(() => this.render()).observe(host);
        // 明暗を切り替えたら、部品の絵を暗い表示用(または明るい表示用)に取り直す
        new MutationObserver(() => this.render()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }

    // ---------- 状態 ----------

    setDoc(doc, { fit = false } = {}) {
        this.doc = doc;
        const ids = new Set([...doc.comps.map((c) => c.id), ...doc.wires.map((w) => w.id)]);
        const before = this.sel.size;
        for (const id of [...this.sel]) if (!ids.has(id)) this.sel.delete(id);
        if (this.sel.size !== before) this.o.onSelect?.([...this.sel]);
        if (fit) this.fit();
        this.render();
    }

    setMode(m) {
        this.mode = m;
        this.svg.dataset.mode = m;
        this.wireFrom = null;
        if (m === 'sim') this.setTool({ kind: 'select' });
        this.render();
    }

    setTool(t) {
        this.tool = t;
        this.wireFrom = null;
        this.svg.dataset.tool = t.kind;
        this.o.onTool?.(t);
        this.render();
    }

    select(ids) {
        this.sel = new Set(ids);
        this.o.onSelect?.([...this.sel]);
        this.render();
    }

    comp(id) {
        return this.doc.comps.find((c) => c.id === id);
    }

    /** 回路全体が収まるように表示する。 */
    fit() {
        const r = this.host.getBoundingClientRect();
        if (!r.width || !r.height) return;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const c of this.doc.comps) {
            const [x, y, w, h] = c.img;
            x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
        }
        for (const w of this.doc.wires) {
            x0 = Math.min(x0, w.x1, w.x2); y0 = Math.min(y0, w.y1, w.y2);
            x1 = Math.max(x1, w.x1, w.x2); y1 = Math.max(y1, w.y1, w.y2);
        }
        if (!Number.isFinite(x0)) { this.view = { x: -40, y: -40, s: 2 }; return; }
        const pad = 40;
        const s = Math.min(4, Math.max(0.3, Math.min(r.width / (x1 - x0 + 2 * pad), r.height / (y1 - y0 + 2 * pad))));
        this.view = { s, x: (x0 + x1) / 2 - r.width / s / 2, y: (y0 + y1) / 2 - r.height / s / 2 };
        this.render();
    }

    zoomBy(k, cx, cy) {
        const r = this.host.getBoundingClientRect();
        const px = cx ?? r.width / 2, py = cy ?? r.height / 2;
        const wx = this.view.x + px / this.view.s, wy = this.view.y + py / this.view.s;
        const s = Math.min(12, Math.max(0.2, this.view.s * k));
        this.view = { s, x: wx - px / s, y: wy - py / s };
        this.render();
    }

    world(e) {
        const r = this.svg.getBoundingClientRect();
        return { x: this.view.x + (e.clientX - r.left) / this.view.s, y: this.view.y + (e.clientY - r.top) / this.view.s };
    }

    // ---------- 当たり判定 ----------

    hitComp(p) {
        // 後に置いた部品を優先する
        for (let i = this.doc.comps.length - 1; i >= 0; i--) {
            const c = this.doc.comps[i];
            const [x, y, w, h] = c.bounds;
            if (p.x >= x - 2 && p.x <= x + w + 2 && p.y >= y - 2 && p.y <= y + h + 2) return c;
        }
        return null;
    }

    hitWire(p) {
        const tol = Math.max(3, 6 / this.view.s);
        let best = null, bd = tol;
        for (const w of this.doc.wires) {
            const d = distToSeg(p.x, p.y, w);
            if (d <= bd) { bd = d; best = w; }
        }
        return best;
    }

    /** カーソルの近くにある端子(部品の端か配線の端)。 */
    endAt(p) {
        const tol = Math.max(4, 8 / this.view.s);
        let best = null, bd = tol;
        const test = (x, y) => { const d = Math.hypot(p.x - x, p.y - y); if (d <= bd) { bd = d; best = { x, y }; } };
        for (const c of this.doc.comps) for (const e of c.ends) test(e.x, e.y);
        for (const w of this.doc.wires) { test(w.x1, w.y1); test(w.x2, w.y2); }
        return best;
    }

    // ---------- 入力 ----------

    bind() {
        const svg = this.svg;
        svg.addEventListener('contextmenu', (e) => e.preventDefault());

        // タッチパッド: 2 本指スクロールでパン、ピンチ(ブラウザは ctrlKey 付きの wheel で渡す)でズーム
        svg.addEventListener('wheel', (e) => {
            e.preventDefault();
            const r = svg.getBoundingClientRect();
            if (e.ctrlKey || e.metaKey) {
                // ピンチは 1 回の deltaY が小さく、マウスのホイールは大きい。どちらも同じ式で連続的に変える
                return this.zoomBy(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
            }
            const unit = e.deltaMode === 1 ? 16 : 1;
            let dx = e.deltaX * unit, dy = e.deltaY * unit;
            if (e.shiftKey && !dx) { dx = dy; dy = 0; }
            this.view.x += dx / this.view.s;
            this.view.y += dy / this.view.s;
            this.render();
        }, { passive: false });

        svg.addEventListener('pointerdown', (e) => {
            svg.focus();
            const p = this.world(e);
            const startPan = () => {
                this.drag = { pan: true, cx: e.clientX, cy: e.clientY, vx: this.view.x, vy: this.view.y };
                svg.classList.add('panning');
                svg.setPointerCapture(e.pointerId);
            };
            if (e.button === 1 || e.button === 2 || (e.button === 0 && this.space)) return startPan();
            if (e.button !== 0) return;

            const now = performance.now();
            const dbl = this.lastDown && now - this.lastDown.t < 400 && Math.hypot(e.clientX - this.lastDown.x, e.clientY - this.lastDown.y) < 6;
            this.lastDown = { t: now, x: e.clientX, y: e.clientY };

            if (this.mode === 'sim') {
                const c = this.hitComp(p);
                if (c?.pin === 'in') return this.o.poke(c.id);
                if (c?.poke) {
                    // ボタンは押している間だけ 1 になる。離すまでの動きと離した位置を同じ部品へ送る
                    this.drag = { poke: c.id };
                    svg.setPointerCapture(e.pointerId);
                    return this.o.pokeEvent(c.id, 'down', { x: Math.round(p.x), y: Math.round(p.y) });
                }
                return startPan();
            }
            const q = { x: snap(p.x), y: snap(p.y) };
            if (this.tool.kind === 'place') {
                this.o.edit([{ op: 'add', lib: this.tool.lib, tool: this.tool.tool, x: q.x, y: q.y, attrs: this.tool.attrs }], { select: true });
                if (!e.shiftKey) this.setTool({ kind: 'select' });
                return;
            }
            const end = this.endAt(p);
            if (this.tool.kind === 'wire' || (end && !this.hitCompBody(p, end))) {
                const from = end ?? q;
                if (this.tool.kind === 'wire' && this.wireFrom) {
                    this.finishWire(this.wireFrom, end ?? q);
                    // 端子で終えたら配線を終わり、何もない所で終えたらそこから続けて引く
                    this.wireFrom = end ? null : q;
                    return this.render();
                }
                this.drag = { wire: true, from, moved: false, hFirst: true };
                svg.setPointerCapture(e.pointerId);
                return this.render();
            }
            const c = this.hitComp(p);
            const w = c ? null : this.hitWire(p);
            const hit = c ?? w;
            if (hit) {
                if (dbl && c) { this.select([c.id]); this.o.onSelect?.([c.id], { focus: 'label' }); return; }
                if (e.shiftKey) {
                    if (this.sel.has(hit.id)) this.sel.delete(hit.id); else this.sel.add(hit.id);
                } else if (!this.sel.has(hit.id)) this.sel = new Set([hit.id]);
                this.o.onSelect?.([...this.sel]);
                this.drag = { move: true, start: q, dx: 0, dy: 0 };
                svg.setPointerCapture(e.pointerId);
            } else {
                if (!e.shiftKey) { this.sel.clear(); this.o.onSelect?.([]); }
                this.drag = { box: true, a: p, b: p };
                svg.setPointerCapture(e.pointerId);
            }
            this.render();
        });

        svg.addEventListener('pointermove', (e) => {
            const p = this.world(e);
            this.cursor = p;
            this.o.onCursor?.({ x: snap(p.x), y: snap(p.y) });
            const d = this.drag;
            if (d?.poke != null) return this.o.pokeEvent(d.poke, 'drag', { x: Math.round(p.x), y: Math.round(p.y) });
            if (d?.pan) {
                this.view.x = d.vx - (e.clientX - d.cx) / this.view.s;
                this.view.y = d.vy - (e.clientY - d.cy) / this.view.s;
                return this.render();
            }
            if (d?.move) {
                d.dx = snap(p.x) - d.start.x;
                d.dy = snap(p.y) - d.start.y;
                return this.render();
            }
            if (d?.box) { d.b = p; return this.render(); }
            if (d?.wire) {
                const q = { x: snap(p.x), y: snap(p.y) };
                if (q.x !== d.from.x || q.y !== d.from.y) d.moved = true;
                // 最初に大きく動いた向きを先に引く
                if (!d.dirSet && d.moved) { d.hFirst = Math.abs(q.x - d.from.x) >= Math.abs(q.y - d.from.y); d.dirSet = true; }
                return this.render();
            }
            if (this.mode === 'edit') {
                const end = this.endAt(p);
                if (key(end?.x, end?.y) !== key(this.hotEnd?.x, this.hotEnd?.y)) { this.hotEnd = end; this.render(); }
                else if (this.tool.kind !== 'select') this.render();
            }
        });

        svg.addEventListener('pointerup', (e) => {
            const d = this.drag;
            this.drag = null;
            svg.classList.remove('panning');
            if (!d) return;
            const p = this.world(e);
            if (d.poke != null) return this.o.pokeEvent(d.poke, 'up', { x: Math.round(p.x), y: Math.round(p.y) });
            if (d.move && (d.dx || d.dy)) this.finishMove(d.dx, d.dy);
            if (d.box) {
                const x0 = Math.min(d.a.x, d.b.x), x1 = Math.max(d.a.x, d.b.x);
                const y0 = Math.min(d.a.y, d.b.y), y1 = Math.max(d.a.y, d.b.y);
                if (x1 - x0 > 2 || y1 - y0 > 2) {
                    const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
                    for (const c of this.doc.comps) { const [x, y, w, h] = c.bounds; if (inside(x, y) && inside(x + w, y + h)) this.sel.add(c.id); }
                    for (const w of this.doc.wires) if (inside(w.x1, w.y1) && inside(w.x2, w.y2)) this.sel.add(w.id);
                }
                this.o.onSelect?.([...this.sel]);
            }
            if (d.wire) {
                const end = this.endAt(p);
                const q = end ?? { x: snap(p.x), y: snap(p.y) };
                if (d.moved) this.finishWire(d.from, q, d.hFirst);
                // 動かさずに離したら、2 回目の押下で終点を決める
                else { this.setTool({ kind: 'wire' }); this.wireFrom = d.from; }
            }
            this.render();
        });

        svg.addEventListener('pointerleave', () => { this.hotEnd = null; this.render(); });
        window.addEventListener('keydown', (e) => { if (e.code === 'Space' && !isTyping(e)) { this.space = true; } });
        window.addEventListener('keyup', (e) => { if (e.code === 'Space') this.space = false; });
    }

    /** 部品の上で、端子から離れた位置を押したかどうか。真なら配線を始めず、部品を掴む。 */
    hitCompBody(p, end) {
        const c = this.hitComp(p);
        if (!c) return false;
        return Math.hypot(p.x - end.x, p.y - end.y) > Math.max(3, 5 / this.view.s);
    }

    finishWire(a, b, hFirst = true) {
        if (a.x === b.x && a.y === b.y) return;
        const ops = lPath(a, b, hFirst).map(([p, q]) => ({ op: 'wire', x1: p.x, y1: p.y, x2: q.x, y2: q.y }));
        this.o.edit(ops);
    }

    /** 選んだ物を動かす。選んでいない配線の端が動く端子に接していれば、L 字に引き直して接続を保つ。 */
    finishMove(dx, dy) {
        const ops = [];
        const moving = new Set();
        for (const id of this.sel) {
            ops.push({ op: 'move', id, dx, dy });
            const c = this.comp(id);
            if (c) for (const e of c.ends) moving.add(key(e.x, e.y));
            const w = this.doc.wires.find((x) => x.id === id);
            if (w) { moving.add(key(w.x1, w.y1)); moving.add(key(w.x2, w.y2)); }
        }
        for (const w of this.doc.wires) {
            if (this.sel.has(w.id)) continue;
            const m1 = moving.has(key(w.x1, w.y1)), m2 = moving.has(key(w.x2, w.y2));
            if (!m1 && !m2) continue;
            ops.push({ op: 'remove', id: w.id });
            const a = { x: w.x1 + (m1 ? dx : 0), y: w.y1 + (m1 ? dy : 0) };
            const b = { x: w.x2 + (m2 ? dx : 0), y: w.y2 + (m2 ? dy : 0) };
            const horizontal = w.y1 === w.y2;
            for (const [p, q] of lPath(m1 ? b : a, m1 ? a : b, horizontal)) {
                if (p.x !== q.x || p.y !== q.y) ops.push({ op: 'wire', x1: p.x, y1: p.y, x2: q.x, y2: q.y });
            }
        }
        this.o.edit(ops, { keepSelection: true });
    }

    // ---------- 描画 ----------

    imgScale() {
        const need = this.view.s * (window.devicePixelRatio || 1);
        return need <= 2 ? 2 : need <= 4 ? 4 : 8;
    }

    render() {
        this.hint.hidden = this.doc.comps.length > 0 || this.doc.wires.length > 0 || this.mode !== 'edit';
        const r = this.host.getBoundingClientRect();
        const { x, y, s } = this.view;
        const W = r.width / s, H = r.height / s;
        this.svg.setAttribute('viewBox', `${x} ${y} ${W} ${H}`);
        for (const [k, v] of Object.entries({ x, y, width: W, height: H })) this.gridRect.setAttribute(k, v);
        const d = this.drag;
        const off = (id) => (d?.move && this.sel.has(id) ? [d.dx, d.dy] : [0, 0]);

        // 配線
        const P = [];
        for (const w of this.doc.wires) {
            const [ox, oy] = off(w.id);
            const cls = this.sel.has(w.id) ? 'sel' : (w.v === 'bus' ? 'vbus' : `v${w.v}`);
            P.push(`<line class="${cls}" x1="${w.x1 + ox}" y1="${w.y1 + oy}" x2="${w.x2 + ox}" y2="${w.y2 + oy}"/>`);
        }
        // 接続点の黒丸。3 本以上の配線の端が集まる点は、線どうしがつながっている
        const ends = new Map();
        for (const w of this.doc.wires) {
            const [ox, oy] = off(w.id);
            for (const k of [key(w.x1 + ox, w.y1 + oy), key(w.x2 + ox, w.y2 + oy)]) ends.set(k, (ends.get(k) ?? 0) + 1);
        }
        for (const [k, n] of ends) {
            if (n < 3) continue;
            const [jx, jy] = k.split(',');
            P.push(`<circle class="dot" cx="${jx}" cy="${jy}" r="3.2"/>`);
        }
        this.gWires.innerHTML = P.join('');

        // 部品の絵。絵を差し替えるときは、読み込みが終わってから替えて、ちらつきを防ぐ
        const sc = this.imgScale();
        const dark = document.documentElement.dataset.theme !== 'light';
        const live = new Set();
        for (const c of this.doc.comps) {
            live.add(c.id);
            const href = `/api/img?id=${c.id}&s=${sc}&rv=${c.rv}&b=${this.doc.boot}&t=${dark ? 'd' : 'l'}`;
            let node = this.imgs.get(c.id);
            if (!node) {
                node = el('image', { preserveAspectRatio: 'none' });
                node.setAttribute('href', href);
                node.dataset.href = href;
                this.gComps.appendChild(node);
                this.imgs.set(c.id, node);
            } else if (node.dataset.href !== href) {
                node.dataset.href = href;
                const pre = new Image();
                pre.onload = () => { if (node.dataset.href === href) node.setAttribute('href', href); };
                pre.src = href;
            }
            const [ix, iy, iw, ih] = c.img;
            const [ox, oy] = off(c.id);
            node.setAttribute('x', ix + ox);
            node.setAttribute('y', iy + oy);
            node.setAttribute('width', iw);
            node.setAttribute('height', ih);
        }
        for (const [id, node] of this.imgs) if (!live.has(id)) { node.remove(); this.imgs.delete(id); }

        // 選択・端子・操作中の表示
        const O = [];
        for (const c of this.doc.comps) {
            const [bx, by, bw, bh] = c.bounds;
            const [ox, oy] = off(c.id);
            if (this.sel.has(c.id)) O.push(`<rect class="comp-sel" x="${bx + ox - 3}" y="${by + oy - 3}" width="${bw + 6}" height="${bh + 6}"/>`);
            if (this.mode === 'sim' && (c.pin === 'in' || c.poke)) O.push(`<rect class="comp-hit pokeable" x="${bx}" y="${by}" width="${bw}" height="${bh}"/>`);
        }
        if (this.mode === 'edit') {
            O.push('<g class="ends">');
            const rr = Math.max(1.6, 3 / s);
            for (const c of this.doc.comps) {
                const [ox, oy] = off(c.id);
                for (const e of c.ends) O.push(`<circle cx="${e.x + ox}" cy="${e.y + oy}" r="${rr}"/>`);
            }
            if (this.hotEnd) O.push(`<circle class="hot" cx="${this.hotEnd.x}" cy="${this.hotEnd.y}" r="${rr * 1.8}"/>`);
            O.push('</g>');
        }
        O.push('<g class="ghost">');
        const cur = { x: snap(this.cursor.x), y: snap(this.cursor.y) };
        if (this.tool.kind === 'place' && this.mode === 'edit') {
            const pv = this.tool.preview;
            if (pv) {
                const [px, py, pw, ph] = pv.img;
                O.push(`<image class="pv" href="${pv.src}" x="${cur.x + px}" y="${cur.y + py}" width="${pw}" height="${ph}"/>`);
            } else {
                O.push(`<image href="${esc(this.tool.icon)}" x="${cur.x - 12}" y="${cur.y - 12}" width="24" height="24"/>`);
            }
            O.push(`<circle class="cur" cx="${cur.x}" cy="${cur.y}" r="${Math.max(1.5, 2.5 / s)}"/>`);
        }
        const wa = d?.wire ? d.from : (this.tool.kind === 'wire' ? this.wireFrom : null);
        if (wa) {
            const b = this.endAt(this.cursor) ?? cur;
            for (const [p, q] of lPath(wa, b, d?.wire ? d.hFirst : true)) O.push(`<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}"/>`);
        }
        if (d?.box) {
            const x0 = Math.min(d.a.x, d.b.x), y0 = Math.min(d.a.y, d.b.y);
            O.push(`<rect class="box" x="${x0}" y="${y0}" width="${Math.abs(d.b.x - d.a.x)}" height="${Math.abs(d.b.y - d.a.y)}"/>`);
        }
        O.push('</g>');
        this.gOver.innerHTML = O.join('');
    }
}

export function isTyping(e) {
    const t = e.target;
    return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}
