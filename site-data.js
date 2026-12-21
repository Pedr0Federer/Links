/* ==========================================================================
   site-data.js — שכבת הנתונים של האתר
   התוכן האמיתי של האתר (קישורים, קוד הנחה) וטעינת הנתונים מאותם מקורות של
   האתר: data/leaderboard.json, data/kicks.json, ו-API של Kick לסטטוס שידור
   ולגיפטרים. העמוד מקבל את הנתונים ומעצב אותם.
   ========================================================================== */
(function () {
    "use strict";

    const ROOT = "";

    const LINKS = [
        { id: "kick", name: "Kick", sub: "השידורים החיים", handle: "kick.com/pedrofederer", img: "Kick_logo.png", url: "https://kick.com/pedrofederer", cmd: "!kick" },
        { id: "youtube", name: "YouTube", sub: "קליפים ושידורים", handle: "@PedroFederer", img: "Youtube_logo.png", url: "https://www.youtube.com/@PedroFederer", cmd: "!youtube" },
        { id: "discord", name: "Discord", sub: "שרת הדיסקורד", handle: "שרת הדיסקורד", img: "Discord_logo.png", url: "https://discord.com/invite/E6NmAAdjzJ", cmd: "!discord" },
        { id: "tiktok", name: "TikTok", sub: "קטעים קצרים", handle: "@nick.seff", img: "tiktok_logo.png", url: "https://www.tiktok.com/@nick.seff", cmd: "!tiktok" },
        { id: "instagram", name: "Instagram", sub: "תמונות וסטוריז", handle: "@nick.seff", img: "instagram_logo.png", url: "https://www.instagram.com/nick.seff/", cmd: "!insta" },
        { id: "reddit", name: "Reddit", sub: "הקהילה", handle: "r/theshordybacks", img: "Reddit_logo.png", url: "https://www.reddit.com/r/theshordybacks/", cmd: "!reddit" }
    ];

    const COUPON = { store: "כלבו יהודה", code: "PF17", deal: "17% הנחה", url: "https://kolboyehuda.co.il/", img: "ky_logo.png" };

    const fmt = n => Number(n || 0).toLocaleString("en-US");
    const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const img = name => ROOT + "assets/images/" + name;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    /* חלוקת הפרסים - אותה נוסחה בדיוק כמו באתר */
    const SHARE = { 1: .30, 2: .20, 3: .15, 4: .10, 5: .08, 6: .07, 7: .06, 8: .04 };
    function prizes(total) {
        const r50 = n => 50 * Math.round(n / 50), out = {}; let used = 0;
        for (const k in SHARE) { out[k] = r50(total * SHARE[k]); used += out[k]; }
        let rem = r50(total) - used, i = 0; const ks = Object.keys(SHARE);
        while (rem && i < 1600) { const k = ks[i % ks.length], s = rem > 0 ? 50 : -50; if (out[k] + s >= 0) { out[k] += s; rem -= s; } i++; }
        return out;
    }

    function withTimeout(url, ms) {
        const c = new AbortController();
        const t = setTimeout(() => c.abort(), ms || 6000);
        return fetch(url, { signal: c.signal, headers: { Accept: "application/json" } }).finally(() => clearTimeout(t));
    }
    const json = (url, ms) => withTimeout(url, ms).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });

    /* ===== שליפה עם גיבוי דרך שרשרת CORS proxies - בדיוק כמו באתר המקורי =====
       nickpf.com/kick.com לא שולחים כותרות CORS, אז מריצים במקביל קריאה ישירה + שני
       פרוקסי, הראשון שמצליח מנצח; corsproxy.io רק כמוצא אחרון. מחזיר null בכישלון. */
    const CORS_PROXIES = [
        url => "https://api.allorigins.win/raw?url=" + encodeURIComponent(url),
        url => "https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(url),
        url => "https://corsproxy.io/?url=" + encodeURIComponent(url)
    ];
    function raceFirstSuccess(tasks) {
        return new Promise(resolve => {
            let left = tasks.length;
            if (!left) return resolve(null);
            tasks.forEach(t => t().then(resolve).catch(() => { if (--left === 0) resolve(null); }));
        });
    }
    async function fetchJsonWithProxyFallback(url) {
        const raced = await raceFirstSuccess([
            () => json(url, 6000),
            () => json(CORS_PROXIES[0](url), 15000),
            () => json(CORS_PROXIES[1](url), 15000)
        ]);
        if (raced !== null) return raced;
        try { return await json(CORS_PROXIES[2](url), 15000); } catch (e) { return null; }
    }

    /* ===== לידרבורד: קאש -> תמונת מצב (GitHub Action) -> nickpf.com חי =====
       אותה לוגיקה כמו באתר המקורי: קאש/snapshot של חודש שעבר לא מוצגים (גלגול חודש
       אוטומטי), הקאש נשמר רק אחרי קריאה חיה מוצלחת, והחודש מתחלף לבד. */
    const DEFAULT_REWARD = 2500, DEFAULT_CODE = "PF5";
    const CACHE_KEY = "leaderboard_latest_cache", CACHE_VERSION = "2026-09-02-snapshot";
    const periodKey = () => { const n = new Date(); return n.getFullYear() + "-" + String(n.getMonth() + 1).padStart(2, "0"); };

    function readCache() {
        try {
            const p = JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
            if (!p || !p.data || !Array.isArray(p.data.players)) return null;
            if (p.baselineVersion !== CACHE_VERSION) { localStorage.removeItem(CACHE_KEY); return null; }
            return {
                players: p.data.players,
                reward: typeof p.data.monthlyReward === "number" ? p.data.monthlyReward : DEFAULT_REWARD,
                code: typeof p.data.code === "string" ? p.data.code : DEFAULT_CODE,
                period: typeof p.period === "string" ? p.period : null
            };
        } catch (e) { return null; }
    }
    function writeCache(players, reward, code) {
        try {
            localStorage.setItem(CACHE_KEY, JSON.stringify({
                timestamp: Date.now(), baselineVersion: CACHE_VERSION, period: periodKey(),
                data: { players, monthlyReward: reward, code }
            }));
        } catch (e) { /* מצב פרטי / אחסון מלא - ממשיכים בלי קאש */ }
    }
    async function readSnapshot() {
        try {
            const d = await json(ROOT + "data/leaderboard.json?t=" + Date.now(), 8000);
            if (!d || !Array.isArray(d.players)) return null;
            return {
                players: d.players,
                reward: typeof d.monthlyReward === "number" ? d.monthlyReward : DEFAULT_REWARD,
                code: typeof d.code === "string" ? d.code : DEFAULT_CODE,
                period: typeof d.period === "string" ? d.period : null
            };
        } catch (e) { return null; }
    }
    /* צורת התצוגה: תמיד 8 מקומות עם פרס מחושב */
    function view(list, reward, code) {
        const p = prizes(reward), players = [];
        for (let r = 1; r <= 8; r++) {
            const x = (Array.isArray(list) ? list : [])[r - 1] || {};
            players.push({ rank: r, name: x.name || "—", wagered: x.name ? (x.wagered || 0) : 0, avatar: x.avatar || "", prize: p[r], empty: !x.name });
        }
        return { reward, code, players };
    }

    let lbRenderedOnce = false;
    async function refreshLeaderboard(render) {
        const period = periodKey(), cached = readCache(), cacheOk = !!(cached && cached.period === period);
        if (!lbRenderedOnce) { if (cacheOk) render(view(cached.players, cached.reward, cached.code)); lbRenderedOnce = true; }
        let players = cacheOk ? cached.players : [], reward = cacheOk ? cached.reward : DEFAULT_REWARD;
        let code = cached && cached.code ? cached.code : DEFAULT_CODE;

        const snap = await readSnapshot();
        if (snap) {
            reward = snap.reward; code = snap.code || code;
            players = (snap.period === null || snap.period === period) ? snap.players : [];
            render(view(players, reward, code));
        }
        const live = await fetchJsonWithProxyFallback("https://nickpf.com/api/csgoroll-leaderboard?t=" + Date.now());
        const liveOk = !!(live && live.success === true && Array.isArray(live.players));
        if (liveOk) players = live.players;
        const prize = await fetchJsonWithProxyFallback("https://nickpf.com/api/prize?period=csgoroll&t=" + Date.now());
        if (prize && typeof prize.monthlyPriceReward === "number") reward = prize.monthlyPriceReward;
        render(view(players, reward, code));
        if (liveOk) writeCache(players, reward, code);
    }

    /* ===== תומכים: Gifted Subs מ-Kick (עם פרוקסי), Kicks מ-data/kicks.json =====
       בכישלון חולף שומרים את הנתונים האחרונים שהוצגו במקום לרוקן את הטבלה. */
    let lastGifts = null, lastKicks = { lifetime: [], weekly: [] }, kicksLoaded = false;
    async function refreshDonors(render) {
        const g = await fetchJsonWithProxyFallback("https://kick.com/api/v2/channels/pedrofederer/leaderboards?t=" + Date.now());
        if (g) lastGifts = { lifetime: Array.isArray(g.gifts) ? g.gifts : [], weekly: Array.isArray(g.gifts_week) ? g.gifts_week : [] };
        try {
            const k = await json(ROOT + "data/kicks.json?t=" + Date.now(), 8000);
            lastKicks = { lifetime: Array.isArray(k.lifetime) ? k.lifetime : [], weekly: Array.isArray(k.weekly) ? k.weekly : [] };
            kicksLoaded = true;
        } catch (e) { /* נשארים עם הנתונים הקודמים */ }
        /* kicksLoaded / gifts!==null: הנתונים באמת הגיעו - כדי שטבלה ריקה תוצג כ"שבוע חדש" רק כשהיא ריקה באמת */
        render({ kicks: lastKicks, gifts: lastGifts, kicksLoaded });
    }

    /* ===== רענון כל 60 שניות + מיד כשחוזרים לטאב (כמו באתר המקורי) ===== */
    const watchers = [];
    let polledOnce = false, pollTimer = null;
    function poll() {
        if (polledOnce && document.hidden) return;
        polledOnce = true;
        watchers.forEach(w => w().catch(err => console.warn("[data] refresh failed, previous data stays visible", err)));
    }
    function startPolling() {
        if (pollTimer) return;
        pollTimer = setInterval(poll, 60000);
        document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });
    }
    function watchLeaderboard(render) { watchers.push(() => refreshLeaderboard(render)); refreshLeaderboard(render).catch(() => {}); startPolling(); }
    function watchDonors(render) { watchers.push(() => refreshDonors(render)); refreshDonors(render).catch(() => {}); startPolling(); }

    /* ===== סטטוס שידור ב-Kick: אותו מנגנון שליפה (ישיר + פרוקסי) כמו טבלת הגיפטרים =====
       מתעדכן יחד עם שאר הנתונים (כל 60 שניות ובחזרה לטאב). cb מקבל true (בלייב),
       false (לא בלייב) או null (לא ידוע - השירות לא זמין / תשובה לא תקינה). מחשיבים
       תשובה כתקינה רק אם יש בה את השדה livestream, כדי לא להציג סטטוס שגוי. */
    const LIVE_URL = "https://kick.com/api/v2/channels/pedrofederer";
    async function refreshLive(cb) {
        const d = await fetchJsonWithProxyFallback(LIVE_URL + "?t=" + Date.now());
        if (d && typeof d === "object" && "livestream" in d) cb(!!(d.livestream && d.livestream.is_live !== false));
        else cb(null);
    }
    function onLive(cb) { watchers.push(() => refreshLive(cb)); refreshLive(cb).catch(() => cb(null)); startPolling(); }

    /* ספירה לאחור לסוף החודש (כמו באתר) */
    function countdown(cb) {
        function tick() {
            const now = new Date();
            const start = new Date(now.getFullYear(), now.getMonth(), 1);
            const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
            const t = Math.max(0, end - now), pad = n => String(n).padStart(2, "0");
            cb({
                d: pad(Math.floor(t / 864e5)), h: pad(Math.floor(t / 36e5) % 24),
                m: pad(Math.floor(t / 6e4) % 60), s: pad(Math.floor(t / 1e3) % 60),
                progress: (now - start) / (end - start)
            });
        }
        tick();
        return setInterval(tick, 1000);
    }

    /* מפעיל callback כשאלמנט נכנס למסך (פעם אחת, אלא אם once=false) */
    function onVisible(el, cb, opts) {
        if (!el) return;
        const o = Object.assign({ threshold: 0.25, once: true }, opts);
        if (!("IntersectionObserver" in window)) { cb(true); return; }
        const io = new IntersectionObserver(entries => entries.forEach(e => {
            if (o.once) { if (e.isIntersecting) { cb(true); io.disconnect(); } }
            else cb(e.isIntersecting);
        }), { threshold: o.threshold, rootMargin: o.rootMargin || "0px" });
        io.observe(el);
    }

    window.PF = { LINKS, COUPON, fmt, esc, img, reducedMotion, prizes, watchLeaderboard, watchDonors, onLive, countdown, onVisible };
})();
