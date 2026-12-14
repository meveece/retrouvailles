/**
 * mailbox.js —— 邮箱
 *
 * 几个邮箱盒子：我的、对方（梦角）的、梦角二的，还能自己再加。
 * 盒子里是对方寄来的邮件，和用亲密付买东西后寄出的账单。
 * 邮件可以回，对方回不回看概率。
 */
(function () {
    'use strict';

    const CFG = {
        bootChance: 0.06,
        bootDelay: 60000,
        tickMs: 4 * 60 * 1000,
        tickChance: 0.08,
        cooldown: 30 * 60 * 1000,
        replyBackChance: 0.62,
        newReplyChance: 0.5,      // 我主动寄出去之后，他回信的概率
        maxMails: 60
    };
    if (window.BindProb) window.BindProb(CFG, {
        bootChance: 'mailBoot',
        tickChance: 'mailTick',
        replyBackChance: 'mailBack',
        newReplyChance: 'mailNew'
    });

    const SUBJECTS = [];

    const OPENINGS = [];

    const CLOSINGS = [];

    let S = null;
    let screen = null;
    let view = 'list';
    let activeBox = null;
    let openMailId = null;

    function storeKey() {
        /* 邮箱是共用的：切换梦角不再清空、不再重新生一套 */
        try { if (window.CxShared) return CxShared.adopt('mailbox'); } catch (e) { }
        try { return getStorageKey('mailbox'); } catch (e) { return 'mailbox'; }
    }

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('对方') : (typeof settings !== 'undefined' && settings.partnerName || '对方')); }

    function myName() {
        try { return (typeof settings !== 'undefined' && settings.myName) || '我'; } catch (e) { return '我'; }
    }

    function secondTaName() {
        return '梦角二';
    }

    function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
    function uid(p) { return (p || 'm') + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

    function slug(name) {
        const s = String(name).replace(/[^\w]/g, '');
        if (!s) return 'box' + Math.floor(100 + Math.random() * 899);
        return s.toLowerCase().slice(0, 10);
    }

    function fresh() {
        /* 只给自己和当前这位开箱子：别的梦角进了会话名单，syncPeerBoxNames 会自己补 */
        return {
            boxes: [
                { id: 'me', owner: 'me', name: '我的邮箱', addr: 'me@chuanxun.mail' },
                { id: 'ta1', owner: 'ta', name: partnerName() + '的邮箱', addr: 'mengjiao@chuanxun.mail' }
            ],
            mails: [],
            seq: 0,
            lastGen: 0
        };
    }

    function load() {
        if (S) return S;
        try {
            const raw = localStorage.getItem(storeKey());
            const o = raw ? JSON.parse(raw) : null;
            if (o && Array.isArray(o.boxes) && Array.isArray(o.mails) && o.boxes.length) {
                S = o;
                syncPeerBoxNames();
                return S;
            }
        } catch (e) { }
        S = fresh();
        syncNames();
        save();
        return S;
    }

    function save() {
        try { localStorage.setItem(storeKey(), JSON.stringify(S)); } catch (e) { }
    }

    /* 换人设后把默认名字同步过来 */
    function syncNames() {
        if (!S) return;
        S.boxes.forEach(b => {
            if (b.id === 'me') { b.name = '我的邮箱'; if (!b.addr || b.addr.indexOf('@') < 0) b.addr = 'me@chuanxun.mail'; }
            /* ta1 只在还没有名字时给个默认值：
               以前每次进来都改写成当前角色的名字，B 的邮箱被占成 A 的，
               回信就认错箱子寄到 A 那儿去了 */
            if (b.id === 'ta1' && !String(b.name || '').trim()) { b.name = partnerName() + '的邮箱'; }
        });
    }

    /* ---------- 邮箱盒子跟着会话名单走 ----------
       一个梦角一个箱子，靠 sid 认人，不靠名字：
       以前按序号/名字配对，加个人或改个名，两个箱子就叫成同一个名字，
       看起来像「之前的邮箱没了」。现在只补不删，邮件永远留在原来的箱子里。 */
    function addrForPeer(p) {
        let h = 0;
        const s = String(p.id || p.name || 'x');
        for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
        return 'p' + h.toString(36) + '@chuanxun.mail';
    }

    function mergeDuplicateBoxes() {
        const groups = {};
        (S.boxes || []).forEach(b => {
            if (b.owner !== 'ta' || !b.peerSid) return;
            (groups[b.peerSid] = groups[b.peerSid] || []).push(b);
        });
        let changed = false;
        Object.keys(groups).forEach(sid => {
            const list = groups[sid];
            if (list.length < 2) return;
            list.sort((a, b) => mailsOf(b.id).length - mailsOf(a.id).length);
            const keep = list[0];
            list.slice(1).forEach(extra => {
                S.mails.forEach(m => { if (m.boxId === extra.id) m.boxId = keep.id; });
                S.boxes = S.boxes.filter(b => b !== extra);
                changed = true;
            });
        });
        return changed;
    }

    function syncPeerBoxNames() {
        try {
            if (!window.CxShared) return;
            window.CxShared.peers(true).then(function (list) {
                /* 当前这位也算进来：不然切回来时 ta1 认不到自己，越切越多同名箱子 */
                const others = (list || []).filter(Boolean).slice().sort(function (a, b) {
                    return (b.mine ? 1 : 0) - (a.mine ? 1 : 0);
                });
                if (!others.length) return;
                let hit = false;

                others.forEach(function (p) {
                    const wantName = (p.name || '梦角') + '的邮箱';
                    const taBoxes = (S.boxes || []).filter(function (b) { return b.owner === 'ta'; });
                    let box = taBoxes.find(function (b) { return b.peerSid && b.peerSid === p.id; });
                    if (!box) {
                        /* 老数据没有 sid：按名字认一次，认上就绑死 */
                        box = taBoxes.find(function (b) {
                            if (b.peerSid) return false;
                            const bn = String(b.name || '').replace(/的邮箱$/, '');
                            return bn && bn === (p.name || '');
                        });
                    }
                    if (box) {
                        if (box.peerSid !== p.id) { box.peerSid = p.id; hit = true; }
                        if (box.name !== wantName) { box.name = wantName; hit = true; }
                        if (!box.addr) { box.addr = addrForPeer(p); hit = true; }
                    } else {
                        S.boxes.push({
                            id: 'p_' + p.id,
                            owner: 'ta',
                            name: wantName,
                            addr: addrForPeer(p),
                            peerSid: p.id
                        });
                        hit = true;
                    }
                });

                if (mergeDuplicateBoxes()) hit = true;

                /* 谁都不认领、又一封信都没有的空壳箱子，收起来：
                   以前按序号配对留下的「梦角二的邮箱」就是这么一堆 */
                const before = S.boxes.length;
                S.boxes = S.boxes.filter(function (b) {
                    if (b.owner !== 'ta' || b.peerSid) return true;
                    return mailsOf(b.id).length > 0;
                });
                if (S.boxes.length !== before) hit = true;

                /* 群名不是人：曾经按群名建出来的空箱子一并收掉（有信的先留着，但不再往里发） */
                const gids = (window.CxShared && typeof CxShared.groupIds === 'function') ? CxShared.groupIds() : [];
                if (gids.length) {
                    const beforeG = S.boxes.length;
                    S.boxes = S.boxes.filter(function (b) {
                        if (b.owner !== 'ta' || !b.peerSid) return true;
                        if (gids.indexOf(b.peerSid) < 0) return true;
                        return mailsOf(b.id).length > 0;
                    });
                    if (S.boxes.length !== beforeG) hit = true;
                }

                if (hit) {
                    save();
                    if (screen && !screen.classList.contains('mb-hidden')) render();
                }
            }).catch(function () { });
        } catch (e) { }
    }

    function boxOf(id) {
        return (S.boxes || []).find(b => b.id === id) || null;
    }

    function taBox() {
        const list = S.boxes || [];
        /* 优先给「现在这个人」的箱子，别人家的箱子不能替他收信 */
        try {
            if (window.CxShared && typeof CxShared.current === 'function') {
                const cur = CxShared.current();
                const id = cur && cur.id;
                if (id) {
                    const own = list.find(b => b.owner === 'ta' && b.peerSid === id);
                    if (own) return own;
                }
            }
        } catch (e) { }
        return list.find(b => b.owner === 'ta') || null;
    }

    function mailsOf(boxId) {
        return (S.mails || []).filter(m => m.boxId === boxId).sort((a, b) => b.time - a.time);
    }

    function unreadOf(boxId) {
        return (S.mails || []).filter(m => m.boxId === boxId && m.unread).length;
    }

    /* 名字只认箱子是谁的，不认邮件里存的那个旧名字：
       箱子改过名/换过人之后，存的 fromName 会跟外面标签对不上 */
    function nameOfBox(boxId) {
        if (!boxId) return '';
        const b = (S.boxes || []).find(x => x.id === boxId);
        if (!b) return '';
        if (b.owner === 'me') return myName();
        return String(b.name || '').replace(/的邮箱$/, '');
    }

    function fromNameOf(m) {
        return nameOfBox(m.fromBoxId) || String(m.fromName || '').trim();
    }

    function toNameOf(m) {
        const byBox = nameOfBox(m.boxId);
        return byBox || String(m.toName || '').trim();
    }

    function fmtTime(t) {
        const d = new Date(t);
        const now = new Date();
        const p = n => String(n).padStart(2, '0');
        if (d.toDateString() === now.toDateString()) return `${p(d.getHours())}:${p(d.getMinutes())}`;
        return `${d.getMonth() + 1}/${d.getDate()}`;
    }

    function money(n) {
        const v = Number(n) || 0;
        return '¥' + v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }

    function cardLine() {
        try {
            /* 邮件正文要整句，长字卡不能砍成省略号 */
            if (typeof window.pickCardLine === 'function') return window.pickCardLine(0, null) || '';
        } catch (e) { }
        return '';
    }

    function toast(text) {
        if (typeof window.showNotification === 'function') window.showNotification(text, 'info', 2400);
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

    /* 字卡句子前面加一个标记，渲染时用它和系统模板句区分开 */
    const CARD_MARK = '\u0001';

    function stripMark(s) {
        return String(s == null ? '' : s).replace(/\u0001/g, '');
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    /* ---------- 写信 ---------- */
    function buildBody() {
        const n = 2 + Math.floor(Math.random() * 2);
        const lines = [];
        for (let i = 0; i < n; i++) {
            const line = cardLine();
            if (line) lines.push(CARD_MARK + line);
        }
        return lines.join('\n');
    }

    function addMail(obj) {
        load();
        const m = Object.assign({
            id: uid('mail'),
            boxId: 'me',
            fromName: partnerName(),
            fromAddr: '',
            toName: myName(),
            subject: '无题',
            body: '',
            time: Date.now(),
            unread: true,
            kind: 'mail',
            replies: []
        }, obj);
        S.mails.unshift(m);
        S.mails = S.mails.slice(0, CFG.maxMails);
        save();
        return m;
    }

    /* 对方寄来一封 */
    function taSend(silent) {
        load();
        /* 群聊里没有「谁给你寄信」：群不是人，不主动寄 */
        try {
            if (typeof groupChatSettings !== 'undefined' && groupChatSettings && groupChatSettings.enabled) return null;
            if (window.CxShared && typeof CxShared.groupIds === 'function' && SESSION_ID && CxShared.groupIds().indexOf(SESSION_ID) >= 0) return null;
        } catch (e) { }
        const box = S.boxes.find(b => b.id === 'me') || S.boxes[0];
        /* 共用邮箱：这一封可能是列表里任何一个梦角寄来的；群名的箱子不算人 */
        const gids = (window.CxShared && typeof CxShared.groupIds === 'function') ? CxShared.groupIds() : [];
        const taList = (S.boxes || []).filter(b => b.owner === 'ta' && gids.indexOf(b.peerSid) < 0);
        const ta = (taList.length ? taList[Math.floor(Math.random() * taList.length)] : null) || taBox() || { name: partnerName(), addr: 'ta@chuanxun.mail' };
        const m = addMail({
            boxId: box.id,
            fromName: ta.name.replace(/的邮箱$/, '') || partnerName(),
            fromAddr: ta.addr,
            fromBoxId: ta.id || null,
            toName: myName(),
            subject: '',
            body: buildBody(),
            kind: 'mail'
        });
        S.lastGen = Date.now();
        save();
        if (!silent) {
            sysMsg(`「${m.fromName}」给你寄了一封邮件：${m.subject || '无题'}`);
            toast('邮箱里有新邮件');
        }
        if (screen && !screen.classList.contains('mb-hidden')) render();
        return m;
    }

    /* 亲密付账单寄到对方邮箱 */
    function pushBill(order) {
        load();
        const box = taBox();
        if (!box) return null;
        const m = addMail({
            boxId: box.id,
            fromName: myName(),
            fromAddr: (S.boxes.find(b => b.id === 'me') || {}).addr || 'me@chuanxun.mail',
            toName: box.name.replace(/的邮箱$/, ''),
            subject: '亲密付账单 · ' + order.title,
            body: `商品：${order.title}\n金额：${money(order.amount)}\n支付方式：亲密付\n时间：${new Date().toLocaleString('zh-CN')}\n\n这一笔从你的账户扣的，记在这儿。`,
            kind: 'bill',
            meta: { title: order.title, amount: order.amount },
            unread: true
        });
        if (screen && !screen.classList.contains('mb-hidden')) render();
        return m;
    }

    /* 通知类（开通亲密付之类） */
    function pushNotice(o) {
        load();
        const box = taBox();
        if (!box) return null;
        return addMail({
            boxId: box.id,
            fromName: myName(),
            fromAddr: (S.boxes.find(b => b.id === 'me') || {}).addr || 'me@chuanxun.mail',
            toName: box.name.replace(/的邮箱$/, ''),
            subject: o.subject || '通知',
            body: o.body || '',
            kind: 'mail',
            unread: true
        });
    }

    /* ---------- 界面 ---------- */
    function build() {
        if (screen) return screen;
        screen = document.createElement('div');
        screen.id = 'mail-screen';
        screen.className = 'mb-hidden';
        screen.innerHTML = `
            <div class="mb-head">
                <button class="mb-back" id="mb-back"><i class="fas fa-chevron-left"></i></button>
                <div class="mb-title" id="mb-title">邮箱</div>
                <button class="mb-add mb-write-btn" id="mb-write" title="写邮件"><i class="fas fa-pen"></i></button>
                <button class="mb-add" id="mb-add"><i class="fas fa-plus"></i></button>
            </div>
            <div class="mb-boxes" id="mb-boxes"></div>
            <div class="mb-body">
                <div class="mb-list" id="mb-list"></div>
                <div class="mb-view mb-hidden" id="mb-view"></div>
            </div>
            <div class="mb-mask mb-hidden" id="mb-mask">
                <div class="mb-dialog">
                    <div class="mb-dialog-title">新加一个邮箱</div>
                    <input class="mb-input" id="mb-new-name" type="text" maxlength="12" placeholder="给这个邮箱起个名字">
                    <div class="mb-dialog-btns">
                        <button class="mb-dialog-cancel" id="mb-new-cancel">算了</button>
                        <button class="mb-dialog-ok" id="mb-new-ok">建一个</button>
                    </div>
                </div>
            </div>
            <div class="mb-mask mb-hidden" id="mb-comp">
                <div class="mb-dialog mb-comp-dialog">
                    <div class="mb-dialog-title">写邮件</div>
                    <div class="mb-comp-label">写给谁</div>
                    <div class="mb-comp-to" id="mb-comp-to"></div>
                    <div class="mb-comp-label">标题</div>
                    <input class="mb-input" id="mb-comp-subject" type="text" maxlength="28" placeholder="想说什么">
                    <div class="mb-comp-label">正文</div>
                    <textarea class="mb-textarea mb-comp-body" id="mb-comp-body" rows="5" placeholder="写几句话给他"></textarea>
                    <div class="mb-dialog-btns">
                        <button class="mb-dialog-cancel" id="mb-comp-cancel">算了</button>
                        <button class="mb-dialog-ok" id="mb-comp-send"><i class="fas fa-paper-plane"></i> 寄出去</button>
                    </div>
                </div>
            </div>
            <div class="mb-mask mb-hidden" id="mb-del">
                <div class="mb-dialog">
                    <div class="mb-dialog-title" id="mb-del-title">删掉这个邮箱？</div>
                    <div class="mb-del-sub" id="mb-del-sub">里面的邮件会一起删掉</div>
                    <div class="mb-dialog-btns">
                        <button class="mb-dialog-cancel" id="mb-del-cancel">算了</button>
                        <button class="mb-dialog-ok" id="mb-del-ok">删掉</button>
                    </div>
                </div>
            </div>`;
        document.body.appendChild(screen);

        screen.querySelector('#mb-back').addEventListener('click', () => {
            if (view === 'detail') { backToList(); return; }
            close();
        });
        screen.querySelector('#mb-add').addEventListener('click', () => {
            const mask = screen.querySelector('#mb-mask');
            mask.classList.remove('mb-hidden');
            const input = screen.querySelector('#mb-new-name');
            input.value = '';
            setTimeout(() => input.focus(), 150);
        });
        screen.querySelector('#mb-new-cancel').addEventListener('click', () => {
            screen.querySelector('#mb-mask').classList.add('mb-hidden');
        });
        screen.querySelector('#mb-new-ok').addEventListener('click', () => {
            const input = screen.querySelector('#mb-new-name');
            const name = String(input.value || '').trim();
            if (!name) { toast('先起个名字'); return; }
            load();
            S.boxes.push({
                id: uid('box'),
                owner: 'ta',
                name: name.indexOf('邮箱') >= 0 ? name : name + '的邮箱',
                addr: slug(name) + '@chuanxun.mail'
            });
            save();
            screen.querySelector('#mb-mask').classList.add('mb-hidden');
            render();
            toast('建好了');
        });
        screen.querySelector('#mb-boxes').addEventListener('click', (e) => {
            const chip = e.target.closest('[data-box]');
            if (!chip) return;
            if (lpFired) { lpFired = false; return; }   // 长按弹删除时不要顺带切换
            activeBox = chip.dataset.box;
            view = 'list';
            openMailId = null;
            render();
            requestAnimationFrame(() => setBodyScroll(0));
        });

        /* 长按邮箱角色 = 删掉这个邮箱 */
        const boxesEl = screen.querySelector('#mb-boxes');
        boxesEl.addEventListener('pointerdown', (e) => {
            const chip = e.target.closest('[data-box]');
            if (!chip) return;
            lpBoxId = chip.dataset.box;
            lpFired = false;
            clearLp();
            lpTimer = setTimeout(() => {
                lpFired = true;
                askDelBox(lpBoxId);
            }, 650);
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => {
            boxesEl.addEventListener(ev, clearLp);
        });
        screen.querySelector('#mb-del-cancel').addEventListener('click', closeDel);
        screen.querySelector('#mb-del-ok').addEventListener('click', doDel);
        screen.querySelector('#mb-del').addEventListener('click', (e) => {
            if (e.target.id === 'mb-del') closeDel();
        });
        screen.querySelector('#mb-list').addEventListener('click', (e) => {
            const row = e.target.closest('[data-mail]');
            if (!row) return;
            openMail(row.dataset.mail);
        });
        screen.querySelector('#mb-write').addEventListener('click', openComp);
        screen.querySelector('#mb-comp-cancel').addEventListener('click', closeComp);
        screen.querySelector('#mb-comp-send').addEventListener('click', sendNew);
        screen.querySelector('#mb-comp-to').addEventListener('click', (e) => {
            const c = e.target.closest('[data-to]');
            if (!c) return;
            compTo = c.dataset.to;
            renderCompTo();
        });
        screen.querySelector('#mb-comp').addEventListener('click', (e) => {
            if (e.target.id === 'mb-comp') closeComp();
        });
        screen.querySelector('#mb-comp-body').addEventListener('input', growComp);
        return screen;
    }

    function render() {
        if (!screen) return;
        load();
        if (!activeBox || !boxOf(activeBox)) activeBox = S.boxes[0].id;

        const boxesEl = screen.querySelector('#mb-boxes');
        if (boxesEl) {
            boxesEl.innerHTML = S.boxes.map(b => {
                const n = unreadOf(b.id);
                return `<button class="mb-chip ${b.id === activeBox ? 'active' : ''}" data-box="${b.id}">
                    ${b.owner === 'me' ? '<i class="fas fa-user"></i>' : '<i class="fas fa-heart"></i>'}
                    <span>${b.name.replace(/的邮箱$/, '')}</span>
                    ${n ? `<em>${n}</em>` : ''}
                </button>`;
            }).join('');
        }

        const box = boxOf(activeBox);
        const listEl = screen.querySelector('#mb-list');
        const viewEl = screen.querySelector('#mb-view');
        if (!listEl || !viewEl) return;

        if (view === 'detail' && openMailId) {
            listEl.classList.add('mb-hidden');
            viewEl.classList.remove('mb-hidden');
            renderDetail();
            return;
        }

        listEl.classList.remove('mb-hidden');
        viewEl.classList.add('mb-hidden');

        const mails = mailsOf(activeBox);
        listEl.innerHTML = `
            <div class="mb-addr"><i class="fas fa-at"></i>${box ? box.addr : ''}</div>
            ${mails.length ? mails.map(m => `
                <button class="mb-row ${m.unread ? 'unread' : ''}" data-mail="${m.id}">
                    <div class="mb-row-top">
                        <b>${esc(fromNameOf(m))}</b>
                        ${m.kind === 'bill' ? '<span class="mb-tag">账单</span>' : ''}
                        <em>${fmtTime(m.time)}</em>
                    </div>
                    <div class="mb-row-sub">${m.subject || "无题"}</div>
                    <div class="mb-row-abs">${esc(stripMark(m.body).replace(/\n/g, ' ').slice(0, 34))}</div>
                </button>`).join('') : '<div class="mb-empty">这个邮箱还没有邮件</div>'}`;
    }

    /* 列表原来滚到哪，回来还回哪；换到详情一律从头看 */
    let listScroll = 0;
    function bodyEl() { return screen ? screen.querySelector('.mb-body') : null; }
    function setBodyScroll(top) {
        const b = bodyEl();
        if (b) b.scrollTop = Math.max(0, Number(top) || 0);
    }

    function openMail(id) {
        load();
        const m = S.mails.find(x => x.id === id);
        if (!m) return;
        const b = bodyEl();
        if (b && view === 'list') listScroll = b.scrollTop || 0;
        m.unread = false;
        openMailId = id;
        view = 'detail';
        save();
        render();
        /* 详情从第一行开始看：不然沿用列表的滚动位置，正文上半截会被顶出屏幕 */
        const reset = () => setBodyScroll(0);
        requestAnimationFrame(reset);
        setTimeout(reset, 60);
    }

    function backToList() {
        view = 'list';
        openMailId = null;
        render();
        const back = () => setBodyScroll(listScroll);
        requestAnimationFrame(back);
        setTimeout(back, 80);
    }

    /* 正文逐行渲染：系统自带的模板句浅一点，字卡里的句子是正常深色 */
    function bodyHTML(body) {
        const lines = String(body || '').split('\n');
        if (!lines.length) return '';
        return lines.map(line => {
            const isCard = line.charCodeAt(0) === 1;
            const txt = isCard ? line.slice(1) : line;
            const cls = isCard ? 'mb-line mb-line-card' : 'mb-line mb-line-sys';
            return `<div class="${cls}">${esc(txt) || '&nbsp;'}</div>`;
        }).join('');
    }

    function renderDetail() {
        const viewEl = screen.querySelector('#mb-view');
        const m = S.mails.find(x => x.id === openMailId);
        if (!m) { backToList(); return; }
        viewEl.innerHTML = `
            <div class="mb-detail">
                <div class="mb-detail-sub">${m.subject || "无题"}</div>
                <div class="mb-detail-meta">
                    <span>${esc(fromNameOf(m))} &lt;${m.fromAddr || '—'}&gt;</span>
                    <em>${new Date(m.time).toLocaleString('zh-CN')}</em>
                </div>
                <div class="mb-detail-to">收件人：${esc(toNameOf(m))}</div>
                ${m.kind === 'bill' ? `<div class="mb-bill"><i class="fas fa-receipt"></i>亲密付账单 · ${money(m.meta && m.meta.amount)}</div>` : ''}
                <div class="mb-detail-body">${bodyHTML(m.body)}</div>
                ${(m.replies || []).length ? `<div class="mb-replies">${m.replies.map(r => `
                    <div class="mb-reply"><b>${esc(r.fromName)}</b><span>${new Date(r.time).toLocaleString('zh-CN')}</span><p>${esc(r.body)}</p></div>`).join('')}</div>` : ''}
                <div class="mb-write">
                    <textarea class="mb-textarea" id="mb-reply-text" rows="3" placeholder="回一封"></textarea>
                    <button class="mb-send" id="mb-reply-send"><i class="fas fa-paper-plane"></i> 发送</button>
                </div>
                <button class="mb-del-one" id="mb-del-one"><i class="fas fa-trash-can"></i> 删除这封</button>
            </div>`;
        const btn = viewEl.querySelector('#mb-reply-send');
        if (btn) btn.addEventListener('click', () => {
            const ta = viewEl.querySelector('#mb-reply-text');
            sendReply(m, String(ta.value || '').trim());
        });
        const delOne = viewEl.querySelector('#mb-del-one');
        if (delOne) delOne.addEventListener('click', () => askDelMail(m.id));
    }

    /* 这封信是谁寄的：认箱子 id 最准，其次认地址，最后才按名字猜 */
    function senderBoxOf(m) {
        const others = (S.boxes || []).filter(b => b.id !== 'me');
        if (m.fromBoxId) {
            const byId = others.find(b => b.id === m.fromBoxId);
            if (byId) return byId;
        }
        if (m.fromAddr) {
            const byAddr = others.find(b => b.addr && b.addr === m.fromAddr);
            if (byAddr) return byAddr;
        }
        const raw = String(m.fromName || '').trim();
        const bare = raw.replace(/的邮箱$/, '');
        if (bare) {
            const byName = others.find(b => {
                const bn = String(b.name || '').replace(/的邮箱$/, '');
                return bn && (bn === bare || bn.indexOf(bare) >= 0 || bare.indexOf(bn) >= 0);
            });
            if (byName) return byName;
        }
        return null;
    }

    function sendReply(m, text) {
        if (!text) { toast('写点什么再发'); return; }
        load();
        const fromMe = { fromName: myName(), fromAddr: (S.boxes.find(b => b.id === 'me') || {}).addr, time: Date.now(), body: text };
        if (!Array.isArray(m.replies)) m.replies = [];
        m.replies.push(fromMe);
        m.unread = false;
        save();

        /* 对方邮箱里也落一封：必须寄回原来那位，别再统一丢给第一个 TA 盒子 */
        const target = senderBoxOf(m) || taBox();
        if (target) {
            addMail({
                boxId: target.id,
                fromName: myName(),
                fromAddr: fromMe.fromAddr,
                toName: target.name.replace(/的邮箱$/, ''),
                subject: 'Re: ' + (m.subject || '无题'),
                body: text,
                kind: 'mail',
                replyOf: m.id
            });
        }
        sysMsg(`你给「${m.fromName}」回了邮件：${m.subject || "无题"}`);
        render();

        if (Math.random() < (typeof window.prob === 'function' ? window.prob('mailBack', CFG.replyBackChance) : CFG.replyBackChance)) {
            const delay = 15000 + Math.random() * 30000;
            queueReply({
                boxId: (S.boxes.find(b => b.id === 'me') || S.boxes[0] || {}).id,
                fromName: m.fromName,
                fromAddr: m.fromAddr || '',
                fromBoxId: (senderBoxOf(m) || {}).id || null,
                subject: 'Re: ' + (m.subject || '无题'),
                body: CARD_MARK + cardLine(),
                dueAt: Date.now() + delay
            });
            toast('发出去了，等他回');
        } else {
            toast('发出去了');
        }
    }

    /* ---------- 待回信：写进本地，刷新、退出再进来也能收到 ---------- */
    function pendKey() {
        try { if (window.CxShared) return CxShared.adopt('mailPending'); } catch (e) { }
        try { return getStorageKey('mailPending'); } catch (e) { return 'mailPending'; }
    }

    function loadPending() {
        try {
            const a = JSON.parse(localStorage.getItem(pendKey()) || '[]');
            return Array.isArray(a) ? a : [];
        } catch (e) { return []; }
    }

    function savePending(list) {
        try { localStorage.setItem(pendKey(), JSON.stringify((list || []).slice(-8))); } catch (e) { }
    }

    let pendTimer = null;

    function queueReply(item) {
        if (!item || !item.dueAt) return;
        const list = loadPending();
        list.push(item);
        savePending(list);
        schedulePending();
    }

    function schedulePending() {
        if (pendTimer) { clearTimeout(pendTimer); pendTimer = null; }
        const list = loadPending();
        if (!list.length) return;
        const next = Math.min.apply(null, list.map(x => Number(x.dueAt) || 0));
        const wait = Math.max(1200, next - Date.now());
        pendTimer = setTimeout(() => { pendTimer = null; deliverPending(); }, Math.min(wait, 10 * 60 * 1000));
    }

    function deliverPending() {
        const list = loadPending();
        if (!list.length) { schedulePending(); return; }
        const now = Date.now();
        const rest = [];
        let arrived = 0;
        list.forEach((it) => {
            if ((Number(it.dueAt) || 0) > now) { rest.push(it); return; }
            load();
            const box = S.boxes.find(b => b.id === it.boxId) || S.boxes.find(b => b.id === 'me') || S.boxes[0];
            if (!box) { arrived++; return; }
            const back = addMail({
                boxId: box.id,
                fromName: it.fromName,
                fromAddr: it.fromAddr || '',
                fromBoxId: it.fromBoxId || null,
                toName: myName(),
                subject: it.subject || 'Re: 来信',
                body: it.body || '',
                kind: 'mail'
            });
            if (screen && !screen.classList.contains('mb-hidden')) render();
            sysMsg(`「${back.fromName}」回了你的邮件`);
            arrived++;
        });
        savePending(rest);
        if (arrived) toast(arrived > 1 ? '有 ' + arrived + ' 封回信' : '有一封回信');
        schedulePending();
    }

    /* ---------- 长按删除邮箱角色 ---------- */
    let lpTimer = null;
    let lpBoxId = '';
    let lpFired = false;
    let delBoxId = '';
    let delMailId = '';

    function clearLp() {
        if (lpTimer) { clearTimeout(lpTimer); lpTimer = null; }
    }

    function openDelDialog(title, sub, boxId, mailId) {
        load();
        delBoxId = boxId || '';
        delMailId = mailId || '';
        const t = screen.querySelector('#mb-del-title');
        const sub2 = screen.querySelector('#mb-del-sub');
        if (t) t.textContent = title;
        if (sub2) sub2.textContent = sub;
        screen.querySelector('#mb-del').classList.remove('mb-hidden');
    }

    function askDelBox(id) {
        load();
        const b = boxOf(id);
        if (!b) return;
        if (b.owner === 'me') { toast('自己的邮箱删不掉'); return; }
        openDelDialog('删掉这个邮箱？', `「${b.name.replace(/的邮箱$/, '')}」会连同里面的 ${mailsOf(id).length} 封邮件一起删掉`, id, '');
    }

    /* 删单封邮件 */
    function askDelMail(id) {
        load();
        const m = S.mails.find(x => x.id === id);
        if (!m) return;
        const sub = String(m.subject || '这封邮件').slice(0, 18);
        openDelDialog('删掉这封邮件？', `「${sub}」删掉就找不回来了`, '', id);
    }

    function closeDel() {
        if (!screen) return;
        screen.querySelector('#mb-del').classList.add('mb-hidden');
        delBoxId = '';
        delMailId = '';
    }

    function doDel() {
        if (delMailId) {
            load();
            const m = S.mails.find(x => x.id === delMailId);
            if (!m) { closeDel(); return; }
            S.mails = S.mails.filter(x => x.id !== delMailId);
            save();
            closeDel();
            if (openMailId === m.id) backToList(); else render();
            toast('删掉了');
            return;
        }
        if (!delBoxId) return;
        load();
        const b = boxOf(delBoxId);
        if (!b || b.owner === 'me') { closeDel(); return; }
        S.boxes = S.boxes.filter(x => x.id !== delBoxId);
        S.mails = S.mails.filter(x => x.boxId !== delBoxId);
        if (activeBox === delBoxId) {
            activeBox = (S.boxes[0] || {}).id;
            view = 'list';
            openMailId = null;
        }
        save();
        closeDel();
        render();
        toast('删掉了');
    }

    /* ---------- 我主动写邮件给他 ---------- */
    let compTo = '';

    function taBoxes() {
        load();
        return (S.boxes || []).filter(b => b.owner === 'ta');
    }

    function renderCompTo() {
        if (!screen) return;
        const el = screen.querySelector('#mb-comp-to');
        if (!el) return;
        const list = taBoxes();
        if (!compTo || !boxOf(compTo)) compTo = list[0] ? list[0].id : '';
        el.innerHTML = list.map(b => `
            <button class="mb-to-chip ${b.id === compTo ? 'active' : ''}" data-to="${b.id}">
                <i class="fas fa-heart"></i>${b.name.replace(/的邮箱$/, '')}
            </button>`).join('') || '<div class="mb-comp-none">还没有对方的邮箱</div>';
    }

    /* 正文框跟着字长高：写长邮件不用在五行的小框里挤（到屏幕四成高就不再长，改成框内滚） */
    function growComp() {
        const ta = screen && screen.querySelector('#mb-comp-body');
        if (!ta) return;
        ta.style.height = 'auto';
        const cap = Math.max(120, Math.round((window.innerHeight || 640) * 0.38));
        ta.style.height = Math.min(ta.scrollHeight + 2, cap) + 'px';
    }

    function openComp() {
        load();
        build();
        renderCompTo();
        const s = screen.querySelector('#mb-comp-subject');
        const b = screen.querySelector('#mb-comp-body');
        if (s) s.value = '';
        if (b) { b.value = ''; b.style.height = ''; }
        growComp();
        screen.querySelector('#mb-comp').classList.remove('mb-hidden');
        setTimeout(() => { try { if (b) b.focus(); } catch (e) { } }, 150);
    }

    function closeComp() {
        if (!screen) return;
        const el = screen.querySelector('#mb-comp');
        if (el) el.classList.add('mb-hidden');
    }

    function sendNew() {
        load();
        const subj = String(screen.querySelector('#mb-comp-subject').value || '').trim();
        const body = String(screen.querySelector('#mb-comp-body').value || '').trim();
        if (!body) { toast('正文写两句'); return; }
        const box = boxOf(compTo) || taBoxes()[0];
        if (!box) { toast('没有可以寄的邮箱'); return; }
        const me = S.boxes.find(b => b.id === 'me') || {};
        const toName = box.name.replace(/的邮箱$/, '');
        addMail({
            boxId: box.id,
            fromName: myName(),
            fromAddr: me.addr || 'me@chuanxun.mail',
            toName: toName,
            subject: subj || '无题',
            body: body,
            kind: 'mail',
            unread: false
        });
        closeComp();
        activeBox = box.id;
        view = 'list';
        openMailId = null;
        render();
        sysMsg(`你给「${toName}」寄了一封邮件：${subj || '无题'}`);
        toast('寄出去了');
        try {
            if (window.Treasure) window.Treasure.offer({ kind: 'letter', title: '一封邮件 · ' + (subj || '无题'), text: body });
        } catch (e) { }

        if (Math.random() < (typeof window.prob === 'function' ? window.prob('mailNew', CFG.newReplyChance) : CFG.newReplyChance)) {
            const delay = 60000 + Math.random() * 120000;
            setTimeout(() => {
                load();
                const inbox = S.boxes.find(b => b.id === 'me') || S.boxes[0];
                const back = addMail({
                    boxId: inbox.id,
                    fromName: toName,
                    fromAddr: box.addr,
                    toName: myName(),
                    subject: 'Re: ' + (subj || '无题'),
                    body: cardLine(),
                    kind: 'mail'
                });
                if (screen && !screen.classList.contains('mb-hidden')) render();
                sysMsg(`「${back.fromName}」回了你的邮件`);
                toast('有一封回信');
            }, delay);
        }
    }

    /* ---------- 开关 ---------- */
    function open() {
        load();
        syncNames();
        build();
        view = 'list';
        openMailId = null;
        if (!activeBox) activeBox = S.boxes[0].id;
        render();
        screen.classList.remove('mb-hidden');
    }

    function close() {
        if (!screen) return;
        /* 关掉邮箱 = 里面的都看过了：不然首页那个红点永远不灭 */
        try { markAllRead(); } catch (e) { }
        screen.classList.add('mb-hidden');
    }

    /* 未读清零：进过邮箱就把所有箱子的未读都算看过 */
    function markAllRead() {
        load();
        let hit = false;
        (S.mails || []).forEach(m => { if (m.unread) { m.unread = false; hit = true; } });
        if (hit) save();
        return hit;
    }

    function markBoxRead(boxId) {
        load();
        let hit = false;
        (S.mails || []).forEach(m => { if (m.boxId === boxId && m.unread) { m.unread = false; hit = true; } });
        if (hit) save();
        return hit;
    }

    function maybeTaMail(force) {
        load();
        if (!force) {
            if (Date.now() - Number(S.lastGen || 0) < CFG.cooldown) return null;
            if (Math.random() > CFG.tickChance) return null;
        }
        return taSend(false);
    }

    function boot() {
        setTimeout(() => {
            load();
            if (Math.random() < CFG.bootChance) taSend(false);
        }, CFG.bootDelay);
        setInterval(() => { maybeTaMail(false); }, CFG.tickMs);
        // 上次没等到点的回信，进来就补
        setTimeout(deliverPending, 1500);
        setInterval(deliverPending, 45 * 1000);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot);
    } else {
        boot();
    }

    window.Mailbox = {
        open,
        close,
        pushBill,
        pushNotice,
        compose: openComp,
        send: () => taSend(true),
        write: () => taSend(false),
        get unread() { load(); return S.mails.filter(m => m.unread).length; },
        markAllRead: markAllRead,
        markBoxRead: markBoxRead,
        get data() { return load(); }
    };
})();
