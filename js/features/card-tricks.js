/**
 * card-tricks.js —— 字卡的小动作
 *
 * 对方偶尔会做出三件事（都是纯前端模拟，概率触发）：
 *   1. 撤回 —— 刚发出去的字卡过几秒自己收回去，留下「撤回了一条消息」
 *   2. 偷走 —— 把你说过的话原样当成自己的字卡再发一遍
 *   3. 收藏 —— 悄悄把你说过的一句话收进收藏，你的那颗星会亮起来
 *
 * 触发时机：监听聊天区新出现的「对方消息」，每条只判定一次，
 * 且两次花样之间至少间隔 20 秒，避免刷屏。
 */
(function () {
    'use strict';

    const CFG = {
        recall: 0.09,     // 撤回概率
        steal: 0.11,      // 偷走概率
        favorite: 0.13,   // 收藏概率
        cooldownMs: 20000 // 两次花样之间的冷却
    };
    /* 撤回 / 偷字卡概率接到面板上，全站一张表，所有梦角共用同一个值 */
    if (window.BindProb) window.BindProb(CFG, { recall: 'trickRecall', steal: 'trickSteal' });

    let lastAt = 0;
    let started = false;

    /* ---------------- 工具 ---------------- */
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('梦角') : (settings && settings.partnerName || '梦角')); }

    function allMessages() {
        try { return Array.isArray(messages) ? messages : []; } catch (e) { return []; }
    }

    function findMsg(id) {
        if (id == null) {
            const list = allMessages();
            return list.length ? list[list.length - 1] : null;
        }
        return allMessages().find(m => String(m.id) === String(id)) || null;
    }

    function save() {
        try {
            if (typeof saveData === 'function') saveData();
        } catch (e) {
            console.warn('[tricks] 保存失败', e);
        }
    }

    function wrapperOf(id) {
        const nodes = document.querySelectorAll('.message-wrapper');
        for (const n of nodes) {
            if (String(n.dataset.msgId || n.dataset.id) === String(id)) return n;
        }
        return null;
    }

    function speakNameOf(msg) {
        if (msg && msg.sender && msg.sender !== 'user') return msg.sender;
        return partnerName();
    }

    /* ---------------- 一、撤回 ---------------- */
    /* ---------------- 撤回后的「看原文」 ---------------- */
    function buildRecalledHTML(who, origin, image) {
        const text = origin == null ? '' : String(origin);
        const has = text.trim() !== '';
        const img = image ? String(image) : '';
        let html = `<div class="msg-recalled" data-origin="${esc(has ? text : '')}"${img ? ` data-img="${esc(img)}"` : ''}>`
            + `<span class="msg-recalled-line">「${esc(who)}」撤回了一条消息</span>`;
        if (img) {
            html += `<img class="msg-recalled-img" src="${esc(img)}" alt="撤回图片" loading="lazy">`;
        }
        if (has) {
            html += `<em class="msg-recalled-tip">点一下看看撤回了什么</em>`
                + `<span class="msg-recalled-origin">${esc(text)}</span>`;
        }
        html += `</div>`;
        return html;
    }

    /* 红包 / 转账 / 礼物是打出去就落地的，不能撤回 */
    function noRecall(msg) {
        const sp = msg && msg.special;
        if (!sp) return false;
        return sp.kind === 'transfer' || sp.kind === 'redpacket' || sp.kind === 'grouprp' || sp.kind === 'gift';
    }

    function recall(id) {
        const msg = findMsg(id);
        if (!msg || msg.sender === 'user' || msg.recalled) return false;
        if (noRecall(msg)) return false;

        msg.recalled = true;
        save();

        const w = wrapperOf(msg.id);
        if (w) {
            const bubble = w.querySelector('.message');
            if (bubble) {
                bubble.className = `message message-${msg.sender === 'user' ? 'sent' : 'received'} message-recalled`;
                bubble.innerHTML = buildRecalledHTML(speakNameOf(msg), msg.text || '', msg.image || '');
            }
            w.querySelectorAll('.reply-btn, .favorite-action-btn').forEach(b => b.remove());
        }
        return true;
    }

    /* ---------------- 二、偷走你说的话 ---------------- */
    function steal(id) {
        const mine = allMessages().filter(m => m.sender === 'user' && m.text && m.type !== 'system');
        if (!mine.length) return false;

        const pool = mine.slice(-6);
        const src = pool[Math.floor(Math.random() * pool.length)];
        const msg = findMsg(id);

        try {
            addMessage({
                id: Date.now() + Math.random(),
                sender: speakNameOf(msg),
                text: src.text,
                timestamp: new Date(),
                status: 'received',
                favorited: false,
                note: null,
                type: 'normal'
            });
            if (typeof playSound === 'function') playSound('message');
            if (window.FunExtras && typeof window.FunExtras.notifyStolen === 'function') {
                window.FunExtras.notifyStolen(src.text);
            } else if (typeof showNotification === 'function') {
                showNotification('「' + speakNameOf(msg) + '」偷偷收走了你说的话：' + String(src.text).slice(0, 18), 'info', 3400);
            }
            return true;
        } catch (e) {
            console.warn('[tricks] 偷卡片失败', e);
            return false;
        }
    }

    /* ---------------- 三、收藏你说的话 ---------------- */
    function favorite(id) {
        const cands = allMessages()
            .filter(m => m.sender === 'user' && m.text && !m.favorited && m.type !== 'system')
            .slice(-8);
        if (!cands.length) return false;

        const target = cands[Math.floor(Math.random() * cands.length)];
        target.favorited = true;
        save();

        const w = wrapperOf(target.id);
        if (w) {
            const btn = w.querySelector('.favorite-action-btn');
            if (btn) {
                btn.classList.add('favorited');
                btn.title = '取消收藏';
                const i = btn.querySelector('i');
                if (i) i.className = 'fas fa-star';
            }
        }

        const who = speakNameOf(findMsg(id));
        try {
            showNotification(`「${who}」收藏了你说的话：${String(target.text).slice(0, 12)}…`, 'success', 2800);
        } catch (e) { }
        return true;
    }

    /* ---------------- 触发 ---------------- */
    function maybeTrick(id) {
        const msg = findMsg(id);
        if (!msg || msg.sender === 'user' || msg.type === 'system') return;
        if (noRecall(msg) || (msg.special && msg.special.survey)) return;   // 红包 / 转账 / 礼物 / 问卷不参与
        if (msg._ctSeen) return;
        msg._ctSeen = true;

        const ts = new Date(msg.timestamp).getTime();
        if (!ts || Math.abs(Date.now() - ts) > 20000) return;   // 只看新消息，避免重渲染误触发

        const now = Date.now();
        if (now - lastAt < CFG.cooldownMs) return;

        const r = Math.random();
        if (r < CFG.recall) {
            lastAt = now;
            setTimeout(() => recall(msg.id), 2600 + Math.random() * 3400);
        } else if (r < CFG.recall + CFG.steal) {
            lastAt = now;
            setTimeout(() => steal(msg.id), 1600 + Math.random() * 2600);
        } else if (r < CFG.recall + CFG.steal + CFG.favorite) {
            lastAt = now;
            setTimeout(() => favorite(msg.id), 1200 + Math.random() * 2400);
        }
    }

    function start() {
        if (started) return;
        started = true;

        // 点一下撤回行 → 展开 / 收起撤回的内容；点缩略图 → 放大看原图
        document.addEventListener('click', (e) => {
            const img = e.target && e.target.closest ? e.target.closest('.msg-recalled-img') : null;
            if (img) {
                e.preventDefault();
                e.stopPropagation();
                if (typeof viewImage === 'function') viewImage(img.src);
                return;
            }
            const row = e.target && e.target.closest ? e.target.closest('.msg-recalled') : null;
            if (!row || !row.dataset.origin) return;
            row.classList.toggle('open');
        }, true);

        const obs = new MutationObserver(records => {
            for (const rec of records) {
                rec.addedNodes.forEach(node => {
                    if (!node || node.nodeType !== 1) return;
                    if (node.classList && node.classList.contains('message-wrapper')) {
                        if (node.classList.contains('received')) {
                            maybeTrick(node.dataset.msgId || node.dataset.id);
                        }
                        return;
                    }
                    if (node.querySelectorAll) {
                        node.querySelectorAll('.message-wrapper.received').forEach(el => {
                            maybeTrick(el.dataset.msgId || el.dataset.id);
                        });
                    }
                });
            }
        });
        obs.observe(document.body, { childList: true, subtree: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }

    window.CardTricks = {
        recall,
        steal,
        favorite,
        maybeTrick,
        buildRecalledHTML,
        cfg: CFG
    };
    window.buildRecalledHTML = buildRecalledHTML;
})();
