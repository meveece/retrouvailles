/* 群聊抢红包：群里有人发红包，你可以抢，其他成员也会陆续抢 */
(function () {
    const TICK_MS = 90 * 1000;        /* 每 90 秒掷一次 */
    const COOL_MS = 18 * 60 * 1000;   /* 两个红包之间至少隔 18 分钟 */
    let lastAt = 0;
    let seeded = false;
    const running = {};

    function isGroup() {
        try { return !!(window.cxIsGroup && window.cxIsGroup()); } catch (e) { return false; }
    }
    function members() {
        try {
            const l = (window.GroupRoles && window.GroupRoles.members) ? window.GroupRoles.members() : [];
            return Array.isArray(l) ? l.filter(m => m && m.name) : [];
        } catch (e) { return []; }
    }
    function myName() {
        try { return (typeof settings !== 'undefined' && settings.myName) || '我'; } catch (e) { return '我'; }
    }
    function round2(n) { return Number((Number(n) || 0).toFixed(2)); }
    function findMsg(id) {
        try { if (Array.isArray(messages)) return messages.find(m => String(m.id) === String(id)) || null; } catch (e) { }
        return null;
    }
    function refresh() {
        try { if (typeof renderMessages === 'function') renderMessages(true); } catch (e) { }
        try { if (typeof throttledSaveData === 'function') throttledSaveData(); } catch (e) { }
    }
    function cardLine() {
        try {
            if (typeof window.pickCardLine === 'function') {
                const t = window.pickCardLine(40, null);
                if (t) return t;
            }
        } catch (e) { }
        return '';
    }
    function sumOf(sp) {
        return round2((sp.grabs || []).reduce((s, g) => s + (Number(g.amount) || 0), 0));
    }
    function drawAmount(left, leftCount) {
        /* 二倍均值：跟微信拼手气一个算法，最后一份拿剩下的全部 */
        if (leftCount <= 1) return round2(left);
        const max = (left / leftCount) * 2;
        let v = 0.01 + Math.random() * Math.max(0.01, max - 0.01);
        const cap = left - 0.01 * (leftCount - 1);
        if (v > cap) v = cap;
        return round2(Math.max(0.01, v));
    }
    function finishIfDone(sp) {
        const got = (sp.grabs || []).length;
        if (got >= Number(sp.count || 0) || sumOf(sp) >= round2(sp.total)) sp.state = 'done';
    }

    /* 红包拆开后附带一张表情包：贴纸库优先，空了回退自定义 emoji */
    function stickerPool() {
        try { if (Array.isArray(stickerLibrary) && stickerLibrary.length) return stickerLibrary; } catch (e) { }
        return [];
    }
    function emojiPool() {
        try { if (Array.isArray(customEmojis) && customEmojis.length) return customEmojis; } catch (e) { }
        return [];
    }
    function maybeSendSticker(sp) {
        if (!sp || sp._stickerSent) return;
        if (!(sp.grabs && sp.grabs.length)) return;
        sp._stickerSent = true;
        const from = sp.from || (members()[0] && members()[0].name) || '他';
        const fromSid = sp.fromSid || null;
        const base = {
            id: Date.now() + Math.random(),
            sender: from,
            timestamp: new Date(),
            status: 'received',
            favorited: false,
            note: null,
            groupSid: fromSid,
            groupName: from,
            type: 'normal'
        };
        const pool = stickerPool();
        if (pool.length) {
            const src = pool[Math.floor(Math.random() * pool.length)];
            addMessage(Object.assign({}, base, { text: '', image: src, sticker: true }));
        } else {
            const ep = emojiPool();
            if (ep.length) {
                const em = ep[Math.floor(Math.random() * ep.length)];
                addMessage(Object.assign({}, base, { text: em, image: null }));
            }
        }
    }

    /* ---------- 我这边：点抢 ---------- */
    function grab(msgId) {
        const msg = findMsg(msgId);
        if (!msg || !msg.special || msg.special.kind !== 'grouprp') return;
        const sp = msg.special;
        if (sp.state !== 'pending') return;
        /* 自己发的红包不能抢自己：mine 标记或发红包者就是我 */
        if (sp.mine || sp.from === myName()) return;
        if ((sp.grabs || []).some(g => g.mine)) return;
        const leftCount = Number(sp.count || 0) - (sp.grabs || []).length;
        const left = round2(Number(sp.total || 0) - sumOf(sp));
        if (leftCount <= 0 || left <= 0) {
            sp.state = 'done';
            refresh();
            return;
        }
        const amt = drawAmount(left, leftCount);
        sp.grabs = sp.grabs || [];
        sp.grabs.push({ name: myName(), amount: amt, mine: true, at: Date.now() });
        finishIfDone(sp);
        maybeSendSticker(sp);
        try {
            if (window.WalletFeature && window.WalletFeature.adjust) window.WalletFeature.adjust('me', amt);
        } catch (e) { }
        refresh();
        try {
            if (typeof showNotification === 'function') showNotification('抢到 ¥' + amt.toFixed(2), 'success', 2200);
        } catch (e) { }
        try { if (typeof playSound === 'function') playSound('message'); } catch (e) { }
        scheduleOthers(msgId, 1400 + Math.random() * 1800);
    }

    /* ---------- 其他成员陆续抢 ---------- */
    function scheduleOthers(msgId, firstDelay) {
        if (running[String(msgId)]) return;
        const m0 = findMsg(msgId);
        if (!m0 || !m0.special) return;
        running[String(msgId)] = true;
        let delay = firstDelay == null ? (4000 + Math.random() * 6000) : firstDelay;

        const step = () => {
            const m2 = findMsg(msgId);
            if (!m2 || !m2.special || m2.special.kind !== 'grouprp') { delete running[String(msgId)]; return; }
            const sp = m2.special;
            const grabs = sp.grabs || (sp.grabs = []);
            const leftCount = Number(sp.count || 0) - grabs.length;
            const left = round2(Number(sp.total || 0) - sumOf(sp));
            const got = new Set(grabs.map(g => g.name));
            const fromName = sp.from || '';
            const fromSid = String(sp.fromSid || '');
            /* 发红包的人自己不能抢自己发的红包：排除我自己和发红包者本人 */
            const pool = members().filter(x =>
                x.name !== myName() &&
                !got.has(x.name) &&
                x.name !== fromName &&
                String(x.sid || '') !== fromSid
            );

            if (sp.state !== 'pending' || leftCount <= 0 || left <= 0 || !pool.length) {
                finishIfDone(sp);
                refresh();
                delete running[String(msgId)];
                maybeSay(sp, grabs);
                return;
            }
            const who = pool[Math.floor(Math.random() * pool.length)];
            const amt = drawAmount(Math.max(0.01, left), leftCount);
            grabs.push({ name: who.name, amount: amt, mine: false, at: Date.now() });
            finishIfDone(sp);
            maybeSendSticker(sp);
            refresh();
            delay = 2600 + Math.random() * 6200;
            setTimeout(step, delay);
        };
        setTimeout(step, delay);
    }

    /* 抢完了，有人接一句话（只说他自己的字卡，不自带台词） */
    function maybeSay(sp, grabs) {
        if (!grabs || !grabs.length) return;
        if (Math.random() > 0.55) return;
        const line = cardLine();
        if (!line) return;
        const list = members().filter(x => x.name !== myName());
        if (!list.length) return;
        const who = list[Math.floor(Math.random() * list.length)];
        setTimeout(() => {
            try {
                addMessage({
                    id: Date.now() + Math.random(),
                    sender: who.name,
                    text: line,
                    type: 'normal',
                    timestamp: new Date(),
                    status: 'received',
                    favorited: false,
                    note: null,
                    groupSid: who.sid || null,
                    groupName: who.name
                });
                refresh();
            } catch (e) { }
        }, 1600 + Math.random() * 2600);
    }

    /* ---------- 群里有人发红包 ---------- */
    /* 他发多少：多数是小红包，偶尔一笔大的，还会赶彩头数字 */
    const LUCKY = [5.2, 13.14, 20.26, 52, 66.6, 88.88, 99.99, 520, 1314];
    function pickTotal() {
        const r = Math.random();
        let v;
        if (r < 0.55) v = 3 + Math.random() * 27;          /* 3—30，随手一发 */
        else if (r < 0.85) v = 36 + Math.random() * 164;   /* 36—200 */
        else if (r < 0.97) v = 260 + Math.random() * 740;  /* 260—1000 */
        else v = 1200 + Math.random() * 3800;              /* 1200—5000，今天心情特别好的那种 */
        if (Math.random() < 0.32) {
            const near = LUCKY.filter(x => Math.abs(x - v) < Math.max(15, v * 0.35));
            if (near.length) v = near[Math.floor(Math.random() * near.length)];
        }
        return round2(v);
    }
    function sendRedPacket() {
        if (!isGroup()) return false;
        const list = members();
        if (!list.length) return false;
        const sender = list[Math.floor(Math.random() * list.length)];
        const total = pickTotal();
        /* 份数：成员数 + 1（我也有份），3—6 份之间 */
        const count = Math.max(2, Math.min(list.length + 1, 3 + Math.floor(Math.random() * 4)));
        const msgId = Date.now() + Math.random();
        try {
            addMessage({
                id: msgId,
                sender: sender.name,
                text: '',
                type: 'normal',
                special: {
                    kind: 'grouprp',
                    from: sender.name,
                    fromSid: sender.sid || null,
                    total: total,
                    count: count,
                    grabs: [],
                    state: 'pending',
                    memo: ''
                },
                timestamp: new Date(),
                status: 'received',
                favorited: false,
                note: null,
                groupSid: sender.sid || null,
                groupName: sender.name
            });
        } catch (e) { return false; }
        try { if (typeof playSound === 'function') playSound('message'); } catch (e) { }
        try {
            if (typeof showNotification === 'function') {
                showNotification('「' + sender.name + '」在群里发了一个红包', 'info', 3000);
            }
        } catch (e) { }
        lastAt = Date.now();
        /* 你不抢，他们也会抢；留一点时间给你反应 */
        scheduleOthers(msgId, 9000 + Math.random() * 8000);
        return true;
    }

    /* ---------- 我自己在群里发一个（个数、总金额自己填） ---------- */
    function sendMine(total, memo, count) {
        if (!isGroup()) return false;
        const list = members();
        if (!list.length) return false;
        const amt = round2(total);
        if (!(amt > 0)) return false;
        const maxCount = list.length + 1;
        let cnt = Math.round(Number(count) || 0);
        if (!(cnt >= 2)) cnt = Math.min(maxCount, 3);
        cnt = Math.max(2, Math.min(maxCount, cnt));
        if (amt < cnt * 0.01) return false;
        const msgId = Date.now() + Math.random();
        try {
            addMessage({
                id: msgId,
                sender: 'user',
                text: '',
                type: 'normal',
                special: {
                    kind: 'grouprp',
                    from: myName(),
                    total: amt,
                    count: cnt,
                    grabs: [],
                    state: 'pending',
                    mine: true,
                    memo: (memo || '').trim() || ''
                },
                timestamp: new Date(),
                status: 'sent',
                favorited: false,
                note: null
            });
        } catch (e) { return false; }
        try { if (typeof playSound === 'function') playSound('message'); } catch (e) { }
        refresh();
        scheduleOthers(msgId, 2200 + Math.random() * 2600);
        return cnt;
    }

    /* ---------- 指定对象：只给某一个人的红包 ---------- */
    function sendToOne(total, who, memo) {
        if (!isGroup()) return false;
        const amt = round2(total);
        if (!(amt > 0)) return false;
        const name = (who && who.name) ? String(who.name) : '';
        if (!name) return false;
        const msgId = Date.now() + Math.random();
        try {
            addMessage({
                id: msgId,
                sender: 'user',
                text: '',
                type: 'normal',
                special: {
                    kind: 'grouprp',
                    from: myName(),
                    total: amt,
                    count: 1,
                    grabs: [],
                    state: 'pending',
                    mine: true,
                    to: name,
                    toSid: (who && who.sid) ? String(who.sid) : '',
                    memo: (memo || '').trim() || ''
                },
                timestamp: new Date(),
                status: 'sent',
                favorited: false,
                note: null
            });
        } catch (e) { return false; }
        try { if (typeof playSound === 'function') playSound('message'); } catch (e) { }
        refresh();
        /* 他隔一会儿自己点开收下 */
        setTimeout(() => {
            const m2 = findMsg(msgId);
            if (!m2 || !m2.special || m2.special.state !== 'pending') return;
            m2.special.grabs = m2.special.grabs || [];
            m2.special.grabs.push({ name: name, amount: amt, mine: false, at: Date.now() });
            m2.special.state = 'done';
            maybeSendSticker(m2.special);
            refresh();
        }, 3000 + Math.random() * 5000);
        return true;
    }

    /* ---------- 定时掷 ---------- */
    function tick() {
        if (!isGroup()) return;
        if (!seeded) { seeded = true; lastAt = Date.now(); return; }
        if (Date.now() - lastAt < COOL_MS) return;
        const p = (typeof window.prob === 'function') ? window.prob('groupRedpacket', 0.16) : 0.16;
        if (!(Number(p) > 0)) return;
        if (Math.random() < Number(p)) sendRedPacket();
    }

    document.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-grp-grab]');
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        grab(btn.getAttribute('data-grp-grab'));
    });

    function boot() {
        if (typeof addMessage !== 'function') { setTimeout(boot, 800); return; }
        setTimeout(tick, 25000);
        setInterval(tick, TICK_MS);
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();

    window.GroupRedPacket = { send: sendRedPacket, sendMine: sendMine, sendToOne: sendToOne, grab: grab, tick: tick };
})();