// app.js: LogicLab の画面。回路図・部品の一覧・属性・真理値表をつなぐ。
import { h, icon, field, seg, pick, setting, more } from './ui/kit.js';
import { win, notice } from './ui/float.js';
import { CircuitView, isTyping } from './canvas.js';
import { TruthPanel } from './truth.js';

const $ = (s) => document.querySelector(s);

async function api(path, body) {
    const r = await fetch(path, body === undefined ? undefined : { method: 'POST', body: JSON.stringify(body) });
    return r.json();
}

// 置いたピンに自動で付ける名前の順番
const IN_NAMES = ['x', 'y', 'z', 'w', 'a', 'b', 'c', 'd'];
const OUT_NAMES = ['f', 'g', 'h', 'p', 'q', 'r'];

/** 部品の列の先頭に置く、よく使う部品。attrs は置くときの属性。 */
const FAVORITES = [
    { key: 'pinIn', lib: 'Wiring', tool: 'Pin', label: '入力ピン', attrs: { type: 'input' } },
    { key: 'pinOut', lib: 'Wiring', tool: 'Pin', label: '出力ピン', attrs: { type: 'output', facing: 'west' } },
    { lib: 'Gates', tool: 'NOT Gate', label: 'NOT' },
    { lib: 'Gates', tool: 'AND Gate', label: 'AND' },
    { lib: 'Gates', tool: 'OR Gate', label: 'OR' },
    { lib: 'Gates', tool: 'XOR Gate', label: 'XOR' },
    { lib: 'Gates', tool: 'NAND Gate', label: 'NAND' },
    { lib: 'Gates', tool: 'NOR Gate', label: 'NOR' },
    { lib: 'Gates', tool: 'XNOR Gate', label: 'XNOR' },
    { lib: 'Wiring', tool: 'Constant', label: '定数' },
    { lib: 'I/O', tool: 'LED', label: 'LED' },
];

const iconUrl = (lib, tool) => `/api/icon?lib=${encodeURIComponent(lib)}&tool=${encodeURIComponent(tool)}&t=${isDark() ? 'd' : 'l'}`;

// ---------- 状態 ----------

const app = {
    state: null,
    doc: null,
    library: [],
    sel: [],
    mode: 'edit',
    filter: '',
};

// ---------- 窓 ----------

/** 文字を 1 つ尋ねる窓。決めたら文字を、やめたら null を返す。 */
function ask({ title, label, value = '', ok = '決める' }) {
    return new Promise((resolve) => {
        const f = field({ label, value, mono: true });
        const body = h('div', 'dlg');
        body.appendChild(f);
        let done = false;
        const finish = (v) => { if (done) return; done = true; w.close?.(); resolve(v); };
        const okBtn = h('button', 'k-btn spot', ok);
        okBtn.type = 'button';
        const cancel = h('button', 'k-btn ghost', 'やめる');
        cancel.type = 'button';
        const w = win({ title, icon: 'edit', body, foot: [cancel, okBtn], rect: { w: 400, h: 210 }, onClose: () => finish(null) });
        okBtn.addEventListener('click', () => finish(f.kInput.value.trim() || null));
        cancel.addEventListener('click', () => finish(null));
        f.kInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); finish(f.kInput.value.trim() || null); } });
        setTimeout(() => { f.kInput.focus(); f.kInput.select(); }, 50);
    });
}

/** .circ を選ぶ窓。save なら名前の欄を付け、保存先のパスを返す。 */
function fileDialog({ save = false } = {}) {
    return new Promise((resolve) => {
        const body = h('div', 'dlg');
        const path = h('div', 'fpath');
        const list = h('div', 'flist');
        const nameF = save ? field({ label: 'ファイル名', value: app.state?.name?.endsWith('.circ') ? app.state.name : 'circuit.circ', mono: true }) : null;
        body.append(path, list);
        if (nameF) body.appendChild(nameF);
        let dir = app.state?.file ? app.state.file.replace(/\/[^/]*$/, '') : '';
        let done = false;
        const finish = (v) => { if (done) return; done = true; w.close?.(); resolve(v); };
        const load = async () => {
            const r = await api(`/api/files?dir=${encodeURIComponent(dir)}`);
            if (r.error) return notice(r.error, { kind: 'danger' });
            dir = r.dir;
            path.textContent = r.dir;
            list.innerHTML = '';
            const item = (ic, name, fn) => {
                const b = h('button');
                b.type = 'button';
                b.append(icon(ic), h('span', null, name));
                b.addEventListener('click', fn);
                list.appendChild(b);
            };
            if (r.parent) item('arrow_upward', '上のフォルダ', () => { dir = r.parent; load(); });
            for (const d of r.dirs) item('folder', d, () => { dir = `${r.dir}/${d}`; load(); });
            for (const f of r.files) item('description', f, () => (save ? nameF.kSet(f) : finish(`${r.dir}/${f}`)));
        };
        const foot = [];
        const cancel = h('button', 'k-btn ghost', 'やめる');
        cancel.type = 'button';
        cancel.addEventListener('click', () => finish(null));
        foot.push(cancel);
        if (save) {
            const ok = h('button', 'k-btn spot', '保存する');
            ok.type = 'button';
            ok.addEventListener('click', () => {
                let n = nameF.kInput.value.trim();
                if (!n) return;
                if (!n.endsWith('.circ')) n += '.circ';
                finish(`${dir}/${n}`);
            });
            foot.push(ok);
        }
        const w = win({ title: save ? '名前を付けて保存' : '回路ファイルを開く', icon: save ? 'save' : 'folder_open', body, foot, rect: { w: 560, h: 520 }, onClose: () => finish(null) });
        load();
    });
}

// ---------- サーバとのやり取り ----------

/** サーバが返した状態と回路図を画面に反映する。structural なら真理値表を作り直す。 */
function apply(r, { fit = false, structural = true } = {}) {
    if (r.error) { notice(r.error, { kind: 'danger' }); return false; }
    const circuitChanged = app.state?.current !== r.state.current;
    const listChanged = circuitChanged || String(app.state?.circuits) !== String(r.state.circuits);
    app.state = r.state;
    app.doc = r.doc;
    view.setDoc(r.doc, { fit: fit || circuitChanged });
    renderTop();
    renderCircuits();
    if (listChanged) renderParts();
    truth.setPinValues(pinValues());
    if (structural || circuitChanged) truth.setCircuit(r.state.current);
    return true;
}

function pinValues() {
    const v = {};
    for (const c of app.doc?.comps ?? []) if (c.pin === 'in' && c.label) v[c.label] = c.value;
    return v;
}

async function edit(ops, { select = false, keepSelection = false } = {}) {
    if (!ops.length) return;
    const before = view.sel.size;
    const r = await api('/api/edit', { ops });
    if (!apply(r)) return;
    if (select && r.added?.length) view.select(r.added);
    // 動かした部品は作り直されて番号が変わる。動かした数だけ、新しい番号を選び直す
    else if (keepSelection && r.added?.length) view.select(r.added.slice(0, before));
    else onSelect([...view.sel]);
}

async function poke(id, value) {
    apply(await api('/api/poke', value == null ? { id } : { id, value }), { structural: false });
}

// ボタン・ジョイスティック・キーボードなどの部品への操作。押した部品は、キーボードの入力先にもなる
let keyTarget = null;
let pokeChain = Promise.resolve();
let nextDrag = null;
function pokeEvent(id, kind, p = {}) {
    if (kind === 'down') keyTarget = id;
    // ドラッグは、送っていない最後の位置だけを送る
    if (kind === 'drag') {
        const queued = nextDrag;
        nextDrag = { id, p };
        if (queued) return pokeChain;
        pokeChain = pokeChain.then(async () => {
            const d = nextDrag;
            nextDrag = null;
            if (d) apply(await api('/api/pokeEvent', { id: d.id, kind: 'drag', ...d.p }), { structural: false });
        });
        return pokeChain;
    }
    // 押すと離すの順番を保つため、前の操作の応答を待ってから送る
    pokeChain = pokeChain.then(async () => {
        const r = await api('/api/pokeEvent', { id, kind, ...p });
        apply(r, { structural: false });
    });
    return pokeChain;
}

// ---------- クロック ----------

const HZ = [0.5, 1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096];
let running = false;

async function clock(body) {
    const r = await api('/api/clock', body);
    apply(r, { structural: false });
}

/** 自動 tick の間、回路図を一定の間隔で読み直す。読み直しは、前の応答が届いてから行う。 */
async function follow() {
    while (app.state.clock.running) {
        const t0 = performance.now();
        const r = await api('/api/doc');
        if (r.error) break;
        apply(r, { structural: false });
        await new Promise((res) => setTimeout(res, Math.max(0, 50 - (performance.now() - t0))));
    }
    running = false;
}

function renderClock() {
    const c = app.state.clock;
    app.runBtn.firstChild.textContent = c.running ? 'pause' : 'play_arrow';
    app.runBtn.title = c.running ? 'クロックを止める (Enter)' : 'クロックを動かす (Enter)';
    app.runBtn.classList.toggle('spot', c.running);
    app.runBtn.disabled = app.stepBtn.disabled = !c.present;
    if (app.hz !== c.hz) {
        app.hz = c.hz;
        const p = pick({ choices: HZ.map((v) => ({ v, label: `${v} Hz` })), value: c.hz, onChange: (v) => clock({ hz: Number(v) }) });
        p.title = 'tick の周波数。クロックの 1 周期は 2 tick';
        app.hzPick.replaceWith(p);
        app.hzPick = p;
    }
    if (c.running && !running) { running = true; follow(); }
}

/** 真理値表の行を押したとき。名前が一致する入力ピンを、その行の値にする。 */
async function setInputs(vals) {
    let last = null;
    for (const c of app.doc.comps) {
        if (c.pin !== 'in' || !(c.label in vals) || c.value === vals[c.label]) continue;
        last = await api('/api/poke', { id: c.id, value: vals[c.label] });
        if (last.error) return notice(last.error, { kind: 'danger' });
    }
    if (last) apply(last, { structural: false });
}

async function undo() { apply(await api('/api/undo', {})); }
async function redo() { apply(await api('/api/redo', {})); }

/** 自動保存のファイルを読み込むか破棄するかを尋ねる。やめたら null を返す。 */
function askAutosave(path) {
    return new Promise((resolve) => {
        const body = h('div', 'dlg');
        body.appendChild(h('p', null, `${path.split('/').pop()} には、保存していない変更の自動保存があります。読み込むと、前回の作業の続きから始めます。`));
        let done = false;
        const finish = (v) => { if (done) return; done = true; w.close?.(); resolve(v); };
        const mk = (label, cls, v) => { const b = h('button', `k-btn ${cls}`, label); b.type = 'button'; b.addEventListener('click', () => finish(v)); return b; };
        const w = win({ title: '自動保存', icon: 'history', body, rect: { w: 440, h: 220 },
            foot: [mk('やめる', 'ghost', null), mk('破棄する', 'danger', 'discard'), mk('読み込む', 'spot', 'load')],
            onClose: () => finish(null) });
    });
}

async function openPath(p) {
    let r = await api('/api/open', { path: p });
    if (r.autosavePending) {
        const choice = await askAutosave(r.autosavePending);
        if (!choice) return;
        r = await api('/api/open', { path: p, autosave: choice });
    }
    if (apply(r, { fit: true })) notice(`${p.split('/').pop()} を開きました。`);
}

async function openFile() {
    const p = await fileDialog();
    if (p) await openPath(p);
}

async function newFile() {
    apply(await api('/api/open', {}), { fit: true });
}

async function save(as = false) {
    let path = null;
    if (as || !app.state.file) {
        path = await fileDialog({ save: true });
        if (!path) return;
    }
    const r = await api('/api/save', path ? { path } : {});
    if (r.error) return notice(`保存できませんでした。${r.error}`, { kind: 'danger' });
    app.state = r;
    renderTop();
    notice('保存しました。', { kind: 'ok' });
}

// ---------- 上の帯 ----------

let modeSeg;
function buildTop() {
    const acts = $('#acts');
    const btn = (ic, title, fn, cls = '') => {
        const b = h('button', `k-btn ${cls}`);
        b.type = 'button';
        b.title = title;
        b.appendChild(icon(ic));
        if (cls.includes('label')) b.appendChild(h('span', null, title.split('(')[0].trim()));
        b.addEventListener('click', fn);
        acts.appendChild(b);
        return b;
    };
    app.themeBtn = btn(isDark() ? 'light_mode' : 'dark_mode', '明るい表示と暗い表示を切り替える', toggleTheme, 'icon');
    acts.appendChild(h('div', 'gap'));
    btn('note_add', '新規', newFile, 'icon');
    btn('folder_open', '開く (Ctrl+O)', openFile, 'icon');
    app.saveBtn = btn('save', '保存 (Ctrl+S)', () => save(false), 'icon');
    btn('save_as', '名前を付けて保存', () => save(true), 'icon');
    acts.appendChild(h('div', 'gap'));
    app.undoBtn = btn('undo', '元に戻す (Ctrl+Z)', undo, 'icon');
    app.redoBtn = btn('redo', 'やり直す (Ctrl+Shift+Z)', redo, 'icon');
    acts.appendChild(h('div', 'gap'));
    app.runBtn = btn('play_arrow', 'クロックを動かす (Enter)', () => clock({ run: !app.state.clock.running }), 'icon');
    app.stepBtn = btn('skip_next', '1 tick 進める (.)', () => clock({ ticks: 1 }), 'icon');
    app.hzPick = h('span');
    acts.appendChild(app.hzPick);
    btn('restart_alt', 'シミュレーションを初期状態に戻す', async () => apply(await api('/api/reset', {}), { structural: false }), 'icon');
    acts.appendChild(h('div', 'gap'));
    modeSeg = seg({
        choices: [{ v: 'edit', label: '編集', icon: 'edit' }, { v: 'sim', label: '操作', icon: 'touch_app' }],
        value: app.mode,
        onChange: setMode,
    });
    modeSeg.title = '編集と操作を切り替える (Tab)';
    acts.appendChild(modeSeg);
}

// ---------- 表示の明暗 ----------

const THEME_KEY = 'logisim-web-theme';

function storedTheme() {
    try { return localStorage.getItem(THEME_KEY); } catch { return null; }
}

/** 選んだ明暗。選んでいなければ OS の設定に従う。キットは data-theme が無ければ暗い表示にする */
function applyTheme() {
    const t = storedTheme() ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    if (t === 'light') document.documentElement.dataset.theme = 'light';
    else delete document.documentElement.dataset.theme;
    if (app.themeBtn) app.themeBtn.firstChild.textContent = isDark() ? 'light_mode' : 'dark_mode';
    // 部品の一覧のアイコンを、切り替えた明暗用に取り直す
    if (app.state) renderParts();
}

const isDark = () => document.documentElement.dataset.theme !== 'light';

function toggleTheme() {
    try { localStorage.setItem(THEME_KEY, isDark() ? 'light' : 'dark'); } catch { /* 記憶できなくても切り替えは行う */ }
    applyTheme();
}

applyTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

function renderTop() {
    $('#fileName').textContent = app.state.name;
    $('#dirty').hidden = !app.state.dirty;
    app.undoBtn.disabled = !app.state.canUndo;
    app.redoBtn.disabled = !app.state.canRedo;
    renderClock();
}

function setMode(m) {
    app.mode = m;
    modeSeg.kSet(m);
    view.setMode(m);
    renderTools();
    status();
}

// ---------- ツールの列 ----------

// ---------- パネルの開閉と幅 ----------

const LAYOUT_KEY = 'logiclab-layout';
const layout = (() => {
    try { return { leftOff: false, sideOff: false, truthOff: false, ...JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}') }; } catch { return { leftOff: false, sideOff: false, truthOff: false }; }
})();

function saveLayout() {
    try { localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout)); } catch { /* 記憶できなくても表示は変える */ }
}

function applyLayout() {
    const a = document.querySelector('.app');
    a.classList.toggle('left-off', layout.leftOff);
    a.classList.toggle('side-off', layout.sideOff);
    document.querySelector('.center').classList.toggle('truth-off', layout.truthOff);
    // 幅は要素に直接書くので、格納するときも直接 0 を書く。CSS の .left-off より直接の指定が優先されるため
    a.style.setProperty('--left-w', layout.leftOff ? '0px' : `${layout.leftW ?? 224}px`);
    a.style.setProperty('--side-w', layout.sideOff ? '0px' : `${layout.sideW ?? 288}px`);
    if (layout.top) document.querySelector('.center').style.setProperty('--top', `${layout.top}%`);
}

function togglePanel(k) {
    layout[k] = !layout[k];
    saveLayout();
    applyLayout();
    renderTools();
}

/** 取っ手をドラッグして、パネルの幅を変える。side が真なら右のパネル。 */
function bindGrip(grip, key, cssVar, side) {
    grip.addEventListener('pointerdown', (e) => {
        grip.setPointerCapture(e.pointerId);
        grip.classList.add('on');
        const a = document.querySelector('.app');
        const move = (ev) => {
            const w = side ? innerWidth - ev.clientX : ev.clientX - 48;
            layout[key] = Math.round(Math.min(480, Math.max(160, w)));
            a.style.setProperty(cssVar, `${layout[key]}px`);
        };
        const up = () => {
            grip.classList.remove('on');
            grip.removeEventListener('pointermove', move);
            grip.removeEventListener('pointerup', up);
            saveLayout();
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('pointerup', up);
    });
}

function buildLeftTabs() {
    const tabs = seg({
        choices: [{ v: 'parts', label: '部品', icon: 'category' }, { v: 'circuits', label: '回路', icon: 'account_tree' }],
        value: 'parts',
        onChange: (v) => { $('#paneParts').hidden = v !== 'parts'; $('#paneCircuits').hidden = v !== 'circuits'; },
    });
    $('#ltabs').append(tabs, panelCloser('leftOff', 'left_panel_close', '左のパネルを格納 (Ctrl+B)'));
}

/** パネルの上端に置く、パネルを格納するボタン。 */
function panelCloser(key, ic, title) {
    const b = h('button', 'k-btn icon sm ghost pclose');
    b.type = 'button';
    b.title = title;
    b.appendChild(icon(ic));
    b.addEventListener('click', () => togglePanel(key));
    return b;
}

function renderTools() {
    const box = $('#tools');
    box.innerHTML = '';
    const btn = (ic, title, on, fn) => {
        const b = h('button', `k-btn icon${on ? ' on' : ''}`);
        b.type = 'button';
        b.title = title;
        b.appendChild(icon(ic));
        b.addEventListener('click', fn);
        box.appendChild(b);
    };
    const t = view.tool.kind;
    const edit = app.mode === 'edit';
    if (edit) {
        btn('arrow_selector_tool', '選択と移動 (V)', t === 'select', () => view.setTool({ kind: 'select' }));
        btn('timeline', '配線 (W)', t === 'wire', () => view.setTool({ kind: 'wire' }));
        box.appendChild(h('hr'));
        btn('rotate_right', '回転 (R)', false, rotateSel);
        btn('delete', '削除 (Delete)', false, deleteSel);
        box.appendChild(h('hr'));
    }
    btn('fit_screen', '全体を表示 (F)', false, () => view.fit());
    btn('zoom_in', '拡大', false, () => view.zoomBy(1.25));
    btn('zoom_out', '縮小', false, () => view.zoomBy(0.8));
    box.appendChild(h('div', 'spacer'));
    btn(layout.leftOff ? 'left_panel_open' : 'left_panel_close', '左のパネルを開閉する', false, () => togglePanel('leftOff'));
    btn(layout.truthOff ? 'bottom_panel_open' : 'bottom_panel_close', '真理値表を開閉する', false, () => togglePanel('truthOff'));
    btn(layout.sideOff ? 'right_panel_open' : 'right_panel_close', '右のパネルを開閉する', false, () => togglePanel('sideOff'));
}

// ---------- 左の列 ----------

function renderCircuits() {
    const box = $('#circuits');
    box.innerHTML = '';
    for (const name of app.state.circuits) {
        const row = h('div', 'circ' + (name === app.state.current ? ' on' : ''));
        row.tabIndex = 0;
        const label = h('span', 'cname', name);
        label.title = 'ダブルクリックで名前を変える';
        row.appendChild(label);
        if (name === app.state.main) row.appendChild(h('span', 'k-tag', 'main'));
        else row.appendChild(h('span'));
        const acts = h('span', 'cacts');
        const act = (ic, title, fn, cls = '') => {
            const b = h('button', `k-btn icon sm ghost ${cls}`);
            b.type = 'button';
            b.title = title;
            b.appendChild(icon(ic));
            b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
            acts.appendChild(b);
        };
        act('edit', '名前を変える', () => renameCircuit(name));
        if (name !== app.state.main) act('star', 'main にする(ファイルを開いたときに最初に表示する)', async () => apply(await api('/api/setMain', { name })));
        act('delete', '削除する', () => removeCircuit(name), 'danger');
        row.appendChild(acts);
        row.addEventListener('click', async () => { if (name !== app.state.current) apply(await api('/api/select', { circuit: name }), { fit: true }); });
        label.addEventListener('dblclick', (e) => { e.stopPropagation(); renameCircuit(name); });
        row.addEventListener('keydown', (e) => {
            if (e.key === 'F2') renameCircuit(name);
            if (e.key === 'Enter') row.click();
        });
        box.appendChild(row);
    }
    const add = h('button', 'k-btn sm ghost circ-add');
    add.type = 'button';
    add.append(icon('add'), h('span', null, '回路を足す'));
    add.addEventListener('click', async () => {
        const name = await ask({ title: '回路を足す', label: '回路の名前(英字で始まる英数字と _)', value: `circuit${app.state.circuits.length + 1}`, ok: '足す' });
        if (name) apply(await api('/api/addCircuit', { name }), { fit: true });
    });
    box.appendChild(add);
}

async function renameCircuit(name) {
    const to = await ask({ title: '回路の名前', label: '新しい名前(英字で始まる英数字と _)', value: name, ok: '変える' });
    if (!to || to === name) return;
    if (apply(await api('/api/renameCircuit', { name, to }))) notice(`回路の名前を ${to} にしました。`, { kind: 'ok' });
}

function removeCircuit(name) {
    const body = h('div', 'dlg');
    body.appendChild(h('p', null, `回路 ${name} を削除します。削除した後も、元に戻す(Ctrl+Z)で戻せます。`));
    const cancel = h('button', 'k-btn ghost', 'やめる');
    cancel.type = 'button';
    const ok = h('button', 'k-btn danger', '削除する');
    ok.type = 'button';
    const w = win({ title: '回路の削除', icon: 'delete', body, foot: [cancel, ok], rect: { w: 420, h: 200 } });
    cancel.addEventListener('click', () => w.close());
    ok.addEventListener('click', async () => {
        w.close();
        if (apply(await api('/api/removeCircuit', { name }), { fit: true })) notice(`回路 ${name} を削除しました。`);
    });
}

function buildPartSearch() {
    const f = field({ label: '部品を探す', value: '', onInput: (v) => { app.filter = v.trim().toLowerCase(); renderParts(); } });
    $('#psearch').appendChild(f);
}

function renderParts() {
    const box = $('#parts');
    const top = box.scrollTop;
    box.innerHTML = '';
    const q = app.filter;
    const cur = view.tool.kind === 'place' ? view.tool : null;
    const part = (p) => {
        const b = h('button', 'part' + (cur && cur.key === (p.key ?? `${p.lib}/${p.tool}`) ? ' on' : ''));
        b.type = 'button';
        const img = h('img');
        img.src = iconUrl(p.lib, p.tool);
        img.alt = '';
        b.append(img, h('span', null, p.label));
        b.title = `${p.label} を置く。置いた後に Shift を押しながら置くと、続けて置けます`;
        b.addEventListener('click', () => placeTool(p));
        box.appendChild(b);
    };
    const match = (p) => !q || `${p.label} ${p.tool}`.toLowerCase().includes(q);
    // この回路ファイルの回路は、回路の追加と名前の変更に追従するよう app.state から作る。開いている回路自身は置けない
    const subs = app.state.circuits.filter((n) => n !== app.state.current).map((n) => ({ lib: '#file', tool: n, label: n })).filter(match);
    if (subs.length) {
        box.appendChild(h('div', 'plib', 'この回路ファイルの回路'));
        subs.forEach(part);
    }
    const favs = FAVORITES.filter(match);
    if (favs.length) {
        box.appendChild(h('div', 'plib', 'よく使う'));
        favs.forEach(part);
    }
    for (const lib of app.library) {
        if (lib.name === '#file') continue;
        const tools = lib.tools.map(([tool, label]) => ({ lib: lib.name, tool, label })).filter(match);
        if (!tools.length) continue;
        box.appendChild(h('div', 'plib', lib.display));
        tools.forEach(part);
    }
    box.scrollTop = top;
}

/** 部品を置くツールにする。ピンには使っていない名前を自動で付ける。 */
function placeTool(p) {
    if (typeof p === 'string') p = FAVORITES.find((f) => f.key === p);
    if (app.mode !== 'edit') setMode('edit');
    const attrs = { ...(p.attrs ?? {}) };
    // ピンは常に矢印の形にする。部品の一覧の「ピン」から置いた場合も同じ
    if (p.lib === 'Wiring' && p.tool === 'Pin') attrs.appearance = 'NewPins';
    if (p.key === 'pinIn' || p.key === 'pinOut') {
        const used = new Set(app.doc.comps.filter((c) => c.pin).map((c) => c.label));
        attrs.label = (p.key === 'pinIn' ? IN_NAMES : OUT_NAMES).find((n) => !used.has(n)) ?? '';
    }
    const tool = { kind: 'place', key: p.key ?? `${p.lib}/${p.tool}`, lib: p.lib, tool: p.tool, attrs, icon: iconUrl(p.lib, p.tool), label: p.label };
    view.setTool(tool);
    // 実際の大きさの絵を取りに行く。届くまではアイコンを出す
    api('/api/preview', { lib: p.lib, tool: p.tool, attrs, s: 4, dark: isDark() }).then((r) => {
        if (!r.error && view.tool === tool) { tool.preview = r; view.render(); }
    });
}

// ---------- 右の列 ----------

async function onSelect(ids, opt = {}) {
    app.sel = ids;
    const side = $('#sideBody');
    const comps = ids.map((id) => view.comp(id)).filter(Boolean);
    const head = (text) => {
        const row = h('div', 'side-head');
        row.append(h('div', 'sec-h', text), panelCloser('sideOff', 'right_panel_close', '右のパネルを格納 (Ctrl+Alt+B)'));
        return row;
    };
    if (comps.length !== 1) {
        side.innerHTML = '';
        side.appendChild(head(ids.length ? `${ids.length} 個を選択` : '操作'));
        if (!ids.length) side.appendChild(helpPanel());
        else {
            const row = h('div', 'row');
            const del = h('button', 'k-btn danger', '削除する');
            del.type = 'button';
            del.addEventListener('click', deleteSel);
            row.appendChild(del);
            side.appendChild(row);
        }
        return;
    }
    const c = comps[0];
    const r = await api(`/api/attrs?id=${c.id}`);
    if (r.error || app.sel[0] !== c.id) return;
    side.innerHTML = '';
    side.appendChild(head(r.display));
    // ピンは名前を先頭に置く。真理値表の列の名前になる。ピンの外観は常に矢印の形なので出さない
    const attrs = [...r.attrs]
        .filter((a) => !(c.pin && a.key === 'appearance'))
        .sort((a, b) => (b.key === 'label') - (a.key === 'label'));
    const advanced = h('div');
    let advCount = 0;
    let labelInput = null;
    for (const a of attrs) {
        const set = (v) => edit([{ op: 'attr', id: c.id, key: a.key, value: v }]);
        let control;
        if (a.options) {
            const choices = a.options.map(([v, label]) => ({ v, label }));
            control = choices.length <= 4 ? seg({ choices, value: a.value, onChange: set }) : pick({ choices, value: a.value, onChange: set });
        } else {
            control = field({ label: '', value: a.value, mono: true, onChange: set });
            if (a.key === 'label') labelInput = control.kInput;
        }
        const label = a.key === 'label' && c.pin ? '名前(真理値表の列名)' : a.name;
        const item = setting({ label, control });
        if (ADVANCED.test(a.key)) { advanced.appendChild(item); advCount++; } else side.appendChild(item);
    }
    if (advCount) side.appendChild(more('詳細設定', advCount, advanced));
    const row = h('div', 'row');
    const del = h('button', 'k-btn danger', '削除する');
    del.type = 'button';
    del.addEventListener('click', deleteSel);
    row.appendChild(del);
    side.appendChild(row);
    if (opt.focus === 'label' && labelInput) { labelInput.focus(); labelInput.select(); }
}

function helpPanel() {
    const box = h('div');
    box.appendChild(h('p', 'note', '左の部品を押してから回路図を押すと、部品を配置できます。部品の端子からドラッグすると、配線を引けます。下の真理値表は、回路の変更に合わせて自動で更新する表です。'));
    const keys = h('div', 'keys');
    const K = [
        ['2 本指スクロール', '回路図を動かす'],
        ['ピンチ', '拡大と縮小'],
        ['端子からドラッグ', '配線'],
        ['ダブルクリック', 'ピンの名前を変える'],
        ['Tab', '編集と操作を切り替える'],
        ['V / W', '選択 / 配線'],
        ['R', '回転'],
        ['Delete', '削除'],
        ['Ctrl+Z', '元に戻す'],
        ['Ctrl+Shift+Z', 'やり直す'],
        ['Ctrl+S', '保存'],
        ['F', '全体を表示'],
        ['Space+ドラッグ', '回路図を動かす'],
        ['Ctrl+B', '左のパネルを開閉する'],
        ['Ctrl+Alt+B', '右のパネルを開閉する'],
        ['Ctrl+J', '真理値表を開閉する'],
        ['Enter', 'クロックを動かす / 止める(操作)'],
        ['.', '1 tick 進める(操作)'],
        ['ラベルのキー', 'ラベルが a や ArrowLeft のボタンを押す(操作)'],
    ];
    for (const [k, v] of K) keys.append(h('kbd', null, k), h('span', null, v));
    box.appendChild(keys);
    return box;
}

async function deleteSel() {
    if (!app.sel.length) return;
    await edit(app.sel.map((id) => ({ op: 'remove', id })));
    view.select([]);
}

// 使う機会の少ない属性。「詳細設定」の中に格納する
const ADVANCED = /^(labelfont|labelloc|labelvisible|appearance|out|negate\d+|xor|radix|behavior)$/;

const FACING = ['east', 'south', 'west', 'north'];
async function rotateSel() {
    const ops = [];
    for (const id of app.sel) {
        if (!view.comp(id)) continue;
        const r = await api(`/api/attrs?id=${id}`);
        const f = r.attrs?.find((a) => a.key === 'facing');
        if (f) ops.push({ op: 'attr', id, key: 'facing', value: FACING[(FACING.indexOf(f.value) + 1) % 4] });
    }
    await edit(ops, { keepSelection: false });
}

/** ピンの名前を変える。真理値表の見出しとダブルクリックから呼ぶ。 */
async function renamePin(c) {
    const name = await ask({ title: 'ピンの名前', label: '名前(真理値表の列名)', value: c.label ?? '', ok: '変える' });
    if (name != null) await edit([{ op: 'attr', id: c.id, key: 'label', value: name }]);
}

// ---------- 下の帯 ----------

function status(t) {
    $('#stMode').textContent = app.mode === 'edit' ? '編集' : '操作';
    const tool = t ?? view.tool;
    const hints = {
        select: app.mode === 'edit' ? '部品を押して選ぶ。ドラッグで移動。端子からドラッグで配線' : '入力ピンを押すと 0 と 1 が切り替わる。ボタンなどの部品は押して操作する。Enter でクロックを動かす',
        wire: '端子を押してから、つなぐ先を押す。Esc でやめる',
        place: `${tool.label ?? '部品'} を置く位置を押す。Shift を押しながら置くと続けて置ける`,
    };
    $('#stHint').textContent = hints[tool.kind] ?? '';
}

// ---------- 組み立て ----------

const view = new CircuitView($('#canvas'), {
    edit,
    poke: (id) => poke(id),
    pokeEvent,
    onSelect: (ids, opt) => {
        if (opt?.focus === 'label') {
            const c = view.comp(ids[0]);
            if (c?.pin) return renamePin(c);
        }
        onSelect(ids, opt);
    },
    onTool: (t) => { renderTools(); renderParts(); status(t); },
    onCursor: (p) => { $('#stPos').textContent = `${p.x}, ${p.y}`; },
});

const truth = new TruthPanel($('#truth'), {
    api,
    setInputs,
    ask,
    placeTool,
    onBuilt: (r) => apply(r, { fit: true }),
    renamePin: (name) => { const c = app.doc.comps.find((x) => x.pin && x.label === name); if (c) renamePin(c); },
});

function bindSplit() {
    const split = $('#split');
    const center = document.querySelector('.center');
    split.addEventListener('pointerdown', (e) => {
        split.setPointerCapture(e.pointerId);
        const move = (ev) => {
            const r = center.getBoundingClientRect();
            const top = Math.min(85, Math.max(20, ((ev.clientY - r.top) / r.height) * 100));
            layout.top = Math.round(top);
            center.style.setProperty('--top', `${top}%`);
        };
        const up = () => { split.removeEventListener('pointermove', move); split.removeEventListener('pointerup', up); saveLayout(); };
        split.addEventListener('pointermove', move);
        split.addEventListener('pointerup', up);
    });
}

function bindKeys() {
    window.addEventListener('keydown', (e) => {
        if (isTyping(e) || document.querySelector('.k-win')?.contains(e.target)) return;
        const ctrl = e.ctrlKey || e.metaKey;
        const k = e.key.toLowerCase();
        if (ctrl && k === 'z') { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
        if (ctrl && k === 'y') { e.preventDefault(); return redo(); }
        if (ctrl && k === 's') { e.preventDefault(); return save(e.shiftKey); }
        if (ctrl && k === 'o') { e.preventDefault(); return openFile(); }
        if (ctrl && k === 'b') { e.preventDefault(); return togglePanel(e.altKey ? 'sideOff' : 'leftOff'); }
        if (ctrl && k === 'j') { e.preventDefault(); return togglePanel('truthOff'); }
        if (ctrl) return;
        if (app.mode === 'sim' && simKey(e, true)) return;
        if (e.key === 'Enter' && app.mode === 'sim') { e.preventDefault(); return clock({ run: !app.state.clock.running }); }
        if (e.key === '.' && app.mode === 'sim') return clock({ ticks: 1 });
        if (e.key === 'Tab') { e.preventDefault(); return setMode(app.mode === 'edit' ? 'sim' : 'edit'); }
        if (e.key === 'Escape') { view.setTool({ kind: 'select' }); return view.select([]); }
        if (k === 'f') return view.fit();
        if (app.mode !== 'edit') return;
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return deleteSel(); }
        if (k === 'v') return view.setTool({ kind: 'select' });
        if (k === 'w') return view.setTool({ kind: 'wire' });
        if (k === 'r') return rotateSel();
    });
    window.addEventListener('keyup', (e) => {
        if (app.mode === 'sim' && !isTyping(e)) simKey(e, false);
    });
}

/** ラベルがキーの名前(a、ArrowLeft、Space など)と一致するボタンを探す。 */
function keyButton(e) {
    const names = [e.key, e.code, e.key === ' ' ? 'Space' : null].filter(Boolean).map((n) => n.toLowerCase());
    return app.doc.comps.find((c) => c.type === 'Button' && c.label && names.includes(c.label.toLowerCase()));
}

const heldKeys = new Set();

/**
 * 操作の状態のキー入力。ラベルが一致するボタンを押し、離す。一致するボタンが無く、最後に押した部品が
 * キーボードの部品であれば、キーボードの部品へ送る。処理したら true を返す。
 */
function simKey(e, down) {
    const b = keyButton(e);
    if (b) {
        e.preventDefault();
        if (down && !heldKeys.has(b.id)) { heldKeys.add(b.id); pokeEvent(b.id, 'down', centerOf(b)); }
        if (!down && heldKeys.has(b.id)) { heldKeys.delete(b.id); pokeEvent(b.id, 'up', centerOf(b)); }
        return true;
    }
    const t = keyTarget != null ? view.comp(keyTarget) : null;
    if (!down || t?.type !== 'Keyboard' || ['Tab', 'Escape'].includes(e.key)) return false;
    e.preventDefault();
    const keyCode = { Enter: 10, Backspace: 8, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase().charCodeAt(0) : 0);
    pokeEvent(t.id, 'key', { keyCode, keyChar: e.key.length === 1 ? e.key : e.key === 'Enter' ? '\n' : e.key === 'Backspace' ? '\b' : undefined });
    return true;
}

const centerOf = (c) => ({ x: c.bounds[0] + c.bounds[2] / 2, y: c.bounds[1] + c.bounds[3] / 2 });

async function main() {
    applyLayout();
    buildTop();
    buildLeftTabs();
    bindGrip($('#gripLeft'), 'leftW', '--left-w', false);
    bindGrip($('#gripSide'), 'sideW', '--side-w', true);
    buildPartSearch();
    bindSplit();
    bindKeys();
    app.library = await api('/api/library');
    apply(await api('/api/doc'), { fit: true });
    renderParts();
    renderTools();
    onSelect([]);
    status();
    // 起動時に指定したファイルに自動保存があれば、読み込むかどうかを尋ねてから開く
    if (app.state.pendingAutosave) await openPath(app.state.pendingAutosave);
}

main();
