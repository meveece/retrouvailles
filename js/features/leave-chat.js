/**
 * leave-chat.js —— 退出聊天
 *
 * 我方：输入框工具行的「退出聊天」按钮，点了会告诉对方一声，然后回到聊天列表。
 * 对方：每次回话后有概率自己退出，状态变「已离开」，过一会儿大概率又回来。
 */
(function () {
    'use strict';

    const CFG = {
        taLeaveChance: 0.045,      // 每次 TA 回话后主动退出的概率
        taCooldown: 20 * 60 * 1000, // 两次主动退出至少隔 20 分钟
        taBackChance: 0.65,        // 退出后自己回来的概率
        taBackDelay: [18000, 55000],
        myStayChance: 0.45         // 我退出时对方挽留的概率
    };
    if (window.BindProb) window.BindProb(CFG, {
        taLeaveChance: 'leaveTaLeave',
        taBackChance: 'leaveTaBack',
        myStayChance: 'leaveStay'
    });

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('对方') : (typeof settings !== 'undefined' && settings.partnerName || '对方')); }

    /* 群聊里说话的是具体的某个人：名字随机落到群成员身上，不叫群名 */
    function whoName() {
        try {
            if (window.GroupRoles && typeof window.GroupRoles.onlineName === 'function') {
                const n = window.GroupRoles.onlineName();
                if (n) return n;
            }
        } catch (e) { }
        return partnerName();
    }

    function key() {
        try { return getStorageKey('chatLeave'); } catch (e) { return 'chatLeave'; }
    }

    function getState() {
        try { return JSON.parse(localStorage.getItem(key()) || '{}') || {}; } catch (e) { return {}; }
    }

    function saveState(s) {
        try { localStorage.setItem(key(), JSON.stringify(s)); } catch (e) { }
    }

    function notify(text) {
        if (typeof window.showNotification === 'function') window.showNotification(text, 'info', 2200);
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
        let sp = null;
        try { if (window.GroupRoles) sp = window.GroupRoles.pickSpeaker(); } catch (e) { }
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: sp ? sp.name : partnerName(),
                text: text,
                timestamp: new Date(),
                status: 'received',
                type: 'normal',
                favorited: false,
                note: null,
                ...(sp ? { groupSid: sp.sid || null, groupName: sp.name } : {})
            });
        } catch (e) { }
    }

    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

    /* 说话只用自己的字卡：库里没有就返回空，调用处就不出声 */
    function cardSay(maxLen) {
        try {
            if (typeof window.pickCardLine === 'function') return window.pickCardLine(maxLen || 40, null) || '';
        } catch (e) { }
        return '';
    }

    function setPartnerStatus(text, away) {
        const box = document.getElementById('partner-status');
        if (!box) return;
        const span = box.querySelector('span') || box;
        if (span.textContent === text && box.classList.contains('is-away') === !!away) return;
        span.textContent = text;
        box.classList.toggle('is-away', !!away);
    }

    /* 在线只归位红点，不覆盖头像下显示的回复库状态（在发呆 / 刚洗完澡…） */
    function markOnline() {
        const box = document.getElementById('partner-status');
        if (box) box.classList.remove('is-away');
    }

    function isAwayNow() {
        const box = document.getElementById('partner-status');
        return !!(box && box.classList.contains('is-away'));
    }

    /* 状态变绿必须留一条提示，别让点自己悄悄变绿 */
    let lastOnlineMsgAt = 0;
    function announceOnline() {
        const now = Date.now();
        if (now - lastOnlineMsgAt < 1500) return;
        lastOnlineMsgAt = now;
        sysText('「' + whoName() + '」上线了');
    }

    function goOnline(announce) {
        const st = getState();
        const wasAway = isAwayNow() || !!Number(st.taAwayAt || 0);
        if (st.taAwayAt) { st.taAwayAt = 0; saveState(st); }
        markOnline();
        if (announce && wasAway) announceOnline();
    }

    /* 刷新、重进、切会话都要按存档还原：他还没回来就别写「在线」 */
    const AWAY_KEEP = 2 * 60 * 60 * 1000;
    function syncState() {
        const st = getState();
        const at = Number(st.taAwayAt || 0);
        if (at && (Date.now() - at) < AWAY_KEEP) { setPartnerStatus('已下线', true); return; }
        if (at) { goOnline(true); return; }
        /* 存档已经空了但点还是红的（被别处画过）→ 归位，并补一条上线提示 */
        if (isAwayNow()) { goOnline(true); return; }
        markOnline();
    }

    /* ---------- 我退出 ---------- */
    let leaving = false;

    function leaveByMe() {
        if (leaving) return;
        leaving = true;
        syncState();
        sysText('你告诉「' + whoName() + '」，你退出了聊天');

        setTimeout(() => {
            /* 只用自己的字卡，库里没有就不出声 */
            const l = cardSay(40);
            if (l) taSay(l);
        }, 700 + Math.random() * 700);

        setTimeout(() => {
            leaving = false;
            try {
                if (window.ChatList && typeof window.ChatList.open === 'function') {
                    window.ChatList.open();
                    notify('你退出了聊天');
                    return;
                }
            } catch (e) { }
            const back = document.getElementById('chat-back-btn');
            if (back) back.click();
        }, 1900);
    }

    /* ---------- TA 退出 ---------- */
    function maybeTaLeave() {
        const st = getState();
        if (st.taAwayAt) return;
        if (Date.now() - Number(st.taLeaveAt || 0) < CFG.taCooldown) return;
        if (Math.random() > CFG.taLeaveChance) return;

        st.taLeaveAt = Date.now();
        st.taAwayAt = Date.now();
        saveState(st);

        setPartnerStatus('已下线', true);
        sysText('「' + whoName() + '」退出了聊天');

        setTimeout(() => {
            const s = getState();
            if (!s.taAwayAt) return;
            if (Math.random() > CFG.taBackChance) return;
            taBack();
        }, CFG.taBackDelay[0] + Math.random() * (CFG.taBackDelay[1] - CFG.taBackDelay[0]));
    }

    /* 他开始打字就算回来了：清掉下线存档，别让顶栏还挂着红点 */
    function cameBack() {
        goOnline(true);
    }

    function taBack() {
        goOnline(true);

        setTimeout(() => {
            /* 只用自己的字卡，库里没有就不出声 */
            const line = cardSay(40);
            if (line) taSay(line);
        }, 900);
    }

    /* TA 回话即视为在线；同时掷一次「TA 想退出」 */
    function onPartnerReply() {
        goOnline(true);
        maybeTaLeave();
    }

    /* ---------- 按钮 ---------- */
    function mount() {
        const host = document.getElementById('input-tools');
        if (!host) return false;
        let b = document.getElementById('leave-btn');
        if (!b) {
            b = document.createElement('button');
            b.id = 'leave-btn';
            b.className = 'tool-btn';
            b.title = '退出聊天（会告诉对方一声）';
            b.innerHTML = '<i class="fas fa-arrow-right-from-bracket"></i>';
            b.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                leaveByMe();
            });
            host.appendChild(b);
        }
        return true;
    }

    function boot() {
        into();
        setInterval(() => { if (sessionReady()) mount(); }, 2000);
        /* 状态偶尔会被别处重画（切会话、刷新、看列表），隔几秒对一次存档 */
        setInterval(() => { if (sessionReady()) syncState(); }, 5000);
    }

    function into() {
        mount();
        // 进站时按存档还原状态（他可能还没回来）
        syncState();
    }

    function sessionReady() {
        try { return !!document.getElementById('input-tools'); } catch (e) { return false; }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.LeaveChat = {
        leave: leaveByMe,
        onPartnerReply: onPartnerReply,
        cameBack: cameBack,
        sync: syncState,
        /* 主动上线（presence 掷中时用）：一定留一条提示 */
        sayOnline: function () {
            const st = getState();
            if (st.taAwayAt) { st.taAwayAt = 0; saveState(st); }
            markOnline();
            announceOnline();
        }
    };
})();
