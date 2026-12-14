/**
 * patrol-me.js —— 对方反过来查我的岗
 *
 * TA 会时不时查：「刚才在干嘛」。
 * 卡片上两个选择：求饶 / 无视。
 * 求饶大概率被放过；无视有一半概率让 TA 生气，
 * 生气之后有较大概率直接锁屏 —— 整屏变黑，倒计时结束才解开。
 */
(function () {
    'use strict';

    const CFG = {
        bootChance: 0.05,        // 进站 40 秒后掷一次
        tickChance: 0.05,        // 之后每 8 分钟掷一次
        tickMs: 8 * 60 * 1000,
        cooldown: 30 * 60 * 1000,
        pleaPass: 0.85,          // 求饶被放过的概率
        ignoreAngry: 0.30,       // 无视之后对方生气的概率
        lockChance: 0.10,        // 生气之后再锁屏的概率
        lockSeconds: 30,
        pleaChance: 0.75,        // 锁屏上求饶被放过的概率（只有一次机会）
        busyPass: 0.90,          // 说「我在忙」被放过的概率
        busyLockPass: 0.85,      // 锁屏上说「我在忙」，提前开锁的概率
        busyExtra: 15 * 60 * 1000 // 说了在忙，下一次查岗往后推多久
    };
    if (window.BindProb) window.BindProb(CFG, {
        bootChance: 'patrolChance',
        tickChance: 'patrolChance',
        pleaPass: 'patrolMePlea',
        busyPass: 'patrolMeBusy',
        busyLockPass: 'patrolMeBusyLock',
        ignoreAngry: 'patrolMeAngry',
        lockChance: 'lockChance',
        pleaChance: 'patrolMeLockPlea'
    });

    function key() {
        try { return getStorageKey('patrolMe'); } catch (e) { return 'patrolMe'; }
    }

    function state() {
        try { return JSON.parse(localStorage.getItem(key()) || '{}') || {}; } catch (e) { return {}; }
    }

    function saveState(s) {
        try { localStorage.setItem(key(), JSON.stringify(s)); } catch (e) { }
    }

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('对方') : (typeof settings !== 'undefined' && settings.partnerName || '对方')); }

    function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

    function notify(text) {
        if (typeof window.showNotification === 'function') window.showNotification(text, 'info', 2400);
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
                favorited: false,
                note: null,
                type: 'normal'
            });
        } catch (e) { }
    }

    function cardLine() {
        try {
            if (typeof window.pickCardLine === 'function') return window.pickCardLine(40, null) || '';
        } catch (e) { }
        return '';
    }

    /* 说话只用自己的字卡：库里没有就不出声，绝不用系统自带的句子顶上 */
    function sayIfCard(delay) {
        const l = cardLine();
        if (!l) return;
        setTimeout(() => taSay(l), delay || 500);
    }

    function refresh() {
        try { if (typeof renderMessages === 'function') renderMessages(true); } catch (e) { }
        try { if (typeof saveData === 'function') saveData(); } catch (e) { }
    }

    function taCard(card) {
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: partnerName(),
                text: '',
                type: 'normal',
                special: { kind: 'card', card: card, state: 'pending' },
                timestamp: new Date(),
                status: 'received',
                favorited: false,
                note: null
            });
            if (typeof playSound === 'function') { try { playSound('message'); } catch (e) { } }
        } catch (e) { }
    }

    function sessionReady() {
        try { return !!document.getElementById('chat-container') && typeof addMessage === 'function'; }
        catch (e) { return false; }
    }

    /* ---------- 锁屏 ---------- */
    let lockEl = null;
    let lockTimer = null;

    function lockScreen(seconds) {
        const total = Math.max(3, Number(seconds) || CFG.lockSeconds) * 1000;
        const endAt = Date.now() + total;
        unlock();

        lockEl = document.createElement('div');
        lockEl.className = 'pm-lock';
        lockEl.innerHTML = `
            <div class="pm-lock-inner">
                <div class="pm-lock-icon"><i class="fas fa-lock"></i></div>
                <div class="pm-lock-title">「${partnerName()}」把手机锁了</div>
                <div class="pm-lock-num" id="pm-lock-num">${Math.ceil(total / 1000)}</div>
                <div class="pm-lock-sub">等一会儿再解锁</div>
                <div class="pm-lock-acts">
                    <button class="pm-lock-plea" id="pm-lock-plea" type="button">求饶一次</button>
                    <button class="pm-lock-plea" id="pm-lock-busy" type="button">我在忙</button>
                </div>
            </div>`;
        document.body.appendChild(lockEl);

        /* 说一句「我在忙」：他多半先把锁打开，也不追问 */
        const busyBtn = lockEl.querySelector('#pm-lock-busy');
        if (busyBtn) {
            busyBtn.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                if (busyBtn.disabled) return;
                busyBtn.disabled = true;
                if (Math.random() < CFG.busyLockPass) {
                    const st = state();
                    st.lastAt = Date.now() + CFG.busyExtra;
                    saveState(st);
                    unlock();
                    sysText('你说在忙，他把锁打开了');
                    sayIfCard(500);
                    refresh();
                } else {
                    busyBtn.textContent = '他不信，还得等';
                    busyBtn.classList.add('is-off');
                }
            });
        }

        const pleaBtn = lockEl.querySelector('#pm-lock-plea');
        if (pleaBtn) {
            pleaBtn.addEventListener('click', function (e) {
                e.preventDefault();
                e.stopPropagation();
                if (pleaBtn.disabled) return;
                pleaBtn.disabled = true;
                if (Math.random() < CFG.pleaChance) {
                    unlock();
                    sysText('你跟他求了饶，锁开了');
                    sayIfCard(500);
                } else {
                    pleaBtn.textContent = '他不为所动';
                    pleaBtn.classList.add('is-off');
                }
            });
        }

        const num = lockEl.querySelector('#pm-lock-num');
        lockTimer = setInterval(() => {
            const left = Math.max(0, endAt - Date.now());
            if (num) num.textContent = String(Math.ceil(left / 1000));
            if (left <= 0) {
                unlock();
                sysText('锁屏解开了');
                sayIfCard(600);
                refresh();
            }
        }, 200);

        if (typeof playSound === 'function') { try { playSound('message'); } catch (e) { } }
    }

    function unlock() {
        if (lockTimer) { clearInterval(lockTimer); lockTimer = null; }
        if (lockEl && lockEl.parentNode) lockEl.remove();
        lockEl = null;
    }

    /* ---------- 生气 → 可能锁屏 ---------- */
    function getAngry(reason) {
        if (Math.random() > CFG.lockChance) {
            sayIfCard(900);
            refresh();
            return;
        }
        setTimeout(() => {
            sysText(`「${partnerName()}」生气了，把你的手机锁了`);
            lockScreen(CFG.lockSeconds);
        }, 900 + Math.random() * 800);
    }

    /* ---------- 出卡片 ---------- */
    function patrolMe() {
        if (!sessionReady()) return false;
        taCard({
            title: '查岗 · ' + partnerName(),
            text: `「${partnerName()}」问你：刚才在干嘛，怎么不回我。`,
            options: [
                { v: 'pm-plea', label: '求饶', tone: 'yes' },
                { v: 'pm-busy', label: '我在忙', tone: 'yes' },
                { v: 'pm-ignore', label: '无视', tone: 'no' }
            ]
        });
        refresh();
        return true;
    }

    function maybePatrol(force) {
        if (!sessionReady()) return false;
        const st = state();
        if (!force) {
            if (Date.now() - Number(st.lastAt || 0) < CFG.cooldown) return false;
            if (Math.random() > CFG.tickChance) return false;
        }
        st.lastAt = Date.now();
        saveState(st);
        return patrolMe();
    }

    /* ---------- 卡片按钮 ---------- */
    function handlePlea(msg) {
        const pass = Math.random() < CFG.pleaPass;
        msg.special.state = pass ? 'agree' : 'refuse';
        msg.special.card.result = pass
            ? `「${partnerName()}」说：行吧，这次算了`
            : `「${partnerName()}」没消气`;
        refresh();
        if (pass) {
            sayIfCard(800);
            refresh();
        } else {
            getAngry('plea');
        }
    }

    /* 「我在忙」：他基本都放你一马，后面的查岗也往后推一截 */
    function handleBusy(msg) {
        const pass = Math.random() < CFG.busyPass;
        msg.special.state = pass ? 'agree' : 'refuse';
        msg.special.card.result = pass
            ? `「${partnerName()}」说：那先忙，忙完回我`
            : `「${partnerName()}」问：忙什么呢`;
        refresh();
        if (pass) {
            const st = state();
            st.lastAt = Date.now() + CFG.busyExtra;
            saveState(st);
            sayIfCard(800);
            refresh();
        } else {
            /* 半信半疑，但不会生气、不锁屏 */
            sayIfCard(900);
            refresh();
        }
    }

    function handleIgnore(msg) {
        const angry = Math.random() < CFG.ignoreAngry;
        msg.special.state = angry ? 'refuse' : 'agree';
        msg.special.card.result = angry
            ? `「${partnerName()}」更不高兴了`
            : `「${partnerName()}」没再追问`;
        refresh();
        if (angry) getAngry('ignore');
        else setTimeout(() => taSay(cardLine()), 900);
    }

    document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-card-act]');
        if (!btn) return;
        const act = btn.dataset.cardAct;
        if (act !== 'pm-plea' && act !== 'pm-ignore' && act !== 'pm-busy') return;
        e.preventDefault();
        e.stopPropagation();
        let msg = null;
        try {
            msg = (messages || []).find(m => String(m.id) === String(btn.dataset.cardId)) || null;
        } catch (err) { }
        if (!msg || !msg.special || msg.special.state !== 'pending') return;
        if (act === 'pm-plea') handlePlea(msg);
        else if (act === 'pm-busy') handleBusy(msg);
        else handleIgnore(msg);
    }, true);

    /* ---------- 启动 ---------- */
    function boot() {
        setTimeout(() => {
            if (Math.random() < CFG.bootChance) maybePatrol(true);
        }, 40000);
        setInterval(() => { maybePatrol(false); }, CFG.tickMs);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.PatrolMe = {
        patrol: () => maybePatrol(true),
        lock: lockScreen,
        unlock
    };
})();
