/**
 * location-map.js —— 查定位后的地图页
 *
 * 纯本地绘制的示意地图（SVG）：街区块、绿地、一条河，
 * 只标「我」和「TA」两个点和它们之间的距离，不显示具体地点名。
 */
(function () {
    'use strict';

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        })[c]);
    }

    function partnerName() { return (window.cxPartnerName ? window.cxPartnerName('对方') : (typeof settings !== 'undefined' && settings.partnerName || '对方')); }

    function rnd(a, b) { return a + Math.random() * (b - a); }

    /* 距离档位只用于画面间距和距离词；米数完全随机、不设硬上限，米/公里都可能 */
    const DIST_BANDS = [
        { label: '就在身边', px: [24, 46], up: 50 },
        { label: '很近', px: [52, 92], up: 220 },
        { label: '不算远', px: [98, 138], up: 700 },
        { label: '有点远', px: [144, 184], up: 2000 },
        { label: '挺远的', px: [190, 226], up: 8000 },
        { label: '很远', px: [232, 252], up: 30000 },
        { label: '相隔很远', px: [248, 262], up: Infinity }
    ];

    /* 对数尺度完全随机：从几米到几千公里都可能，近距离和远距离都覆盖，不封顶 */
    function randomMeters() {
        const lo = Math.log10(5), hi = Math.log10(9999 * 1000);
        return Math.pow(10, lo + Math.random() * (hi - lo));
    }

    function bandFor(m) {
        for (const b of DIST_BANDS) if (m <= b.up) return b;
        return DIST_BANDS[DIST_BANDS.length - 1];
    }

    function fmtMeters(m) {
        if (m < 1000) return '约 ' + Math.round(m / 10) * 10 + ' 米';
        const km = m / 1000;
        return km >= 100 ? '约 ' + Math.round(km) + ' 公里' : '约 ' + km.toFixed(1) + ' 公里';
    }

    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

    function buildMap() {
        const meters = randomMeters();
        const band = bandFor(meters);
        const d = rnd(band.px[0], band.px[1]);

        const me = { x: rnd(96, 204), y: rnd(104, 196) };
        const ang = rnd(0, Math.PI * 2);
        const ta = {
            x: clamp(me.x + Math.cos(ang) * d, 40, 260),
            y: clamp(me.y + Math.sin(ang) * d, 48, 252)
        };

        const mx = (me.x + ta.x) / 2, my = (me.y + ta.y) / 2;

        return {
            band: band.label,
            meters: fmtMeters(meters),
            html: `
        <svg viewBox="0 0 300 300" class="locmap-svg" preserveAspectRatio="xMidYMid slice">
            <rect x="0" y="0" width="300" height="300" fill="#f5f2ec"/>

            <rect x="14" y="18" width="92" height="66" rx="14" fill="#e8efe1"/>
            <rect x="198" y="196" width="88" height="82" rx="16" fill="#e8efe1"/>
            <circle cx="262" cy="52" r="26" fill="#eef2e8"/>

            <path d="M-12 214 C 52 194, 92 244, 152 228 S 244 188, 312 204"
                  fill="none" stroke="#dde8f1" stroke-width="20" stroke-linecap="round"/>

            <g stroke="#ffffff" stroke-width="9" stroke-linecap="round">
                <line x1="-10" y1="132" x2="310" y2="132"/>
                <line x1="-10" y1="252" x2="310" y2="252"/>
                <line x1="126" y1="-10" x2="126" y2="310"/>
                <line x1="216" y1="-10" x2="216" y2="310"/>
                <line x1="40" y1="-10" x2="40" y2="310"/>
                <line x1="-10" y1="66" x2="310" y2="66"/>
            </g>
            <g stroke="#ffffff" stroke-width="15" stroke-linecap="round">
                <line x1="-10" y1="176" x2="310" y2="176"/>
                <line x1="168" y1="-10" x2="168" y2="310"/>
            </g>
            <g stroke="#eee8de" stroke-width="1.2" opacity=".9">
                <line x1="-10" y1="176" x2="310" y2="176"/>
                <line x1="168" y1="-10" x2="168" y2="310"/>
            </g>

            <g fill="#eae4da">
                <rect x="182" y="80" width="30" height="24" rx="4"/>
                <rect x="182" y="112" width="22" height="18" rx="4"/>
                <rect x="52" y="190" width="26" height="20" rx="4"/>
                <rect x="86" y="190" width="20" height="20" rx="4"/>
                <rect x="230" y="140" width="28" height="22" rx="4"/>
                <rect x="120" y="86" width="18" height="16" rx="3"/>
            </g>

            <line x1="${me.x.toFixed(1)}" y1="${me.y.toFixed(1)}"
                  x2="${ta.x.toFixed(1)}" y2="${ta.y.toFixed(1)}"
                  stroke="var(--accent-color)" stroke-width="1.6"
                  stroke-dasharray="4 5" opacity=".65"/>
            <circle cx="${mx.toFixed(1)}" cy="${my.toFixed(1)}" r="2.4" fill="var(--accent-color)" opacity=".8"/>

            <circle cx="${me.x.toFixed(1)}" cy="${me.y.toFixed(1)}" r="13" fill="rgba(74,144,226,0.16)"/>
            <circle cx="${me.x.toFixed(1)}" cy="${me.y.toFixed(1)}" r="6" fill="#4a90e2" stroke="#ffffff" stroke-width="2.4"/>

            <circle cx="${ta.x.toFixed(1)}" cy="${ta.y.toFixed(1)}" r="13" fill="rgba(226,110,140,0.16)"/>
            <circle cx="${ta.x.toFixed(1)}" cy="${ta.y.toFixed(1)}" r="6" fill="#e26e8c" stroke="#ffffff" stroke-width="2.4"/>
        </svg>`
        };
    }

    let mask = null;

    function close() {
        if (mask && mask.parentNode) mask.remove();
        mask = null;
    }

    function show(opts) {
        opts = opts || {};
        close();
        const map = buildMap();
        const ta = partnerName();

        mask = document.createElement('div');
        mask.className = 'locmap-mask';
        mask.innerHTML = `
            <div class="locmap-sheet" role="dialog" aria-label="位置共享">
                <div class="locmap-head">
                    <div>
                        <div class="locmap-title">位置共享</div>
                        <div class="locmap-sub">${esc(ta)} 同意了这次定位</div>
                    </div>
                    <button class="locmap-close" type="button" aria-label="关闭">
                        <i class="fas fa-xmark"></i>
                    </button>
                </div>
                <div class="locmap-canvas">
                    ${map.html}
                </div>
                <div class="locmap-dist">
                    <b>${esc(map.band)}</b><span>${esc(map.meters)}</span>
                </div>
                <button class="locmap-btn" type="button">关闭</button>
            </div>`;
        document.body.appendChild(mask);

        mask.addEventListener('click', (e) => {
            if (e.target === mask) close();
        });
        const x = mask.querySelector('.locmap-close');
        const b = mask.querySelector('.locmap-btn');
        if (x) x.addEventListener('click', close);
        if (b) b.addEventListener('click', close);

        return mask;
    }

    window.LocMap = { show, close, buildMap };
})();
