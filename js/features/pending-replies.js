/**
 * pending-replies.js —— 待回复持久化 + 后台补发
 *
 * 场景：在当前对话排好的对方回复，本来靠浏览器内存里的 setTimeout 等待。
 * 一旦切换聊天对象（整页刷新），这些定时器会被一起清掉，对方欠的那句就不再发。
 *
 * 这里把「待回复」先记进对应会话的存档；刷新 / 切走后，后台巡检把到期的欠消息
 * 补回原对话（标未读、列表挂红点），消息不丢。群聊是多成员发言，第一版不兜底补发。
 */
(function () {
    'use strict';

    var TICK = 8 * 1000;      // 后台巡检间隔
    var MAX_MSGS = 300;       // 单会话消息上限，超出留最近的
    var STORE_KEY = 'pendingReplies';

    function pfx() { return window.APP_PREFIX || 'CHAT_APP_V3_'; }

    function storeKey() { return pfx() + STORE_KEY; }

    function isGroup(sid) {
        try {
            var raw = localStorage.getItem('groupChatSettings_' + sid);
            if (!raw) return false;
            var g = JSON.parse(raw);
            return !!(g && g.enabled);
        } catch (e) { return false; }
    }

    async function readAll() {
        try {
            var all = await localforage.getItem(storeKey());
            return (all && typeof all === 'object') ? all : {};
        } catch (e) { return {}; }
    }

    async function writeAll(all) {
        try { await localforage.setItem(storeKey(), all); } catch (e) { }
    }

    /** 排一条待回复；返回记录 id，失败（群聊 / 无会话）返回 null */
    function arm(delayMs, opts) {
        try {
            opts = opts || {};
            var sid = opts.sid || (typeof SESSION_ID !== 'undefined' ? SESSION_ID : null);
            if (!sid || isGroup(sid)) return null;
            var id = Date.now() + '_' + Math.random().toString(36).slice(2, 7);
            var rec = {
                id: id,
                dueAt: Date.now() + Math.max(0, Number(delayMs) || 0),
                count: Math.max(1, Number(opts.count) || 1),
                name: opts.name || '',
                createdAt: Date.now()
            };
            /* 异步落盘，不阻塞主流程；reload 前的 pagehide 备份也会兜一把 */
            readAll().then(function (all) {
                if (!Array.isArray(all[sid])) all[sid] = [];
                all[sid].push(rec);
                return writeAll(all);
            }).catch(function () { });
            return id;
        } catch (e) { return null; }
    }

    /** 清除某会话的待回复；传 id 只清那一条，不传清整个会话 */
    async function clear(sid, id) {
        try {
            sid = sid || (typeof SESSION_ID !== 'undefined' ? SESSION_ID : null);
            if (!sid) return;
            var all = await readAll();
            if (!Array.isArray(all[sid])) return;
            if (id) {
                all[sid] = all[sid].filter(function (r) { return r && r.id !== id; });
            } else {
                all[sid] = [];
            }
            if (!all[sid].length) delete all[sid];
            await writeAll(all);
        } catch (e) { }
    }

    function textOf(x) {
        if (typeof x === 'string') return x.trim();
        if (x && typeof x.text === 'string') return x.text.trim();
        return '';
    }

    async function poolFor(sid) {
        try {
            var r = await Promise.all([
                localforage.getItem(pfx() + sid + '_customReplies').catch(function () { return null; }),
                localforage.getItem(pfx() + sid + '_customReplyGroups').catch(function () { return null; })
            ]);
            var out = [];
            (r[0] || []).forEach(function (x) { var t = textOf(x); if (t) out.push(t); });
            (r[1] || []).forEach(function (g) {
                if (!g || g.disabled) return;
                (g.items || []).forEach(function (x) { var t = textOf(x); if (t) out.push(t); });
            });
            return out;
        } catch (e) { return []; }
    }

    async function listSessions() {
        try { return (await localforage.getItem(pfx() + 'sessionList')) || []; }
        catch (e) { return []; }
    }

    async function sweep() {
        var all = await readAll();
        var sids = Object.keys(all);
        if (!sids.length) return;
        var sessions = await listSessions();
        var now = Date.now();

        for (var i = 0; i < sids.length; i++) {
            var sid = sids[i];
            var recs = all[sid] || [];
            var due = recs.filter(function (r) { return r && r.dueAt <= now; });
            if (!due.length) continue;
            /* 会话已被删 / 是群聊：清掉记录，不补发 */
            var exists = sessions.some(function (s) { return s && s.id === sid; });
            if (!exists || isGroup(sid)) {
                delete all[sid];
                await writeAll(all);
                continue;
            }
            try {
                var st = await localforage.getItem(pfx() + sid + '_chatSettings');
                if (st && st.replyEnabled === false) {
                    /* 对方被设为不回复：清掉欠的，不补发 */
                    delete all[sid];
                    await writeAll(all);
                    continue;
                }
                var pool = await poolFor(sid);
                if (!pool.length) {
                    /* 字卡库空，没话说：清掉这一轮，避免后台反复空转 */
                    delete all[sid];
                    await writeAll(all);
                    continue;
                }
                var msgs = await localforage.getItem(pfx() + sid + '_chatMessages');
                if (!Array.isArray(msgs)) msgs = [];
                var name = (st && st.partnerName) || due[0].name || '对方';
                var total = due.reduce(function (n, r) { return n + (Number(r.count) || 1); }, 0);
                var k;
                for (k = 0; k < total; k++) {
                    var picked = pool[Math.floor(Math.random() * pool.length)];
                    var text = textOf(picked);
                    if (!text) continue;
                    /* 后台补发的字卡同样记一次使用次数 */
                    try { if (window.CardUse && typeof window.CardUse.add === 'function') window.CardUse.add(text); } catch (e) { }
                    msgs.push({
                        id: now + '_' + k + '_' + Math.random().toString(36).slice(2, 6),
                        sender: name,
                        text: text,
                        timestamp: new Date(),
                        status: 'received',
                        unread: true,
                        favorited: false,
                        note: null,
                        type: 'normal'
                    });
                }
                if (msgs.length > MAX_MSGS) msgs = msgs.slice(-MAX_MSGS);
                await localforage.setItem(pfx() + sid + '_chatMessages', msgs);
                delete all[sid];
                await writeAll(all);
            } catch (e) { }
        }
    }

    function boot() {
        setTimeout(sweep, 600);
        setInterval(sweep, TICK);
        document.addEventListener('visibilitychange', function () {
            if (!document.hidden) sweep();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.PendingReplies = { arm: arm, clear: clear, sweep: sweep };
})();
