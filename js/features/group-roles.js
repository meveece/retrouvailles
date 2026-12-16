/**
 * group-roles.js —— 群聊里的每个人各说各的
 *
 * 原来群聊只是「一条消息随机挂个成员名」，字卡还是当前会话那一个人的，
 * 上线提示也只会叫当前会话的名字。这里补三件事：
 *   1) 每条对方消息先定「是谁说的」，名字、头像、字卡都跟着这个人走；
 *   2) 字卡从那个人自己的会话里读（跨会话读 customReplies / customReplyGroups）；
 *   3) 上线提示随机报群里某个人的名字，不报群名。
 */
(function () {
    'use strict';

    var PFX = (typeof APP_PREFIX !== 'undefined' && APP_PREFIX) ? APP_PREFIX : 'CHAT_APP_V3_';
    var TTL = 90 * 1000;                 // 字卡池缓存 90 秒
    var pools = {};                      // sid -> { lines: [], at: 0, loading: false }

    function cfg() {
        try { return (typeof groupChatSettings !== 'undefined') ? groupChatSettings : null; } catch (e) { return null; }
    }

    function on() {
        var c = cfg();
        return !!(c && c.enabled && Array.isArray(c.members) && c.members.length);
    }

    function allMembers() {
        var c = cfg();
        if (!c || !Array.isArray(c.members)) return [];
        return c.members.filter(function (m) { return m && (m.name || m.sid); });
    }

    function disabledTexts() {
        var set = new Set();
        try {
            var raw = localStorage.getItem('disabledReplyItems');
            if (raw) JSON.parse(raw).forEach(function (t) { set.add(t); });
        } catch (e) { }
        return set;
    }

    function pushAll(out, arr, drop) {
        if (!Array.isArray(arr)) return;
        arr.forEach(function (x) {
            var t = (typeof x === 'string') ? x.trim() : (x && typeof x.text === 'string' ? x.text.trim() : '');
            if (t && !drop.has(t)) out.push(t);
        });
    }

    /* 某个会话自己的字卡（主字卡 + 分组），去重 */
    function loadPool(sid) {
        if (!sid || !window.localforage) return Promise.resolve([]);
        var st = pools[sid];
        if (st && st.lines && st.lines.length && (Date.now() - st.at) < TTL) return Promise.resolve(st.lines);
        if (st && st.loading) return Promise.resolve(st.lines || []);
        pools[sid] = st = st || { lines: [], at: 0, loading: true };
        st.loading = true;

        return Promise.all([
            localforage.getItem(PFX + sid + '_customReplies').catch(function () { return null; }),
            localforage.getItem(PFX + sid + '_customReplyGroups').catch(function () { return null; })
        ]).then(function (r) {
            var drop = disabledTexts();
            var out = [];
            pushAll(out, r[0], drop);
            var groups = Array.isArray(r[1]) ? r[1] : [];
            groups.forEach(function (g) {
                if (!g) return;
                if (g.disabled) return;                       // 整组被关掉
                pushAll(out, g.items, drop);
            });
            var seen = new Set(), uniq = [];
            out.forEach(function (t) { if (!seen.has(t)) { seen.add(t); uniq.push(t); } });
            st.lines = uniq;
            st.at = Date.now();
            st.loading = false;
            return uniq;
        }).catch(function () {
            st.loading = false;
            return st.lines || [];
        });
    }

    function getPool(sid) {
        var st = sid ? pools[sid] : null;
        if (st && st.lines && st.lines.length && (Date.now() - st.at) < TTL) return st.lines;
        if (sid) loadPool(sid);                               // 后台补，这次先走兜底
        return null;
    }

    function preload() {
        if (!on()) return;
        allMembers().forEach(function (m) { if (m.sid) loadPool(m.sid); });
    }

    /* 这一句是谁说的：随机一个成员，带上他自己的字卡池 */
    function pickSpeaker() {
        if (!on()) return null;
        var list = allMembers();
        if (!list.length) return null;
        /* 优先挑字卡库已就绪的；库还是空的成员先不出声，免得他借别人的卡 */
        var ready = list.filter(function (m) {
            return !m.sid || (getPool(m.sid) || []).length;
        });
        var pool = ready.length ? ready : list;
        var m = pool[Math.floor(Math.random() * pool.length)];
        return {
            name: m.name || '对方',
            sid: m.sid || null,
            avatar: m.avatar || null,
            pool: m.sid ? getPool(m.sid) : null
        };
    }

    /* 上线提示叫谁的名：群里随机一个，不叫群名 */
    function onlineName() {
        if (!on()) return null;
        var list = allMembers();
        if (!list.length) return null;
        return list[Math.floor(Math.random() * list.length)].name || null;
    }

    /* 按消息找到说这句话的人（新消息靠 groupSid / groupName，老的返回 null 走旧逻辑） */
    function memberOfMessage(msg) {
        if (!msg || msg.sender === 'user' || !on()) return null;
        var list = allMembers();
        if (!list.length) return null;
        if (msg.groupSid) {
            for (var i = 0; i < list.length; i++) if (list[i].sid && list[i].sid === msg.groupSid) return list[i];
        }
        if (msg.groupName) {
            for (var j = 0; j < list.length; j++) if (list[j].name === msg.groupName) return list[j];
        }
        /* 兜底：sender 本身存的就是成员名，老消息 / 字段缺失时按名字再认一次 */
        if (msg.sender) {
            for (var k = 0; k < list.length; k++) if (list[k].name === msg.sender) return list[k];
        }
        return null;
    }

    window.GroupRoles = {
        on: on,
        members: allMembers,
        pickSpeaker: pickSpeaker,
        onlineName: onlineName,
        poolFor: loadPool,
        getPool: getPool,
        preload: preload,
        memberOfMessage: memberOfMessage
    };

    /* 群成员一有变化就把字卡池拉起来，别等第一句话才现读 */
    setTimeout(preload, 3000);
    setInterval(preload, 5 * 60 * 1000);
})();
