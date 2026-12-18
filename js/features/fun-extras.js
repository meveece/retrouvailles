/* 额外玩法：拼好卡 / 梦角主动发红包转账 / 偷话提示 */
(function () {
    'use strict';

    const CFG = {
        composeChance: 0.14,   // 开启拼好卡后，每次回完话有 14% 概率拼一句
        moneyChance: 0.09,      // 每次回完话有 9% 概率发红包或转账
        photoChance: 0.05,      // 每次回完话有 5% 概率从相册挑张照片发过来
        minCards: 3,
        maxCards: 5
    };
    if (window.BindProb) window.BindProb(CFG, {
        composeChance: 'chatCompose',
        moneyChance: 'chatMoney',
        photoChance: 'chatPhoto'
    });

    function S() {
        try { if (typeof settings !== 'undefined' && settings) return settings; } catch (e) {}
        try { if (window.settings) return window.settings; } catch (e) {}
        return null;
    }

    function partnerName() {
        const s = S();
        /* 群聊里不许拿群名当人：取群里固定的某个成员 */
        if (window.cxPartnerName) return window.cxPartnerName('对方');
        return (s && s.partnerName) || '对方';
    }

    function composeOn() {
        const s = S();
        return !(s && s.cardCompose === false);
    }

    function moneyOn() {
        const s = S();
        return !(s && s.partnerMoneyEnabled === false);
    }

    function rand(a, b) { return a + Math.random() * (b - a); }
    function randInt(a, b) { return Math.floor(rand(a, b + 1)); }

    /* 从字卡库随机抽 3-5 张，拼成一句话 */
    function buildCompose() {
        const pool = (window.CardPool && typeof window.CardPool.all === 'function') ? window.CardPool.all() : [];
        const cards = (pool || [])
            .map(c => (typeof c === 'string' ? c : (c && (c.text || c.content)) || ''))
            .map(s => String(s).trim())
            .filter(s => s && s.length <= 24);
        if (cards.length < CFG.minCards) return null;

        const uniq = Array.from(new Set(cards));
        const n = Math.min(uniq.length, randInt(CFG.minCards, CFG.maxCards));
        const picked = [];
        const used = new Set();
        while (picked.length < n) {
            const i = Math.floor(Math.random() * uniq.length);
            if (used.has(i)) continue;
            used.add(i);
            picked.push(uniq[i]);
            try { if (window.CardUse && typeof window.CardUse.add === 'function') window.CardUse.add(uniq[i]); } catch (e) { }
        }

        // 首句不加标点，末句补个收尾，读起来像一句完整的话
        let out = picked.join('，');
        if (!/[。！？~…]$/.test(out)) out += '。';
        return { text: out, count: picked.length, cards: picked };
    }

    function pushPartnerMessage(text, special) {
        const msg = {
            id: Date.now() + Math.floor(Math.random() * 1000),
            sender: partnerName(),
            text: text || '',
            timestamp: new Date(),
            status: 'received',
            favorited: false,
            note: null,
            type: 'normal'
        };
        if (special) msg.special = special;
        if (typeof window.addMessage === 'function') {
            window.addMessage(msg);
        } else if (typeof addMessage === 'function') {
            addMessage(msg);
        } else {
            return false;
        }
        if (typeof window.playSound === 'function') { try { window.playSound('message'); } catch (e) {} }
        if (typeof window._sendPartnerNotification === 'function') {
            try { window._sendPartnerNotification(partnerName(), special ? (special.kind === 'transfer' ? '[转账]' : '[红包]') : text); } catch (e) {}
        }
        return true;
    }

    function maybeCompose() {
        if (!composeOn()) return;
        const built = buildCompose();
        if (!built) return;
        setTimeout(() => {
            pushPartnerMessage(built.text);
        }, rand(900, 2000));
    }

    /* 金额跨量级随机：个位 / 十位 / 百位 / 千位 / 万 / 十万 / 百万，越往上越少见 */
    const BANDS = [
        [0.28, 1, 9],
        [0.26, 10, 99],
        [0.20, 100, 999],
        [0.13, 1000, 9999],
        [0.07, 10000, 99999],
        [0.04, 100000, 999999],
        [0.02, 1000000, 9999999]
    ];

    /* 好看数：只在位数不高时用，几十万的 666666 反而不像人转的 */
    const PRETTY = [2, 5.2, 6.66, 8.88, 9.9, 13.14, 18.8, 20, 33.33, 52, 66.66,
        88.88, 99.99, 131.4, 188.8, 233, 334.4, 520, 666, 888, 1314, 5200, 8888];

    function pickBand() {
        const r = Math.random();
        let acc = 0;
        for (let i = 0; i < BANDS.length; i++) {
            acc += BANDS[i][0];
            if (r < acc || i === BANDS.length - 1) return [BANDS[i][1], BANDS[i][2]];
        }
        return [1, 9];
    }

    function pickAmount() {
        const band = pickBand();
        const lo = band[0], hi = band[1];
        if (hi <= 9999 && Math.random() < 0.3) {
            const cand = PRETTY.filter(x => x >= lo && x <= hi);
            if (cand.length) return cand[Math.floor(Math.random() * cand.length)];
        }
        let v = rand(lo, hi);
        // 大数取整，像真的在转账，而不是 1348291.73
        if (v >= 1000000) v = Math.round(v / 10000) * 10000;
        else if (v >= 10000) v = Math.round(v / 1000) * 1000;
        else if (v >= 1000) v = Math.round(v / 100) * 100;
        else if (v >= 100) v = Math.round(v);
        else v = Math.round(v * 100) / 100;
        return Math.max(1, Math.min(v, hi));
    }

    function maybeMoney() {
        if (!moneyOn()) return;
        const isTransfer = Math.random() < 0.5;
        let amount = pickAmount();

        // 他真没钱也不会少给：先把他的余额补厚，再扣，保证到账就是这笔钱
        if (window.WalletFeature && typeof window.WalletFeature.reserveFromTa === 'function') {
            try {
                const bal = window.WalletFeature.balance;
                const keep = Math.round(rand(0, Math.min(amount, 20000)));  // 转完手里还能剩一点
                const need = amount + keep;
                if (bal && Number(bal.ta) < need) {
                    window.WalletFeature.adjust('ta', Math.ceil(need - Number(bal.ta)));
                }
            } catch (e) { }
            const got = window.WalletFeature.reserveFromTa(amount);
            if (!(got > 0)) return;
            amount = got;
        }
        const memo = memoFor(isTransfer, amount);

        // 先发消息，几秒后提示“对方已发出”，保持和钱包一致的节奏
        setTimeout(() => {
            pushPartnerMessage('', {
                kind: isTransfer ? 'transfer' : 'redpacket',
                amount: amount,
                memo: memo,
                state: 'pending',
                dir: 'in'
            });
            setTimeout(() => {
                if (typeof window.showNotification === 'function') {
                    const shown = amount.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
                    window.showNotification(`「${partnerName()}」给你发了一个${isTransfer ? '转账' : '红包'} ¥${shown}`, 'info', 3200);
                }
            }, 600);
        }, rand(1200, 2600));
    }

    /* 附言不再预置系统文案：只留用户自己填的字卡，这里返回空 */
    function memoFor(isTransfer, amount) {
        return '';
    }

    /* 他从手机相册里挑一张发过来 */
    let lastPhotoSrc = '';
    function maybePhoto() {
        if (!window.HisPhone || typeof window.HisPhone.randomPhoto !== 'function') return;
        let pick = null;
        try { pick = window.HisPhone.randomPhoto(lastPhotoSrc); } catch (e) { return; }
        if (!pick || !pick.src) return;
        lastPhotoSrc = pick.src;

        const captions = [];
        const cap = captions[Math.floor(Math.random() * captions.length)];

        setTimeout(() => {
            try {
                addMessage({
                    id: Date.now() + Math.floor(Math.random() * 1000),
                    sender: partnerName(),
                    text: cap,
                    image: pick.src,
                    timestamp: new Date(),
                    status: 'received',
                    favorited: false,
                    note: null,
                    type: 'normal',
                    fromPhone: true
                });
                if (typeof window.playSound === 'function') { try { window.playSound('message'); } catch (e) { } }
                if (typeof window._sendPartnerNotification === 'function') {
                    try { window._sendPartnerNotification(partnerName(), '[照片]'); } catch (e) { }
                }
            } catch (e) { }
        }, rand(1200, 2800));
    }

    function afterPartnerReply() {
        // 锁屏警告：独立掷一次骰子，和钱、拼卡互不占用
        if (window.Tease && typeof window.Tease.maybeWarn === 'function') {
            try { window.Tease.maybeWarn(); } catch (e) { }
        }
        // 黄牌：TA 偶尔主动甩一张给你
        if (window.YellowCard && typeof window.YellowCard.maybeTaThrow === 'function') {
            try { window.YellowCard.maybeTaThrow(); } catch (e) { }
        }
        // 退出聊天：TA 偶尔不想聊了，也会因为回话而恢复在线
        if (window.LeaveChat && typeof window.LeaveChat.onPartnerReply === 'function') {
            try { window.LeaveChat.onPartnerReply(); } catch (e) { }
        }
        const roll = Math.random();
        if (roll < CFG.moneyChance) {
            maybeMoney();
        } else if (roll < CFG.moneyChance + CFG.photoChance) {
            maybePhoto();
        } else if (roll < CFG.moneyChance + CFG.photoChance + CFG.composeChance) {
            maybeCompose();
        }
    }

    /* 偷话提示：被梦角偷走一句时告诉用户 */
    function notifyStolen(text) {
        const preview = String(text || '').slice(0, 18);
        if (typeof window.showNotification === 'function') {
            window.showNotification(`「${partnerName()}」偷偷收走了你说的话${preview ? '：' + preview : ''}`, 'info', 3400);
        }
    }

    window.FunExtras = {
        afterPartnerReply,
        buildCompose,
        maybeCompose,
        maybeMoney,
        maybePhoto,
        notifyStolen,
        get composeOn() { return composeOn(); }
    };
})();
