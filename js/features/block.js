/* 拉黑：我能拉黑他，他也有概率拉黑我 */
(function () {
    'use strict';

    var CFG = {
        taBlockBoot: 0.06,          // 进站时他先动手的概率
        taBlockTickMs: 5 * 60 * 1000,
        taBlockTick: 0.05,          // 聊天中每隔 5 分钟掷一次
        taBlockMinMsgs: 8,          // 聊过这么多次才会拉黑
        taUnblockTick: 0.30,        // 他隔一会儿自己放出来的概率
        taUnblockAfter: 12 * 60 * 1000,
        askUnblockChance: 0.55,     // 我去问他能不能解开
        taBegAfter: 40 * 1000,      // 我拉黑他之后，隔 40 秒就开始求
        taBegChance: 0.45,          // 每 1 分钟掷一次
        taBegTickMs: 60 * 1000,
        taBegLimit: 3,              // 最多求三次
        taBegInstant: 0.55,         // 他一发现被拉黑，立刻求一次
        taBegInstantMs: 6000        // 发现后几秒内
    };
    /* 这些概率都收到「概率」里，随手可调 */
    if (window.BindProb) window.BindProb(CFG, {
        taBlockBoot: 'blockTaBoot',
        taBlockTick: 'blockTaTick',
        taUnblockTick: 'blockTaUnblock',
        askUnblockChance: 'blockAskUnblock',
        taBegChance: 'blockTaBeg',
        taBegInstant: 'blockTaBegInstant'
    });

    var TA_BLOCK_LINES = [];
    var TA_UNBLOCK_LINES = [];
    var TA_BEG_LINES = [];

    var S = null;
    var ui = { bar: null, txt: null, act: null, mask: null, title: null, sub: null, btns: null, btn: null };
    var askTimer = null;

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('对方') : ((typeof settings !== 'undefined' && settings.partnerName) || '对方')); }

    function storeKey() {
        try { return getStorageKey('block'); } catch (e) { return null; }
    }

    function load() {
        var k = storeKey();
        if (S && S.__key === k) return S;
        S = { byMe: false, byTa: false, atMe: 0, atTa: 0, asked: 0, beg: 0, begAt: 0, __key: k };
        if (k) {
            try {
                var raw = localStorage.getItem(k);
                var o = raw ? JSON.parse(raw) : null;
                if (o && typeof o === 'object') {
                    S.byMe = !!o.byMe;
                    S.byTa = !!o.byTa;
                    S.atMe = Number(o.atMe) || 0;
                    S.atTa = Number(o.atTa) || 0;
                    S.asked = Number(o.asked) || 0;
                    S.beg = Number(o.beg) || 0;
                    S.begAt = Number(o.begAt) || 0;
                }
            } catch (e) { }
        }
        return S;
    }

    function save(tries) {
        tries = tries || 0;
        var k = storeKey();
        if (!k) {
            if (tries < 20) setTimeout(function () { save(tries + 1); }, 600);
            return;
        }
        try {
            var o = load();
            localStorage.setItem(k, JSON.stringify({
                byMe: o.byMe, byTa: o.byTa, atMe: o.atMe, atTa: o.atTa, asked: o.asked,
                beg: o.beg || 0, begAt: o.begAt || 0
            }));
        } catch (e) { }
    }

    function blocked() { var s = load(); return s.byMe || s.byTa; }

    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

    function cardLine(max) {
        try {
            if (typeof window.pickCardLine === 'function') return window.pickCardLine(max || 40, null) || '';
        } catch (e) { }
        return '';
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
                favorited: false, note: null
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
                favorited: false, note: null
            });
        } catch (e) { }
    }

    function toast(msg) {
        try { if (typeof showNotification === 'function') showNotification(msg, 'info', 1800); } catch (e) { }
    }

    /* ---------------- 顶部提示条 ---------------- */
    function buildBar() {
        if (ui.bar) return;
        var wrap = document.querySelector('.input-area-wrapper');
        if (!wrap) return;
        var bar = document.createElement('div');
        bar.className = 'blk-bar';
        bar.id = 'blk-bar';
        bar.innerHTML = '<span class="blk-txt" id="blk-txt"></span><button class="blk-act" id="blk-act"></button>';
        var area = wrap.querySelector('.input-area');
        if (area) wrap.insertBefore(bar, area); else wrap.appendChild(bar);
        ui.bar = bar;
        ui.txt = bar.querySelector('#blk-txt');
        ui.act = bar.querySelector('#blk-act');
        ui.act.addEventListener('click', function (e) {
            e.preventDefault();
            if (load().byMe) { unblockByMe(); return; }
            if (load().byTa) { askUnblock(); return; }
        });
    }

    function renderBar() {
        buildBar();
        var s = load();
        if (!ui.bar) return;
        if (!s.byMe && !s.byTa) {
            ui.bar.classList.remove('show');
            return;
        }
        ui.bar.classList.add('show');
        if (s.byMe) {
            ui.txt.textContent = '你已拉黑「' + partnerName() + '」· 他收不到你的消息';
            ui.act.textContent = '解除';
        } else {
            ui.txt.textContent = '「' + partnerName() + '」把你拉黑了';
            ui.act.textContent = '问问他';
        }
    }

    /* ---------------- 弹层 ---------------- */
    function buildModal() {
        if (ui.mask) return;
        var m = document.createElement('div');
        m.className = 'blk-mask';
        m.id = 'blk-mask';
        m.innerHTML = '' +
            '<div class="blk-card">' +
            '  <div class="blk-title" id="blk-title"></div>' +
            '  <div class="blk-sub" id="blk-sub"></div>' +
            '  <div class="blk-btns" id="blk-btns"></div>' +
            '</div>';
        document.body.appendChild(m);
        ui.mask = m;
        ui.title = m.querySelector('#blk-title');
        ui.sub = m.querySelector('#blk-sub');
        ui.btns = m.querySelector('#blk-btns');
        m.addEventListener('click', function (e) {
            if (e.target === m) closeModal();
        });
    }

    function openModal(title, sub, actions) {
        buildModal();
        ui.title.textContent = title;
        ui.sub.textContent = sub;
        ui.btns.innerHTML = '';
        actions.forEach(function (a) {
            var b = document.createElement('button');
            b.className = 'blk-btn' + (a.primary ? ' primary' : '');
            b.textContent = a.label;
            b.addEventListener('click', function () {
                closeModal();
                if (typeof a.run === 'function') a.run();
            });
            ui.btns.appendChild(b);
        });
        ui.mask.classList.add('show');
    }

    function closeModal() {
        if (ui.mask) ui.mask.classList.remove('show');
    }

    /* ---------------- 动作 ---------------- */
    function openBlockDialog() {
        var s = load();
        if (s.byMe) {
            openModal('你已拉黑「' + partnerName() + '」',
                '他还在你的聊天列表里，只是说不上话。放他出来吗？',
                [
                    { label: '解除拉黑', primary: true, run: unblockByMe },
                    { label: '算了', run: null }
                ]);
            return;
        }
        if (s.byTa) {
            openModal('「' + partnerName() + '」把你拉黑了',
                '消息发不出去。要问问他能不能解开吗？',
                [
                    { label: '问问他', primary: true, run: askUnblock },
                    { label: '让他拉着', run: null }
                ]);
            return;
        }
        openModal('要拉黑「' + partnerName() + '」吗？',
            '拉黑之后，他收不到你的消息，也不会再回你。',
            [
                {
                    label: '拉黑他', primary: true, run: function () {
                        var st = load();
                        if (st.byMe) return;
                        st.byMe = true; st.atMe = Date.now(); st.beg = 0; st.begAt = 0; save();
                        sysText('你把「' + partnerName() + '」拉黑了');
                        renderBar();
                        setTimeout(begInstant, CFG.taBegInstantMs + Math.random() * 6000);
                    }
                },
                { label: '算了', run: null }
            ]);
    }

    function unblockByMe() {
        var s = load();
        if (!s.byMe) return;
        s.byMe = false; s.atMe = 0; s.beg = 0; s.begAt = 0; save();
        sysText('你把「' + partnerName() + '」从黑名单里放出来了');
        renderBar();
        toast('已解除拉黑');
    }

    function askUnblock() {
        var s = load();
        if (!s.byTa) return;
        if (askTimer) return;
        sysText('你问「' + partnerName() + '」：「能不能把我放出来」');
        toast('已经问他了，等他说…');
        askTimer = setTimeout(function () {
            askTimer = null;
            var st = load();
            if (!st.byTa) return;
            if (Math.random() < CFG.askUnblockChance) {
                st.byTa = false; st.atTa = 0; save();
                renderBar();
                setTimeout(function () { taSay(cardLine()); }, 900);
            } else {
                taSay('不要。');
            }
        }, 2200 + Math.random() * 2600);
    }

    function taBlocksMe() {
        var s = load();
        if (s.byMe || s.byTa) return;
        s.byTa = true; s.atTa = Date.now(); s.asked = 0; save();
        setTimeout(function () { taSay(cardLine()); }, 400);
        setTimeout(function () {
            sysText('「' + partnerName() + '」把你拉黑了');
            renderBar();
        }, 2000);
    }

    function taUnblocksMe() {
        var s = load();
        if (!s.byTa) return;
        s.byTa = false; s.atTa = 0; save();
        renderBar();
        setTimeout(function () {
            taSay(cardLine());
            sysText('「' + partnerName() + '」把你放出来了');
        }, 600);
    }

    /* 我拉黑他之后，他过一会儿会来求我放他出来 */
    function taBegsUnblock() {
        var s = load();
        if (!s.byMe) return false;
        if ((Number(s.beg) || 0) >= CFG.taBegLimit) return false;
        var since = Math.max(Number(s.atMe) || 0, Number(s.begAt) || 0);
        if (Date.now() - since < CFG.taBegAfter) return false;
        if (Math.random() > CFG.taBegChance) return false;
        begSay();
        return true;
    }

    /* 说一句求饶 —— 拉黑期间这条必须能显示出来 */
    function begSay() {
        var s = load();
        s.beg = (Number(s.beg) || 0) + 1;
        s.begAt = Date.now();
        save();
        try { if (window.TalkGate) window.TalkGate.permit(); } catch (e) { }
        setTimeout(function () {
            try { if (window.TalkGate) window.TalkGate.permit(); } catch (e) { }
            taSay(cardLine());
        }, 300);
        setTimeout(function () {
            sysText('「' + partnerName() + '」在求你把他放出来 —— 点上面的「解除」');
            renderBar();
        }, 1800);
        return true;
    }

    /* 刚被拉黑的那一下，他有概率立刻发现并求饶 */
    function begInstant() {
        var s = load();
        if (!s.byMe) return;
        if ((Number(s.beg) || 0) >= CFG.taBegLimit) return;
        if (Math.random() > CFG.taBegInstant) return;
        begSay();
    }

    /* ---------------- 拦截发送 ---------------- */
    function guardSend() {
        var s = load();
        if (s.byMe) { toast('你把他拉黑了，先解除才能发'); return true; }
        if (s.byTa) { toast('消息发不出去，你被拉黑了'); return true; }
        return false;
    }

    document.addEventListener('click', function (e) {
        var t = e.target;
        if (!t || !t.closest) return;
        if (t.closest('#send-btn') || t.closest('.batch-send-btn')) {
            if (guardSend()) { e.preventDefault(); e.stopPropagation(); }
        }
    }, true);

    document.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || e.shiftKey) return;
        var t = e.target;
        if (!t || t.id !== 'message-input') return;
        if (guardSend()) { e.preventDefault(); e.stopPropagation(); }
    }, true);

    /* ---------------- 按钮 ---------------- */
    function mountBtn() {
        if (document.getElementById('block-btn')) return;
        var host = document.getElementById('input-tools');
        if (!host) return;
        var b = document.createElement('button');
        b.id = 'block-btn';
        b.className = 'attachment-btn input-btn collapse-hideable';
        b.title = '拉黑';
        b.innerHTML = '<i class="fas fa-ban"></i>';
        b.addEventListener('click', function (e) {
            e.preventDefault();
            openBlockDialog();
        });
        host.appendChild(b);
    }

    /* ---------------- 定时 ---------------- */
    function tick() {
        var s = load();
        if (!s.byMe && !s.byTa) {
            var n = (window.messages && window.messages.length) || 0;
            if (n >= CFG.taBlockMinMsgs && Math.random() < CFG.taBlockTick) taBlocksMe();
            return;
        }
        if (s.byTa && Date.now() - s.atTa > CFG.taUnblockAfter && Math.random() < CFG.taUnblockTick) {
            taUnblocksMe();
        }
    }

    function wrapReply() {
        if (typeof window.simulateReply !== 'function' || window.simulateReply.__blkWrapped) return;
        var orig = window.simulateReply;
        var wrapped = function () {
            if (blocked()) return;
            return orig.apply(this, arguments);
        };
        wrapped.__blkWrapped = true;
        window.simulateReply = wrapped;
    }

    function boot() {
        mountBtn();
        buildBar();
        renderBar();
        wrapReply();
        var s = load();
        if (!s.byMe && !s.byTa) {
            var n = (window.messages && window.messages.length) || 0;
            if (n >= CFG.taBlockMinMsgs && Math.random() < CFG.taBlockBoot) {
                setTimeout(taBlocksMe, 6000 + Math.random() * 12000);
            }
        }
    }

    function start() {
        boot();
        setInterval(function () {
            mountBtn();
            wrapReply();
            renderBar();
        }, 2000);
        setInterval(tick, CFG.taBlockTickMs);
        // 求饶单独走一条较快的节拍，不受 5 分钟拉黑判定影响
        setInterval(function () {
            var s = load();
            if (s.byMe) taBegsUnblock();
        }, CFG.taBegTickMs);
    }

    window.BlockFeature = {
        open: openBlockDialog,
        block: function () {
            var s = load();
            s.byMe = true; s.atMe = Date.now(); s.beg = 0; s.begAt = 0; save(); renderBar();
            setTimeout(begInstant, CFG.taBegInstantMs + Math.random() * 6000);
        },
        unblock: unblockByMe,
        taBlock: taBlocksMe,
        taUnblock: taUnblocksMe,
        taBeg: taBegsUnblock,
        isBlocked: blocked,
        state: function () { return load(); }
    };

    function safe(fn) {
        try { fn(); } catch (e) { try { window.__blkErr = String(e && e.message || e); } catch (_) { } }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () { safe(start); });
    } else {
        safe(start);
    }
})();
