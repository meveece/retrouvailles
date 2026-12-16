/**
 * tease.js —— 朝对方头像扔东西 / 擦干净要对方同意 / 锁屏警告
 *
 * 全部是本地模拟：没有后端，随机数决定对方的心软与拒绝。
 */
(function () {
    'use strict';

    const ITEMS = [
        { k: 'tomato', emoji: '🍅', name: '番茄' },
        { k: 'poop', emoji: '💩', name: '大便' },
        { k: 'egg', emoji: '🥚', name: '鸡蛋' },
        { k: 'snowball', emoji: '❄️', name: '雪球' }
    ];

    const CFG = {
        warnChance: 0.10,       // 每次对方回完话，10% 概率来一张警告
        hitBackChance: 0.45,    // 我扔完，对方 45% 概率扔回来
        cleanAgreeChance: 0.55, // 我请求擦干净时，对方 55% 同意
        softChance: 0.55,       // 求饶后对方 55% 心软，剩下 45% 直接拒绝
        taDodgeChance: 0.35,    // 我扔过去时，对方 35% 概率躲开
        meDodgeChance: 0.6,     // 他扔回来时，我点躲开有 60% 概率真躲掉
        warnIgnoreAngry: 0.3,   // 无视警告之后对方生气的概率
        warnIgnoreCountdown: 0.55, // 无视之后先来一轮 3-2-1 再问一遍的概率
        warnLockChance: 0.10,   // 生气之后再锁屏的概率
        warnLockSeconds: 30
    };
    if (window.BindProb) window.BindProb(CFG, {
        warnChance: 'teaseWarn',
        hitBackChance: 'teaseHitBack',
        cleanAgreeChance: 'teaseCleanAgree',
        softChance: 'teaseSoft',
        taDodgeChance: 'teaseTaDodge',
        meDodgeChance: 'teaseMeDodge',
        warnIgnoreAngry: 'teaseIgnoreAngry',
        warnIgnoreCountdown: 'teaseWarnCountdown',
        warnLockChance: 'teaseWarnLock'
    });

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('对方') : (typeof settings !== 'undefined' && settings.partnerName || '对方')); }

    function rand(a, b) { return a + Math.random() * (b - a); }

    // 消息结构有两套 class，两个都要认
    const RECV_SEL = '.message-wrapper.received, .message.message-received';
    const SENT_SEL = '.message-wrapper.sent, .message.message-sent';
    const ANY_MSG_SEL = '.message-wrapper, .message.message-received, .message.message-sent';

    /* ---------- 状态 ---------- */
    function sessionReady() {
        try {
            if (typeof SESSION_ID !== 'undefined' && SESSION_ID) return true;
        } catch (e) { }
        return false;
    }

    function key() {
        try { return getStorageKey('teaseState'); }
        catch (e) { return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'teaseState'; }
    }

    function empty() {
        return {
            ta: { tomato: 0, poop: 0, egg: 0, snowball: 0 },
            me: { tomato: 0, poop: 0, egg: 0, snowball: 0 },
            target: { ta: '', me: '' }   // 记住扔的是哪一条消息，东西只摞在那条的头像上
        };
    }

    let state = null;

    function getState() {
        if (state) return state;
        try {
            const raw = localStorage.getItem(key());
            if (raw) {
                const o = JSON.parse(raw);
                state = Object.assign(empty(), o || {});
                state.ta = Object.assign({ tomato: 0, poop: 0, egg: 0, snowball: 0 }, o && o.ta);
                state.me = Object.assign({ tomato: 0, poop: 0, egg: 0, snowball: 0 }, o && o.me);
                state.target = Object.assign({ ta: '', me: '' }, o && o.target);
                return state;
            }
        } catch (e) { }
        state = empty();
        return state;
    }

    function saveState() {
        try { localStorage.setItem(key(), JSON.stringify(getState())); } catch (e) { }
    }

    function total(who) {
        const s = getState()[who] || {};
        return ITEMS.reduce((n, it) => n + (s[it.k] || 0), 0);
    }

    /* ---------- 在一摞：只摞在被双击的那条消息的头像上 ---------- */
    function stackHTML(who) {
        const counts = getState()[who] || {};
        const list = [];
        ITEMS.forEach(it => {
            const n = Math.min(Number(counts[it.k] || 0), 20);
            for (let i = 0; i < n; i++) list.push(it.emoji);
        });
        const show = list.slice(0, 5);
        const rest = list.length - show.length;
        return show.map(e => `<span>${e}</span>`).join('') +
            (rest > 0 ? `<span class="more">+${rest}</span>` : '');
    }

    function lastVisible(sel) {
        const list = document.querySelectorAll(sel);
        for (let i = list.length - 1; i >= 0; i--) {
            const el = list[i];
            if (!el) continue;
            const r = el.getBoundingClientRect();
            if (r.height > 0 && getComputedStyle(el).display !== 'none') return el;
        }
        return null;
    }

    function targetWrap(who) {
        const st = getState();
        const id = st.target && st.target[who];
        if (id) {
            const w = document.querySelector('[data-msg-id="' + String(id).replace(/"/g, '') + '"]');
            if (w) return w;
        }
        // 优先用真正包住头像的那层（.message-wrapper.received），没有再退回外层
        const prim = who === 'ta' ? '.message-wrapper.received' : '.message-wrapper.sent';
        const sec = who === 'ta' ? '.message.message-received' : '.message.message-sent';
        return lastVisible(prim) || lastVisible(sec);
    }

    function paintAll() {
        document.querySelectorAll('.splat-stack').forEach(el => el.remove());
        ['ta', 'me'].forEach(who => {
            if (total(who) <= 0) return;
            const w = targetWrap(who);
            if (!w) return;
            const stack = document.createElement('div');
            stack.className = 'splat-stack ' + who;
            stack.innerHTML = stackHTML(who);
            w.appendChild(stack);
        });
    }

    function renderAll() { paintAll(); }

    /* ---------- 消息 ---------- */
    function addSys(text) {
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: null,
                type: 'system',
                text: text,
                timestamp: new Date(),
                status: 'received'
            });
        } catch (e) { }
    }

    function addTaCard(card, state2) {
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: partnerName(),
                text: '',
                type: 'normal',
                special: { kind: 'card', card: card, state: state2 || 'pending' },
                timestamp: new Date(),
                status: 'received',
                favorited: false,
                note: null
            });
            if (typeof playSound === 'function') { try { playSound('message'); } catch (e) { } }
        } catch (e) { console.warn('[tease] 卡片发送失败', e); }
    }

    function addMyCard(card) {
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: 'user',
                text: '',
                type: 'normal',
                special: { kind: 'card', card: card, state: 'pending' },
                timestamp: new Date(),
                status: 'sent',
                favorited: false,
                note: null
            });
        } catch (e) { }
    }

    function findMsg(id) {
        try {
            if (Array.isArray(messages)) return messages.find(m => String(m.id) === String(id)) || null;
        } catch (e) { }
        return null;
    }

    function refresh() {
        try { if (typeof renderMessages === 'function') renderMessages(true); } catch (e) { }
        try { if (typeof saveData === 'function') saveData(); } catch (e) { }
        paintAll();
    }

    function cardLine(maxLen) {
        try {
            if (typeof window.pickCardLine === 'function') {
                const t = window.pickCardLine(maxLen || 40, null);
                if (t) return t;
            }
        } catch (e) { }
        return '';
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
                favorited: false,
                note: null,
                type: 'normal'
            });
        } catch (e) { }
    }

    /* ---------- 扔东西 ---------- */
    function throwItem(k) {
        const it = ITEMS.find(x => x.k === k);
        if (!it) return;
        const st = getState();
        const dodged = Math.random() < CFG.taDodgeChance;
        closeMenu();

        if (dodged) {
            /* 他偏头躲开：东西不挂在他脸上 */
            addSys(`你朝「${partnerName()}」扔了一个${it.name}，「${partnerName()}」偏头躲开了`);
            setTimeout(() => {
                taSay(cardLine(40));
            }, 900 + Math.random() * 900);
        } else {
            st.ta[k] = (st.ta[k] || 0) + 1;
            saveState();
            renderAll();
            addSys(`你朝「${partnerName()}」扔了一个${it.name}`);
            setTimeout(paintAll, 120);   // addSys 重渲染会把那一摞冲掉，补回来
        }

        // 对方反应：可能扔回来
        setTimeout(() => {
            if (Math.random() < CFG.hitBackChance) {
                const back = ITEMS[Math.floor(Math.random() * ITEMS.length)];
                // 这次不自动躲 —— 把选择权交给你
                addTaCard({
                    title: '躲开吗',
                    text: `「${partnerName()}」把${back.name}扔回来了`,
                    item: back.k,
                    itemName: back.name,
                    options: [
                        { v: 'dodge', label: '躲开', tone: 'yes' }
                    ]
                });
                refresh();
            } else {
                const line = cardLine(40);
                taSay(line);
            }
        }, dodged ? 2200 + Math.random() * 1600 : 1600 + Math.random() * 2200);
    }

    /* 他扔回来的东西：点躲开，能不能躲掉看命 */
    function resolveThrow(msg, act) {
        const card = msg.special.card || {};
        const k = card.item;
        const name = card.itemName || '东西';
        const st = getState();

        if (act === 'dodge' && Math.random() < CFG.meDodgeChance) {
            msg.special.state = 'dodge';
            msg.special.card.result = '你躲开了，砸在墙上';
            refresh();
            setTimeout(() => taSay(cardLine(40)), 900 + Math.random() * 800);
            return;
        }

        // 没躲开（或者压根没点躲开）：砸中
        msg.special.state = act === 'dodge' ? 'miss' : 'take';
        msg.special.card.result = act === 'dodge'
            ? `没躲开，砸中了，你脸上挂着${name}`
            : `砸中了，你脸上挂着${name}`;
        st.me[k] = (st.me[k] || 0) + 1;
        saveState();
        renderAll();
        addSys(`「${partnerName()}」的${name}砸在你脸上`);
        setTimeout(paintAll, 120);
        refresh();
        setTimeout(() => { askCleanMine({ k: k, name: name }); }, 2000 + Math.random() * 1500);
    }

    /* 我请求擦干净对方的脸（要他同意） */
    function requestCleanTa() {
        closeMenu();
        if (total('ta') <= 0) {
            notify('他脸上挺干净的', 'info');
            return;
        }
        const card = {
            title: '清理请求',
            text: `你想把「${partnerName()}」脸上的东西擦掉`,
            options: []
        };
        addMyCard(card);
        refresh();
        setTimeout(() => {
            // 找到刚发的那张（sender 是我、state pending、标题清理请求）
            let msg = null;
            try {
                msg = (messages || []).slice().reverse().find(m => m.special && m.special.kind === 'card' && m.sender === 'user' && m.special.state === 'pending' && m.special.card && m.special.card.title === '清理请求');
            } catch (e) { }
            const agree = Math.random() < CFG.cleanAgreeChance;
            if (msg) {
                msg.special.state = agree ? 'agree' : 'refuse';
                msg.special.card.result = agree ? `「${partnerName()}」同意了，擦干净了` : `「${partnerName()}」不同意，说留着`;
            }
            if (agree) {
                getState().ta = { tomato: 0, poop: 0, egg: 0, snowball: 0 };
                saveState();
                renderAll();
            }
            refresh();
            setTimeout(() => {
                taSay(agree ? (cardLine(40)) : (cardLine(40)));
            }, 900);
        }, 1800 + Math.random() * 1600);
    }

    /* 对方扔完我，问要不要帮我擦 */
    function askCleanMine(item) {
        addTaCard({
            title: '要我帮你擦掉吗',
            text: `你脸上挂着${item.name}，我帮你擦？`,
            options: [
                { v: 'clean-yes', label: '同意', tone: 'yes' },
                { v: 'clean-no', label: '不同意', tone: 'no' }
            ]
        });
        refresh();
    }

    /* ---------- 警告（只剩锁屏警告） ---------- */
    let calmUntil = 0;   // 大方承认之后，他不会再追问，消停一阵

    function maybeWarn() {
        if (Date.now() < calmUntil) return;
        if (Math.random() > CFG.warnChance) return;
        const card = {
            title: '锁屏警告',
            head: 'lock',
            text: '',
            options: [
                { v: 'plead', label: '求饶', tone: 'yes' },
                { v: 'admit', label: '大方承认', tone: 'yes' },
                { v: 'ignore', label: '无视', tone: 'no' }
            ]
        };
        setTimeout(() => {
            addTaCard(card);
            refresh();
        }, 1200 + Math.random() * 1600);
    }

    const HARD_LINES = {
        lock: []
    };

    /* ---------- 3 · 2 · 1 倒数 ---------- */
    function showCountdown(done) {
        const el = document.createElement('div');
        el.className = 'tc-count';
        el.innerHTML = '<div class="tc-count-card"><b id="tc-count-num">3</b></div>';
        document.body.appendChild(el);
        const num = el.querySelector('#tc-count-num');
        let n = 3;
        const step = () => {
            num.textContent = String(n);
            num.style.animation = 'none';
            void num.offsetWidth;
            num.style.animation = '';
            if (n === 1) {
                setTimeout(() => {
                    el.remove();
                    if (typeof done === 'function') done();
                }, 780);
                return;
            }
            n--;
            setTimeout(step, 780);
        };
        step();
    }

    /* 倒数之后他再问一遍：休息就放过，不休息就锁 */
    function resolveRest(msg, act) {
        if (act === 'rest-yes') {
            msg.special.state = 'agree';
            msg.special.card.result = '你答应去休息了，他没再为难你';
            refresh();
            setTimeout(() => taSay(cardLine(40)), 700 + Math.random() * 500);
            return;
        }
        msg.special.state = 'refuse';
        msg.special.card.result = '你说不休息，他把手机锁了';
        refresh();
        setTimeout(() => taSay(cardLine(40)), 600 + Math.random() * 500);
        setTimeout(() => {
            addSys(`「${partnerName()}」把你的手机锁了`);
            refresh();
            if (window.PatrolMe && typeof window.PatrolMe.lock === 'function') {
                window.PatrolMe.lock(CFG.warnLockSeconds);
            }
        }, 1500);
    }

    function resolveWarn(msg, act) {
        const kind = 'lock';
        if (act === 'plead') {
            msg.special.state = 'plead';
            msg.special.card.result = '你求饶了，等他心软';
            refresh();
            setTimeout(() => {
                const soft = Math.random() < CFG.softChance;
                msg.special.state = soft ? 'soft' : 'hard';
                msg.special.card.result = soft
                    ? `「${partnerName()}」心软了，说下次不许`
                    : `「${partnerName()}」拒绝了你的求饶`;
                refresh();
                setTimeout(() => {
                    if (soft) {
                        taSay(cardLine(40));
                        return;
                    }
                    const pool = HARD_LINES.lock;
                    taSay((pool && pool.length) ? pool[Math.floor(Math.random() * pool.length)] : cardLine(40));
                }, 800);
            }, 1500 + Math.random() * 1400);
        } else if (act === 'admit') {
            /* 大方承认：他就不追问了，也不再拿这事压你 */
            msg.special.state = 'admit';
            msg.special.card.result = `你大方承认了，「${partnerName()}」没再追问`;
            calmUntil = Date.now() + 40 * 60 * 1000;
            refresh();
            setTimeout(() => {
                taSay(cardLine(40));
            }, 700 + Math.random() * 600);
        } else {
            msg.special.state = 'ignore';
            msg.special.card.result = '你选择了无视';
            refresh();
            setTimeout(() => {
                // 先来一轮 3-2-1：倒数完再问一遍休不休息
                if (Math.random() < CFG.warnIgnoreCountdown) {
                    taSay(cardLine(30));
                    setTimeout(() => {
                        showCountdown(() => {
                            addTaCard({
                                title: '休息吗',
                                head: 'lock',
                                text: `「${partnerName()}」又问了你一遍：现在去休息吗？`,
                                options: [
                                    { v: 'rest-yes', label: '休息', tone: 'yes' },
                                    { v: 'rest-no', label: '不休息', tone: 'no' }
                                ]
                            });
                            refresh();
                        });
                    }, 700);
                    return;
                }
                const angry = Math.random() < CFG.warnIgnoreAngry;
                if (!angry) {
                    taSay(cardLine(40));
                    return;
                }
                taSay(cardLine(40));
                refresh();
                // 和查岗一样：生气之后再掷一次，够狠就直接锁屏
                if (Math.random() < CFG.warnLockChance && window.PatrolMe && typeof window.PatrolMe.lock === 'function') {
                    setTimeout(() => {
                        addSys(`「${partnerName()}」生气了，把你的手机锁了`);
                        refresh();
                        window.PatrolMe.lock(CFG.warnLockSeconds);
                    }, 900 + Math.random() * 800);
                }
            }, 1200 + Math.random() * 1200);
        }
    }

    /* ---------- 菜单 ---------- */
    let menu = null;

    function closeMenu() {
        if (menu) { menu.remove(); menu = null; }
    }

    function openMenu(anchor, target) {
        closeMenu();
        const isTa = target === 'ta';
        // 记住点的是哪一条消息，扔上去的东西就摞在它的头像上
        try {
            const wrap = anchor.closest(ANY_MSG_SEL);
            const st = getState();
            if (wrap && wrap.dataset.msgId) {
                st.target = st.target || { ta: '', me: '' };
                st.target[target] = wrap.dataset.msgId;
                saveState();
            }
        } catch (e) { }
        const counts = getState()[target] || {};
        const n = total(target);
        menu = document.createElement('div');
        menu.className = 'tease-menu';
        menu.innerHTML = `
            <div class="tease-menu-title">${isTa ? '朝' + esc(partnerName()) + '扔点什么' : '扔自己一脸？'}</div>
            ${ITEMS.map(it => `<button class="tease-item" data-throw="${it.k}">
                <span class="tease-emoji">${it.emoji}</span>
                <span class="tease-name">${it.name}</span>
                <span class="tease-count">${counts[it.k] || 0}</span>
            </button>`).join('')}
            ${n > 0 ? `<button class="tease-clean" data-clean="1"><i class="fas fa-broom"></i> 擦干净（要他同意）</button>` : ''}
        `;
        document.body.appendChild(menu);
        const r = anchor.getBoundingClientRect();
        const w = menu.offsetWidth || 180;
        let left = r.left + r.width / 2 - w / 2;
        left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
        let top = r.bottom + 8;
        if (top + (menu.offsetHeight || 200) > window.innerHeight) {
            top = Math.max(8, r.top - (menu.offsetHeight || 200) - 8);
        }
        menu.style.left = left + 'px';
        menu.style.top = top + 'px';

        menu.addEventListener('click', (e) => {
            const t = e.target.closest('[data-throw]');
            if (t) { throwItem(t.dataset.throw); return; }
            if (e.target.closest('[data-clean]')) { requestCleanTa(); }
        });
    }

    function notify(text, type) {
        if (typeof window.showNotification === 'function') window.showNotification(text, type || 'info', 2200);
    }

    /* ---------- 绑定：双击聊天气泡里的对方头像 ---------- */
    function bindMessageHits() {
        if (document.__teaseDblBound) return;
        document.__teaseDblBound = true;

        // 点在两条消息的缝里时，按纵向位置找最近的对方消息
        function nearestReceived(y) {
            const list = document.querySelectorAll(RECV_SEL);
            let best = null, bestD = 1e9;
            list.forEach(w => {
                const r = w.getBoundingClientRect();
                if (y < r.top - 18 || y > r.bottom + 18) return;
                const d = Math.abs((r.top + r.bottom) / 2 - y);
                if (d < bestD) { bestD = d; best = w; }
            });
            return best;
        }

        document.addEventListener('dblclick', (e) => {
            let wrap = e.target.closest(RECV_SEL);
            if (!wrap) wrap = nearestReceived(e.clientY);
            if (!wrap) return;                                  // 只扔对方
            const av = e.target.closest('.message-avatar');
            const r = wrap.getBoundingClientRect();
            // 连续消息的头像会被合并隐藏，这时双击头像那一块空白也算命中
            if (!av && e.clientX > r.left + 60) return;
            e.preventDefault();
            e.stopPropagation();
            try { window.getSelection && window.getSelection().removeAllRanges(); } catch (err) { }
            openMenu(av || wrap, 'ta');
        }, true);
    }

    document.addEventListener('click', (e) => {
        if (menu && !e.target.closest('.tease-menu')) closeMenu();

        const btn = e.target.closest('[data-card-act]');
        if (!btn) return;
        const act = btn.dataset.cardAct;
        const id = btn.dataset.cardId;
        if (!['plead', 'admit', 'ignore', 'clean-yes', 'clean-no', 'dodge', 'take', 'rest-yes', 'rest-no'].includes(act)) return;
        e.preventDefault();
        e.stopPropagation();
        const msg = findMsg(id);
        if (!msg || !msg.special || msg.special.state !== 'pending') return;
        if (act === 'dodge' || act === 'take') {
            resolveThrow(msg, act);
        } else if (act === 'plead' || act === 'admit' || act === 'ignore') {
            resolveWarn(msg, act);
        } else if (act === 'rest-yes' || act === 'rest-no') {
            resolveRest(msg, act);
        } else if (act === 'clean-yes') {
            getState().me = { tomato: 0, poop: 0, egg: 0, snowball: 0 };
            saveState();
            renderAll();
            msg.special.state = 'agree';
            msg.special.card.result = '你同意了，擦干净了';
            refresh();
            setTimeout(() => taSay(cardLine(40)), 900);
        } else {
            msg.special.state = 'refuse';
            msg.special.card.result = '你不同意，就挂着';
            refresh();
            setTimeout(() => taSay(cardLine(40)), 900);
        }
    });

    function boot() {
        // 会话还没载入时不要碰存储键，等 SESSION_ID 就绪再绑
        bindMessageHits();
        let tries = 0;
        const timer = setInterval(() => {
            tries++;
            if (sessionReady()) {
                clearInterval(timer);
                paintAll();
            } else if (tries > 100) {
                clearInterval(timer);
            }
        }, 200);
        if (sessionReady()) {
            clearInterval(timer);
            paintAll();
        }
        // 消息重渲染会把那一摞冲掉，这里低频补回来
        setInterval(() => {
            if (!sessionReady()) return;
            const want = (total('ta') > 0 ? 1 : 0) + (total('me') > 0 ? 1 : 0);
            if (want !== document.querySelectorAll('.splat-stack').length) paintAll();
        }, 1500);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.Tease = {
        throwItem,
        requestCleanTa,
        maybeWarn,
        renderAll,
        openMenu,
        countdown: showCountdown,
        cfg: CFG,
        get state() { return Object.assign({}, getState()); }
    };
})();
