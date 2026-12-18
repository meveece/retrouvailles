/**
 * treasure.js —— 最最最珍贵的宝贝
 *
 * 他偷偷收着的东西：你送他的礼物、你写给他的信和邮件、你发给他的照片。
 * 每样东西进不进「宝贝」是掷骰子的，收进来的时候他会留一句话（字卡库）。
 */
(function () {
    'use strict';

    const CFG = {
        photoChance: 0.15,      // 你发的照片被他收藏的概率
        letterChance: 0.2,      // 你写的信 / 邮件被他收藏的概率
        scanMs: 90 * 1000,      // 每隔多久扫一次新东西
        bootDelay: 6000,
        maxItems: 60,
        maxPhotos: 12,
        maxImgLen: 420000,      // 太大的图不存，免得撑爆 localStorage
        askAgreeChance: 0.55,   // 长按 → 跟他商量，他同意的概率
        findOutChance: 0.55     // 直接删，他发现的概率
    };
    if (window.BindProb) window.BindProb(CFG, {
        photoChance: 'treasurePhoto',
        letterChance: 'treasureLetter',
        askAgreeChance: 'treasureAsk',
        findOutChance: 'treasureFind'
    });

    let S = null;
    let screen = null;
    let openId = null;

    function storeKey() {
        try { return window.cxViewKey('treasure'); } catch (e) { return 'treasure'; }
    }

    function partnerName() { return (window.cxViewName ? window.cxViewName('对方') : ((typeof settings !== 'undefined' && settings.partnerName) || '对方')); }

    /* 同一样东西只留一份：礼物看名字+价格，照片看原图，信看正文 */
    function itemKey(it) {
        if (!it) return '';
        if (it.kind === 'photo') return 'photo|' + String(it.img || '');
        if (it.kind === 'letter') return 'letter|' + String(it.text || '').trim().slice(0, 300);
        return 'gift|' + String(it.title || '') + '|' + Number(it.price || 0);
    }

    function dedupe(list) {
        const seen = {};
        const out = [];
        (list || []).forEach((it) => {
            if (!it) return;
            const k = itemKey(it);
            if (!k || seen[k]) return;
            seen[k] = 1;
            out.push(it);
        });
        return out;
    }

    function load() {
        if (S) return S;
        try {
            const raw = localStorage.getItem(storeKey());
            const o = raw ? JSON.parse(raw) : null;
            if (o && Array.isArray(o.items)) {
                S = { items: dedupe(o.items), seen: o.seen || {} };
                return S;
            }
        } catch (e) { }
        S = { items: [], seen: {} };
        return S;
    }

    function save() {
        try { localStorage.setItem(storeKey(), JSON.stringify({ items: S.items, seen: S.seen })); } catch (e) { }
    }

    function uid() {
        return 'tr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    }

    function esc(str) {
        return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function toast(text) {
        if (typeof window.showNotification === 'function') window.showNotification(text, 'info', 2600);
    }

    function cardLine(max) {
        try {
            if (typeof window.pickCardLine === 'function') return window.pickCardLine(max || 46, null) || '';
        } catch (e) { }
        try {
            if (Array.isArray(customReplies) && customReplies.length) {
                const pick = String(customReplies[Math.floor(Math.random() * customReplies.length)] || '');
                try { if (window.CardUse && typeof window.CardUse.add === 'function') window.CardUse.add(pick); } catch (e) { }
                return pick;
            }
        } catch (e) { }
        return '';
    }

    function money(n) {
        const v = Number(n) || 0;
        return '¥' + v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function sysText(text) {
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: null,
                type: 'system',
                text: text,
                timestamp: new Date(),
                status: 'received',
                favorited: false,
                note: null
            });
        } catch (e) { }
    }

    function taSay(text) {
        if (!text) return;
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: partnerName(),
                text: text,
                timestamp: new Date(),
                status: 'received',
                type: 'normal',
                favorited: false,
                note: null
            });
        } catch (e) { }
    }

    function pickOne(list) { return list[Math.floor(Math.random() * list.length)]; }

    function fmtDate(t) {
        const d = new Date(t);
        const p = n => String(n).padStart(2, '0');
        return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    /* 收进宝贝：外面已经判过概率的直接调这个 */
    function offer(obj) {
        load();
        if (!obj || !obj.kind) return null;
        if (obj.kind === 'photo' && (!obj.img || String(obj.img).length > CFG.maxImgLen)) return null;
        const item = {
            id: uid(),
            kind: obj.kind,                  // gift | letter | photo
            title: obj.title || '没名字的东西',
            emoji: obj.emoji || '',
            price: Number(obj.price) || 0,
            img: obj.img || '',
            text: String(obj.text || '').slice(0, 600),
            note: String(obj.note || '').slice(0, 80),
            time: Number(obj.time) || Date.now(),
            at: Date.now()
        };
        if (!item.note) item.note = cardLine(46);

        /* 一样东西只收一遍 */
        const k = itemKey(item);
        if (k && S.items.some(x => itemKey(x) === k)) return null;

        S.items.unshift(item);
        /* 照片限个数，太占地方 */
        if (item.kind === 'photo') {
            const photos = S.items.filter(i => i.kind === 'photo');
            if (photos.length > CFG.maxPhotos) {
                const drop = photos.slice(CFG.maxPhotos).map(i => i.id);
                S.items = S.items.filter(i => drop.indexOf(i.id) < 0);
            }
        }
        S.items = S.items.slice(0, CFG.maxItems);
        save();
        if (screen && !screen.classList.contains('tr-hidden') && !openId) render();
        return item;
    }

    /* 扫一遍：照片、信、邮件 */
    function scan() {
        load();
        let changed = false;

        /* 我发出去的照片 */
        try {
            if (typeof messages !== 'undefined' && Array.isArray(messages)) {
                messages.forEach(m => {
                    if (!m || m.sender !== 'user' || !m.image) return;
                    const k = 'p' + m.id;
                    if (S.seen[k]) return;
                    S.seen[k] = 1;
                    changed = true;
                    if (Math.random() >= CFG.photoChance) return;
                    const it = offer({
                        kind: 'photo',
                        title: '你发给他的照片',
                        img: m.image,
                        time: m.timestamp ? new Date(m.timestamp).getTime() : Date.now()
                    });
                    if (it) toast(`「${partnerName()}」把你发的一张照片收进了宝贝`);
                });
            }
        } catch (e) { }

        /* 信箱里我寄出去的信 */
        try {
            const env = window.Envelope && window.Envelope.data;
            const outbox = env && Array.isArray(env.outbox) ? env.outbox : [];
            outbox.forEach(l => {
                if (!l || !l.id) return;
                const k = 'l' + l.id;
                if (S.seen[k]) return;
                S.seen[k] = 1;
                changed = true;
                if (Math.random() >= CFG.letterChance) return;
                const it = offer({
                    kind: 'letter',
                    title: '你寄给他的信',
                    text: l.content,
                    time: l.sentTime || Date.now()
                });
                if (it) toast(`「${partnerName()}」把你写的信收进了宝贝`);
            });
        } catch (e) { }

        if (changed) save();
    }

    /* ---------- 界面 ---------- */
    function build() {
        if (screen) return screen;
        screen = document.createElement('div');
        screen.id = 'treasure-screen';
        screen.className = 'tr-hidden';
        screen.innerHTML = `
            <div class="tr-head">
                <button class="tr-back" id="tr-back"><i class="fas fa-chevron-left"></i></button>
                <div>
                    <div class="tr-title">最最最珍贵的宝贝</div>
                    <div class="tr-sub" id="tr-sub">他偷偷收着的</div>
                </div>
                <div class="tr-count" id="tr-count">0</div>
            </div>
            <div class="tr-banner tr-hidden" id="tr-banner">
                <div class="tr-banner-head">
                    <i class="fas fa-comment-dots" id="tr-banner-icon"></i>
                    <b id="tr-banner-title"></b>
                </div>
                <div class="tr-banner-text" id="tr-banner-text"></div>
            </div>
            <div class="tr-body">
                <div class="tr-grid" id="tr-grid"></div>
            </div>
            <div class="tr-view tr-hidden" id="tr-view"></div>
            <div class="tr-del tr-hidden" id="tr-del">
                <div class="tr-del-box">
                    <div class="tr-del-title">要删掉这个宝贝吗</div>
                    <div class="tr-del-sub">这是他偷偷收着的，删之前可以问一句</div>
                    <div class="tr-del-item" id="tr-del-name"></div>
                    <div class="tr-del-btns">
                        <button class="tr-del-ask" id="tr-del-ask">跟他商量</button>
                        <button class="tr-del-go" id="tr-del-go">直接删除</button>
                    </div>
                    <button class="tr-del-cancel" id="tr-del-cancel">算了</button>
                </div>
            </div>`;
        document.body.appendChild(screen);
        screen.querySelector('#tr-back').addEventListener('click', () => {
            if (openId) { openId = null; screen.querySelector('#tr-view').classList.add('tr-hidden'); render(); return; }
            close();
        });
        screen.querySelector('#tr-grid').addEventListener('click', (e) => {
            const c = e.target.closest('[data-tr]');
            if (!c) return;
            if (lpFired) { lpFired = false; return; }
            view(c.dataset.tr);
        });

        /* 长按 620ms → 问要不要删 */
        const startLp = (e) => {
            const c = e.target.closest('[data-tr]');
            if (!c) return;
            const id = c.dataset.tr;
            clearTimeout(lpTimer);
            lpTimer = setTimeout(() => {
                lpFired = true;
                try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) { }
                openDel(id);
            }, 620);
        };
        const stopLp = () => { clearTimeout(lpTimer); lpTimer = null; };
        screen.querySelector('#tr-grid').addEventListener('pointerdown', startLp);
        ['pointerup', 'pointerleave', 'pointercancel', 'pointermove'].forEach(ev => {
            screen.querySelector('#tr-grid').addEventListener(ev, stopLp);
        });

        screen.querySelector('#tr-del').addEventListener('click', (e) => {
            if (e.target.id === 'tr-del') closeDel();
        });
        screen.querySelector('#tr-del-cancel').addEventListener('click', closeDel);
        screen.querySelector('#tr-del-ask').addEventListener('click', askDel);
        screen.querySelector('#tr-del-go').addEventListener('click', directDel);
        screen.querySelector('#tr-view').addEventListener('click', (e) => {
            if (e.target.id === 'tr-view' || e.target.closest('#tr-view-close')) {
                openId = null;
                screen.querySelector('#tr-view').classList.add('tr-hidden');
            }
        });
        return screen;
    }

    function thumb(it) {
        if (it.kind === 'photo') {
            return `<span class="tr-thumb-img"><img src="${esc(it.img)}" alt=""></span>`;
        }
        if (it.kind === 'gift') {
            return `<span class="tr-thumb-emoji">${esc(it.emoji || '🎁')}</span>`;
        }
        return `<span class="tr-thumb-emoji"><i class="fas fa-envelope-open-text"></i></span>`;
    }

    function kindName(k) {
        return k === 'gift' ? '礼物' : k === 'photo' ? '照片' : '写给他的';
    }

    function render() {
        if (!screen) return;
        load();
        const sub = screen.querySelector('#tr-sub');
        if (sub) sub.textContent = baseSub();
        const cnt = screen.querySelector('#tr-count');
        if (cnt) cnt.textContent = String(S.items.length);

        const grid = screen.querySelector('#tr-grid');
        if (!grid) return;
        if (!S.items.length) {
            grid.innerHTML = `
                <div class="tr-empty">
                    <i class="fas fa-gem"></i>
                    <div>还没有东西被收进来</div>
                    <em>给他买点礼物、写封信、发张照片，他可能会偷偷收着</em>
                </div>`;
            return;
        }
        grid.innerHTML = S.items.map(it => `
            <button class="tr-card tr-${it.kind}" data-tr="${it.id}">
                ${thumb(it)}
                <span class="tr-card-kind">${kindName(it.kind)}</span>
                <span class="tr-card-title">${esc(it.title)}</span>
                <span class="tr-card-time">${fmtDate(it.at)}</span>
                ${it.note ? `<span class="tr-card-note">“${esc(it.note)}”</span>` : ''}
            </button>`).join('');
    }

    function view(id) {
        load();
        const it = S.items.find(x => x.id === id);
        if (!it) return;
        openId = id;
        const el = screen.querySelector('#tr-view');
        const body = it.kind === 'photo'
            ? `<img class="tr-full-img" src="${esc(it.img)}" alt="">`
            : it.kind === 'letter'
                ? `<div class="tr-full-text">${esc(it.text || '（空）').replace(/\n/g, '<br>')}</div>`
                : `<div class="tr-full-gift"><span>${esc(it.emoji || '🎁')}</span><b>${esc(it.title)}</b>
                   ${it.price ? `<em>${money(it.price)}</em>` : ''}</div>
                   ${it.text ? `<div class="tr-full-text">${esc(it.text)}</div>` : ''}`;
        el.innerHTML = `
            <div class="tr-view-box">
                <button class="tr-view-close" id="tr-view-close"><i class="fas fa-times"></i></button>
                <div class="tr-view-kind">${kindName(it.kind)}</div>
                ${body}
                ${it.note ? `<div class="tr-view-note"><i class="fas fa-quote-left"></i>${esc(it.note)}</div>` : ''}
                <div class="tr-view-time">收进来：${new Date(it.at).toLocaleString('zh-CN')}</div>
            </div>`;
        el.classList.remove('tr-hidden');
    }

    /* ---------- 长按删除：可以先跟他商量 ---------- */
    let lpTimer = null;
    let lpFired = false;
    let delId = null;


    function openDel(id) {
        load();
        const it = S.items.find(x => x.id === id);
        if (!it) return;
        delId = id;
        const box = screen.querySelector('#tr-del');
        const name = screen.querySelector('#tr-del-name');
        if (name) name.textContent = (it.emoji ? it.emoji + ' ' : '') + (it.title || '这个东西');
        if (box) box.classList.remove('tr-hidden');
    }

    function closeDel() {
        const box = screen && screen.querySelector('#tr-del');
        if (box) box.classList.add('tr-hidden');
        delId = null;
    }

    function doDel(id) {
        load();
        const i = S.items.findIndex(x => x.id === id);
        if (i < 0) return false;
        S.items.splice(i, 1);
        save();
        if (openId === id) {
            openId = null;
            const v = screen.querySelector('#tr-view');
            if (v) v.classList.add('tr-hidden');
        }
        render();
        return true;
    }

    /* 标题下面那行小字 */
    function baseSub() { return `他偷偷收着的 · ${partnerName()} · 长按可以删`; }

    /* 顶部弹出他的回答 */
    let bannerTimer = null;
    function banner(title, text, ok) {
        if (!screen) return;
        const box = screen.querySelector('#tr-banner');
        if (!box) return;
        const t = screen.querySelector('#tr-banner-title');
        const x = screen.querySelector('#tr-banner-text');
        const ic = screen.querySelector('#tr-banner-icon');
        if (t) t.textContent = title;
        if (x) x.textContent = text || '';
        if (ic) ic.className = 'fas ' + (ok === false ? 'fa-circle-xmark' : 'fa-circle-check');
        box.classList.toggle('is-no', ok === false);
        box.classList.remove('tr-hidden');
        box.classList.remove('is-in');
        void box.offsetWidth;
        box.classList.add('is-in');
        clearTimeout(bannerTimer);
        bannerTimer = setTimeout(() => {
            box.classList.remove('is-in');
            setTimeout(() => { if (!box.classList.contains('is-in')) box.classList.add('tr-hidden'); }, 260);
        }, 5200);
    }

    function hideBanner() {
        if (!screen) return;
        const box = screen.querySelector('#tr-banner');
        if (box) { box.classList.remove('is-in'); box.classList.add('tr-hidden'); }
        clearTimeout(bannerTimer);
    }

    /* 商量：先把话递过去，等他说同意还是不同意 */
    function askDel() {
        if (!delId) return;
        const id = delId;
        const it = S.items.find(x => x.id === id);
        const title = it ? (it.title || '那个东西') : '那个东西';
        closeDel();
        sysText('你问「' + partnerName() + '」：「' + String(title).slice(0, 14) + '」能不能删掉');
        banner('已经问他了', '等他说…', null);
        setTimeout(() => {
            const agree = Math.random() < CFG.askAgreeChance;
            const line = cardLine(40);
            if (agree) {
                if (doDel(id)) {
        
                    banner('他同意了', line, true);
                }
            } else {
    
                banner('他不同意', line, false);
            }
            setTimeout(() => taSay(line), 600 + Math.random() * 700);
        }, 1600 + Math.random() * 2200);
    }

    function directDel() {
        if (!delId) return;
        const id = delId;
        closeDel();
        if (!doDel(id)) return;
        if (Math.random() >= CFG.findOutChance) return;
        const line = cardLine(40);
        setTimeout(() => {
            banner('他发现少了一个', line, false);
            setTimeout(() => taSay(line), 900 + Math.random() * 1200);
        }, 2200 + Math.random() * 4500);
    }

    function open() {
        scan();
        build();
        render();
        openId = null;
        closeDel();
        hideBanner();
        screen.querySelector('#tr-view').classList.add('tr-hidden');
        screen.classList.remove('tr-hidden');
    }

    function close() {
        if (!screen) return;
        closeDel();
        hideBanner();
        screen.classList.add('tr-hidden');
    }

    function boot() {
        setTimeout(scan, CFG.bootDelay);
        setInterval(scan, CFG.scanMs);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.Treasure = {
        open,
        close,
        offer,
        scan,
        askDel: (id) => { openDel(id); askDel(); },
        directDel: (id) => { openDel(id); directDel(); },
        get items() { return load().items; },
        get count() { return load().items.length; }
    };
})();
