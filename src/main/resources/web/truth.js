// truth.js: 真理値表の画面。回路から表を作る・表を打つ・式を打つの 3 つの入り方を、同じ表示にまとめる。
import { h, icon, seg, field } from './ui/kit.js';
import { notice } from './ui/float.js';
import { tex, varHTML, varTeX, exprHTML, exprTeX, texName, texToLogisim } from './fmt.js';

const GRAY = { 1: ['0', '1'], 2: ['00', '01', '11', '10'] };

/** 行番号 r の、j 番目の入力の値。Logisim と同じく、最初の入力を最上位のビットにする。 */
const bit = (r, j, n) => (r >> (n - 1 - j)) & 1;

/** x1 のような名前を、TeX の添字 x_{1} にする。 */

/** 式から入力の名前を拾う。出力の名前は除き、x2 < x10 の順に並べる。 */
function varsOf(texts, outs) {
    const found = new Set();
    for (const t of texts) for (const m of t.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)) if (!outs.includes(m[0])) found.add(m[0]);
    return [...found].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

const names = (s) => s.split(/[\s,、]+/).map((x) => x.trim()).filter(Boolean);

export class TruthPanel {
    /**
     * @param {HTMLElement} host
     * @param {object} o
     * @param {(path:string, body?:object) => Promise<any>} o.api
     * @param {(values:Record<string,string>) => void} o.setInputs  回路の入力ピンを、表の行の値にする
     * @param {(snap:object) => void} o.onBuilt                       回路を作った後の状態を受け取る
     * @param {(q:object) => Promise<string|null>} o.ask              名前を尋ねる窓を開く
     * @param {(kind:string) => void} o.placeTool                     部品を置くツールに切り替える
     * @param {(name:string) => void} o.renamePin                     その名前のピンの名前を変える
     */
    constructor(host, o) {
        this.host = host;
        this.o = o;
        this.mode = 'circuit';
        this.data = null;      // サーバの解析結果 {inputs, outputs, columns, exprs}
        this.error = null;
        this.pinValues = {};   // 回路の入力ピンの値。強調する行を決める
        this.tbl = { inputs: 'x1, x2, x3', outputs: 'y', columns: null };
        this.exprText = 'y = (x_1 \\oplus x_2) \\cdot x_3';
        this.lastExprs = null;   // 式のモードで、サーバへ送った Logisim の構文の式
        this.circuitName = '';
        this.build();
    }

    build() {
        this.host.innerHTML = '';
        const bar = h('div', 'tbar');
        this.segMode = seg({
            choices: [
                { v: 'circuit', label: '回路から', icon: 'account_tree' },
                { v: 'table', label: '表を打つ', icon: 'table' },
                { v: 'expr', label: '式を打つ', icon: 'function' },
            ],
            value: this.mode,
            onChange: (v) => { this.mode = v; this.refreshInputs(); this.recompute(); },
        });
        this.inputsBox = h('div', 'tbar');
        this.inputsBox.style.cssText = 'padding:0;border:0;';
        bar.append(this.segMode, this.inputsBox, h('div', 'grow'));
        this.body = h('div', 'tbody');
        this.host.append(bar, this.body);
        this.refreshInputs();
    }

    /** モードごとの入力欄を作る。 */
    refreshInputs() {
        const box = this.inputsBox;
        box.innerHTML = '';
        if (this.mode === 'table') {
            box.append(
                field({ label: '入力の名前', value: this.tbl.inputs, mono: true, onChange: (v) => { this.tbl.inputs = v; this.tbl.columns = null; this.recompute(); } }),
                field({ label: '出力の名前', value: this.tbl.outputs, mono: true, onChange: (v) => { this.tbl.outputs = v; this.tbl.columns = null; this.recompute(); } }),
            );
        } else if (this.mode === 'expr') {
            const preview = h('div', 'texprev mx');
            const show = (v) => {
                preview.innerHTML = v.split('\n').filter((l) => l.trim()).map((l) => tex(l)).join('<br>');
            };
            const f = field({ label: '式(TeX、1 行に 1 つ)', value: this.exprText, multiline: true, mono: true,
                onInput: show, onChange: (v) => { this.exprText = v; this.recompute(); } });
            f.style.width = '28rem';
            f.kInput.rows = 2;
            f.title = '否定は \\overline{x}、論理積は \\cdot か並び、論理和は +、排他的論理和は \\oplus、添字は x_1';
            show(this.exprText);
            box.append(f, preview);
        }
    }

    /** 回路を切り替えた・編集した。回路のモードなら解析し直す。 */
    setCircuit(name) {
        this.circuitName = name;
        if (this.mode === 'circuit') this.recompute();
    }

    setPinValues(v) {
        this.pinValues = v;
        if (this.mode === 'circuit' && this.data) this.render();
    }

    async recompute() {
        this.error = null;
        try {
            if (this.mode === 'circuit') {
                this.data = await this.o.api('/api/analyze', { circuit: this.circuitName || undefined });
            } else if (this.mode === 'table') {
                const ins = names(this.tbl.inputs), outs = names(this.tbl.outputs);
                const rows = 1 << ins.length;
                if (!this.tbl.columns || this.tbl.columns.length !== outs.length || this.tbl.columns[0]?.length !== rows) {
                    this.tbl.columns = outs.map(() => '0'.repeat(rows));
                }
                this.data = await this.o.api('/api/table', { inputs: ins, outputs: outs, columns: this.tbl.columns });
            } else {
                const exprs = {};
                for (const line of this.exprText.split('\n')) {
                    const eq = line.indexOf('=');
                    if (eq < 0 || !line.trim()) continue;
                    const out = texName(line.slice(0, eq));
                    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(out)) throw new Error(`出力の名前 ${line.slice(0, eq).trim()} を解釈できません。`);
                    exprs[out] = texToLogisim(line.slice(eq + 1));
                }
                if (!Object.keys(exprs).length) throw new Error('「y = x_1 \\cdot x_2」の形で式を書いてください。');
                const ins = varsOf(Object.values(exprs), Object.keys(exprs));
                this.lastExprs = exprs;
                this.data = await this.o.api('/api/expr', { inputs: ins, exprs });
            }
            if (this.data.error) { this.error = this.data.error; this.data = null; }
        } catch (e) {
            this.error = e.message;
            this.data = null;
        }
        this.render();
    }

    // ---------- 表示 ----------

    render() {
        const b = this.body;
        b.innerHTML = '';
        if (this.error || !this.data) {
            const msg = h('div', 'msg', this.error ?? '回路を開くと、ここに真理値表を表示します。');
            // 回路から表を作れないときは、足りない部品をその場で置けるようにする
            if (this.mode === 'circuit') {
                const row = h('div', 'ttools');
                row.style.marginTop = '0.6rem';
                for (const [kind, label] of [['pinIn', '入力ピンを置く'], ['pinOut', '出力ピンを置く']]) {
                    const btn = h('button', 'k-btn sm');
                    btn.type = 'button';
                    btn.append(icon(kind === 'pinIn' ? 'login' : 'logout'), h('span', null, label));
                    btn.addEventListener('click', () => this.o.placeTool(kind));
                    row.appendChild(btn);
                }
                msg.appendChild(row);
            }
            b.appendChild(msg);
            return;
        }
        const d = this.data;
        b.append(this.table(d), this.side(d));
    }

    table(d) {
        const n = d.inputs.length;
        const t = h('table', 'tt');
        const head = h('tr');
        head.appendChild(h('th', 'idx', ''));
        const th = (name, cls) => {
            const e = h('th', cls);
            e.innerHTML = varHTML(name);
            if (this.mode === 'circuit') {
                e.classList.add('edit');
                e.title = '押すと、このピンの名前を変えます';
                e.addEventListener('click', () => this.o.renamePin(name));
            }
            head.appendChild(e);
        };
        d.inputs.forEach((x) => th(x, null));
        d.outputs.forEach((y, i) => th(y, 'out' + (i === 0 ? ' sep' : '')));
        const thead = h('thead');
        thead.appendChild(head);
        t.appendChild(thead);
        const tb = h('tbody');
        const cur = this.currentRow(d);
        for (let r = 0; r < 1 << n; r++) {
            const tr = h('tr', r === cur ? 'cur' : '');
            tr.appendChild(h('td', 'idx', String(r)));
            for (let j = 0; j < n; j++) tr.appendChild(h('td', `v${bit(r, j, n)}`, String(bit(r, j, n))));
            d.columns.forEach((col, i) => {
                const v = col[r];
                const td = h('td', `out v${v}` + (i === 0 ? ' sep' : '') + (this.mode === 'table' ? ' edit' : ''), v === 'x' ? '×' : v);
                if (this.mode === 'table') {
                    td.title = '押すと 0・1・× を切り替えます';
                    td.addEventListener('click', (e) => { e.stopPropagation(); this.cycle(i, r); });
                }
                tr.appendChild(td);
            });
            if (this.mode === 'circuit') {
                tr.title = '押すと、入力ピンをこの行の値にします';
                tr.addEventListener('click', () => {
                    const vals = {};
                    d.inputs.forEach((x, j) => { vals[x] = String(bit(r, j, n)); });
                    this.o.setInputs(vals);
                });
            }
            tb.appendChild(tr);
        }
        t.appendChild(tb);
        return t;
    }

    currentRow(d) {
        if (this.mode !== 'circuit') return -1;
        let r = 0;
        for (const x of d.inputs) {
            const v = this.pinValues[x];
            if (v !== '0' && v !== '1') return -1;
            r = r * 2 + Number(v);
        }
        return r;
    }

    cycle(col, row) {
        const s = this.tbl.columns[col];
        const next = { 0: '1', 1: 'x', x: '0' }[s[row]];
        this.tbl.columns[col] = s.slice(0, row) + next + s.slice(row + 1);
        this.recompute();
    }

    side(d) {
        const box = h('div', 'tside');
        const ex = h('div', 'exprs');
        for (const y of d.outputs) {
            const e = d.exprs[y];
            const row = (lab, text) => {
                const exEl = h('span', 'ex mx');
                exEl.innerHTML = `${varHTML(y)} = ${exprHTML(text || '0')}`;
                ex.append(h('span', 'lab', lab), exEl);
                const btn = h('button', 'k-btn sm ghost');
                btn.type = 'button';
                btn.title = 'TeX の式を写す';
                btn.append(icon('content_copy'), h('span', null, 'TeX'));
                btn.addEventListener('click', () => copy(`${varTeX(y)} = ${exprTeX(text || '0')}`));
                ex.appendChild(btn);
            };
            if (this.mode !== 'table' && e.expr) row('式', e.expr);
            row('最簡積和形', e.sop);
            row('最簡和積形', e.pos);
        }
        box.appendChild(ex);

        const dia = h('div', 'diagrams');
        const n = d.inputs.length;
        d.outputs.forEach((y, i) => {
            if (n >= 2 && n <= 4) dia.appendChild(kmap(d, i));
            if (n >= 1 && n <= 3) dia.appendChild(venn(d, i));
        });
        if (dia.childElementCount) box.appendChild(dia);

        const tools = h('div', 'ttools');
        const mk = (ic, label, fn, cls = '') => {
            const b = h('button', `k-btn sm ${cls}`);
            b.type = 'button';
            b.append(icon(ic), h('span', null, label));
            b.addEventListener('click', fn);
            tools.appendChild(b);
        };
        mk('content_copy', '表を TeX で写す', () => copy(texTable(d)));
        mk('download', 'CSV に書き出す', () => download(`${this.circuitName || 'truth'}.csv`, csv(d)));
        if (this.mode !== 'circuit') mk('construction', '回路を作る', () => this.buildCircuit(), 'spot');
        box.appendChild(tools);
        return box;
    }

    async buildCircuit() {
        const name = await this.o.ask({ title: '回路を作る', label: '回路の名前', value: this.mode === 'expr' ? 'from_expr' : 'from_table', ok: '作る' });
        if (!name) return;
        const d = this.data;
        const body = { name, inputs: d.inputs, outputs: d.outputs };
        if (this.mode === 'expr') {
            body.exprs = {};
            for (const y of d.outputs) body.exprs[y] = this.lastExprs[y];
        } else {
            body.columns = d.columns;
        }
        const r = await this.o.api('/api/build', body);
        if (r.error) return notice(r.error, { kind: 'danger' });
        notice(`回路 ${name} を作りました。`);
        this.o.onBuilt(r);
    }
}

// ---------- 図 ----------

/** 変数名の並びを HTML にする(x1x2 → x₁x₂)。 */
const varsHTML = (names) => tex(names.map(varTeX).join(''));

/** カルノー図。行と列はグレイ符号の順。角のセルを斜線で分け、右上に列の変数、左下に行の変数を書く。 */
function kmap(d, col) {
    const n = d.inputs.length;
    const rb = n === 4 ? 2 : 1;           // 行に割り当てる入力の数
    const cb = n - rb;
    const rows = GRAY[rb], cols = GRAY[cb];
    const box = h('figure', 'dia');
    const t = h('table', 'kmap');
    const head = h('tr');
    const corner = h('th', 'corner');
    corner.innerHTML = `<span class="cv">${varsHTML(d.inputs.slice(rb))}</span><span class="rv">${varsHTML(d.inputs.slice(0, rb))}</span>`;
    head.appendChild(corner);
    cols.forEach((c) => head.appendChild(h('th', 'gh', c)));
    t.appendChild(head);
    for (const r of rows) {
        const tr = h('tr');
        tr.appendChild(h('th', 'gh', r));
        for (const c of cols) {
            const v = d.columns[col][parseInt(r + c, 2)];
            tr.appendChild(h('td', `v${v}`, v === 'x' ? '×' : v));
        }
        t.appendChild(tr);
    }
    const cap = h('figcaption', 'cap');
    cap.innerHTML = `カルノー図(${varHTML(d.outputs[col])})`;
    box.append(cap, t);
    return box;
}

/** SVG の文字に入れる変数名。末尾の数字は下付きにする。 */
function varSVG(name) {
    const m = String(name).match(/^(.*?[A-Za-z_])(\d+)$/);
    return m ? `${m[1]}<tspan class="sub" dy="4">${m[2]}</tspan>` : String(name);
}

/** ベン図。出力が 1 になる領域を塗る。入力 1〜3 個。 */
function venn(d, col) {
    const n = d.inputs.length;
    const C = {
        1: [[120, 92, 56]],
        2: [[96, 92, 56], [144, 92, 56]],
        3: [[100, 76, 48], [140, 76, 48], [120, 112, 48]],
    }[n];
    const lab = {
        1: [[120, 26]],
        2: [[52, 32], [188, 32]],
        3: [[46, 30], [194, 30], [120, 176]],
    }[n];
    const uid = `v${Math.random().toString(36).slice(2, 8)}`;
    const P = [`<svg class="venn" viewBox="0 0 240 186"><defs>`];
    C.forEach(([cx, cy, r], i) => {
        P.push(`<mask id="${uid}i${i}"><rect width="240" height="186" fill="black"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="white"/></mask>`);
        P.push(`<mask id="${uid}o${i}"><rect width="240" height="186" fill="white"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="black"/></mask>`);
    });
    P.push('</defs>');
    for (let row = 0; row < 1 << n; row++) {
        const on = d.columns[col][row] === '1';
        let open = '', close = '';
        for (let j = 0; j < n; j++) { open += `<g mask="url(#${uid}${bit(row, j, n) ? 'i' : 'o'}${j})">`; close += '</g>'; }
        P.push(`${open}<rect class="rg${on ? ' on' : ''}" x="6" y="6" width="228" height="174"/>${close}`);
    }
    P.push('<rect class="frame" x="6" y="6" width="228" height="174"/>');
    C.forEach(([cx, cy, r], i) => {
        P.push(`<circle class="ring" cx="${cx}" cy="${cy}" r="${r}"/>`);
        P.push(`<text x="${lab[i][0]}" y="${lab[i][1]}" text-anchor="middle">${varSVG(d.inputs[i])}</text>`);
    });
    P.push('</svg>');
    const box = h('figure', 'dia');
    const cap = h('figcaption', 'cap');
    cap.innerHTML = `ベン図(塗った部分が ${varHTML(d.outputs[col])} = 1)`;
    const holder = h('div');
    holder.innerHTML = P.join('');
    box.append(cap, holder.firstChild);
    return box;
}

// ---------- 書き出し ----------

function texTable(d) {
    const n = d.inputs.length;
    const spec = `${'c'.repeat(n)}|${'c'.repeat(d.outputs.length)}`;
    const L = ['\\begin{table}[H]', '  \\centering', '  \\caption{真理値表}', `  \\begin{tabular}{${spec}}`, '    \\hline'];
    L.push(`    ${[...d.inputs, ...d.outputs].map((x) => `$${varTeX(x)}$`).join(' & ')} \\\\ \\hline`);
    for (let r = 0; r < 1 << n; r++) {
        const cells = [];
        for (let j = 0; j < n; j++) cells.push(bit(r, j, n));
        for (const c of d.columns) cells.push(c[r] === 'x' ? '$\\times$' : c[r]);
        L.push(`    ${cells.join(' & ')} \\\\`);
    }
    L.push('    \\hline', '  \\end{tabular}', '\\end{table}');
    return L.join('\n');
}

function csv(d) {
    const n = d.inputs.length;
    const L = [[...d.inputs, ...d.outputs].join(',')];
    for (let r = 0; r < 1 << n; r++) {
        const cells = [];
        for (let j = 0; j < n; j++) cells.push(bit(r, j, n));
        for (const c of d.columns) cells.push(c[r]);
        L.push(cells.join(','));
    }
    return L.join('\n') + '\n';
}

async function copy(text) {
    try {
        await navigator.clipboard.writeText(text);
        notice('写しました。');
    } catch {
        notice('写せませんでした。ブラウザのクリップボードの許可を確かめてください。', { kind: 'danger' });
    }
}

function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
}
