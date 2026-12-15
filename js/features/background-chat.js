/**
 * background-chat.js —— 后台会话主动消息
 *
 * 停在主页 / 正在聊别的梦角时，巡检其他已建会话：
 * 哪个会话自己开了「主动发送」，到了它的间隔就从它自己的字卡库挑一句，
 * 追加到它自己的聊天记录里并标未读；聊天列表对应条目挂红点，进去后消掉。
 * 群聊不是人，不主动发。
 */
(function () {
    'use strict';

    var TICK = 30 * 1000;   // 巡检间隔
    var MAX_MSGS = 300;     // 单条会话消息上限，超出留最近的

    function pfx() { return window.APP_PREFIX || 'CHAT_APP_V3_'; }

    function isGroup(sid) {
        try {
            var raw = localStorage.getItem('groupChatSettings_' + sid);
            if (!raw) return false;
            var g = JSON.parse(raw);
            return !!(g && g.enabled);
        } catch (e) { return false; }
    }

    async function listSessions() {
        try { return (await localforage.getItem(pfx() + 'sessionList')) || []; }
        catch (e) { return []; }
    }

    function textOf(x) {
        if (typeof x === 'string') return x.trim();
        if (x && typeof x.text === 'string') return x.text.trim();
        return '';
    }

    async function poolFor(sid) {
        /* 优先复用群角色模块跨会话读字卡的缓存 */
        try {
            if (window.GroupRoles && typeof GroupRoles.poolFor === 'function') {
                var cached = await GroupRoles.poolFor(sid);
                if (Array.isArray(cached) && cached.length) return cached;
            }
        } catch (e) { }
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

    function lastTaTime(msgs) {
        for (var i = msgs.length - 1; i >= 0; i--) {
            var m = msgs[i];
            if (m && m.sender && m.sender !== 'user' && m.type !== 'system') {
                var t = new Date(m.timestamp).getTime();
                if (!isNaN(t)) return t;
            }
        }
        return 0;
    }

    async function tick() {
        var cur = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : null;
        var sessions = await listSessions();
        for (var i = 0; i < sessions.length; i++) {
            var s = sessions[i];
            if (!s || !s.id || s.id === cur) continue;
            if (isGroup(s.id)) continue;
            try {
                var st = await localforage.getItem(pfx() + s.id + '_chatSettings');
                if (!st || !st.autoSendEnabled) continue;
                var intervalMs = (Number(st.autoSendInterval) || 5) * 60 * 1000;
                var msgs = await localforage.getItem(pfx() + s.id + '_chatMessages');
                if (!Array.isArray(msgs)) msgs = [];
                var last = lastTaTime(msgs);
                if (last && Date.now() - last < intervalMs) continue;
                /* 到点后这一轮不必必发，留一点随机性 */
                if (Math.random() > 0.6) continue;
                var pool = await poolFor(s.id);
                if (!pool.length) continue;
                var text = pool[Math.floor(Math.random() * pool.length)];
                var name = st.partnerName || s.name || '对方';
                msgs.push({
                    id: Date.now() + '_' + Math.random().toString(36).slice(2, 6),
                    sender: name,
                    text: text,
                    timestamp: new Date(),
                    status: 'received',
                    unread: true,
                    favorited: false,
                    note: null,
                    type: 'normal'
                });
                if (msgs.length > MAX_MSGS) msgs = msgs.slice(-MAX_MSGS);
                await localforage.setItem(pfx() + s.id + '_chatMessages', msgs);
            } catch (e) { }
        }
    }

    function boot() {
        setTimeout(tick, 5000);
        setInterval(tick, TICK);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.BackgroundChat = { tick: tick };
})();
