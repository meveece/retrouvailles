/**
 * chat-list.js —— 聊天列表（会话选择页）
 *
 * 设计说明：
 * 本站每个「会话」= 一个独立的梦角世界（名字 / 头像 / 聊天记录 / 字卡 / 信封 / 心情…），
 * 存储键统一为 {APP_PREFIX}{会话ID}_{键名}，天然互相隔离。
 * 本模块只做一件事：把这些会话以「微信聊天列表」的形式呈现，并提供新建 / 重命名 / 删除 / 进入。
 * 切换会话沿用站点原有机制：改写 location.hash 后 reload。
 */
(function () {
    'use strict';

    const PFX = () => window.APP_PREFIX || 'CHAT_APP_V3_';

    let screen = null;
    let built = false;
    let items = [];
    let menuTargetId = null;
    let createType = 'single';

    function esc(str) {
        return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function pad(n) { return String(n).padStart(2, '0'); }

    function fmtTime(t) {
        if (!t) return '';
        const d = new Date(t);
        if (isNaN(d.getTime())) return '';
        const now = new Date();
        const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
        if (sameDay) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
        const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
        if (d.toDateString() === yest.toDateString()) return '昨天';
        return `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    }

    function groupKeyOf(sid) {
        return 'groupChatSettings_' + sid;
    }

    /* 一条消息在列表里显示成什么样（字卡 / 礼物 / 问卷 / 图片都要认） */
    function previewOf(m) {
        if (!m) return '';
        const sp = m.special || {};
        const card = sp.card || {};
        const body = String(m.text || '').replace(/\s+/g, ' ').trim();
        if (body) return body.slice(0, 60);
        if (m.image) return '[图片]';
        if (sp.kind === 'card') {
            const name = card.title || card.itemName || card.text || '';
            return name ? ('[字卡] ' + String(name).slice(0, 40)) : '[字卡]';
        }
        if (sp.kind === 'gift') {
            const g = (sp.gift && sp.gift.name) || card.itemName || '';
            return g ? ('[礼物] ' + g) : '[礼物]';
        }
        if (sp.kind === 'redpacket') return '[红包]';
        if (sp.kind === 'grouprp') return '[群红包] ' + (Number(sp.total) || 0).toFixed(2);
        if (sp.kind === 'transfer') return sp.memo ? ('[转账] ' + sp.memo) : '[转账]';
        if (sp.kind === 'order') return '[订单]';
        if (sp.survey) return sp.survey.title ? ('[问卷] ' + sp.survey.title) : '[问卷]';
        if (m.type === 'system') return '系统消息';
        return '';
    }

    /* 最后几条里往前找，第一条能显示的就用它 */
    function lastPreview(msgs) {
        if (!Array.isArray(msgs)) return '';
        for (let i = msgs.length - 1, n = 0; i >= 0 && n < 12; i--, n++) {
            const p = previewOf(msgs[i]);
            if (p) return p;
        }
        return '';
    }

    /* ---------------- 读取所有会话 ---------------- */
    async function collect() {
        let list = [];
        try {
            list = (await localforage.getItem(PFX() + 'sessionList')) || [];
        } catch (e) {
            console.warn('[chatlist] 读取会话列表失败', e);
        }

        /* 会话之间互不依赖，并发读，别一条一条串着等 */
        const out = (await Promise.all(list.map(async (s) => {
            const p = PFX() + s.id + '_';
            const rec = {
                id: s.id,
                name: s.name || '未命名',
                avatar: null,
                last: '',
                time: s.createdAt || null,
                isGroup: false,
                mine: s.id === SESSION_ID
            };
            try {
                const [st, avatar] = await Promise.all([
                    localforage.getItem(p + 'chatSettings'),
                    localforage.getItem(p + 'partnerAvatar')
                ]);
                if (st && st.partnerName) rec.name = st.partnerName;
                rec.avatar = avatar;

                const gsRaw = localStorage.getItem(groupKeyOf(s.id));
                if (gsRaw) {
                    const gs = JSON.parse(gsRaw);
                    if (gs && gs.enabled) {
                        rec.isGroup = true;
                        const cnt = (gs.members || []).length;
                        rec.name = (st && st.partnerName ? st.partnerName : s.name) + (cnt ? `（${cnt + 1}人）` : '');
                    }
                }

                let msgs = await localforage.getItem(p + 'chatMessages');
                /* 当前会话还没落盘时，直接用内存里的，别显示成「还没有聊过」 */
                if (s.id === SESSION_ID) {
                    try {
                        if (typeof messages !== 'undefined' && Array.isArray(messages) &&
                            (!Array.isArray(msgs) || messages.length > msgs.length)) {
                            msgs = messages;
                        }
                    } catch (e) { }
                }
                if (Array.isArray(msgs) && msgs.length) {
                    const last = msgs[msgs.length - 1];
                    rec.last = lastPreview(msgs);
                    if (last.timestamp) rec.time = last.timestamp;
                    /* 未读：对方发来、还没进过这个会话看的消息 */
                    rec.unread = msgs.filter(m => m && m.unread && m.sender && m.sender !== 'user' && m.type !== 'system').length;
                }
            } catch (e) {
                console.warn('[chatlist] 读取会话失败', s.id, e);
            }
            return rec;
        })));

        // 按最新活动排序，当前会话置顶
        out.sort((a, b) => {
            if (a.mine !== b.mine) return a.mine ? -1 : 1;
            return new Date(b.time || 0) - new Date(a.time || 0);
        });
        return out;
    }

    /* ---------------- 结构 ---------------- */
    function build() {
        if (built) return;

        screen = document.createElement('div');
        screen.id = 'chat-list-screen';
        screen.className = 'cl-hidden';
        screen.innerHTML = `
            <div class="cl-header">
                <button class="cl-back" id="cl-back-btn" title="返回主页"><i class="fas fa-chevron-left"></i></button>
                <div class="cl-title">聊天</div>
                <button class="cl-new" id="cl-new-btn" title="新建会话"><i class="fas fa-plus"></i></button>
            </div>
            <div class="cl-body" id="cl-body"></div>
            <button class="cl-fab" id="cl-fab" title="新建会话"><i class="fas fa-pen"></i></button>`;
        document.body.appendChild(screen);

        // 新建弹窗
        const modal = document.createElement('div');
        modal.className = 'hs-modal cl-hidden';
        modal.id = 'cl-create-modal';
        modal.innerHTML = `
            <div class="hs-modal-card">
                <div class="hs-modal-title">新建会话</div>
                <div class="hs-modal-desc">给这段关系起个名字，之后所有聊天、字卡、信件都归在它下面。</div>
                <div class="cl-type-row" id="cl-type-row">
                    <button class="cl-type-btn active" data-type="single"><i class="fas fa-user"></i> 单聊</button>
                    <button class="cl-type-btn" data-type="group"><i class="fas fa-users"></i> 群聊</button>
                </div>
                <input class="hs-date-input" id="cl-name-input" type="text" maxlength="20" placeholder="例如：梦角1">
                <div id="cl-pick-box" style="display:none;margin-top:10px;">
                    <div style="font-size:11.5px;color:var(--text-secondary);margin-bottom:7px;">把谁拉进这个群（可以先不选，建好后在群聊设置里补）</div>
                    <div id="cl-pick-list" style="max-height:31vh;overflow-y:auto;display:flex;flex-direction:column;gap:6px;"></div>
                </div>
                <div class="hs-modal-actions">
                    <button class="hs-btn" id="cl-cancel-btn">取消</button>
                    <button class="hs-btn hs-btn-primary" id="cl-create-btn">创建</button>
                </div>
            </div>`;
        document.body.appendChild(modal);

        // 操作菜单
        const menu = document.createElement('div');
        menu.className = 'hs-modal cl-hidden';
        menu.id = 'cl-menu-modal';
        menu.innerHTML = `
            <div class="hs-modal-card cl-menu-card">
                <button class="cl-menu-item" id="cl-menu-rename"><i class="fas fa-pen"></i> 重命名</button>
                <button class="cl-menu-item cl-danger" id="cl-menu-delete"><i class="fas fa-trash-can"></i> 删除这个会话</button>
                <button class="cl-menu-item cl-cancel" id="cl-menu-cancel">取消</button>
            </div>`;
        document.body.appendChild(menu);

        bind();
        built = true;
    }

    function renderList() {
        const body = document.getElementById('cl-body');
        if (!body) return;

        if (!items.length) {
            body.innerHTML = `<div class="cl-empty"><i class="fas fa-comment-dots"></i><div>还没有任何会话</div><div class="cl-empty-sub">点右下角按钮，添加第一个梦角</div></div>`;
            return;
        }

        body.innerHTML = items.map(it => {
            const av = it.avatar ? `<img src="${esc(it.avatar)}" alt="">` : `<i class="fas ${it.isGroup ? 'fa-users' : 'fa-user'}"></i>`;
            const dot = it.unread > 0 ? `<span class="cl-dot">${it.unread > 99 ? '99+' : it.unread}</span>` : '';
            return `
            <div class="cl-item ${it.mine ? 'active' : ''}" data-id="${esc(it.id)}">
                <div class="cl-avatar">${av}${dot}</div>
                <div class="cl-main">
                    <div class="cl-row">
                        <span class="cl-name">${esc(it.name)}${it.mine ? '<em class="cl-badge">当前</em>' : ''}</span>
                        <span class="cl-time">${esc(fmtTime(it.time))}</span>
                    </div>
                    <div class="cl-msg">${esc(it.last || '还没有聊过')}</div>
                </div>
                <button class="cl-more" data-more="${esc(it.id)}" title="更多"><i class="fas fa-ellipsis"></i></button>
            </div>`;
        }).join('');
    }

    async function refresh() {
        items = await collect();
        renderList();
    }

    /* 建群时列出可以拉进来的梦角（除当前会话外，所有已建过的角色） */
    async function fillPickList() {
        const box = document.getElementById('cl-pick-list');
        if (!box) return;
        box.innerHTML = '<div style="text-align:center;padding:14px;color:var(--text-secondary);font-size:12px;">读取中…</div>';
        let sessions = [];
        try { sessions = (await localforage.getItem(PFX() + 'sessionList')) || []; } catch (e) { sessions = []; }
        const others = sessions.filter(s => s && s.id && s.id !== SESSION_ID);
        if (!others.length) {
            box.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-secondary);font-size:12px;line-height:1.7;">还没有别的梦角<br>先去新建一个，再来拉群</div>';
            return;
        }
        const rows = [];
        for (const s of others) {
            let name = s.name || '未命名';
            let avatar = null;
            try {
                const st = await localforage.getItem(PFX() + s.id + '_chatSettings');
                if (st && st.partnerName) name = st.partnerName;
                avatar = await localforage.getItem(PFX() + s.id + '_partnerAvatar');
            } catch (e) { }
            rows.push({ sid: s.id, name: name, avatar: avatar || '' });
        }
        box.innerHTML = rows.map(r => `
            <label style="display:flex;align-items:center;gap:9px;padding:8px 10px;border:1px solid var(--border-color);border-radius:11px;background:var(--primary-bg);cursor:pointer;">
                <input type="checkbox" data-sid="${esc(r.sid)}" data-name="${esc(r.name)}" style="accent-color:var(--accent-color);width:15px;height:15px;flex-shrink:0;">
                ${r.avatar
                    ? `<img src="${esc(r.avatar)}" style="width:28px;height:28px;border-radius:50%;object-fit:cover;">`
                    : `<div style="width:28px;height:28px;border-radius:50%;background:rgba(var(--accent-color-rgb),.15);display:flex;align-items:center;justify-content:center;"><i class="fas fa-user" style="font-size:11px;color:var(--accent-color);"></i></div>`}
                <span style="flex:1;font-size:12.5px;color:var(--text-primary);">${esc(r.name)}</span>
            </label>`).join('');
    }

    /* ---------------- 动作 ---------------- */
    /**
     * 无刷新切换会话：
     * 1) 先把当前会话落盘
     * 2) 切换 SESSION_ID
     * 3) 清空内存中的会话态
     * 4) 用原有 loadData() 重新装载新会话（内部已按 SESSION_ID 取键）
     * 5) 让各功能模块按新会话重新初始化
     * 任何一步出错就退回到整页重载，保证不会卡死在半截状态。
     */
    async function softSwitch(id) {
        try {
            if (id === SESSION_ID) return true;

            const label = nameOfId(id);
            /* 立刻盖上过渡层：保存 + 重载这一两秒别让人以为点空了 */
            showSwitchVeil(label);
            try { sessionStorage.setItem('cxSwitchName', label); } catch (e) { }
            try { sessionStorage.setItem('cxSkipSplash', '1'); } catch (e) { }
            try { window.__skipBackupOnce = true; } catch (e) { }

            if (typeof saveData === 'function') {
                /* 只等一小段让写入启动，超时就先走：别为了「一定存好」卡在过渡层后面。
                   reload 前的 pagehide 还会跑一次紧急备份兜底，晚一点落盘也不会丢 */
                try {
                    await Promise.race([
                        Promise.resolve(saveData()).catch(() => { }),
                        new Promise(r => setTimeout(r, 120))
                    ]);
                } catch (e) { console.warn('[chatlist] 保存当前会话失败', e); }
            }
            try {
                if (typeof saveTimeout !== 'undefined' && saveTimeout) {
                    clearTimeout(saveTimeout);
                    saveTimeout = null;
                }
            } catch (e) { }

            SESSION_ID = id;
            /* 换了人：主页那点「手动选过谁」的记忆作废，主页和天数都跟着新会话走 */
            try { localStorage.removeItem('cxHomeOwnerManual'); } catch (e) { }
            window.__sessionLock = true;
            try { history.replaceState(null, '', '#' + id); } catch (e) { window.location.hash = id; }
            try { await localforage.setItem(PFX() + 'lastSessionId', id); } catch (e) { }

            // 整页重新载入：每个人（每个会话）的聊天设置、壁纸、字号、气泡、
            // 群聊、朋友圈等等都按自己的键重新初始化一次，绝不会串到别人身上。
            try { sessionStorage.setItem(PFX() + 'enterChatAfterReload', '1'); } catch (e) { }
            window.location.reload();
            return true;
        } catch (e) {
            window.__sessionLock = false;
            console.error('[chatlist] 切换会话失败，退回整页重载', e);
            window.location.hash = id;
            window.location.reload();
            return false;
        }
    }
    window.switchSessionSoft = softSwitch;

    function nameOfId(id) {
        const it = (items || []).find(x => x.id === id);
        return (it && it.name) || '这段关系';
    }

    /* 过渡层用的就是 index.html 里那层 #cx-veil，重载前先点亮 */
    function showSwitchVeil(name) {
        try {
            const v = document.getElementById('cx-veil');
            if (!v) return;
            const t = v.querySelector('.cx-veil-txt');
            if (t) t.textContent = '正在打开「' + name + '」…';
            v.classList.remove('out');
            v.classList.add('on');
        } catch (e) { }
    }

    async function enterSession(id) {
        hide();
        if (id === SESSION_ID) return;          // 就是当前会话，直接进聊天
        await softSwitch(id);                    // 不刷新页面
    }

    async function createSession(name, type, picked) {
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        let list = [];
        try {
            list = (await localforage.getItem(PFX() + 'sessionList')) || [];
        } catch (e) { list = []; }

        list.push({ id, name, createdAt: Date.now(), type });
        await localforage.setItem(PFX() + 'sessionList', list);

        // 初始化这个会话的角色信息，避免进去后还是「梦角」
        try {
            await localforage.setItem(PFX() + id + '_chatSettings', {
                partnerName: name,
                myName: (typeof settings !== 'undefined' && settings.myName) || '我'
            });
        } catch (e) { console.warn('[chatlist] 初始化设置失败', e); }

        if (type === 'group') {
            /* 建群时勾选的人直接进群：name / sid / 头像都照他们自己的来 */
            const members = [];
            for (const p of (Array.isArray(picked) ? picked : [])) {
                if (!p || !p.sid) continue;
                let avatar = null;
                try { avatar = await localforage.getItem(PFX() + p.sid + '_partnerAvatar'); } catch (e) { }
                const mid = 'gcm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
                const ref = 'gca_' + mid;
                members.push({ name: p.name || '成员', id: mid, sid: p.sid, avatarRef: ref, avatar: avatar || null });
                try { if (window.localforage) await localforage.setItem(ref, avatar || null); } catch (e) { }
            }
            try {
                localStorage.setItem(groupKeyOf(id), JSON.stringify({
                    enabled: true,
                    showAvatar: true,
                    showName: true,
                    members: members.map(m => ({ name: m.name, id: m.id, sid: m.sid, avatarRef: m.avatarRef }))
                }));
            } catch (e) { console.warn('[chatlist] 群聊初始化失败', e); }
        }

        // 建完直接切过去，不刷新页面
        hide();
        await softSwitch(id);

        // 收尾兜底：新建的会话一定是「空聊天 + 这个角色的名字」，
        // 万一切换过程中被别的保存覆盖了，这里再钉一次。
        try {
            if (typeof settings !== 'undefined') settings.partnerName = name;
            if (typeof messages !== 'undefined' && Array.isArray(messages)) messages.length = 0;
            if (typeof updateUI === 'function') updateUI();
            if (typeof saveData === 'function') await saveData();
        } catch (e) { console.warn('[chatlist] 新会话兜底失败', e); }

        await refresh();
        if (typeof window.showNotification === 'function') {
            window.showNotification(`「${name}」已建好`, 'success', 2000);
        }
    }

    async function renameSession(id, newName) {
        try {
            const list = (await localforage.getItem(PFX() + 'sessionList')) || [];
            const s = list.find(x => x.id === id);
            if (s) s.name = newName;
            await localforage.setItem(PFX() + 'sessionList', list);

            const st = (await localforage.getItem(PFX() + id + '_chatSettings')) || {};
            st.partnerName = newName;
            await localforage.setItem(PFX() + id + '_chatSettings', st);
        } catch (e) {
            console.warn('[chatlist] 重命名失败', e);
        }
        await refresh();
    }

    async function deleteSession(id) {
        try {
            const list = (await localforage.getItem(PFX() + 'sessionList')) || [];
            const rest = list.filter(x => x.id !== id);
            await localforage.setItem(PFX() + 'sessionList', rest);

            // 清掉该会话的所有存储键
            const keys = await localforage.keys();
            const prefix = PFX() + id + '_';
            for (const k of keys) {
                if (k.indexOf(prefix) === 0) {
                    try { await localforage.removeItem(k); } catch (e) { }
                }
            }
            try { localStorage.removeItem(groupKeyOf(id)); } catch (e) { }

            if (id === SESSION_ID) {
                const next = rest[0];
                if (next) {
                    await softSwitch(next.id);
                    await refresh();
                    return;
                }
                window.location.hash = '';
                window.location.reload();
                return;
            }
        } catch (e) {
            console.warn('[chatlist] 删除失败', e);
        }
        await refresh();
    }

    /* ---------------- 事件 ---------------- */
    function ensureBackButton() {
        if (document.getElementById('chat-back-btn')) return;
        const inner = document.querySelector('.header-inner');
        if (!inner) return;
        const btn = document.createElement('button');
        btn.id = 'chat-back-btn';
        btn.className = 'chat-back-btn';
        btn.title = '返回聊天列表';
        btn.innerHTML = '<i class="fas fa-chevron-left"></i>';
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            open();
        });
        inner.insertBefore(btn, inner.firstChild);
    }

    function bind() {
        ensureBackButton();
        document.getElementById('cl-back-btn').addEventListener('click', () => {
            hide();
            if (typeof window.showHome === 'function') window.showHome();
        });

        document.getElementById('cl-new-btn').addEventListener('click', openCreate);
        document.getElementById('cl-fab').addEventListener('click', openCreate);

        // 列表点击
        document.getElementById('cl-body').addEventListener('click', (e) => {
            const more = e.target.closest('[data-more]');
            if (more) {
                e.stopPropagation();
                openMenu(more.dataset.more);
                return;
            }
            const item = e.target.closest('[data-id]');
            if (item) enterSession(item.dataset.id);
        });

        // 新建弹窗
        const createModal = document.getElementById('cl-create-modal');
        document.getElementById('cl-type-row').addEventListener('click', (e) => {
            const btn = e.target.closest('[data-type]');
            if (!btn) return;
            createType = btn.dataset.type;
            document.querySelectorAll('#cl-type-row .cl-type-btn').forEach(b => {
                b.classList.toggle('active', b.dataset.type === createType);
            });
            /* 选了群聊，就在写名字下面把能拉的人列出来 */
            const pickBox = document.getElementById('cl-pick-box');
            if (pickBox) pickBox.style.display = createType === 'group' ? 'block' : 'none';
            if (createType === 'group') fillPickList();
        });
        document.getElementById('cl-cancel-btn').addEventListener('click', () => createModal.classList.add('cl-hidden'));
        createModal.addEventListener('click', (e) => { if (e.target === createModal) createModal.classList.add('cl-hidden'); });

        const doCreate = () => {
            const input = document.getElementById('cl-name-input');
            const name = (input.value || '').trim();
            if (!name) {
                showNotification('给它起个名字吧', 'warning', 2000);
                return;
            }
            let picked = [];
            if (createType === 'group') {
                picked = Array.prototype.slice
                    .call(document.querySelectorAll('#cl-pick-list input[type=checkbox]'))
                    .filter(c => c.checked)
                    .map(c => ({ sid: c.dataset.sid, name: c.dataset.name }));
            }
            createModal.classList.add('cl-hidden');
            createSession(name, createType, picked);
        };
        document.getElementById('cl-create-btn').addEventListener('click', doCreate);
        document.getElementById('cl-name-input').addEventListener('keydown', (e) => {
            if (e.key === 'Enter') doCreate();
        });

        // 操作菜单
        const menu = document.getElementById('cl-menu-modal');
        document.getElementById('cl-menu-cancel').addEventListener('click', () => menu.classList.add('cl-hidden'));
        menu.addEventListener('click', (e) => { if (e.target === menu) menu.classList.add('cl-hidden'); });

        document.getElementById('cl-menu-rename').addEventListener('click', async () => {
            menu.classList.add('cl-hidden');
            const cur = items.find(i => i.id === menuTargetId);
            const val = window.prompt('新的名字', cur ? cur.name : '');
            if (val && val.trim()) {
                await renameSession(menuTargetId, val.trim());
                showNotification('已重命名', 'success', 1800);
            }
        });

        document.getElementById('cl-menu-delete').addEventListener('click', async () => {
            menu.classList.add('cl-hidden');
            const cur = items.find(i => i.id === menuTargetId);
            const yes = window.confirm(`确定删除「${cur ? cur.name : '这个会话'}」？\n聊天记录、字卡、信件等都会一起删除，不可恢复。`);
            if (!yes) return;
            await deleteSession(menuTargetId);
            showNotification('已删除', 'success', 1800);
        });
    }

    function openCreate() {
        const modal = document.getElementById('cl-create-modal');
        const input = document.getElementById('cl-name-input');
        createType = 'single';
        document.querySelectorAll('#cl-type-row .cl-type-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.type === 'single');
        });
        const box = document.getElementById('cl-pick-box');
        if (box) box.style.display = 'none';
        const list = document.getElementById('cl-pick-list');
        if (list) list.innerHTML = '';
        input.value = '';
        modal.classList.remove('cl-hidden');
        setTimeout(() => input.focus(), 220);
    }

    function openMenu(id) {
        menuTargetId = id;
        document.getElementById('cl-menu-modal').classList.remove('cl-hidden');
    }

    /* ---------------- 对外 ---------------- */    async function open() {
        build();
        ensureBackButton();
        if (typeof window.hideHome === 'function') window.hideHome();
        screen.classList.remove('cl-hidden');
        await refresh();
    }

    function hide() {
        if (screen) screen.classList.add('cl-hidden');
    }

    window.openChatList = open;
    window.ChatList = { open, hide, refresh };

    // 切会话走整页重载：回来后直接落在聊天页，不用再点一次「聊天」
    try {
        const flag = PFX() + 'enterChatAfterReload';
        if (sessionStorage.getItem(flag) === '1') {
            sessionStorage.removeItem(flag);
            const go = () => {
                // 切会话回来的这一趟跳过了开场动画，落到聊天页也要早一点
                const fast = !!(document.body && document.body.getAttribute('data-cx-skip') === '1');
                const delays = fast ? [120, 400, 900, 1600] : [700, 1500, 2600];
                delays.forEach(ms => setTimeout(() => {
                    try { if (typeof window.hideHome === 'function') window.hideHome(); } catch (e) { }
                }, ms));
            };
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', () => setTimeout(go, 0));
            } else {
                go();
            }
        }
    } catch (e) { }

    // 聊天页左上角的返回按钮：进站就挂上，不必等列表被打开过
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ensureBackButton);
    } else {
        ensureBackButton();
    }
})();
