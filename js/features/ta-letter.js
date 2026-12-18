/**
 * ta-letter.js —— 对方主动写信投递到信箱
 *
 * 文案全部取自字卡库（customReplies），拼成 6~9 句、分 2~4 段的一封信，
 * 直接塞进 envelopeData.inbox（fromTa: true），并且视为未读。
 *
 * 节奏：距上一封满 50 分钟后才有机会再收到；每次检查按概率掷骰。
 */
(function () {
    'use strict';

    const COOLDOWN = 120 * 60 * 1000;   // 两封之间至少隔 120 分钟
    const ROLL_ON_BOOT = 0.25;         // 刚进站时的概率
    const ROLL_TICK = 0.07;            // 之后每 3 分钟检查一次的概率
    const TICK_MS = 3 * 60 * 1000;

    function key() {
        /* 信箱共用：所有梦角排队写，用一个冷却 */
        try { if (window.CxShared) return CxShared.adopt('taLetterMeta'); } catch (e) { }
        try { return getStorageKey('taLetterMeta'); } catch (e) { return 'taLetterMeta'; }
    }

    /* 这封信是谁写的：从聊天列表里挑一个，连他那份字卡库一起带上 */
    function pickSender() {
        try {
            if (window.CxShared) {
                const list = CxShared.snapshot();
                if (list.length) {
                    const p = list[Math.floor(Math.random() * list.length)];
                    if (p && p.name) return { sid: p.id || '', name: p.name };
                }
            }
        } catch (e) { }
        return { sid: '', name: partnerName() };
    }

    function meta() {
        try { return JSON.parse(localStorage.getItem(key()) || '{}') || {}; } catch (e) { return {}; }
    }

    function saveMeta(m) {
        try { localStorage.setItem(key(), JSON.stringify(m)); } catch (e) { }
    }

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('对方') : (typeof settings !== 'undefined' && settings.partnerName || '对方')); }

    function notify(text) {
        if (typeof window.showNotification === 'function') window.showNotification(text, 'info', 3000);
    }

    function pool() {
        try {
            if (Array.isArray(customReplies)) {
                return customReplies.filter(s => typeof s === 'string' && s.trim());
            }
        } catch (e) { }
        return [];
    }

    function trimEnd(s) {
        return String(s).replace(/[\s。！？!?,.，…~～]+$/, '');
    }

    /* 写信的人自己的字卡库：谁的库读谁的，读不到才退回当前会话 */
    async function poolForSender(sid) {
        const curSid = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
        if (!sid || sid === curSid) {
            const own = pool();
            if (own.length) return own;
        }
        try {
            if (window.CardPool && typeof window.CardPool.poolFor === 'function') {
                const list = await window.CardPool.poolFor(sid);
                if (list && list.length) return list;
            }
        } catch (e) { }
        return pool();
    }

    /* 把字卡句子拼成一封信 */
    async function buildLetterBody(sid) {
        const src = await poolForSender(sid);
        if (!src.length) {
            return '今天很安静，想跟你说说话，就写了这一封。\n最近还好吗，记得按时吃饭。';
        }
        const total = 6 + Math.floor(Math.random() * 4);   // 6~9 句
        const sentences = [];
        let lastIdx = -1;
        for (let i = 0; i < total; i++) {
            let idx = Math.floor(Math.random() * src.length);
            if (src.length > 2 && idx === lastIdx) idx = (idx + 1) % src.length;
            lastIdx = idx;
            try { if (window.CardUse && typeof window.CardUse.add === 'function') window.CardUse.add(src[idx]); } catch (e) { }
            const tail = ['。', '。', '。', '！', '…'][Math.floor(Math.random() * 5)];
            sentences.push(trimEnd(src[idx]) + tail);
        }
        // 每 2~3 句一段
        const paras = [];
        let buf = [];
        let size = 2 + Math.floor(Math.random() * 2);
        sentences.forEach(s => {
            buf.push(s);
            if (buf.length >= size) {
                paras.push(buf.join(''));
                buf = [];
                size = 2 + Math.floor(Math.random() * 2);
            }
        });
        if (buf.length) paras.push(buf.join(''));
        return paras.join('\n');
    }

    let busy = false;

    /* 群聊里对方不写信：没人知道这封信该署谁的名 */
    function isGroupChatNow() {
        try {
            if (window.GroupRoles && typeof window.GroupRoles.on === 'function' && window.GroupRoles.on()) return true;
            if (typeof groupChatSettings !== 'undefined' && groupChatSettings && groupChatSettings.enabled) return true;
        } catch (e) { }
        return false;
    }

    async function trySend(rollChance) {
        if (busy) return false;
        if (isGroupChatNow()) return false;
        busy = true;
        try {
            const m = meta();
            if (Date.now() - Number(m.last || 0) < COOLDOWN) return false;
            if (Math.random() > rollChance) return false;

            const mod = window.Envelope;
            if (!mod || typeof mod.addIncoming !== 'function') return false;
            const who = pickSender();
            const ok = await mod.addIncoming(await buildLetterBody(who.sid), who.name, who.sid);
            if (ok) {
                m.last = Date.now();
                m.count = Number(m.count || 0) + 1;
                saveMeta(m);
                notify('「' + who.name + '」给你写了一封信，去信箱看看');
            }
            return ok;
        } catch (e) {
            return false;
        } finally {
            busy = false;
        }
    }

    function boot() {
        try { if (window.CxShared) window.CxShared.peers(); } catch (e) { }
        setTimeout(() => { trySend(ROLL_ON_BOOT); }, 5000 + Math.random() * 6000);
        setInterval(() => { trySend(ROLL_TICK); }, TICK_MS);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.TaLetter = {
        buildLetterBody,
        sendNow: () => trySend(1)
    };
})();
