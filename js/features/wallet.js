/**
 * wallet.js —— 转账 / 红包 / 零花钱 / 私房钱
 *
 * 都在这台设备的浏览器里模拟：有余额、有收下与退还、对方也会拒收或退回。
 * 数据键：{APP_PREFIX}{SESSION_ID}_walletBalance  ->  { me, ta, secret }
 */
(function () {
    'use strict';

    let sheet = null;
    let kind = 'transfer';       // transfer | redpacket | pocket | stash
    let bal = null;

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function taName() {
        try { return (typeof settings !== 'undefined' && settings.partnerName) || '对方'; } catch (e) { return '对方'; }
    }

    function myName() {
        try { return (typeof settings !== 'undefined' && settings.myName) || '我'; } catch (e) { return '我'; }
    }

    /* ---------- 存款 ---------- */
    function balKey() {
        try { return getStorageKey('walletBalance'); }
        catch (e) { return (window.APP_PREFIX || 'CHAT_APP_V3_') + 'walletBalance'; }
    }

    function readBal() {
        try {
            const raw = localStorage.getItem(balKey());
            if (raw) {
                const o = JSON.parse(raw);
                if (o && typeof o.me === 'number' && typeof o.ta === 'number') {
                    if (typeof o.secret !== 'number') o.secret = Number((600 + Math.random() * 4200).toFixed(2));
                    return o;
                }
            }
        } catch (e) { }
        return null;
    }

    function defaultBal() {
        return {
            me: Number((3200 + Math.random() * 2800).toFixed(2)),
            ta: Number((8000 + Math.random() * 9000).toFixed(2)),
            secret: Number((600 + Math.random() * 4200).toFixed(2))
        };
    }

    function getBal() {
        if (!bal) bal = readBal() || defaultBal();
        return bal;
    }

    function saveBal() {
        try { localStorage.setItem(balKey(), JSON.stringify(getBal())); } catch (e) { }
        renderBal();
    }

    function money(n) {
        const v = Number(n) || 0;
        return '¥' + v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function round2(n) { return Number((Number(n) || 0).toFixed(2)); }

    function applyGroupMode() {
        /* 群聊里没有「对方」这个人：对方余额、他的收支标签都不出现 */
        const isGrp = !!(window.cxIsGroup && window.cxIsGroup());
        const taCard = document.getElementById('wx-bal-card-ta');
        const meCard = document.getElementById('wx-bal-card-me');
        const tagEntry = document.getElementById('wx-tag-entry');
        if (taCard) taCard.style.display = isGrp ? 'none' : '';
        if (meCard) meCard.style.flex = isGrp ? '1 1 100%' : '';
        if (tagEntry) tagEntry.style.display = isGrp ? 'none' : '';

        /* 零花钱 / 私房钱 / 亲密付都是"对着某一个人"的操作，群里整格收掉 */
        const personOnly = ['pocket', 'stash', 'intimate'];
        personOnly.forEach(function (kind) {
            const tile = sheet && sheet.querySelector('.wx-tile[data-kind="' + kind + '"]');
            if (tile) tile.style.display = isGrp ? 'none' : '';
        });
        if (isGrp) {
            const activeTile = sheet && sheet.querySelector('.wx-tile.active');
            const activeKind = activeTile ? activeTile.getAttribute('data-kind') : '';
            if (personOnly.indexOf(activeKind) !== -1) switchKind('transfer');
        }
    }

    function renderBal() {
        const b = getBal();
        const me = document.getElementById('wx-bal-me');
        const ta = document.getElementById('wx-bal-ta');
        if (me) me.textContent = money(b.me);
        if (ta) ta.textContent = money(b.ta);
        const meCard = document.getElementById('wx-bal-card-me');
        const taCard = document.getElementById('wx-bal-card-ta');
        if (meCard) meCard.classList.toggle('wx-low', b.me < 20);
        if (taCard) taCard.classList.toggle('wx-low', b.ta < 20);
        const st = document.getElementById('wx-stash-num');
        if (st) st.textContent = money(b.secret);
        applyGroupMode();
    }

    /* ---------- 消息工具 ---------- */
    function findMsg(id) {
        try {
            if (Array.isArray(messages)) return messages.find(m => String(m.id) === String(id)) || null;
        } catch (e) { }
        return null;
    }

    function refreshChat() {
        try { if (typeof renderMessages === 'function') renderMessages(true); } catch (e) { }
        try { if (typeof throttledSaveData === 'function') throttledSaveData(); } catch (e) { }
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
        } catch (e) { }
    }

    function taSays(text) {
        if (!text) return;
        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: taName(),
                text: text,
                timestamp: new Date(),
                status: 'received',
                favorited: false,
                note: null,
                type: 'normal'
            });
        } catch (e) { }
    }

    function cardLine(maxLen) {
        try {
            if (typeof window.pickCardLine === 'function') {
                const t = window.pickCardLine(maxLen || 40, null);
                if (t) return t;
            }
        } catch (e) { }
        return '';
    }

    /* 红包拆开后附一张表情包：梦角贴纸库优先，空了回退自定义 emoji */
    function sendSticker(name) {
        try {
            let pool = [];
            try { if (Array.isArray(stickerLibrary) && stickerLibrary.length) pool = stickerLibrary; } catch (e) { }
            const sender = name || taName();
            if (pool.length) {
                const src = pool[Math.floor(Math.random() * pool.length)];
                addMessage({
                    id: Date.now() + Math.random(),
                    sender: sender,
                    text: '',
                    image: src,
                    sticker: true,
                    type: 'normal',
                    timestamp: new Date(),
                    status: 'received',
                    favorited: false,
                    note: null
                });
                return;
            }
            let ep = [];
            try { if (Array.isArray(customEmojis) && customEmojis.length) ep = customEmojis; } catch (e) { }
            if (ep.length) {
                const em = ep[Math.floor(Math.random() * ep.length)];
                addMessage({
                    id: Date.now() + Math.random(),
                    sender: sender,
                    text: em,
                    image: null,
                    type: 'normal',
                    timestamp: new Date(),
                    status: 'received',
                    favorited: false,
                    note: null
                });
            }
        } catch (e) { }
    }

    /* ---------- 面板 ---------- */
    function build() {
        if (sheet) return sheet;
        sheet = document.createElement('div');
        sheet.id = 'wallet-sheet';
        sheet.className = 'rs-hidden';
        sheet.innerHTML = `
            <div class="rs-panel">
                <div class="mm-header">
                    <div class="mm-title">钱 包</div>
                    <button class="mm-close" id="wx-close"><i class="fas fa-times"></i></button>
                </div>

                <div class="wx-bals">
                    <div class="wx-bal-card" id="wx-bal-card-me" title="点一下可以补一笔">
                        <div class="wx-bal-top"><i class="fas fa-wallet"></i> 我的余额</div>
                        <div class="wx-bal-num" id="wx-bal-me">¥0.00</div>
                    </div>
                    <div class="wx-bal-card" id="wx-bal-card-ta">
                        <div class="wx-bal-top"><i class="fas fa-heart"></i> <span id="wx-bal-ta-name">对方</span> 的余额</div>
                        <div class="wx-bal-num" id="wx-bal-ta">¥0.00</div>
                    </div>
                </div>
                <button class="wx-tag-entry" id="wx-tag-entry"><i class="fas fa-tags"></i> 他的收支标签</button>

                <div class="wx-grid" id="wx-grid">
                    <button class="wx-tile active" data-kind="transfer"><i class="fas fa-yen-sign"></i><span>转账</span></button>
                    <button class="wx-tile" data-kind="redpacket"><i class="fas fa-gift"></i><span>红包</span></button>
                    <button class="wx-tile" data-kind="pocket"><i class="fas fa-hand-holding-dollar"></i><span>零花钱</span></button>
                    <button class="wx-tile" data-kind="stash"><i class="fas fa-socks"></i><span>私房钱</span></button>
                    <button class="wx-tile" data-kind="intimate"><i class="fas fa-hand-holding-heart"></i><span>亲密付</span></button>
                </div>

                <div class="wx-pane" id="wx-pane-pay">
                    <div class="wx-amount-row">
                        <span class="wx-yen">¥</span>
                        <input class="wx-amount" id="wx-amount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00">
                    </div>

                    <!-- 群聊才出现：给谁 / 红包个数 -->
                    <div class="wx-grp" id="wx-grp" style="display:none;">
                        <div class="wx-fld" id="wx-to-row">
                            <span class="wx-fld-l" id="wx-to-label">转给</span>
                            <select class="wx-sel" id="wx-to"></select>
                        </div>
                        <div class="wx-fld" id="wx-rp-type-row" style="display:none;">
                            <span class="wx-fld-l">红包</span>
                            <div class="wx-seg">
                                <button class="wx-seg-b active" data-rpmode="group">群抢红包</button>
                                <button class="wx-seg-b" data-rpmode="one">指定对象</button>
                            </div>
                        </div>
                        <div class="wx-fld" id="wx-rp-count-row" style="display:none;">
                            <span class="wx-fld-l">个数</span>
                            <input class="wx-num" id="wx-rp-count" type="number" inputmode="numeric" min="2" step="1" placeholder="2">
                        </div>
                    </div>

                    <input class="rs-input" id="wx-memo" type="text" maxlength="24" placeholder="附一句话（可不填）">
                    <div class="wx-quick" id="wx-quick">
                        <button class="wx-quick-btn" data-amt="5.20">5.20</button>
                        <button class="wx-quick-btn" data-amt="13.14">13.14</button>
                        <button class="wx-quick-btn" data-amt="52.00">52.00</button>
                        <button class="wx-quick-btn" data-amt="99.99">99.99</button>
                    </div>
                    <button class="rs-go wx-send" id="wx-send">塞进对话里</button>
                </div>

                <div class="wx-pane" id="wx-pane-pocket" style="display:none;">
                    <div class="wx-amount-row">
                        <span class="wx-yen">¥</span>
                        <input class="wx-amount" id="wx-pocket-amount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00">
                    </div>
                    <div class="wx-quick" id="wx-pocket-quick">
                        <button class="wx-quick-btn" data-pamt="20">20</button>
                        <button class="wx-quick-btn" data-pamt="50">50</button>
                        <button class="wx-quick-btn" data-pamt="100">100</button>
                        <button class="wx-quick-btn" data-pamt="200">200</button>
                    </div>
                    <button class="rs-go wx-send" id="wx-pocket-send">给他零花钱</button>
                </div>

                <div class="wx-pane" id="wx-pane-stash" style="display:none;">
                    <div class="wx-stash-card">
                        <div class="wx-stash-label"><i class="fas fa-socks"></i> 他藏的私房钱</div>
                        <div class="wx-stash-num" id="wx-stash-num">¥0.00</div>
                        <div class="wx-stash-sub">点「发现」就全部充公，点「默认」就当没看见</div>
                    </div>
                    <div class="wx-stash-btns">
                        <button class="wx-stash-btn find" id="wx-stash-find">发现</button>
                        <button class="wx-stash-btn keep" id="wx-stash-keep">默认</button>
                    </div>
                </div>

                <div class="wx-pane" id="wx-pane-intimate" style="display:none;"></div>

                <div class="rs-hint">只在这台设备的浏览器里记账，不涉及真实付款</div>
            </div>`;
        document.body.appendChild(sheet);

        sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
        document.getElementById('wx-close').addEventListener('click', close);

        document.getElementById('wx-grid').addEventListener('click', (e) => {
            const b = e.target.closest('[data-kind]');
            if (!b) return;
            switchKind(b.dataset.kind);
        });

        document.getElementById('wx-quick').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-amt]');
            if (!btn) return;
            document.getElementById('wx-amount').value = btn.dataset.amt;
        });

        document.getElementById('wx-pocket-quick').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-pamt]');
            if (!btn) return;
            document.getElementById('wx-pocket-amount').value = btn.dataset.pamt;
        });

        document.getElementById('wx-send').addEventListener('click', send);
        /* 群红包：群抢 / 指定对象 */
        const segBox = document.getElementById('wx-rp-type-row');
        if (segBox) {
            segBox.addEventListener('click', (e) => {
                const b2 = e.target.closest('[data-rpmode]');
                if (!b2) return;
                rpMode = b2.dataset.rpmode === 'one' ? 'one' : 'group';
                segBox.querySelectorAll('[data-rpmode]').forEach(x => x.classList.toggle('active', x.dataset.rpmode === rpMode));
                syncGroupUI();
            });
        }
        document.getElementById('wx-pocket-send').addEventListener('click', sendPocket);
        document.getElementById('wx-stash-find').addEventListener('click', () => stashAction('find'));
        document.getElementById('wx-stash-keep').addEventListener('click', () => stashAction('keep'));

        document.getElementById('wx-amount').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') send();
        });

        const meCard = document.getElementById('wx-bal-card-me');
        if (meCard) {
            meCard.addEventListener('click', () => {
                const add = 520;
                getBal().me = round2(getBal().me + add);
                saveBal();
                showNotification(`往钱包里补了 ¥${add}`, 'success', 1800);
            });
        }

        return sheet;
    }

    function switchKind(k) {
        kind = k;
        document.querySelectorAll('#wx-grid .wx-tile').forEach(b => {
            b.classList.toggle('active', b.dataset.kind === k);
        });
        const pay = document.getElementById('wx-pane-pay');
        const pocket = document.getElementById('wx-pane-pocket');
        const stash = document.getElementById('wx-pane-stash');
        if (pay) pay.style.display = (k === 'transfer' || k === 'redpacket') ? 'block' : 'none';
        if (pocket) pocket.style.display = k === 'pocket' ? 'block' : 'none';
        if (stash) stash.style.display = k === 'stash' ? 'block' : 'none';
        const im = document.getElementById('wx-pane-intimate');
        if (im) {
            im.style.display = k === 'intimate' ? 'block' : 'none';
            if (k === 'intimate' && window.Intimate && typeof window.Intimate.mount === 'function') {
                window.Intimate.mount(im);
            }
        }
        const memo = document.getElementById('wx-memo');
        if (memo) memo.placeholder = k === 'redpacket' ? '恭喜发财，大吉大利' : '附一句话（可不填）';
        const sendBtn = document.getElementById('wx-send');
        if (sendBtn) sendBtn.textContent = k === 'redpacket' ? '把红包塞进去' : '塞进对话里';
        if (k === 'stash') renderBal();
        syncGroupUI();
    }

    function open() {
        build();
        bal = readBal() || defaultBal();
        if (!readBal()) saveBal();
        const nameEl = document.getElementById('wx-bal-ta-name');
        if (nameEl) nameEl.textContent = taName();
        document.getElementById('wx-amount').value = '';
        document.getElementById('wx-memo').value = '';
        document.getElementById('wx-pocket-amount').value = '';
        const cntInp = document.getElementById('wx-rp-count');
        if (cntInp) cntInp.value = '';
        rpMode = 'group';
        const segBox0 = document.getElementById('wx-rp-type-row');
        if (segBox0) segBox0.querySelectorAll('[data-rpmode]').forEach(x => x.classList.toggle('active', x.dataset.rpmode === 'group'));
        fillToList();
        switchKind('transfer');
        renderBal();
        sheet.classList.remove('rs-hidden');
        setTimeout(() => {
            const el = document.getElementById('wx-amount');
            if (el) el.focus();
        }, 200);
    }

    function close() {
        if (sheet) sheet.classList.add('rs-hidden');
    }

    /* ---------- 群聊：成员名单 / 红包类型 ---------- */
    let rpMode = 'group';

    function grpMembers() {
        try {
            const l = (window.GroupRoles && window.GroupRoles.members) ? window.GroupRoles.members() : [];
            return Array.isArray(l) ? l.filter(m => m && m.name) : [];
        } catch (e) { return []; }
    }
    function fillToList() {
        const sel = document.getElementById('wx-to');
        if (!sel) return;
        const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        sel.innerHTML = '<option value="">选一个人（必选）</option>' +
            grpMembers().map((m, i) => `<option value="${i}">${esc(m.name)}</option>`).join('');
    }
    function pickedMember() {
        const sel = document.getElementById('wx-to');
        if (!sel) return null;
        if (sel.value === '' || sel.value == null) return null;
        const m = grpMembers()[Number(sel.value)];
        return m || null;
    }
    function syncGroupUI() {
        const wrap = document.getElementById('wx-grp');
        if (!wrap) return;
        const isGrp = !!(window.cxIsGroup && window.cxIsGroup());
        wrap.style.display = isGrp ? 'block' : 'none';
        if (!isGrp) return;
        const isRp = kind === 'redpacket';
        const toRow = document.getElementById('wx-to-row');
        const typeRow = document.getElementById('wx-rp-type-row');
        const cntRow = document.getElementById('wx-rp-count-row');
        const toLabel = document.getElementById('wx-to-label');
        if (typeRow) typeRow.style.display = isRp ? 'flex' : 'none';
        if (cntRow) cntRow.style.display = (isRp && rpMode === 'group') ? 'flex' : 'none';
        if (toRow) toRow.style.display = (!isRp || rpMode === 'one') ? 'flex' : 'none';
        if (toLabel) toLabel.textContent = isRp ? '给谁' : '转给';
        const amtEl = document.getElementById('wx-amount');
        if (amtEl) amtEl.placeholder = (isRp && rpMode === 'group') ? '总金额' : '0.00';
        const cntEl = document.getElementById('wx-rp-count');
        if (cntEl && !cntEl.value) cntEl.placeholder = String(Math.max(2, grpMembers().length + 1));
    }

    /* ---------- 我发出去：转账 / 红包 ---------- */
    function send() {
        const isGrp = !!(window.cxIsGroup && window.cxIsGroup());
        const raw = document.getElementById('wx-amount').value;
        const amt = round2(parseFloat(raw));
        if (!(amt > 0)) {
            showNotification('先填个金额吧', 'warning', 2000);
            return;
        }
        const memo = (document.getElementById('wx-memo').value || '').trim();
        const isRp = kind === 'redpacket';
        const b = getBal();
        if (amt > b.me) {
            showNotification(`余额不够了，还差 ¥${(amt - b.me).toFixed(2)}，点一下余额卡可以补一笔`, 'warning', 2800);
            return;
        }

        /* ---------- 群聊 ---------- */
        if (isGrp) {
            if (isRp && window.GroupRedPacket) {
                if (rpMode === 'one') {
                    const who = pickedMember();
                    if (!who) { showNotification('指定红包得先选一个人', 'warning', 2400); return; }
                    if (window.GroupRedPacket.sendToOne(amt, who, memo)) {
                        b.me = round2(b.me - amt);
                        saveBal();
                        close();
                        showNotification(`红包已发给「${who.name}」¥${amt.toFixed(2)}`, 'success', 2400);
                    } else {
                        showNotification('发送失败，试试重开页面', 'warning', 2400);
                    }
                    return;
                }
                const cntRaw = document.getElementById('wx-rp-count');
                const cnt = Math.round(Number(cntRaw && cntRaw.value) || 0);
                const real = (typeof window.GroupRedPacket.sendMine === 'function')
                    ? window.GroupRedPacket.sendMine(amt, memo, cnt)
                    : false;
                if (!real) {
                    showNotification('个数不对：至少要 2 份，且金额要够每一份都有一分', 'warning', 2800);
                    return;
                }
                b.me = round2(b.me - amt);
                saveBal();
                close();
                showNotification(`红包已发到群里 ¥${amt.toFixed(2)} · ${real} 份`, 'success', 2400);
                return;
            }

            /* 群里的转账：必须指名转给谁 */
            const to = pickedMember();
            if (!to) { showNotification('群聊里转账要先选转给谁', 'warning', 2600); return; }
            const gid = Date.now() + Math.random();
            try {
                addMessage({
                    id: gid,
                    sender: 'user',
                    text: '',
                    type: 'normal',
                    special: {
                        kind: 'transfer', amount: amt, memo, state: 'pending', dir: 'out',
                        toName: to.name, toSid: to.sid || null
                    },
                    timestamp: new Date(),
                    status: 'sent',
                    favorited: false,
                    note: null
                });
                if (typeof playSound === 'function') playSound('message');
            } catch (e) {
                showNotification('发送失败，试试重开页面', 'warning', 2400);
                return;
            }
            b.me = round2(b.me - amt);
            saveBal();
            close();
            setTimeout(() => {
                const msg = findMsg(gid);
                const accept = Math.random() < (typeof window.prob === 'function' ? window.prob('walletAccept', 0.75) : 0.75);
                const bal2 = getBal();
                if (accept) {
                    bal2.ta = round2(bal2.ta + amt);
                    if (msg && msg.special) msg.special.state = 'accepted';
                    saveBal();
                    sysMsg(`「${to.name}」已收下 ¥${amt.toFixed(2)}`);
                } else {
                    bal2.me = round2(bal2.me + amt);
                    if (msg && msg.special) msg.special.state = 'returned';
                    saveBal();
                    sysMsg(`「${to.name}」把 ¥${amt.toFixed(2)} 退了回来`);
                }
                refreshChat();
                setTimeout(() => {
                    const line = cardLine(40);
                    if (!line) return;   /* 不自带台词 */
                    addMessage({
                        id: Date.now() + Math.random(),
                        sender: to.name,
                        text: line,
                        type: 'normal',
                        timestamp: new Date(),
                        status: 'received',
                        favorited: false,
                        note: null,
                        groupSid: to.sid || null,
                        groupName: to.name
                    });
                    refreshChat();
                }, 1200 + Math.random() * 1800);
            }, 2400 + Math.random() * 2200);
            return;
        }

        /* ---------- 单聊 ---------- */
        const msgId = Date.now() + Math.random();
        try {
            addMessage({
                id: msgId,
                sender: 'user',
                text: '',
                type: 'normal',
                special: { kind: isRp ? 'redpacket' : 'transfer', amount: amt, memo, state: 'pending', dir: 'out' },
                timestamp: new Date(),
                status: 'sent',
                favorited: false,
                note: null
            });
            if (typeof playSound === 'function') playSound('message');
        } catch (e) {
            console.warn('[wallet] 发送失败', e);
            showNotification('发送失败，试试重开页面', 'warning', 2400);
            return;
        }

        // 钱先从我这边出去
        b.me = round2(b.me - amt);
        saveBal();
        close();

        // 对方决定收下还是退回
        setTimeout(() => {
            const msg = findMsg(msgId);
            const accept = Math.random() < (typeof window.prob === 'function' ? window.prob('walletAccept', 0.72) : 0.72);
            const bal2 = getBal();
            if (accept) {
                bal2.ta = round2(bal2.ta + amt);
                if (msg && msg.special) msg.special.state = 'accepted';
                saveBal();
                sysMsg(`「${taName()}」已收下 ¥${amt.toFixed(2)}`);
            } else {
                bal2.me = round2(bal2.me + amt);
                if (msg && msg.special) msg.special.state = 'returned';
                saveBal();
                sysMsg(`「${taName()}」把 ¥${amt.toFixed(2)} 退了回来`);
            }
            refreshChat();
            setTimeout(() => {
                if (accept) sendSticker(taName());
            }, 1200 + Math.random() * 1800);
        }, 2400 + Math.random() * 2200);
    }

    /* ---------- 零花钱 ---------- */
    function sendPocket() {
        const amt = round2(parseFloat(document.getElementById('wx-pocket-amount').value));
        if (!(amt > 0)) {
            showNotification('先填个金额吧', 'warning', 2000);
            return;
        }
        const b = getBal();
        if (amt > b.me) {
            showNotification(`余额不够了，还差 ¥${(amt - b.me).toFixed(2)}`, 'warning', 2600);
            return;
        }
        b.me = round2(b.me - amt);
        b.ta = round2(b.ta + amt);
        saveBal();
        close();
        sysMsg(`你给了「${taName()}」¥${amt.toFixed(2)} 零花钱`);
        refreshChat();
        setTimeout(() => {
            const line = cardLine(40);
            taSays(line);
        }, 1300 + Math.random() * 1600);
        showNotification(`已给他 ¥${amt.toFixed(2)} 零花钱`, 'success', 2000);
    }

    /* ---------- 私房钱 ---------- */
    function stashAction(action) {
        const b = getBal();
        if (!(b.secret > 0)) {
            showNotification('他兜里现在没有藏钱了', 'info', 2000);
            return;
        }
        const amt = round2(b.secret);
        if (action === 'find') {
            b.me = round2(b.me + amt);
            b.secret = 0;
            saveBal();
            close();
            sysMsg(`你翻出了「${taName()}」藏的 ¥${amt.toFixed(2)}，全部充公`);
            refreshChat();
            setTimeout(() => {
                const line = cardLine(40);
                taSays(line);
                b.secret = round2(200 + Math.random() * 900);   // 他又会偷偷攒一点
                try { localStorage.setItem(balKey(), JSON.stringify(getBal())); } catch (e) { }
            }, 1600);
            showNotification(`没收了 ¥${amt.toFixed(2)}`, 'success', 2200);
        } else {
            close();
            sysMsg(`你把「${taName()}」藏的 ¥${amt.toFixed(2)} 放回去了，当没看见`);
            refreshChat();
            setTimeout(() => {
                const line = cardLine(40);
                taSays(line);
            }, 1200 + Math.random() * 1200);
        }
    }

    /* ---------- 对方发来的钱：收下 / 退还 ---------- */
    function answer(msgId, action) {
        const msg = findMsg(msgId);
        if (!msg || !msg.special) return;
        if (msg.special.state && msg.special.state !== 'pending') return;
        const amt = round2(msg.special.amount);
        const b = getBal();

        if (action === 'accept') {
            msg.special.state = 'accepted';
            b.me = round2(b.me + amt);
            saveBal();
            sysMsg(`你收下了「${taName()}」的 ¥${amt.toFixed(2)}`);
        } else {
            msg.special.state = 'returned';
            b.ta = round2(b.ta + amt);
            saveBal();
            sysMsg(`你把 ¥${amt.toFixed(2)} 退给了「${taName()}」`);
        }
        refreshChat();

        setTimeout(() => {
            if (action === 'accept') sendSticker(taName());
        }, 1000 + Math.random() * 1500);
    }

    document.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-pay-act]');
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();
        answer(btn.dataset.payId, btn.dataset.payAct);
    });

    /* ---------- 在输入区插入按钮 ---------- */
    function mountButton() {
        if (document.getElementById('wallet-btn')) return true;
        const area = document.querySelector('.input-area');
        if (!area) return false;
        const btn = document.createElement('button');
        btn.id = 'wallet-btn';
        btn.className = 'attachment-btn input-btn collapse-hideable';
        btn.title = '钱包 / 转账 / 红包';
        btn.innerHTML = '<i class="fas fa-wallet"></i>';
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            open();
        });
        const combo = document.getElementById('combo-btn');
        if (combo && combo.parentElement === area) {
            combo.insertAdjacentElement('afterend', btn);
        } else {
            const host = document.getElementById('input-tools') || area;
            host.appendChild(btn);
        }
        return true;
    }

    function mountCollapsedExtra() {
        if (document.getElementById('wallet-btn-extra')) return true;
        const grid = document.querySelector('#collapsed-extras-panel .collapsed-extras-inner > div');
        if (!grid) return false;
        const btn = document.createElement('button');
        btn.className = 'collapsed-extra-btn';
        btn.id = 'wallet-btn-extra';
        btn.title = '钱包 / 转账 / 红包';
        btn.innerHTML = '<i class="fas fa-wallet"></i>';
        btn.addEventListener('click', () => {
            const panel = document.getElementById('collapsed-extras-panel');
            if (panel) panel.style.display = 'none';
            const exp = document.getElementById('collapse-expand-btn');
            if (exp) exp.classList.remove('open');
            open();
        });
        grid.appendChild(btn);
        return true;
    }

    function boot() {
        if (mountButton()) { mountCollapsedExtra(); return; }
        let tries = 0;
        const timer = setInterval(() => {
            tries++;
            if (mountButton()) mountCollapsedExtra();
            if ((document.getElementById('wallet-btn') && document.getElementById('wallet-btn-extra')) || tries > 40) {
                clearInterval(timer);
            }
        }, 300);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.openWallet = open;
    window.closeWallet = close;
    window.WalletFeature = {
        open,
        close,
        mountButton,
        /* 对方给我发钱：先从对方余额里扣下（算作已取出），我收下/退还时再结算 */
        reserveFromTa(amount) {
            const b = getBal();
            const pay = Math.min(Number(amount) || 0, Math.max(0, b.ta));
            if (!(pay > 0)) return 0;
            const real = round2(pay);
            b.ta = round2(b.ta - real);
            saveBal();
            return real;
        },
        get balance() { return Object.assign({}, getBal()); },
        /* 外部模块调余额：who = 'me' | 'ta' */
        adjust(who, delta) {
            const b = getBal();
            const k = who === 'me' ? 'me' : 'ta';
            b[k] = Math.max(0, round2(b[k] + Number(delta || 0)));
            saveBal();
            return b[k];
        },
        setBalance(who, value) {
            const b = getBal();
            const k = who === 'me' ? 'me' : 'ta';
            b[k] = Math.max(0, round2(value));
            saveBal();
            return b[k];
        },
        money,
        notifyBal: renderBal,
        resetForSession() { bal = null; }
    };

    /* 收下 / 退还按钮的处理入口 */
    window.PayFlow = {
        answer,
        findMsg,
        refreshChat
    };
})();
