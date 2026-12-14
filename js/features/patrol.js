/**
 * patrol.js —— 查岗 + 角色翻转
 *
 * 查岗：输入框左边的放大镜，二级菜单选「定位 / 状态 / 手机」，
 *       由对方决定同意还是拒绝（本地概率模拟）。
 * 角色翻转：输入框换成 TA 的字卡库，只能点字卡说话，点「返回」退出。
 */
(function () {
    'use strict';

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('对方') : (typeof settings !== 'undefined' && settings.partnerName || '对方')); }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function notify(text, type) {
        if (typeof window.showNotification === 'function') window.showNotification(text, type || 'info', 2000);
    }

    function rand(a, b) { return a + Math.random() * (b - a); }

    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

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

    function cardFromPartner(card, state) {
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: partnerName(),
                text: '',
                timestamp: new Date(),
                status: 'received',
                type: 'normal',
                favorited: false,
                note: null,
                special: { kind: 'card', state: state || 'done', card: card }
            });
        } catch (e) { }
    }

    function taLine(text) {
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

    /* ================= 查岗 ================= */
    const PATROL = {
        loc: {
            label: '定位',
            items: [
                '学校图书馆三楼自习区 · 刚刚',
                '宿舍床上，被子蒙着头 · 3 分钟前',
                '楼下便利店，正在挑酸奶 · 刚刚',
                '地铁 2 号线，靠门站着 · 1 分钟前',
                '奶茶店门口排队，第 4 个 · 刚刚',
                '家里客厅沙发，抱着抱枕 · 5 分钟前'
            ],
            ok: ['看吧，没乱跑。', '查就查，又没做亏心事。', '位置都给你了，安心了吧。']
        },
        act: {
            label: '状态',
            items: [
                '在写作业，手机扣在桌上 · 刚刚',
                '刚吃完饭，在刷短视频 · 2 分钟前',
                '说睡着了，其实灯还亮着 · 刚刚',
                '在跟你聊天啊，还能干嘛 · 刚刚',
                '在洗头，手上全是泡 · 4 分钟前'
            ],
            ok: ['就这些，没藏。', '还要查什么，一次问完。']
        },
        phone: {
            label: '手机',
            items: [
                '相册最新一张是食堂的饭 · 刚刚',
                '聊天列表第一个是你 · 刚刚',
                '电量 23%，没在充电 · 刚刚',
                '屏幕使用时间 4 小时 12 分 · 今天',
                '后台开着购物软件，购物车里全是零食 · 刚刚'
            ],
            ok: ['喏，自己看。', '没什么不能看的。']
        }
    };

    /* ---------- 查岗状态：自定义（长按菜单里的三个按钮编辑） ---------- */
    function itemsKey() {
        try { return getStorageKey('patrolItems'); } catch (e) { return 'patrolItems'; }
    }

    function loadCustom() {
        try { return JSON.parse(localStorage.getItem(itemsKey()) || '{}') || {}; } catch (e) { return {}; }
    }

    function saveCustom(obj) {
        try { localStorage.setItem(itemsKey(), JSON.stringify(obj || {})); } catch (e) { }
    }

    function itemsOf(kind) {
        const c = loadCustom()[kind];
        if (Array.isArray(c) && c.length) return c;
        return (PATROL[kind] && PATROL[kind].items) || [];
    }

    let editMask = null;

    function closeEditor() {
        if (editMask && editMask.parentNode) editMask.remove();
        editMask = null;
    }

    function openEditor(kind) {
        const cfg = PATROL[kind];
        if (!cfg) return;
        closePatrol();
        closeEditor();
        const mask = document.createElement('div');
        mask.className = 'pe-mask';
        mask.innerHTML = `
            <div class="pe-card">
                <div class="pe-title">编辑「查${esc(cfg.label)}」的状态</div>
                <div class="pe-sub">一行一条，TA 同意时随机抽一条给你看</div>
                <textarea class="pe-ta" id="pe-ta" spellcheck="false" placeholder="每行写一条…">${esc(itemsOf(kind).join('\n'))}</textarea>
                <div class="pe-row">
                    <button class="pe-btn ghost" data-pe="reset">恢复默认</button>
                    <button class="pe-btn ghost" data-pe="cancel">取消</button>
                    <button class="pe-btn main" data-pe="save">保存</button>
                </div>
            </div>`;
        document.body.appendChild(mask);
        editMask = mask;
        const ta = mask.querySelector('#pe-ta');
        mask.addEventListener('click', (e) => {
            if (e.target === mask) { closeEditor(); return; }
            const b = e.target.closest('[data-pe]');
            if (!b) return;
            const act = b.dataset.pe;
            if (act === 'cancel') { closeEditor(); return; }
            if (act === 'reset') {
                const all = loadCustom();
                delete all[kind];
                saveCustom(all);
                closeEditor();
                notify('已恢复默认');
                return;
            }
            const lines = String(ta.value || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 40);
            if (!lines.length) { notify('至少留一条'); return; }
            const all = loadCustom();
            all[kind] = lines;
            saveCustom(all);
            closeEditor();
            notify('已保存 · 查' + cfg.label);
        });
        setTimeout(() => { try { ta.focus(); } catch (e) { } }, 80);
    }

    let patrolMenu = null;

    function closePatrol() {
        if (patrolMenu) { patrolMenu.remove(); patrolMenu = null; }
    }

    function openMenuAt(anchor, html, onPick) {
        closePatrol();
        const m = document.createElement('div');
        m.className = 'patrol-menu';
        m.innerHTML = html;
        document.body.appendChild(m);
        patrolMenu = m;
        const r = anchor.getBoundingClientRect();
        const w = m.offsetWidth || 168;
        let left = r.left;
        left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
        m.style.left = left + 'px';
        m.style.top = Math.max(8, r.top - (m.offsetHeight || 170) - 8) + 'px';
        m.addEventListener('click', (e) => {
            const b = e.target.closest('[data-kind]');
            if (!b) return;
            closePatrol();
            onPick(b.dataset.kind, b);
        });
        bindLongPress(m);
        return m;
    }

    function bindLongPress(menu) {
        let timer = null;
        const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
        menu.querySelectorAll('.patrol-item').forEach((btn) => {
            const kind = btn.dataset.kind;
            if (!kind || !PATROL[kind]) return;
            btn.addEventListener('pointerdown', () => {
                clearTimer();
                timer = setTimeout(() => {
                    timer = null;
                    btn.classList.add('pe-holding');
                    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (e) { } }
                    openEditor(kind);
                }, 600);
            });
            ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev =>
                btn.addEventListener(ev, () => { clearTimer(); btn.classList.remove('pe-holding'); }));
        });
    }

    function openPatrol(anchor) {
        openMenuAt(anchor, `
            <div class="patrol-menu-title">查「${esc(partnerName())}」的岗</div>
            ${Object.keys(PATROL).map(k => `<button class="patrol-item" data-kind="${k}">
                <i class="fas ${k === 'loc' ? 'fa-location-dot' : k === 'act' ? 'fa-hourglass-half' : 'fa-mobile-screen'}"></i>
                <span>查${PATROL[k].label}</span>
            </button>`).join('')}
            <div class="patrol-menu-tip">TA 可以同意，也可以拒绝 · 长按可改状态</div>`, doPatrol);
    }

    function doPatrol(kind) {
        const cfg = PATROL[kind];
        if (!cfg) return;
        const name = partnerName();
        sysText(`你查了「${name}」的岗 · ${cfg.label}`);
        const pass = Math.random() < 0.7;
        const detail = pick(itemsOf(kind));
        setTimeout(() => {
            if (pass) {
                cardFromPartner({
                    title: '查岗通过 · ' + cfg.label,
                    text: detail,
                    result: '「' + name + '」同意了这次查岗'
                }, 'pass');
                // 定位：额外弹一张地图页，标出我和 TA 的位置
                if (kind === 'loc' && window.LocMap && typeof window.LocMap.show === 'function') {
                    const parts = String(detail).split(' · ');
                    setTimeout(() => {
                        try {
                            window.LocMap.show({
                                taPlace: parts[0] || detail,
                                taAgo: parts[1] || '刚刚'
                            });
                        } catch (e) { }
                    }, 900);
                }
            } else {
                cardFromPartner({
                    title: '查岗被拒绝',
                    text: '',
                    result: `「${name}」拒绝了`
                }, 'refused');
            }
        }, rand(2000, 4200));
    }

    /* ================= 起床 / 睡觉提醒 ================= */
    const SLEEP = {
        wake: {
            label: '起床',
            accept: 0.7,
            cardTitle: '起床提醒 · 已接受',
            items: [
                '起了，正在洗脸 · 刚刚',
                '已经在路上了 · 3 分钟前',
                '被子掀了，人还坐着没动 · 刚刚',
                '刚喝完一杯水，人清醒了 · 2 分钟前'
            ],
            ok: ['起了，别催。', '知道啦，这就起。', '你比闹钟还准。'],
            refuseTitle: '起床提醒 · 被拒绝',
            refuse: ['再睡五分钟。', '今天不想起。', '别吵，闹钟还没响。']
        },
        sleep: {
            label: '睡觉',
            accept: 0.65,
            cardTitle: '睡觉提醒 · 已接受',
            items: [
                '关灯了，手机放桌上 · 刚刚',
                '已经躺下，被子盖好了 · 2 分钟前',
                '在洗漱，马上睡 · 刚刚',
                '眼睛已经闭上了 · 刚刚'
            ],
            ok: ['这就睡。', '好，晚安。', '听你的，睡了。'],
            refuseTitle: '睡觉提醒 · 被拒绝',
            refuse: ['还早，再玩一会儿。', '我睡不着。', '你先睡，我再等等。']
        },
        meal: {
            label: '吃饭',
            accept: 0.78,
            cardTitle: '吃饭提醒 · 已接受',
            items: [
                '在吃了，外卖刚到 · 刚刚',
                '正往食堂走 · 2 分钟前',
                '已经点好了，等着上 · 刚刚',
                '在吃，你先吃你的 · 1 分钟前'
            ],
            ok: ['这就去吃。', '点了，你别等我。', '知道啦，马上吃。'],
            refuseTitle: '吃饭提醒 · 被拒绝',
            refuse: ['还不饿。', '等会儿再吃。', '手头这点事弄完就吃。']
        }
    };

    function openSleep(anchor) {
        openMenuAt(anchor, `
            <div class="patrol-menu-title">提醒「${esc(partnerName())}」</div>
            <button class="patrol-item" data-kind="wake"><i class="fas fa-sun"></i><span>提醒起床</span></button>
            <button class="patrol-item" data-kind="sleep"><i class="fas fa-moon"></i><span>提醒睡觉</span></button>
            <button class="patrol-item" data-kind="meal"><i class="fas fa-bowl-rice"></i><span>提醒吃饭</span></button>
            <div class="patrol-menu-tip">TA 可以同意，也可以拒绝</div>`, doSleep);
    }

    function doSleep(kind) {
        const cfg = SLEEP[kind];
        if (!cfg) return;
        const name = partnerName();
        sysText(`你提醒了「${name}」该${cfg.label}了`);
        const pass = Math.random() < cfg.accept;
        setTimeout(() => {
            if (pass) {
                cardFromPartner({
                    title: cfg.cardTitle,
                    text: '',
                    result: `「${name}」同意了`
                }, 'pass');
            } else {
                cardFromPartner({
                    title: cfg.refuseTitle,
                    text: '',
                    result: `「${name}」拒绝了`
                }, 'refused');
            }
        }, rand(1800, 3600));
    }

    /* ---------- 对方自己报状态：醒了 / 困了 / 在吃饭 / 不想起 ---------- */
    const TA_STATES = [
        {
            key: 'wake', sys: '醒了', cardTitle: 'TA · 醒了',
            lines: []
        },
        {
            key: 'lazy', sys: '不想起床', cardTitle: 'TA · 不想起床',
            lines: []
        },
        {
            key: 'sleepy', sys: '困了', cardTitle: 'TA · 困了',
            lines: []
        },
        {
            key: 'eat', sys: '在吃饭', cardTitle: 'TA · 在吃饭',
            lines: []
        }
    ];

    const SELF_CFG = { every: 9 * 60 * 1000, chance: 0.10, cooldown: 20 * 60 * 1000 };
    if (window.BindProb) {
        window.BindProb(SELF_CFG, { chance: 'patrolSelfState' });
        window.BindProb(SLEEP.wake, { accept: 'patrolWakeAccept' });
        window.BindProb(SLEEP.sleep, { accept: 'patrolSleepAccept' });
        window.BindProb(SLEEP.meal, { accept: 'patrolMealAccept' });
    }

    function selfStateKey() {
        try { return getStorageKey('taSelfState'); } catch (e) { return 'taSelfState'; }
    }

    function taSelfState(force) {
        /* 概率调到 0 就是彻底不报，连「刚进站那一次」也不给 */
        if (!(Number(SELF_CFG.chance) > 0)) return false;
        let last = 0;
        try { last = Number(localStorage.getItem(selfStateKey()) || 0); } catch (e) { }
        if (!force) {
            if (Date.now() - last < SELF_CFG.cooldown) return false;
            if (Math.random() > SELF_CFG.chance) return false;
        }
        try { localStorage.setItem(selfStateKey(), String(Date.now())); } catch (e) { }
        const st = pick(TA_STATES);
        let line = '';
        try { line = window.pickCardLine(60, null) || ''; } catch (e) { }
        cardFromPartner({
            title: st.cardTitle,
            text: line,
            result: ''
        }, 'pass');
        return true;
    }

    function bootSelfState() {
        setTimeout(() => { taSelfState(true); }, rand(45000, 90000));
        setInterval(() => { taSelfState(false); }, SELF_CFG.every);
    }

    /* ================= 角色翻转 ================= */
    function swapKey() {
        try { return getStorageKey('roleSwap'); } catch (e) { return 'roleSwap'; }
    }

    function isSwapped() {
        try { return localStorage.getItem(swapKey()) === '1'; } catch (e) { return false; }
    }

    function setSwapped(on) {
        try { localStorage.setItem(swapKey(), on ? '1' : '0'); } catch (e) { }
    }

    function cards() {
        try {
            if (window.CardPool && typeof window.CardPool.all === 'function') return window.CardPool.all();
        } catch (e) { }
        return [];
    }

    function buildPanel() {
        if (document.getElementById('swap-panel')) return document.getElementById('swap-panel');
        const wrap = document.querySelector('.input-area-wrapper');
        if (!wrap) return null;
        const panel = document.createElement('div');
        panel.id = 'swap-panel';
        panel.innerHTML = `
            <div class="swap-head">
                <span class="swap-title"><i class="fas fa-arrows-rotate"></i> 角色翻转中 · 你是「<b id="swap-who"></b>」的字卡</span>
                <button id="swap-exit" title="退出角色翻转"><i class="fas fa-reply"></i> 返回</button>
            </div>
            <div class="swap-cards" id="swap-cards"></div>
            <div class="swap-pager" id="swap-pager">
                <span class="swap-pager-info"><b id="swap-page-info">1 / 1</b> · <span id="swap-count"></span></span>
                <span class="swap-pager-btns">
                    <button id="swap-prev" title="上一页"><i class="fas fa-chevron-left"></i></button>
                    <button id="swap-next" title="下一页"><i class="fas fa-chevron-right"></i></button>
                </span>
            </div>`;
        wrap.insertBefore(panel, wrap.firstChild);
        panel.querySelector('#swap-exit').addEventListener('click', () => exitSwap());
        panel.querySelector('#swap-prev').addEventListener('click', () => turnPage(-1));
        panel.querySelector('#swap-next').addEventListener('click', () => turnPage(1));
        return panel;
    }

    let swapPage = 0;
    const SWAP_PER_PAGE = 15;   // 3 列 × 5 行

    function renderCards() {
        const box = document.getElementById('swap-cards');
        if (!box) return;
        const list = cards();
        const pager = document.getElementById('swap-pager');
        if (!list.length) {
            box.innerHTML = '<div class="swap-empty">TA 的字卡库还是空的，先去「字卡回复」里加几张</div>';
            if (pager) pager.style.display = 'none';
            return;
        }
        const total = Math.max(1, Math.ceil(list.length / SWAP_PER_PAGE));
        if (swapPage > total - 1) swapPage = total - 1;
        if (swapPage < 0) swapPage = 0;
        const start = swapPage * SWAP_PER_PAGE;
        const slice = list.slice(start, start + SWAP_PER_PAGE);
        box.innerHTML = slice.map((t, i) => {
            const idx = start + i;
            const label = t.length > 26 ? t.slice(0, 26) + '…' : t;
            return `<button class="swap-card" data-i="${idx}" title="${esc(t)}">${esc(label)}</button>`;
        }).join('');
        box.querySelectorAll('.swap-card').forEach(b => {
            b.addEventListener('click', () => sendCard(list[Number(b.dataset.i)]));
        });
        box.scrollTop = 0;
        if (pager) {
            pager.style.display = total > 1 ? 'flex' : 'none';
            const info = document.getElementById('swap-page-info');
            const count = document.getElementById('swap-count');
            if (info) info.textContent = (swapPage + 1) + ' / ' + total;
            if (count) count.textContent = '共 ' + list.length + ' 张';
            const prev = document.getElementById('swap-prev');
            const next = document.getElementById('swap-next');
            if (prev) prev.disabled = swapPage === 0;
            if (next) next.disabled = swapPage >= total - 1;
        }
    }

    function turnPage(d) {
        const total = Math.max(1, Math.ceil(cards().length / SWAP_PER_PAGE));
        const next = swapPage + d;
        if (next < 0 || next > total - 1) return;
        swapPage = next;
        renderCards();
    }

    function sendCard(text) {
        if (!text) return;
        // 黄牌禁言期间不能用字卡
        try {
            const left = (window.YellowCard && window.YellowCard.meBlockedMs) ? window.YellowCard.meBlockedMs() : 0;
            if (left > 0) {
                if (typeof window.showNotification === 'function') {
                    window.showNotification(`你被禁言了，还要等 ${Math.ceil(left / 1000)} 秒才能用字卡`, 'info', 2600);
                }
                return;
            }
        } catch (e) { }
        addMessage({
            id: Date.now() + Math.random(),
            sender: 'user',
            text: text,
            timestamp: new Date(),
            status: 'sent',
            type: 'normal',
            favorited: false,
            note: null
        });
        setTimeout(() => {
            let line = '';
            try { line = window.pickCardLine(60, null) || ''; } catch (e) { }
            if (line) taLine(line);
        }, rand(1100, 2400));
    }

    function enterSwap() {
        const panel = buildPanel();
        if (!panel) return;
        setSwapped(true);
        panel.style.display = '';
        document.body.classList.add('role-swap');
        const who = document.getElementById('swap-who');
        if (who) who.textContent = partnerName();
        const area = document.querySelector('.input-area');
        if (area) area.style.display = 'none';
        swapPage = 0;
        renderCards();

    }

    function exitSwap() {
        setSwapped(false);
        document.body.classList.remove('role-swap');
        const panel = document.getElementById('swap-panel');
        if (panel) panel.style.display = '';
        const area = document.querySelector('.input-area');
        if (area) area.style.display = '';

    }

    function restoreSwap() {
        if (!isSwapped()) return;
        const panel = buildPanel();
        if (!panel) return;
        panel.style.display = '';
        document.body.classList.add('role-swap');
        const who = document.getElementById('swap-who');
        if (who) who.textContent = partnerName();
        const area = document.querySelector('.input-area');
        if (area) area.style.display = 'none';
        swapPage = 0;
        renderCards();
    }

    /* ================= 按钮挂载 ================= */
    function mkBtn(id, icon, title) {
        const b = document.createElement('button');
        b.id = id;
        b.className = 'attachment-btn input-btn collapse-hideable';
        b.title = title;
        b.innerHTML = '<i class="fas ' + icon + '"></i>';
        return b;
    }

    /* 群里这两项一律不出现：包括已经挂上去的、被挪进「更多工具」面板的 */
    const GROUP_HIDE_IDS = ['patrol-btn', 'sleep-btn', 'patrol-btn-extra', 'sleep-btn-extra'];
    function hideGroupOnly() {
        GROUP_HIDE_IDS.forEach(function (id) {
            const el = document.getElementById(id);
            if (el && el.parentNode) el.parentNode.removeChild(el);
        });
        Array.prototype.forEach.call(
            document.querySelectorAll('#tools-pager [id="patrol-btn"], #tools-pager [id="sleep-btn"]'),
            function (el) { if (el && el.parentNode) el.parentNode.removeChild(el); }
        );
    }
    let groupWatchTimer = null;
    function startGroupWatch() {
        if (groupWatchTimer) return;
        let n = 0;
        groupWatchTimer = setInterval(function () {
            n++;
            const g = !!(window.cxIsGroup && window.cxIsGroup());
            if (g) hideGroupOnly();
            if (g || n >= 15) { clearInterval(groupWatchTimer); groupWatchTimer = null; }
        }, 400);
    }

    function mount() {
        const area = document.querySelector('.input-area');
        if (!area) return false;
        // 按钮统一挂在输入条上层的工具行里
        const host = document.getElementById('input-tools') || area;
        /* 群里不挂查岗 / 睡觉：群里只留黄牌（黄牌每次会先问罚谁） */
        const isGroup = !!(window.cxIsGroup && window.cxIsGroup());
        if (!isGroup && !document.getElementById('patrol-btn')) {
            const b = mkBtn('patrol-btn', 'fa-magnifying-glass', '查岗（定位 / 状态 / 手机）');
            b.addEventListener('click', (e) => { e.preventDefault(); openPatrol(b); });
            host.appendChild(b);
        }
        if (!document.getElementById('swap-btn')) {
            const b2 = mkBtn('swap-btn', 'fa-arrows-rotate', '角色翻转（用 TA 的字卡说话）');
            b2.addEventListener('click', (e) => {
                e.preventDefault();
                if (isSwapped()) exitSwap(); else enterSwap();
            });
            host.appendChild(b2);
        }
        if (!isGroup && !document.getElementById('sleep-btn')) {
            const b3 = mkBtn('sleep-btn', 'fa-bed', '提醒起床 / 睡觉');
            b3.addEventListener('click', (e) => { e.preventDefault(); openSleep(b3); });
            host.appendChild(b3);
        }
        // 折叠「更多」面板里的第二层入口
        const grid = document.querySelector('#collapsed-extras-panel .collapsed-extras-inner > div');
        if (grid && !document.getElementById('patrol-btn-extra')) {
            if (!isGroup) {
            const e1 = document.createElement('button');
            e1.className = 'collapsed-extra-btn';
            e1.id = 'patrol-btn-extra';
            e1.title = '查岗';
            e1.innerHTML = '<i class="fas fa-magnifying-glass"></i>';
            e1.addEventListener('click', () => {
                const p = document.getElementById('collapsed-extras-panel');
                if (p) p.style.display = 'none';
                const exp = document.getElementById('collapse-expand-btn');
                if (exp) exp.classList.remove('open');
                openPatrol(e1);
            });
            grid.appendChild(e1);
            }

            const e2 = document.createElement('button');
            e2.className = 'collapsed-extra-btn';
            e2.id = 'swap-btn-extra';
            e2.title = '角色翻转';
            e2.innerHTML = '<i class="fas fa-arrows-rotate"></i>';
            e2.addEventListener('click', () => {
                const p = document.getElementById('collapsed-extras-panel');
                if (p) p.style.display = 'none';
                const exp = document.getElementById('collapse-expand-btn');
                if (exp) exp.classList.remove('open');
                if (isSwapped()) exitSwap(); else enterSwap();
            });
            grid.appendChild(e2);

            const e3 = document.createElement('button');
            e3.className = 'collapsed-extra-btn';
            e3.id = 'sleep-btn-extra';
            e3.title = '提醒起床 / 睡觉';
            e3.innerHTML = '<i class="fas fa-bed"></i>';
            e3.addEventListener('click', () => {
                const p = document.getElementById('collapsed-extras-panel');
                if (p) p.style.display = 'none';
                const exp = document.getElementById('collapse-expand-btn');
                if (exp) exp.classList.remove('open');
                openSleep(e3);
            });
            if (!isGroup) grid.appendChild(e3);
        }
        /* 群判定要读会话表（异步），刚刷新时可能还没准备好：
           先照当时的判断挂，随后连着复查，一旦确认是群就把这两项撤干净 */
        if (isGroup) hideGroupOnly();
        else startGroupWatch();
        return true;
    }

    function boot() {
        if (mount()) { restoreSwap(); }
        bootSelfState();
        let tries = 0;
        const timer = setInterval(() => {
            tries++;
            if (mount()) {
                restoreSwap();
                if (tries > 2) clearInterval(timer);
            }
            if (tries > 40) clearInterval(timer);
        }, 300);
        document.addEventListener('click', (e) => {
            if (!patrolMenu) return;
            if (e.target.closest('.patrol-menu')) return;
            if (e.target.closest('#patrol-btn, #patrol-btn-extra, #sleep-btn, #sleep-btn-extra')) return;
            closePatrol();
        });
        /* 不重载就换了会话时，也把群里的这两项收干净 */
        window.addEventListener('hashchange', () => {
            setTimeout(() => {
                if (window.cxIsGroup && window.cxIsGroup()) hideGroupOnly();
                else { mount(); restoreSwap(); startGroupWatch(); }
            }, 900);
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.Patrol = { openPatrol, doPatrol, openSleep, doSleep, enterSwap, exitSwap, selfState: taSelfState };
})();
