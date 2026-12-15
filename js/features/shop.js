/**
 * shop.js —— 商城
 *
 * 一间小商店：日常生活和礼物都在这儿买。
 * 付款三条路：自己付、让他付、刷亲密付（他要知道，也会收到账单）。
 */
(function () {
    'use strict';

    const GOODS = [
        { id: 'milktea', name: '奶茶', emoji: '🧋', price: 18, cat: '日常' },
        { id: 'cake', name: '小蛋糕', emoji: '🍰', price: 88, cat: '日常' },
        { id: 'flower', name: '花束', emoji: '💐', price: 128, cat: '礼物' },
        { id: 'scarf', name: '围巾', emoji: '🧣', price: 169, cat: '礼物' },
        { id: 'lipstick', name: '口红', emoji: '💄', price: 219, cat: '礼物' },
        { id: 'coat', name: '外套', emoji: '🧥', price: 399, cat: '日常' },
        { id: 'perfume', name: '香水', emoji: '🌸', price: 780, cat: '礼物' },
        { id: 'earphone', name: '耳机', emoji: '🎧', price: 899, cat: '日常' },
        { id: 'necklace', name: '项链', emoji: '📿', price: 1599, cat: '礼物' },
        { id: 'phone', name: '手机', emoji: '📱', price: 5999, cat: '日常' }
    ];

    const GIFT_NOTE_CHANCE = 0.7;   // 收到礼物后，他留言的概率
    const GIFT_KEEP_CHANCE = 0.3;   // 他把你送的礼物收进「宝贝」的概率

    /* 他自己买东西送你 */
    const TA_BUY = {
        bootDelayMin: 90000,
        bootDelayMax: 200000,
        bootChance: 0.4,
        tickMs: 6 * 60 * 1000,
        tickChance: 0.15,
        cooldown: 40 * 60 * 1000,
        noteChance: 0.85
    };

    /* 他自己给自己下单 */
    const TA_SELF = {
        bootDelayMin: 120000,
        bootDelayMax: 300000,
        bootChance: 0.35,
        tickMs: 8 * 60 * 1000,
        tickChance: 0.12,
        cooldown: 60 * 60 * 1000
    };
    if (window.BindProb) window.BindProb(TA_SELF, { tickChance: 'shopSelfTick' });

    /* 他翻你购物车、替你清购物车 */
    const TA_CART = {
        tickMs: 3 * 60 * 1000,
        lookChance: 0.24,      // 每隔三分钟掷一次，看到购物车的概率
        buyChance: 0.34,       // 看过之后，顺手替你买一件的概率
        cooldown: 8 * 60 * 1000
    };
    const CUSTOM_LIMIT = 8;
    if (window.BindProb) window.BindProb(TA_BUY, {
        bootChance: 'shopBuyBoot',
        tickChance: 'shopBuyTick',
        noteChance: 'shopTaNote'
    });
    if (window.BindProb) window.BindProb(TA_CART, {
        lookChance: 'shopLookCart',
        buyChance: 'shopBuyCart'
    });

    let S = null;
    let screen = null;
    let sheet = null;
    let cur = null;
    let pendingImg = '';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function storeKey() {
        try { return getStorageKey('shopOrders'); } catch (e) { return 'shopOrders'; }
    }

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('对方') : (typeof settings !== 'undefined' && settings.partnerName || '对方')); }

    function money(n) {
        const v = Number(n) || 0;
        return '¥' + v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function load() {
        if (S) return S;
        try {
            const raw = localStorage.getItem(storeKey());
            const o = raw ? JSON.parse(raw) : null;
            if (Array.isArray(o)) { S = { orders: o, custom: [], cart: [], hidden: [] }; return S; }
            if (o && Array.isArray(o.orders)) {
                S = {
                    orders: o.orders,
                    custom: Array.isArray(o.custom) ? o.custom : [],
                    cart: Array.isArray(o.cart) ? o.cart : [],
                    hidden: Array.isArray(o.hidden) ? o.hidden : []
                };
                return S;
            }
        } catch (e) { }
        S = { orders: [], custom: [], cart: [], hidden: [] };
        return S;
    }

    function allGoods() {
        load();
        const hidden = S.hidden || [];
        return GOODS.concat(S.custom.map(c => ({
            id: c.id, name: c.name, price: c.price, img: c.img, emoji: '', cat: '自定'
        }))).filter(g => !hidden.includes(g.id));
    }

    function findGoods(id) {
        return allGoods().find(g => g.id === id) || null;
    }

    function save() {
        try { localStorage.setItem(storeKey(), JSON.stringify(S)); } catch (e) { }
    }

    function bal() {
        const w = window.WalletFeature;
        return w && w.balance ? w.balance : { me: 0, ta: 0 };
    }

    function cardLine(max) {
        try {
            if (typeof window.pickCardLine === 'function') return window.pickCardLine(max || 40, null) || '';
        } catch (e) { }
        return '';
    }

    function pick(a) { return a[Math.floor(Math.random() * a.length)]; }

    function toast(text, type) {
        if (typeof window.showNotification === 'function') window.showNotification(text, type || 'success', 2400);
    }

    function sysMsg(text) {
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: null,
                text: text,
                type: 'system',
                timestamp: new Date(),
                status: 'received'
            });
            if (typeof renderMessages === 'function') renderMessages(true);
        } catch (e) { }
    }

    function taSays(text) {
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
            if (typeof renderMessages === 'function') renderMessages(true);
        } catch (e) { }
    }

    /* 他给你买东西：在聊天里落一张礼物卡，备注写他留的那句话 */
    function taGift(g, note) {
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: partnerName(),
                text: '',
                type: 'normal',
                special: {
                    kind: 'gift',
                    gift: {
                        emoji: g.emoji || '🎁',
                        name: g.name,
                        price: g.price,
                        note: note || '',
                        from: partnerName()
                    }
                },
                timestamp: new Date(),
                status: 'received',
                favorited: false,
                note: null
            });
            if (typeof renderMessages === 'function') renderMessages(true);
            if (typeof saveData === 'function') saveData();
        } catch (e) { }
    }

    /* ---------- 界面 ---------- */
    function build() {
        if (screen) return screen;
        screen = document.createElement('div');
        screen.id = 'shop-screen';
        screen.className = 'sh-hidden';
        screen.innerHTML = `
            <div class="sh-head">
                <button class="sh-back" id="sh-back"><i class="fas fa-chevron-left"></i></button>
                <div class="sh-title">商城</div>
                <div class="sh-coins" id="sh-bal">¥0.00</div>
            </div>
            <div class="sh-body">
                <div class="sh-tip">挑一样东西，付款方式来选</div>
                <div class="sh-grid" id="sh-grid"></div>
                <button class="sh-add-btn" id="sh-add-btn"><i class="fas fa-plus"></i>添加商品</button>
                <button class="sh-cart-entry" id="sh-cart-entry">
                    <i class="fas fa-bag-shopping"></i>
                    <span>购物车</span>
                    <em id="sh-cart-count">空的</em>
                </button>
                <div class="sh-orders" id="sh-orders"></div>
            </div>
            <div class="sh-mask sh-hidden" id="sh-mask">
                <div class="sh-sheet" id="sh-sheet"></div>
            </div>
            <div class="sh-mask sh-hidden" id="sh-cart-mask">
                <div class="sh-sheet" id="sh-cart-sheet"></div>
            </div>`;
        document.body.appendChild(screen);
        screen.querySelector('#sh-back').addEventListener('click', close);
        screen.querySelector('#sh-mask').addEventListener('click', (e) => {
            if (e.target.id === 'sh-mask') closeSheet();
        });
        screen.querySelector('#sh-grid').addEventListener('click', (e) => {
            const b = e.target.closest('[data-goods]');
            if (!b) return;
            openItem(b.dataset.goods);
        });
        bindCustomHold(screen.querySelector('#sh-grid'));
        screen.querySelector('#sh-add-btn').addEventListener('click', openAddForm);
        screen.querySelector('#sh-cart-entry').addEventListener('click', openCart);
        screen.querySelector('#sh-cart-mask').addEventListener('click', (e) => {
            if (e.target.id === 'sh-cart-mask') closeCart();
        });
        bindOrderHold(screen.querySelector('#sh-orders'));
        return screen;
    }

    /* 自己加的商品：长按从货架上拿下来 */
    let customHoldTimer = null;
    let customHoldFired = false;

    function bindCustomHold(host) {
        if (!host || host.dataset.customBound === '1') return;
        host.dataset.customBound = '1';
        const clear = () => { if (customHoldTimer) { clearTimeout(customHoldTimer); customHoldTimer = null; } };
        host.addEventListener('pointerdown', (e) => {
            const card = e.target.closest('.sh-item');
            if (!card || card.dataset.custom !== '1') return;
            customHoldFired = false;
            clear();
            customHoldTimer = setTimeout(() => {
                customHoldTimer = null;
                customHoldFired = true;
                delCustom(card.dataset.goods);
            }, 650);
        });
        ['pointerup', 'pointerleave', 'pointercancel', 'pointermove'].forEach(ev => host.addEventListener(ev, clear));
        host.addEventListener('click', (e) => {
            const card = e.target.closest('.sh-item');
            if (!customHoldFired || !card) return;
            customHoldFired = false;
            e.preventDefault();
            e.stopPropagation();
        }, true);
    }

    function delCustom(id) {
        load();
        const i = S.custom.findIndex(c => c.id === id);
        if (i < 0) return;
        const name = S.custom[i].name;
        S.custom.splice(i, 1);
        S.cart = S.cart.filter(c => c.id !== id);
        save();
        render();
        toast('把「' + name + '」从货架上拿下来了');
    }

    /* 商品删除：自定义直接拿掉；内置商品记进隐藏列表，下次不再出现在货架 */
    function delGoods(id) {
        load();
        const isCustom = S.custom.some(c => c.id === id);
        if (isCustom) { delCustom(id); return; }
        const g = GOODS.find(x => x.id === id);
        if (!g) return;
        if (!(S.hidden || []).includes(id)) { S.hidden = S.hidden || []; S.hidden.push(id); }
        S.cart = S.cart.filter(c => c.id !== id);
        save();
        closeSheet();
        render();
        toast('把「' + g.name + '」从货架上拿下来了');
    }

    /* 最近买的：长按删除 */
    let orderHoldTimer = null;
    let orderHoldFired = false;

    function bindOrderHold(host) {
        if (!host || host.dataset.holdBound === '1') return;
        host.dataset.holdBound = '1';

        const clearHold = () => {
            if (orderHoldTimer) { clearTimeout(orderHoldTimer); orderHoldTimer = null; }
            const on = host.querySelector('.sh-order-row.holding');
            if (on) on.classList.remove('holding');
        };

        host.addEventListener('pointerdown', (e) => {
            const row = e.target.closest('.sh-order-row');
            if (!row) return;
            orderHoldFired = false;
            clearHold();
            row.classList.add('holding');
            orderHoldTimer = setTimeout(() => {
                orderHoldTimer = null;
                orderHoldFired = true;
                row.classList.remove('holding');
                delOrder(Number(row.dataset.idx));
            }, 620);
        });
        ['pointerup', 'pointerleave', 'pointercancel', 'pointermove'].forEach((ev) => {
            host.addEventListener(ev, clearHold);
        });
        host.addEventListener('click', (e) => {
            if (!orderHoldFired) return;
            orderHoldFired = false;
            e.preventDefault();
            e.stopPropagation();
        }, true);
    }

    function delOrder(idx) {
        load();
        if (!S.orders || !S.orders[idx]) return;
        const name = S.orders[idx].name;
        S.orders.splice(idx, 1);
        save();
        render();
        toast('删掉了 · ' + name);
    }

    function render() {
        if (!screen) return;
        load();
        const b = bal();
        const balEl = screen.querySelector('#sh-bal');
        if (balEl) balEl.textContent = money(b.me);

        const grid = screen.querySelector('#sh-grid');
        if (grid) {
            grid.innerHTML = allGoods().map(g => `
                <button class="sh-item${g.img ? ' has-img' : ''}" data-goods="${g.id}"${S.custom.some(c => c.id === g.id) ? ' data-custom="1"' : ''}>
                    ${g.img
                    ? `<span class="sh-thumb"><img src="${g.img}" alt=""></span>`
                    : `<span class="sh-emoji">${g.emoji}</span>`}
                    <span class="sh-name">${esc(g.name)}</span>
                    <span class="sh-price">${money(g.price)}</span>
                </button>`).join('');
        }
        renderCartEntry();

        const orders = screen.querySelector('#sh-orders');
        if (orders) {
            const list = (S.orders || []);
            orders.innerHTML = list.length ? `
                <div class="sh-orders-head">最近买的<em>长按可以删</em></div>
                <div class="sh-orders-list">
                    ${list.map((o, i) => `<div class="sh-order-row" data-idx="${i}">
                        <b>${o.name}</b>
                        <span class="sh-order-pay ${o.pay}">${o.pay === 'self' ? '自己付' : o.pay === 'him' ? '他付的' : o.pay === 'gift' ? '送他的' : o.pay === 'fromTa' ? '他送的' : o.pay === 'taSelf' ? '他自己买的' : '亲密付'}</span>
                        <em>${money(o.price)}</em>
                    </div>`).join('')}
                </div>` : '';
            bindOrderHold(orders);
        }
    }

    function closeSheet() {
        if (!screen) return;
        const m = screen.querySelector('#sh-mask');
        if (m) m.classList.add('sh-hidden');
    }

    function openItem(id) {
        load();
        cur = findGoods(id);
        if (!cur) return;
        const b = bal();
        const im = window.Intimate ? window.Intimate.state : { on: false, limit: 0, used: 0 };
        const left = im.on ? Math.max(0, im.limit - im.used) : 0;
        const sheetEl = screen.querySelector('#sh-sheet');
        sheetEl.innerHTML = `
            <div class="sh-sheet-head">
                ${cur.img
                ? `<span class="sh-sheet-thumb"><img src="${cur.img}" alt=""></span>`
                : `<span class="sh-sheet-emoji">${cur.emoji}</span>`}
                <div>
                    <b>${esc(cur.name)}</b>
                    <em>${money(cur.price)}</em>
                </div>
            </div>
            <div class="sh-pay-list">
                <button class="sh-pay" data-pay="self">
                    <i class="fas fa-wallet"></i>
                    <span><b>自己支付</b><em>我的余额 ${money(b.me)}</em></span>
                </button>
                <button class="sh-pay gift" data-pay="gift">
                    <i class="fas fa-gift"></i>
                    <span><b>给他买</b><em>你自己付钱，直接寄给他</em></span>
                </button>
                <button class="sh-pay" data-pay="him">
                    <i class="fas fa-heart"></i>
                    <span><b>让他支付</b></span>
                </button>
                <button class="sh-pay ${im.on ? '' : 'off'}" data-pay="intimate">
                    <i class="fas fa-hand-holding-heart"></i>
                    <span><b>亲密付</b><em>${im.on ? '还能刷 ' + money(left) : '还没开通，去钱包里求他'}</em></span>
                </button>
            </div>
            <div class="sh-sheet-foot">
                <button class="sh-cart-add" id="sh-cart-add"><i class="fas fa-bag-shopping"></i>加入购物车</button>
                <button class="sh-cancel" id="sh-cancel">再想想</button>
            </div>
            <button class="sh-remove" id="sh-remove"><i class="fas fa-trash-alt"></i>从货架删除</button>`;
        screen.querySelector('#sh-mask').classList.remove('sh-hidden');
        sheetEl.querySelector('#sh-cancel').addEventListener('click', closeSheet);
        sheetEl.querySelector('#sh-remove').addEventListener('click', () => delGoods(cur.id));
        sheetEl.querySelector('#sh-cart-add').addEventListener('click', () => {
            addCart(cur);
            closeSheet();
        });
        sheetEl.querySelectorAll('[data-pay]').forEach(btn => {
            btn.addEventListener('click', () => payWith(btn.dataset.pay));
        });
    }

    function record(pay, goods) {
        load();
        const it = goods || cur;
        if (!it) return;
        S.orders.unshift({
            id: 'o' + Date.now().toString(36),
            name: it.name,
            price: it.price,
            pay: pay,
            time: Date.now()
        });
        S.orders = S.orders.slice(0, 20);
        save();
    }

    function payWith(pay) {
        if (!cur) return;
        const b = bal();
        const price = cur.price;

        if (pay === 'self') {
            if (b.me < price) { toast('余额不够，先去钱包补点', 'warning'); return; }
            if (window.WalletFeature && window.WalletFeature.adjust) window.WalletFeature.adjust('me', -price);
            record('self');
            sysMsg(`你自己付钱买了「${cur.name}」，${money(price)}`);
            toast('买到了 ' + cur.name);
            closeSheet();
            render();
            return;
        }

        if (pay === 'gift') {
            if (b.me < price) { toast('余额不够，先去钱包补点', 'warning'); return; }
            if (window.WalletFeature && window.WalletFeature.adjust) window.WalletFeature.adjust('me', -price);
            record('gift');
            closeSheet();
            sysMsg(`你给「${partnerName()}」买了「${cur.name}」，${money(price)}，寄到他那儿了`);
            toast('礼物寄出去了');
            render();
            const g = { name: cur.name, emoji: cur.emoji, price: cur.price, id: cur.id, img: cur.img || '' };
            setTimeout(() => {
                let note = '';
                if (Math.random() < (typeof window.prob === 'function' ? window.prob('shopGiftNote', GIFT_NOTE_CHANCE) : GIFT_NOTE_CHANCE)) {
                    note = cardLine(60) || '';
                    if (note) taSays(note);
                }
                if (Math.random() < (typeof window.prob === 'function' ? window.prob('shopGiftKeep', GIFT_KEEP_CHANCE) : GIFT_KEEP_CHANCE)) {
                    try {
                        if (window.Treasure) {
                            window.Treasure.offer({
                                kind: 'gift',
                                title: g.name,
                                emoji: g.emoji,
                                price: g.price,
                                note: note,
                                text: '他收下了你寄的' + g.name
                            });
                        }
                    } catch (e) { }
                }
            }, 2500 + Math.random() * 4000);
            return;
        }

        if (pay === 'him') {
            closeSheet();
            sysMsg(`你请「${partnerName()}」帮你付「${cur.name}」的 ${money(price)}`);
            render();
            const ok = Math.random() < (typeof window.prob === 'function' ? window.prob('shopPayMe', 0.6) : 0.6) && b.ta >= price;
            if (ok) {
                setTimeout(() => {
                    if (window.WalletFeature && window.WalletFeature.adjust) window.WalletFeature.adjust('ta', -price);
                    record('him');
                    sysMsg(`「${partnerName()}」替你付了「${cur.name}」的 ${money(price)}`);
                    taSays(cardLine());
                    toast('他付了');
                    render();
                }, 1600 + Math.random() * 1400);
            } else {
                setTimeout(() => {
                    sysMsg(`「${partnerName()}」没替你付`);
                    taSays(cardLine());
                    render();
                }, 1600 + Math.random() * 1400);
            }
            return;
        }

        if (pay === 'intimate') {
            const IM = window.Intimate;
            if (!IM) { toast('亲密付还没加载好', 'warning'); return; }
            if (!IM.on) { toast('先去钱包里求他开通亲密付', 'warning'); return; }
            const chk = IM.canUse(price);
            if (!chk.ok) {
                toast(chk.why === 'limit' ? '这个月额度不够了' : '亲密付没开通', 'warning');
                return;
            }
            const r = IM.spend(price, cur.name, '');
            if (!r.ok) { toast('这一笔刷不了', 'warning'); return; }
            record('intimate');
            toast('刷了他的亲密付');
            closeSheet();
            render();
        }
    }

    function open() {
        load();
        build();
        render();
        screen.classList.remove('sh-hidden');
    }

    function close() {
        if (!screen) return;
        closeSheet();
        screen.classList.add('sh-hidden');
    }

    /* ---------- 购物车 ---------- */
    function cartTotal() {
        return (S.cart || []).reduce((n, c) => n + Number(c.price || 0) * Number(c.qty || 1), 0);
    }

    function cartCount() {
        return (S.cart || []).reduce((n, c) => n + Number(c.qty || 1), 0);
    }

    function renderCartEntry() {
        if (!screen) return;
        load();
        const em = screen.querySelector('#sh-cart-count');
        if (!em) return;
        const n = cartCount();
        em.textContent = n ? n + ' 件 · ' + money(cartTotal()) : '空的';
        const row = screen.querySelector('#sh-cart-entry');
        if (row) row.classList.toggle('has', n > 0);
    }

    function addCart(g) {
        if (!g) return;
        load();
        const hit = S.cart.find(c => c.id === g.id);
        if (hit) hit.qty = Number(hit.qty || 1) + 1;
        else S.cart.push({
            id: g.id, name: g.name, price: g.price, qty: 1,
            emoji: g.emoji || '', img: g.img || ''
        });
        save();
        renderCartEntry();
        toast('放进购物车了 · ' + g.name);
    }

    function closeCart() {
        if (!screen) return;
        const m = screen.querySelector('#sh-cart-mask');
        if (m) m.classList.add('sh-hidden');
    }

    function openCart() {
        load();
        const m = screen.querySelector('#sh-cart-mask');
        const el = screen.querySelector('#sh-cart-sheet');
        if (!m || !el) return;
        renderCart(el);
        m.classList.remove('sh-hidden');
    }

    function renderCart(el) {
        load();
        const list = S.cart || [];
        const b = bal();
        if (!list.length) {
            el.innerHTML = `
                <div class="sh-sheet-head">
                    <span class="sh-sheet-emoji"><i class="fas fa-bag-shopping"></i></span>
                    <div><b>购物车</b><em>还是空的</em></div>
                </div>
                <div class="sh-cart-empty">挑点东西放进来吧</div>
                <button class="sh-cancel" id="sh-cart-close">关了</button>`;
            el.querySelector('#sh-cart-close').addEventListener('click', closeCart);
            return;
        }
        el.innerHTML = `
            <div class="sh-sheet-head">
                <span class="sh-sheet-emoji"><i class="fas fa-bag-shopping"></i></span>
                <div><b>购物车</b><em>${list.length} 样，共 ${money(cartTotal())}</em></div>
            </div>
            <div class="sh-cart-list">
                ${list.map((c, i) => `
                    <div class="sh-cart-row" data-i="${i}">
                        <span class="sh-cart-thumb">${c.img ? `<img src="${c.img}" alt="">` : (c.emoji || '🎁')}</span>
                        <span class="sh-cart-main">
                            <b>${esc(c.name)}</b>
                            <em>${money(c.price)}</em>
                        </span>
                        <span class="sh-cart-step">
                            <button class="sh-step" data-step="-1">−</button>
                            <i>${c.qty}</i>
                            <button class="sh-step" data-step="1">+</button>
                        </span>
                    </div>`).join('')}
            </div>
            <div class="sh-cart-foot">
                <span>合计 <b>${money(cartTotal())}</b></span>
                <em>我的余额 ${money(b.me)}</em>
            </div>
            <button class="rs-go sh-cart-pay" id="sh-cart-pay">一起付 · ${money(cartTotal())}</button>
            <button class="sh-cancel" id="sh-cart-clear">清空购物车</button>`;

        el.querySelectorAll('.sh-cart-row').forEach(row => {
            const i = Number(row.dataset.i);
            row.querySelectorAll('[data-step]').forEach(btn => {
                btn.addEventListener('click', () => {
                    const c = S.cart[i];
                    if (!c) return;
                    c.qty = Number(c.qty || 1) + Number(btn.dataset.step);
                    if (c.qty <= 0) S.cart.splice(i, 1);
                    save();
                    renderCart(el);
                    renderCartEntry();
                });
            });
        });
        el.querySelector('#sh-cart-clear').addEventListener('click', () => {
            load();
            S.cart = [];
            save();
            renderCart(el);
            renderCartEntry();
            toast('购物车清空了');
        });
        el.querySelector('#sh-cart-pay').addEventListener('click', checkoutCart);
    }

    function checkoutCart() {
        load();
        const total = cartTotal();
        if (!total) return;
        const b = bal();
        if (b.me < total) { toast('余额不够，先去钱包补点', 'warning'); return; }
        if (window.WalletFeature && window.WalletFeature.adjust) window.WalletFeature.adjust('me', -total);
        S.cart.forEach(c => record('self', c));
        const names = S.cart.map(c => c.name).join('、');
        S.cart = [];
        save();
        sysMsg(`你把购物车结了：${names}，共 ${money(total)}`);
        toast('结好账了');
        closeCart();
        render();
    }

    /* ---------- 自己添加商品 ---------- */
    function openAddForm() {
        if (!screen) return;
        load();
        pendingImg = '';
        const sheetEl = screen.querySelector('#sh-sheet');
        sheetEl.innerHTML = `
            <div class="sh-sheet-head">
                <span class="sh-sheet-emoji"><i class="fas fa-plus"></i></span>
                <div><b>添加商品</b><em>自己放一件上货架</em></div>
            </div>
            <label class="sh-img-pick" id="sh-img-pick">
                <input type="file" accept="image/*" id="sh-img-input">
                <span class="sh-img-ph" id="sh-img-ph"><i class="fas fa-image"></i><em>加一张图</em></span>
            </label>
            <input class="sh-field" id="sh-add-name" maxlength="12" placeholder="名称">
            <input class="sh-field" id="sh-add-price" type="number" inputmode="decimal" min="0" step="1" placeholder="价格">
            <button class="rs-go sh-add-save" id="sh-add-save">放上货架</button>
            <button class="sh-cancel" id="sh-cancel">算了</button>`;
        screen.querySelector('#sh-mask').classList.remove('sh-hidden');
        const pick = sheetEl.querySelector('#sh-img-pick');
        const input = sheetEl.querySelector('#sh-img-input');
        input.addEventListener('change', () => {
            const f = input.files && input.files[0];
            if (!f) return;
            shrinkImage(f, (data) => {
                pendingImg = data || '';
                if (pendingImg) {
                    const ph = sheetEl.querySelector('#sh-img-ph');
                    if (ph) ph.innerHTML = `<img src="${pendingImg}" alt="">`;
                }
            });
        });
        sheetEl.querySelector('#sh-cancel').addEventListener('click', closeSheet);
        sheetEl.querySelector('#sh-add-save').addEventListener('click', () => {
            const name = String(sheetEl.querySelector('#sh-add-name').value || '').trim();
            const price = Number(sheetEl.querySelector('#sh-add-price').value);
            if (!name) { toast('写个名字', 'warning'); return; }
            if (!(price > 0)) { toast('价格要大于 0', 'warning'); return; }
            if (!pendingImg) { toast('先给他加一张图', 'warning'); return; }
            if (S.custom.length >= CUSTOM_LIMIT) { toast('货架满了，长按拿掉一件再加', 'warning'); return; }
            S.custom.push({
                id: 'c' + Date.now().toString(36),
                name: name,
                price: Math.round(price * 100) / 100,
                img: pendingImg,
                time: Date.now()
            });
            save();
            closeSheet();
            render();
            toast('上架了 · ' + name);
        });
    }

    /* 图片压到 320px 以内，存起来别把 localStorage 撑爆 */
    function shrinkImage(file, done) {
        try {
            const fr = new FileReader();
            fr.onload = () => {
                const img = new Image();
                img.onload = () => {
                    try {
                        const max = 320;
                        let w = img.width, h = img.height;
                        const r = Math.min(1, max / Math.max(w, h));
                        w = Math.max(1, Math.round(w * r));
                        h = Math.max(1, Math.round(h * r));
                        const cv = document.createElement('canvas');
                        cv.width = w; cv.height = h;
                        const cx = cv.getContext('2d');
                        cx.drawImage(img, 0, 0, w, h);
                        done(cv.toDataURL('image/jpeg', 0.82));
                    } catch (e) { done(''); }
                };
                img.onerror = () => done('');
                img.src = String(fr.result || '');
            };
            fr.onerror = () => done('');
            fr.readAsDataURL(file);
        } catch (e) { done(''); }
    }

    /* ---------- 他会翻你的购物车 ---------- */
    function taCartMetaKey() {
        try { return getStorageKey('taCartMeta'); } catch (e) { return 'taCartMeta'; }
    }

    function taCartMeta() {
        try { return JSON.parse(localStorage.getItem(taCartMetaKey()) || '{}') || {}; } catch (e) { return {}; }
    }

    function saveTaCartMeta(m) {
        try { localStorage.setItem(taCartMetaKey(), JSON.stringify(m)); } catch (e) { }
    }

    function taLooksAtCart(force) {
        load();
        if (!S.cart.length) return false;
        const m = taCartMeta();
        if (!force && Date.now() - Number(m.last || 0) < TA_CART.cooldown) return false;
        if (!force && Math.random() > TA_CART.lookChance) return false;
        m.last = Date.now();
        m.looks = Number(m.looks || 0) + 1;
        saveTaCartMeta(m);

        const first = S.cart[0];
        sysMsg(`「${partnerName()}」翻了翻你的购物车，看到「${first.name}」`);
        setTimeout(() => {
            /* 只用自己的字卡，库里没有就不出声 */
            const l = cardLine(50);
            if (l) taSays(l);
        }, 900 + Math.random() * 1200);
        toast('他看了你的购物车');

        if (Math.random() < TA_CART.buyChance) {
            setTimeout(() => taBuysFromCart(), 2500 + Math.random() * 3000);
        }
        return true;
    }

    /* 他会顺手替你清掉购物车里的一件 */
    function taBuysFromCart() {
        load();
        if (!S.cart.length) return null;
        const b = bal();
        const pool = S.cart.filter(c => Number(c.price) <= b.ta);
        if (!pool.length) {
            taSays(cardLine(40));
            return null;
        }
        const c = (Math.random() < (typeof window.prob === 'function' ? window.prob('shopNoPrice', 0.18) : 0.18))
            ? pool.slice().sort((x, y) => Number(y.price) - Number(x.price))[0]
            : pick(pool);
        if (window.WalletFeature && window.WalletFeature.adjust) window.WalletFeature.adjust('ta', -Number(c.price));
        load();
        const idx = S.cart.findIndex(x => x.id === c.id);
        if (idx >= 0) {
            S.cart[idx].qty = Number(S.cart[idx].qty || 1) - 1;
            if (S.cart[idx].qty <= 0) S.cart.splice(idx, 1);
        }
        S.orders.unshift({
            id: 'o' + Date.now().toString(36),
            name: c.name,
            price: Number(c.price),
            pay: 'fromTa',
            time: Date.now()
        });
        S.orders = S.orders.slice(0, 20);
        save();
        const note = (Math.random() < (typeof window.prob === 'function' ? window.prob('shopTaNote', 0.8) : 0.8)) ? cardLine(60) : '';
        taGift({ name: c.name, emoji: c.emoji || '🎁', price: Number(c.price), img: c.img }, note || '');
        sysMsg(`「${partnerName()}」从你的购物车里买下了「${c.name}」，${money(c.price)}`);
        toast('他替你买了 ' + c.name);
        if (screen && !screen.classList.contains('sh-hidden')) {
            render();
            if (!screen.querySelector('#sh-cart-mask').classList.contains('sh-hidden')) openCart();
        }
        return c;
    }

    function bootTaCart() {
        setTimeout(() => {
            if (Math.random() < 0.5) taLooksAtCart(false);
        }, 70000 + Math.random() * 90000);
        setInterval(() => {
            try {
                if (window.BlockFeature && window.BlockFeature.isBlocked && window.BlockFeature.isBlocked()) return;
                if (window.TalkGate && window.TalkGate.isBlocked()) return;
                taLooksAtCart(false);
            } catch (e) { }
        }, TA_CART.tickMs);
    }

    /* ---------- 他自己买了送你 ---------- */
    function taBuyMetaKey() {
        try { return getStorageKey('taGiftMeta'); } catch (e) { return 'taGiftMeta'; }
    }

    function taBuyMeta() {
        try { return JSON.parse(localStorage.getItem(taBuyMetaKey()) || '{}') || {}; } catch (e) { return {}; }
    }

    function saveTaBuyMeta(m) {
        try { localStorage.setItem(taBuyMetaKey(), JSON.stringify(m)); } catch (e) { }
    }

    /* 挑一件他买得起的东西：有时候他根本不看价签，有时候专挑便宜档 */
    function pickAffordable() {
        const b = bal();
        const hidden = (S && S.hidden) || [];
        const pool = GOODS.filter(g => g.price <= b.ta && !hidden.includes(g.id));
        if (!pool.length) return null;
        const noPrice = typeof window.prob === 'function' ? window.prob('shopNoPrice', 0.18) : 0.18;
        if (Math.random() < noPrice) {
            /* 不看价：专挑贵的那头，贵到买得起为止 */
            const sorted = pool.slice().sort((x, y) => y.price - x.price);
            const top = sorted.slice(0, Math.max(1, Math.ceil(sorted.length * 0.35)));
            return pick(top);
        }
        const cheap = pool.filter(g => g.price <= 300);
        const from = (cheap.length && Math.random() < (typeof window.prob === 'function' ? window.prob('shopCheap', 0.72) : 0.72)) ? cheap : pool;
        return pick(from);
    }

    function taBuy(force) {
        load();
        const m = taBuyMeta();
        if (!force) {
            if (Date.now() - Number(m.last || 0) < TA_BUY.cooldown) return null;
        }
        const g = pickAffordable();
        if (!g) return null;
        const b = bal();
        if (b.ta < g.price) return null;

        if (window.WalletFeature && window.WalletFeature.adjust) window.WalletFeature.adjust('ta', -g.price);
        load();
        S.orders.unshift({
            id: 'o' + Date.now().toString(36),
            name: g.name,
            price: g.price,
            pay: 'fromTa',
            time: Date.now()
        });
        S.orders = S.orders.slice(0, 20);
        save();
        m.last = Date.now();
        m.count = Number(m.count || 0) + 1;
        saveTaBuyMeta(m);

        const note = (Math.random() < TA_BUY.noteChance) ? cardLine(60) : '';
        taGift(g, note || '');
        toast('他给你买了 ' + g.name);
        if (screen && !screen.classList.contains('sh-hidden')) render();
        return g;
    }

    function bootTaBuy() {        setTimeout(() => {
            if (Math.random() < TA_BUY.bootChance) taBuy(false);
        }, TA_BUY.bootDelayMin + Math.random() * (TA_BUY.bootDelayMax - TA_BUY.bootDelayMin));
        setInterval(() => {
            if (Math.random() > TA_BUY.tickChance) return;
            taBuy(false);
        }, TA_BUY.tickMs);
    }

    /* ---------- 他自己买东西 ---------- */
    function taSelfMetaKey() {
        try { return getStorageKey('taSelfMeta'); } catch (e) { return 'taSelfMeta'; }
    }

    function taSelfMeta() {
        try { return JSON.parse(localStorage.getItem(taSelfMetaKey()) || '{}') || {}; } catch (e) { return {}; }
    }

    function saveTaSelfMeta(m) {
        try { localStorage.setItem(taSelfMetaKey(), JSON.stringify(m)); } catch (e) { }
    }

    function taSelfBuy(force) {
        load();
        const m = taSelfMeta();
        if (!force && Date.now() - Number(m.last || 0) < TA_SELF.cooldown) return null;
        const g = pickAffordable();
        if (!g) return null;
        const b = bal();
        if (b.ta < g.price) return null;

        if (window.WalletFeature && window.WalletFeature.adjust) window.WalletFeature.adjust('ta', -g.price);
        load();
        S.orders.unshift({
            id: 'o' + Date.now().toString(36),
            name: g.name,
            price: g.price,
            pay: 'taSelf',
            time: Date.now()
        });
        S.orders = S.orders.slice(0, 20);
        save();
        m.last = Date.now();
        m.count = Number(m.count || 0) + 1;
        saveTaSelfMeta(m);

        /* 三成情况他闷着不说，买了就买了 */
        if (Math.random() >= 0.3) taSays(cardLine() || '');
        toast('他自己买了 ' + g.name);
        if (screen && !screen.classList.contains('sh-hidden')) render();
        return g;
    }

    function bootTaSelf() {
        setTimeout(() => {
            if (Math.random() < TA_SELF.bootChance) taSelfBuy(false);
        }, TA_SELF.bootDelayMin + Math.random() * (TA_SELF.bootDelayMax - TA_SELF.bootDelayMin));
        setInterval(() => {
            if (Math.random() > TA_SELF.tickChance) return;
            taSelfBuy(false);
        }, TA_SELF.tickMs);
    }

    window.Shop = {
        open,
        close,
        taBuy: () => taBuy(true),
        lookCart: () => taLooksAtCart(true),
        buyCart: () => taBuysFromCart(),
        addCart,
        get orders() { return load().orders; },
        get cart() { return load().cart; }
    };
    window.MarketGoods = GOODS;

    bootTaBuy();
    bootTaSelf();
    bootTaCart();
})();
