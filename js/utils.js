        function safeGetItem(key) {
            try { return localStorage.getItem(key); }
            catch (e) { console.error('Error getting item:', e); return null; }
        }

        function safeSetItem(key, value) {
            try {
                if (typeof value === 'object') value = JSON.stringify(value);
                localStorage.setItem(key, value);
            } catch (e) { console.error('Error setting item:', e); }
        }

        function safeRemoveItem(key) {
            try { localStorage.removeItem(key); }
            catch (e) { console.error('Error removing item:', e); }
        }

function getRandomItem(arr) {
    if (!arr || arr.length === 0) return null;
    return arr[Math.floor(Math.random() * arr.length)];
}

function normalizeStringStrict(s) {
    if (typeof s !== 'string') return '';
    return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

function deduplicateContentArray(arr, baseSystemArray = []) {
    const seen = new Set(baseSystemArray.map(normalizeStringStrict));
    const result = [];
    let removedCount = 0;
    for (const item of arr) {
        const norm = normalizeStringStrict(item);
        if (norm !== '' && !seen.has(norm)) {
            seen.add(norm);
            result.push(item);
        } else {
            removedCount++;
        }
    }
    return { result, removedCount };
}

        function cropImageToSquare(file, maxSize = 640) {
            return new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = (e) => {
                    const img = new Image();
                    img.onload = () => {
                        const minSide = Math.min(img.width, img.height);
                        const sx = (img.width - minSide) / 2;
                        const sy = (img.height - minSide) / 2;
                        const canvas = document.createElement('canvas');
                        canvas.width = maxSize; canvas.height = maxSize;
                        const ctx = canvas.getContext('2d');
                        ctx.imageSmoothingEnabled = true;
                        ctx.imageSmoothingQuality = 'high';
                        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, maxSize, maxSize);
                        resolve(canvas.toDataURL('image/jpeg', 0.95));
                    };
                    img.onerror = reject;
                    img.src = e.target.result;
                };
                reader.onerror = reject;
                reader.readAsDataURL(file);
            });
        }

        function exportDataToMobileOrPC(dataString, fileName) {
            if (navigator.share && navigator.canShare) {
                try {
                    const blob = new Blob([dataString], { type: 'application/json' });
                    const file = new File([blob], fileName, { type: 'application/json' });
                    if (navigator.canShare({ files: [file] })) {
                        navigator.share({ files: [file], title: '重逢数据备份', text: '请选择"保存到文件"' })
                            .catch(() => downloadFileFallback(blob, fileName));
                        return;
                    }
                } catch (e) {}
            }
            const blob = new Blob([dataString], { type: 'application/json' });
            downloadFileFallback(blob, fileName);
        }

        function downloadFileFallback(blob, fileName) {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url; link.download = fileName; link.style.display = 'none';
            document.body.appendChild(link); link.click(); document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 2000);
        }

        if (typeof localforage !== 'undefined') {
            localforage.config({
                driver: [localforage.INDEXEDDB, localforage.WEBSQL, localforage.LOCALSTORAGE],
                name: 'ChatApp_V3', version: 1.0, storeName: 'chat_data',
                description: 'Storage for Chat App V3'
            });
        } else {
            console.warn('[storage] localforage 未加载，IndexedDB 能力不可用，将退回 localStorage/内存兜底');
        }

        function showNotification(message, type = 'info', duration = 3000) {
            const existing = document.querySelector('.notification');
            if (existing) existing.remove();
            const notification = document.createElement('div');
            notification.className = `notification ${type}`;
            const iconMap = { success:'fa-check-circle', error:'fa-exclamation-circle', info:'fa-info-circle', warning:'fa-exclamation-triangle' };
            notification.innerHTML = `<i class="fas ${iconMap[type] || 'fa-info-circle'}"></i><span>${message}</span>`;
            document.body.appendChild(notification);
            setTimeout(() => {
                notification.classList.add('hiding');
                notification.addEventListener('animationend', () => notification.remove());
            }, duration);
        }

        let _currentAudioContext = null;
        let _currentAudio = null;

        const stopCurrentSound = () => {
            try {
                if (_currentAudio) {
                    _currentAudio.pause();
                    _currentAudio.currentTime = 0;
                    _currentAudio = null;
                }
                if (_currentAudioContext) {
                    _currentAudioContext.close();
                    _currentAudioContext = null;
                }
            } catch(e) {}
        };

        const playSound = (type) => {
            if (!settings.soundEnabled) return;
            stopCurrentSound();
            try {
                // =============== 两方音效配置 ===============
                const category = (() => {
                    // 新类型（按两方区分）
                    if (type === 'my_send') return 'my_send';
                    if (type === 'partner_message') return 'partner_message';
                    if (type === 'my_poke') return 'my_poke';
                    if (type === 'partner_poke') return 'partner_poke';
                    // 兼容旧调用
                    if (type === 'send') return 'my_send';
                    if (type === 'message') return 'partner_message';
                    if (type === 'poke') return 'my_poke';
                    return null;
                })();

                const customUrlByCategory = (() => {
                    if (!category) return '';
                    if (category === 'my_send') return settings.mySendCustomSoundUrl || '';
                    if (category === 'partner_message') return settings.partnerMessageCustomSoundUrl || '';
                    if (category === 'my_poke') return settings.myPokeCustomSoundUrl || '';
                    if (category === 'partner_poke') return settings.partnerPokeCustomSoundUrl || '';
                    return '';
                })();

                const legacyCustomUrl = (settings.customSoundUrl || '').trim();
                const resolvedCustomUrlBase = (customUrlByCategory && customUrlByCategory.trim())
                    ? customUrlByCategory.trim()
                    : legacyCustomUrl;

                const KAKAO_TALK_URL = 'https://image.uglycat.cc/jl5xf9.mp3';

                // 预设音效（无音效 / kakaoTalk）需要优先级高于自定义 URL
                const presetId = (() => {
                    if (!category) return '';
                    if (category === 'my_send') return settings.mySendSoundPreset || 'tone_low';
                    if (category === 'partner_message') return settings.partnerMessageSoundPreset || 'tone_low';
                    if (category === 'my_poke') return settings.myPokeSoundPreset || 'tone_low';
                    if (category === 'partner_poke') return settings.partnerPokeSoundPreset || 'tone_low';
                    return 'tone_low';
                })();

                if (presetId === 'mute') return;

                // kakaoTalk 作为"固定预设"，选择它就播放对应音频
                let resolvedCustomUrl = (presetId === 'kakaotalk') ? KAKAO_TALK_URL : resolvedCustomUrlBase;

                // 自定义 URL：只要填了就直接播放（不区分内置/预设）
                if (resolvedCustomUrl) {
                    const audio = new Audio(resolvedCustomUrl);
                    audio.volume = Math.min(1, Math.max(0, settings.soundVolume || 0.15));
                    _currentAudio = audio;
                    audio.play().catch(() => {});
                    audio.addEventListener('ended', () => { _currentAudio = null; });
                    return;
                }

                // =============== 内置合成音效（两方 + 预设） ===============
                const CATEGORY_BASE = {
                    my_send: { osc1Type: 'triangle', osc2Type: 'sine', freq: 520, dur: 0.18, up: 1.06, down: 0.72 },
                    partner_message: { osc1Type: 'triangle', osc2Type: 'sine', freq: 460, dur: 0.2, up: 1.04, down: 0.74 },
                    my_poke: { osc1Type: 'sawtooth', osc2Type: 'triangle', freq: 400, dur: 0.16, up: 1.08, down: 0.76 },
                    partner_poke: { osc1Type: 'sawtooth', osc2Type: 'triangle', freq: 380, dur: 0.16, up: 1.08, down: 0.76 }
                };

                const PRESET_EFFECTS = {
                    // 预设 effect：允许覆盖波形与倍率（不填则沿用基础音色）
                    tone_default: { osc1Type: 'triangle', osc2Type: 'sine', fMul: 0.92, durMul: 1.08, upMul: 1.0, downMul: 0.95 },
                    tone_soft: { osc1Type: 'sine', osc2Type: 'triangle', fMul: 0.88, durMul: 1.15, upMul: 0.98, downMul: 0.92 },
                    tone_low: { osc1Type: 'sawtooth', osc2Type: 'triangle', fMul: 0.78, durMul: 1.2, upMul: 0.96, downMul: 0.88 },
                    tone_warm: { osc1Type: 'triangle', osc2Type: 'triangle', fMul: 0.84, durMul: 1.1, upMul: 0.98, downMul: 0.9 },
                    tone_dark: { osc1Type: 'square', osc2Type: 'triangle', fMul: 0.72, durMul: 1.25, upMul: 0.95, downMul: 0.85 },
                    tone_haze: { osc1Type: 'sine', osc2Type: 'square', fMul: 0.8, durMul: 1.18, upMul: 0.97, downMul: 0.9 }
                };

                // presetId 已在上方计算

                const cfg = (() => {
                    if (category && CATEGORY_BASE[category]) {
                        const base = CATEGORY_BASE[category];
                        const fx = PRESET_EFFECTS[presetId] || PRESET_EFFECTS.tone_default;
                        const osc1Type = (typeof fx.osc1Type === 'string') ? fx.osc1Type : base.osc1Type;
                        const osc2Type = (typeof fx.osc2Type === 'string') ? fx.osc2Type : base.osc2Type;
                        const freq = base.freq * (fx.fMul || 1);
                        const dur = base.dur * (fx.durMul || 1);
                        const up = base.up * (fx.upMul || 1);
                        const down = base.down * (fx.downMul || 1);
                        return { osc1Type, osc2Type, freq, dur, up, down };
                    }

                    // 兼容其它旧声音类型（不走两方预设）
                    if (type === 'favorite') return { osc1Type: 'sine', osc2Type: 'sine', freq: 1200, dur: 0.18, up: 1.06, down: 0.70 };
                    if (type === 'anniversary') return { osc1Type: 'sawtooth', osc2Type: 'triangle', freq: 660, dur: 0.22, up: 1.10, down: 0.62 };
                    if (type === 'mood') return { osc1Type: 'sine', osc2Type: 'square', freq: 440, dur: 0.16, up: 1.12, down: 0.60 };
                    if (type === 'import') return { osc1Type: 'square', osc2Type: 'triangle', freq: 330, dur: 0.16, up: 1.25, down: 0.70 };
                    if (type === 'export') return { osc1Type: 'triangle', osc2Type: 'sine', freq: 520, dur: 0.16, up: 1.15, down: 0.66 };
                    if (type === 'error') return { osc1Type: 'sawtooth', osc2Type: 'square', freq: 180, dur: 0.14, up: 1.03, down: 0.42 };
                    return { osc1Type: 'sine', osc2Type: 'triangle', freq: 600, dur: 0.15, up: 1.05, down: 0.60 };
                })();

                const audioContext = new (window.AudioContext || window.webkitAudioContext)();
                _currentAudioContext = audioContext;
                const gainNode = audioContext.createGain();
                const vol = Math.min(0.55, Math.max(0.01, settings.soundVolume || 0.1));

                // 叠加一层泛音让音色更"厚"
                const osc1 = audioContext.createOscillator();
                const osc2 = audioContext.createOscillator();

                osc1.connect(gainNode);
                osc2.connect(gainNode);
                gainNode.connect(audioContext.destination);

                const now = audioContext.currentTime;
                gainNode.gain.setValueAtTime(vol, now);

                const jitter = (Math.random() - 0.5) * 0.02; // 轻微随机
                const f1 = cfg.freq * (1 + jitter);
                const f2 = f1 * 2;

                osc1.type = cfg.osc1Type;
                osc2.type = cfg.osc2Type;

                osc1.frequency.setValueAtTime(f1, now);
                osc2.frequency.setValueAtTime(f2, now);

                // 频率滑动 + 音量包络
                osc1.frequency.exponentialRampToValueAtTime(f1 * cfg.up, now + 0.04);
                osc2.frequency.exponentialRampToValueAtTime(f2 * (cfg.up - 0.03), now + 0.04);

                osc1.frequency.exponentialRampToValueAtTime(f1 * cfg.down, now + cfg.dur);
                osc2.frequency.exponentialRampToValueAtTime(f2 * cfg.down, now + cfg.dur);

                const end = now + cfg.dur;
                osc1.start(now);
                osc2.start(now);

                gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

                osc1.stop(end);
                osc2.stop(end);
                audioContext.addEventListener('statechange', () => {
                    if (audioContext.state === 'closed') _currentAudioContext = null;
                });
            } catch (e) { console.warn("音频播放失败:", e); }
        };

        const throttledSaveData = () => {
            if (typeof saveTimeout !== 'undefined') clearTimeout(saveTimeout);
            saveTimeout = setTimeout(() => {
                try {
                    const maybePromise = saveData();
                    if (maybePromise && typeof maybePromise.catch === 'function') {
                        maybePromise.catch(e => console.error('[throttledSaveData] 保存失败:', e));
                    }
                } catch (e) {
                    console.error('[throttledSaveData] 保存失败:', e);
                }
            }, 500);
        };

async function applyCustomFont(url) {
    if (!url || !url.trim()) {
        document.documentElement.style.removeProperty('--font-family');
        document.documentElement.style.removeProperty('--message-font-family');
        return;
    }
    const fontName = 'UserCustomFont';
    try {
        const font = new FontFace(fontName, `url(${url})`);
        await font.load();
        document.fonts.add(font);
        const fontStack = `"${fontName}", 'Noto Serif SC', serif`;
        document.documentElement.style.setProperty('--font-family', fontStack);
        document.documentElement.style.setProperty('--message-font-family', fontStack);
        if (typeof settings !== 'undefined') settings.messageFontFamily = fontStack;
    } catch (e) {
        console.error('字体加载失败:', e);
        showNotification('字体加载失败，请检查链接是否有效', 'error');
    }
}

function applyCustomBubbleCss(cssCode) {
    const styleId = 'user-custom-bubble-style';
    let styleTag = document.getElementById(styleId);
    if (!cssCode || !cssCode.trim()) { if (styleTag) styleTag.remove(); return; }
    if (!styleTag) { styleTag = document.createElement('style'); styleTag.id = styleId; }
    document.head.appendChild(styleTag);

    function boostSpecificity(css) {
        return css.replace(/([^{}@][^{}]*)\{([^{}]*)\}/g, (match, rawSel, body) => {
            const selectors = rawSel.split(',').map(s => s.trim()).filter(Boolean);
            const boosted = selectors.map(sel => {
                if (sel.startsWith('html') || sel.startsWith('@') || sel.startsWith('from') || sel.startsWith('to') || /^\d/.test(sel)) return sel;
                return `html body ${sel}`;
            });
            return `${boosted.join(', ')} {${body}}`;
        });
    }

    const boostedCss = boostSpecificity(cssCode);

    styleTag.textContent = boostedCss + `
/* image bubble reset — must stay !important */
html[data-theme] .message.message-image-bubble-none,
html body .message.message-image-bubble-none {
    background: transparent !important; border: none !important;
    box-shadow: none !important; padding: 0 !important; border-radius: 0 !important;
}`;

    try {
        const alreadyCustomized = (typeof settings !== 'undefined' && settings.customThemeColors) ? settings.customThemeColors : {};
        const sentMatch  = cssCode.match(/\.message-sent\s*\{([^}]*)\}/);
        const recvMatch  = cssCode.match(/\.message-received\s*\{([^}]*)\}/);
        if (sentMatch && !alreadyCustomized['--message-sent-text']) {
            const colorLine = sentMatch[1].match(/\bcolor\s*:\s*([^;}\n]+)/);
            if (colorLine) {
                const v = colorLine[1].trim().replace(/!important/g,'').trim();
                if (v && !v.startsWith('var(')) {
                    document.documentElement.style.setProperty('--message-sent-text', v);
                }
            }
        }
        if (recvMatch && !alreadyCustomized['--message-received-text']) {
            const colorLine = recvMatch[1].match(/\bcolor\s*:\s*([^;}\n]+)/);
            if (colorLine) {
                const v = colorLine[1].trim().replace(/!important/g,'').trim();
                if (v && !v.startsWith('var(')) {
                    document.documentElement.style.setProperty('--message-received-text', v);
                }
            }
        }
    } catch(e) {}
}

function applyGlobalThemeCss(cssCode) {
    const styleId = 'user-custom-global-theme-style';
    let styleTag = document.getElementById(styleId);
    if (!cssCode || !cssCode.trim()) { if (styleTag) styleTag.remove(); return; }
    if (!styleTag) { styleTag = document.createElement('style'); styleTag.id = styleId; document.head.appendChild(styleTag); }
    styleTag.textContent = cssCode;
}

async function exportAllData() {
    try {
        if (typeof ChatBackup !== 'undefined' && ChatBackup.buildBackupPayload && ChatBackup.serializeBackupV4) {
            const payload = await ChatBackup.buildBackupPayload({
                inclMsgs: true,
                inclSet: true,
                inclCustom: true,
                inclAnn: true,
                inclThemes: true,
                inclDg: true,
                inclStickers: true
            });
            const jsonString = ChatBackup.serializeBackupV4(payload);
            const dateStr = new Date().toISOString().slice(0, 10);
            const fileName = `chatapp-backup-${dateStr}.json`;
            const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
            downloadFileFallback(blob, fileName);
            if (typeof showNotification === 'function') showNotification('已导出 JSON 备份', 'success');
        } else {
            showNotification('备份模块或函数未加载，请刷新页面', 'error');
        }
    } catch (e) {
        console.error('全量导出失败:', e);
        showNotification('全量导出失败，请重试', 'error');
    }
}

async function importAllData(file) {
    if (!file) return;
    if (file.size > 220 * 1024 * 1024) {
        showNotification('文件过大（>220MB），请确认是否为正确备份', 'error');
        return;
    }
    try {
        if (typeof ChatBackup === 'undefined' || !ChatBackup.loadBackupFromFile || !ChatBackup.applyBackupToStorage) {
            showNotification('备份模块未加载，请刷新页面重试', 'error');
            return;
        }
        const data = await ChatBackup.loadBackupFromFile(file);
        const fullLike = ChatBackup.isFullBackupShape
            ? ChatBackup.isFullBackupShape(data)
            : (
                data.type === 'full' ||
                (typeof data.type === 'string' && data.type.includes('full-backup')) ||
                !!data.indexedDB ||
                !!data.localforage
            );
        if (!fullLike) {
            if (typeof importChatHistory === 'function') importChatHistory(file);
            return;
        }
        if (!confirm('导入全量备份将按你的选择覆盖对应数据。\n\n头像/背景等如勾选导入会写入备份中的内容。\n\n确定继续吗？')) return;

        const categories = [
            {
                id: 'chat',
                label: '聊天记录 / 会话 / 红包',
                indexedDBNeedles: ['chatMessages', 'sessionList', 'chatSettings', 'showPartnerNameInChat', 'envelopeData', 'pending_envelope'],
                localStorageNeedles: ['groupChatSettings']
            },
            {
                id: 'replies',
                label: '回复 / 拍一拍 / 氛围',
                indexedDBNeedles: ['customReplies', 'customPokes', 'customStatuses', 'customMottos', 'customIntros', 'customEmojis', 'customReplyGroups', 'customPokeGroups', 'customStatusGroups'],
                localStorageNeedles: ['disabledReplyItems', 'cx_card_use_count', 'pokeSym_my', 'pokeSym_partner', 'pokeSym_my_custom', 'pokeSym_partner_custom']
            },
            {
                id: 'stickers',
                label: '表情库（贴纸）',
                indexedDBNeedles: ['stickerLibrary', 'myStickerLibrary'],
                localStorageNeedles: ['disabledStickerItems']
            },
            {
                id: 'ann',
                label: '纪念日',
                indexedDBNeedles: ['anniversaries'],
                localStorageNeedles: []
            },
            {
                id: 'mood',
                label: '心晴手账',
                indexedDBNeedles: ['moodCalendar', 'customMoodOptions', 'moodTrash'],
                localStorageNeedles: []
            },
            {
                id: 'themes',
                label: '主题 / 外观 / 图库 / 主页背景',
                indexedDBNeedles: ['customThemes', 'themeSchemes', 'backgroundGallery', 'chatBackground', 'partnerAvatar', 'myAvatar', 'partnerPersonas', 'homeBg', 'homeHeroBg'],
                localStorageNeedles: ['homeBg', 'homeHeroBg', 'homeToolSay', 'homeSteps']
            },
            {
                id: 'dg',
                label: '每日公告 / 运势 / 天气',
                indexedDBNeedles: [],
                localStorageNeedles: ['dg_custom_data', 'dg_status_pool', 'weekly_fortune', 'daily_fortune'],
                localStoragePrefixes: ['customWeather_']
            }
        ];

        const pickSelected = () => new Promise((resolve) => {
            const overlay = document.createElement('div');
            overlay.style.cssText = `
                position:fixed;inset:0;z-index:999999;background:rgba(0,0,0,0.6);
                backdrop-filter:blur(10px);display:flex;align-items:flex-end;justify-content:center;
            `;
            overlay.innerHTML = `
                <div style="
                    width:100%;max-width:560px;background:var(--secondary-bg);border-radius:24px 24px 0 0;
                    box-shadow:0 -10px 60px rgba(0,0,0,0.3);
                    padding:16px 18px env(safe-area-inset-bottom,0);
                ">
                    <div style="width:36px;height:4px;border-radius:2px;background:var(--border-color);margin:0 auto 14px;"></div>
                    <div style="font-size:16px;font-weight:800;color:var(--text-primary);margin-bottom:10px;">全量恢复：选择要导入的部分</div>
                    <div style="display:flex;flex-direction:column;gap:10px;max-height:60vh;overflow:auto;padding-right:6px;">
                        ${categories.map(c => {
                            return `
                                <label style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 12px;border:1.5px solid var(--border-color);border-radius:16px;background:var(--primary-bg);">
                                    <span style="font-size:13px;font-weight:700;color:var(--text-primary);">${c.label}</span>
                                    <input type="checkbox" data-cat="${c.id}" checked style="transform:scale(1.1);accent-color:var(--accent-color);">
                                </label>
                            `;
                        }).join('')}
                    </div>
                    <div style="display:flex;gap:10px;margin-top:14px;">
                        <button id="full-imp-cancel" class="modal-btn modal-btn-secondary" style="flex:1;padding:12px 0;">取消</button>
                        <button id="full-imp-confirm" class="modal-btn modal-btn-primary" style="flex:1;padding:12px 0;">确认恢复</button>
                    </div>
                </div>
            `;
            document.body.appendChild(overlay);

            overlay.addEventListener('click', (ev) => { if (ev.target === overlay) { overlay.remove(); resolve(null); } });
            const fullImpCancelBtn = document.getElementById('full-imp-cancel');
            const fullImpConfirmBtn = document.getElementById('full-imp-confirm');
            if (fullImpCancelBtn) fullImpCancelBtn.onclick = () => { overlay.remove(); resolve(null); };
            if (fullImpConfirmBtn) fullImpConfirmBtn.onclick = () => {
                const selected = Array.from(overlay.querySelectorAll('input[type=checkbox]:checked'))
                    .map(i => i.dataset.cat);
                overlay.remove();
                resolve(selected);
            };
        });

        const selectedCats = await pickSelected();
        if (!selectedCats || selectedCats.length === 0) return;

        showNotification('正在恢复数据…', 'info', 3000);
        await ChatBackup.applyBackupToStorage(data, {
            selective: true,
            selectedCategoryIds: selectedCats,
            categories
        });

        showNotification('恢复完成，即将刷新页面…', 'success', 2000);
        setTimeout(() => location.reload(), 2200);
    } catch (err) {
        console.error('全量导入失败:', err);
        const msg = err && err.message ? err.message : '未知错误';
        showNotification('导入失败：' + msg, 'error', 5000);
    }
}
/* ============================================================
   CxShared —— 多梦角共享层
   共享存储键（农场 / 朋友圈 / 信箱 / 邮箱 不再按会话隔离）
   以及聊天列表里所有角色的名录（名字 + 头像）
   ============================================================ */
window.CxShared = (function () {
    const P = function () { return window.APP_PREFIX || 'CHAT_APP_V3_'; };
    let cache = [];
    let cachedAt = 0;
    let loading = null;
    let groupIdCache = [];

    function sid() {
        try { if (typeof SESSION_ID !== 'undefined' && SESSION_ID) return SESSION_ID; } catch (e) { }
        return '';
    }

    function key(name) { return P() + 'SHARED_' + name; }

    function myName() {
        try { return (typeof settings !== 'undefined' && settings.myName) || '我'; } catch (e) { return '我'; }
    }

    function currentName() {
        try { return (typeof settings !== 'undefined' && settings.partnerName) || '梦角'; } catch (e) { return '梦角'; }
    }

    function myAvatar() {
        try { return (typeof settings !== 'undefined' && settings.myAvatar) || ''; } catch (e) { return ''; }
    }

    function currentAvatar() {
        try { return (typeof settings !== 'undefined' && settings.partnerAvatar) || ''; } catch (e) { return ''; }
    }

    /* 旧版按会话存的键，第一次拿到共享键时顺手迁一份（源数据保留，不删） */
    function adopt(name) {
        const dst = key(name);
        try {
            if (localStorage.getItem(dst)) return dst;
            const tail = '_' + name;
            let best = null;
            let bestLen = -1;
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i) || '';
                if (k === dst || k.indexOf(P()) !== 0) continue;
                if (k.slice(-tail.length) !== tail) continue;
                const v = localStorage.getItem(k);
                if (v && v.length > bestLen) { best = v; bestLen = v.length; }
            }
            if (best) localStorage.setItem(dst, best);
        } catch (e) { }
        return dst;
    }

    /* localforage 版的迁移 */
    async function adoptLA(name) {
        const dst = key(name);
        try {
            const cur = await localforage.getItem(dst);
            if (cur) return dst;
            const list = (await localforage.getItem(P() + 'sessionList')) || [];
            let best = null;
            let bestLen = -1;
            for (let i = 0; i < list.length; i++) {
                const s = list[i];
                if (!s || !s.id) continue;
                const v = await localforage.getItem(P() + s.id + '_' + name);
                if (!v) continue;
                let len = 0;
                try { len = JSON.stringify(v).length; } catch (e) { len = 1; }
                if (len > bestLen) { best = v; bestLen = len; }
            }
            if (best) await localforage.setItem(dst, best);
        } catch (e) { }
        return dst;
    }

    async function refresh() {
        loading = (async function () {
            const out = [];
            const gids = [];
            let curIsGroup = false;
            try {
                const list = (await localforage.getItem(P() + 'sessionList')) || [];
                for (let i = 0; i < list.length; i++) {
                    const s = list[i];
                    if (!s || !s.id) continue;
                    /* 群聊是一个场合，不是一个人：不进制名录，不能以群名写信/发朋友圈 */
                    if (s.type === 'group') {
                        gids.push(s.id);
                        if (s.id === sid()) curIsGroup = true;
                        continue;
                    }
                    let name = s.name || '梦角';
                    let avatar = '';
                    try {
                        const st = await localforage.getItem(P() + s.id + '_chatSettings');
                        if (st && st.partnerName) name = st.partnerName;
                        avatar = (await localforage.getItem(P() + s.id + '_partnerAvatar')) || '';
                    } catch (e) { }
                    out.push({ id: s.id, name: name, avatar: avatar, mine: s.id === sid() });
                }
            } catch (e) { }
            /* 当前就在群会话里：名录改用群成员（各自还是自己那个人），
               这样朋友圈 / 农场 / 邮箱这些地方出现的是具体的人，不是群名 */
            if (curIsGroup) {
                const have = {};
                out.forEach(function (p) { if (p && p.id) have[p.id] = 1; });
                const ms = (typeof groupChatSettings !== 'undefined' && groupChatSettings && Array.isArray(groupChatSettings.members))
                    ? groupChatSettings.members : [];
                for (let k = 0; k < ms.length; k++) {
                    const m = ms[k];
                    if (!m || !m.name) continue;
                    const mid = m.sid || ('grp_' + k + '_' + sid());
                    if (have[mid]) continue;
                    have[mid] = 1;
                    out.push({ id: mid, name: m.name, avatar: m.avatar || '', mine: false });
                }
            }

            if (!out.length && !curIsGroup) {
                out.push({ id: sid(), name: currentName(), avatar: currentAvatar(), mine: true });
            }
            groupIdCache = gids;
            cache = out;
            cachedAt = Date.now();
            return cache;
        })();
        return loading;
    }

    async function peers(force) {
        if (!force && cache.length && Date.now() - cachedAt < 20000) return cache;
        return refresh();
    }

    function snapshot() { return cache.slice(); }

    /* 哪些会话是群：群不能当人用（署名 / 发件人 / 朋友圈） */
    function groupIds() { return groupIdCache.slice(); }

    function others() {
        const me = sid();
        return cache.filter(function (p) { return p.id !== me; });
    }

    function byId(id) {
        for (let i = 0; i < cache.length; i++) if (cache[i].id === id) return cache[i];
        return null;
    }

    function nameOfSid(id) {
        const p = byId(id);
        return p ? p.name : '';
    }

    function avatarOfSid(id) {
        const p = byId(id);
        if (p) return p.avatar || '';
        try {
            if (id === sid()) return currentAvatar();
        } catch (e) { }
        return '';
    }

    function pickOther(excludeIds) {
        const ex = excludeIds || [];
        const pool = others().filter(function (p) { return ex.indexOf(p.id) < 0; });
        if (!pool.length) return null;
        return pool[Math.floor(Math.random() * pool.length)];
    }

    /* 当前角色（settings 里的那个）在名录里的样子 */
    function current() {
        const me = sid();
        const p = byId(me);
        if (p) return p;
        return { id: me, name: currentName(), avatar: currentAvatar(), mine: true };
    }

    return {
        key: key, adopt: adopt, adoptLA: adoptLA,
        peers: peers, refresh: refresh, snapshot: snapshot, groupIds: groupIds,
        others: others, byId: byId, nameOfSid: nameOfSid, avatarOfSid: avatarOfSid,
        pickOther: pickOther, current: current,
        myName: myName, currentName: currentName, myAvatar: myAvatar, currentAvatar: currentAvatar, sid: sid
    };
})();

/* ============================================================
   群会话里的「他」是谁
   群聊是一个场合，不是一个人：涉及署名的位置一律取群里固定的
   某个成员，永远不把群名当成一个人的名字。
   ============================================================ */
/* 现在是不是在一个「群」里：群只是把梦角聚在一起的场合，不是成员 */
window.cxIsGroup = function () {
    try {
        const sidNow = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
        const gids = (window.CxShared && typeof CxShared.groupIds === 'function') ? CxShared.groupIds() : [];
        if (sidNow && gids.indexOf(sidNow) >= 0) return true;
        if (typeof groupChatSettings !== 'undefined' && groupChatSettings && groupChatSettings.enabled) return true;
    } catch (e) { }
    return false;
};

window.cxPartnerName = function (fallback) {
    const fb = fallback || '对方';
    try {
        const sidNow = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
        const gids = (window.CxShared && typeof CxShared.groupIds === 'function') ? CxShared.groupIds() : [];
        if (sidNow && gids.indexOf(sidNow) >= 0) {
            const fm = (typeof window.cxFocusMember === 'function') ? window.cxFocusMember() : null;
            if (fm && fm.name) return fm.name;
            const ms = (typeof groupChatSettings !== 'undefined' && groupChatSettings && Array.isArray(groupChatSettings.members))
                ? groupChatSettings.members : [];
            const names = ms.filter(m => m && m.name).map(m => m.name);
            if (names.length) {
                let h = 0;
                for (let i = 0; i < sidNow.length; i++) h = (h * 31 + sidNow.charCodeAt(i)) >>> 0;
                return names[h % names.length];
            }
        }
    } catch (e) { }
    try { return (typeof settings !== 'undefined' && settings.partnerName) || fb; } catch (e) { return fb; }
};

/* ---------- 主页视角：主页上的功能看的是「主页显示的谁」 ---------- */
window.cxHomeOwnerRaw = function () {
    try {
        const raw = localStorage.getItem('cxHomeOwner');
        if (!raw) return null;
        const o = JSON.parse(raw);
        if (!o || !(o.name || o.sid)) return null;
        /* 群是场合、不是人：历史数据里若存过群，一律当作没有，免得群名被当成梦角 */
        try {
            const gids = (window.CxShared && typeof window.CxShared.groupIds === 'function') ? window.CxShared.groupIds() : [];
            if (o.sid && gids.indexOf(o.sid) >= 0) {
                localStorage.removeItem('cxHomeOwner');
                return null;
            }
        } catch (e) { }
        return o;
    } catch (e) { return null; }
};
window.cxViewSid = function () {
    const o = window.cxHomeOwnerRaw();
    if (o && o.sid) return o.sid;
    return (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
};
window.cxViewName = function (fallback) {
    const o = window.cxHomeOwnerRaw();
    if (o && o.name) return o.name;
    return (window.cxPartnerName ? window.cxPartnerName(fallback) : (fallback || '对方'));
};
window.cxViewAvatar = function () {
    const o = window.cxHomeOwnerRaw();
    /* 认准一个人：他没头像就留空位，绝不借当前会话那张脸 */
    if (o) {
        if (o.avatar) return o.avatar;
        try {
            const av = (window.CxShared && typeof window.CxShared.avatarOfSid === 'function')
                ? window.CxShared.avatarOfSid(o.sid) : '';
            if (av) return av;
        } catch (e) { }
        return '';
    }
    try { return (typeof settings !== 'undefined' && settings.partnerAvatar) || ''; } catch (e) { return ''; }
};
/* 跟 getStorageKey 一样，只是把人换成主页视角的那一位 */
window.cxViewKey = function (baseKey) {
    const PFX = window.APP_PREFIX || 'CHAT_APP_V3_';
    const SHARED = ['chatBackground', 'backgroundGallery', 'homeBg', 'homeBg_big', 'homeHeroBg',
        'homeHeroBg_big', 'homeToolSay', 'homeSteps', 'ledger'];
    if (SHARED.indexOf(baseKey) >= 0) return PFX + 'SHARED_' + baseKey;
    const sid = window.cxViewSid();
    /* 跟 getStorageKey 一样：人还没定下来就不给键，宁可这次不写 */
    if (!sid) return null;
    return PFX + sid + '_' + baseKey;
};

/* ---------- 群里「现在对的是谁」 ---------- */
window.cxGroupMembers = function () {
    try {
        const sidNow = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
        const gids = (window.CxShared && typeof CxShared.groupIds === 'function') ? CxShared.groupIds() : [];
        if (!sidNow || gids.indexOf(sidNow) < 0) return [];
        if (typeof groupChatSettings === 'undefined' || !groupChatSettings || !Array.isArray(groupChatSettings.members)) return [];
        return groupChatSettings.members.filter(m => m && m.name);
    } catch (e) { return []; }
};

window.cxFocusSid = function () {
    try {
        const sidNow = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
        if (!sidNow) return '';
        return localStorage.getItem('groupFocus_' + sidNow) || '';
    } catch (e) { return ''; }
};

window.cxSetFocus = function (sid) {
    try {
        const sidNow = (typeof SESSION_ID !== 'undefined') ? SESSION_ID : '';
        if (!sidNow || !sid) return;
        localStorage.setItem('groupFocus_' + sidNow, sid);
    } catch (e) { }
};

window.cxFocusMember = function () {
    const ms = window.cxGroupMembers();
    if (!ms.length) return null;
    const fs = window.cxFocusSid();
    if (fs) {
        const hit = ms.find(m => m.sid === fs);
        if (hit) return hit;
    }
    return null;
};

/* 群里选一个人（也会把他记成「现在的主页是谁」） */
window.cxPickMember = function (title, sub) {
    return new Promise(function (resolve) {
        const ms = window.cxGroupMembers();
        const ov = document.createElement('div');
        ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(20,16,14,.46);backdrop-filter:blur(8px);display:flex;align-items:center;justify-content:center;padding:20px;';
        const rows = ms.length ? ms.map(function (m, i) {
            const av = m.avatar
                ? '<img src="' + m.avatar + '" style="width:34px;height:34px;border-radius:50%;object-fit:cover;flex:0 0 auto;">'
                : '<div style="width:34px;height:34px;border-radius:50%;background:rgba(0,0,0,.06);display:flex;align-items:center;justify-content:center;flex:0 0 auto;"><i class="fas fa-user" style="font-size:13px;opacity:.5;"></i></div>';
            return '<button data-i="' + i + '" style="display:flex;align-items:center;gap:10px;padding:9px 12px;border:1px solid rgba(0,0,0,.08);border-radius:14px;background:#fff;cursor:pointer;width:100%;text-align:left;font-family:inherit;">'
                + av + '<span style="flex:1;font-size:13px;color:#2c2622;">' + String(m.name) + '</span>'
                + '<i class="fas fa-chevron-right" style="font-size:10px;opacity:.3;"></i></button>';
        }).join('') : '<div style="padding:18px;text-align:center;font-size:12px;color:#8a8078;">群里还没有成员</div>';

        ov.innerHTML = '<div style="background:#fbf7f2;border-radius:20px;padding:18px;width:100%;max-width:340px;box-shadow:0 24px 70px rgba(0,0,0,.32);">'
            + '<div style="font-size:14.5px;font-weight:700;color:#2c2622;margin-bottom:5px;">' + (title || '选一个人') + '</div>'
            + '<div style="font-size:11.5px;color:#8a8078;margin-bottom:13px;line-height:1.65;">' + (sub || '') + '</div>'
            + '<div style="display:flex;flex-direction:column;gap:7px;max-height:50vh;overflow-y:auto;margin-bottom:12px;">' + rows + '</div>'
            + '<button id="cxpm-cancel" style="width:100%;padding:10px;border:1px solid rgba(0,0,0,.08);border-radius:14px;background:transparent;color:#8a8078;font-size:13px;cursor:pointer;font-family:inherit;">取消</button>'
            + '</div>';

        function done(v) { try { ov.remove(); } catch (e) { } resolve(v || null); }
        ov.addEventListener('click', function (e) { if (e.target === ov) done(null); });
        document.body.appendChild(ov);
        ov.querySelector('#cxpm-cancel').onclick = function () { done(null); };
        Array.prototype.forEach.call(ov.querySelectorAll('button[data-i]'), function (b) {
            b.onclick = function () {
                const m = ms[Number(b.dataset.i)] || null;
                if (m && m.sid) window.cxSetFocus(m.sid);
                done(m);
            };
        });
    });
};

/* 跳到某个会话（主页 / 整站内容随之换成那个人） */
window.cxGoSession = function (sid) {
    if (!sid) return;
    try {
        location.hash = sid;
        location.reload();
    } catch (e) { }
};

/* 群里点「黄牌」：每一次都先问是罚谁（查岗 / 睡觉在群里不出现） */
(function () {
    var IDS = ['#yellow-btn'];
    function ready(fn) {
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
        else fn();
    }
    ready(function () {
        document.addEventListener('click', function (e) {
            var t = e.target;
            if (!t || !t.closest) return;
            var b = null;
            for (var i = 0; i < IDS.length; i++) { b = t.closest(IDS[i]); if (b) break; }
            if (!b) return;
            if (!(window.cxIsGroup && window.cxIsGroup())) return;
            if (b.dataset && b.dataset.cxPicked) return;
            e.preventDefault();
            e.stopPropagation();
            window.cxPickMember('这次是罚谁？', '群里得先说清这张黄牌是给谁的').then(function (m) {
                if (!m) return;
                try { b.dataset.cxPicked = '1'; } catch (err) { }
                try { b.click(); } catch (err) { }
                setTimeout(function () { try { delete b.dataset.cxPicked; } catch (err) { } }, 400);
            });
        }, true);
    });
})();
