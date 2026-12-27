// ============================================================
// clientMediaAssets.js — Media asset registry for Telegram client bot
//
// Maps contextual triggers to video/image files in the marketing/
// directory. Telegram file_ids are cached after first upload so
// subsequent sends are instant (no re-upload).
// ============================================================

'use strict';

const path = require('path');
const fs = require('fs');

const MARKETING_DIR = path.join(__dirname, '..', 'marketing');
const IMAGES_DIR = path.join(MARKETING_DIR, 'images');

// ─── File ID Cache (in-memory) ───────────────────────────────
// After the first sendVideo/sendPhoto, Telegram returns a file_id.
// We cache it here so all future sends for the same asset are instant.
const fileIdCache = new Map();

function getCachedFileId(key) {
    return fileIdCache.get(key) || null;
}

function setCachedFileId(key, fileId) {
    fileIdCache.set(key, fileId);
}

// ─── Video Assets ────────────────────────────────────────────
// Each entry: { file, caption }
// 'file' is relative to marketing/ directory
const VIDEOS = {
    welcome: {
        file: 'howitworks.mp4',
        caption: '👋 Welcome! Here\'s a quick look at how AviSignals works. Watch this — it takes 2 minutes and will change how you play Aviator.'
    },
    tutorial: {
        file: 'fulltutorial.mp4',
        caption: '📖 Full Tutorial — Step by step: how to register, activate your code, and start winning with the AviSignals bot.'
    },
    free_trial: {
        file: 'freetrialvid.mp4',
        caption: '🎮 How to get your FREE trial code for today\'s site and start using the bot right now — no payment needed!'
    },
    get_free_code: {
        file: 'getfreecode.mp4',
        caption: '🆓 Watch how to claim your free trial code in under 30 seconds.'
    },
    buy_code: {
        file: 'buycode.mp4',
        caption: '💳 How to buy your Premium Code — pick your site, choose your plan, pay, and activate. Simple!'
    },
    buy_code_1w: {
        file: 'buycode1w.mp4',
        caption: '🔑 Buying a code for 1Win — full walkthrough from purchase to activation.'
    },
    bot_running: {
        file: 'botrunning.mp4',
        caption: '🤖 The AviSignals bot running LIVE — watch it predict rounds in real time!'
    },
    bot_working: {
        file: 'botworking.mp4',
        caption: '✅ Proof: the bot calling signals correctly, round after round.'
    },
    bot_working2: {
        file: 'botworking2.mp4',
        caption: '🎯 Another live session — the bot nailing predictions. This is what you get with your code.'
    },
    intro: {
        file: 'intro.mp4',
        caption: '👋 Quick intro to AviSignals — what the bot does and how members win daily.'
    },
    how_to_get_code: {
        file: 'howtogetcode.mp4',
        caption: '🔑 How to get your activation code — pick your site, choose a plan, activate. 2 minutes!'
    },
    premium_channel: {
        file: 'premiumchannel.mp4',
        caption: '📡 Our FREE Premium Telegram Channel sends live signals 24/7. Join: https://t.me/avisignalspremium'
    },

    // ── Site-specific proof videos ──────────────────────────
    sportybet: {
        file: 'sportybetworks.mp4',
        caption: '🏆 AviSignals working LIVE on SportyBet — real predictions, real wins.'
    },
    betway: {
        file: 'betwayworks.mp4',
        caption: '🏆 AviSignals working LIVE on Betway — watch the bot predict every round.'
    },
    '1win': {
        file: '1winworks.mp4',
        caption: '🏆 AviSignals working LIVE on 1Win — exact predictions, real money.'
    },
    hollywood: {
        file: 'hollywoodworks.mp4',
        caption: '🏆 AviSignals working LIVE on Hollywoodbets — see the accuracy yourself.'
    },
    stake: {
        file: 'stakeworks.mp4',
        caption: '🏆 AviSignals working LIVE on Stake — predictions hitting round after round.'
    },
    mozzart: {
        file: 'mozzartworks.mp4',
        caption: '🏆 AviSignals working LIVE on MozzartBet — real results, real proof.'
    },
    '1xbet': {
        file: '1xbetworks.mp4',
        caption: '🏆 AviSignals working LIVE on 1xBet — predictions landing round after round.'
    },
    bet365: {
        file: 'bet365works.mp4',
        caption: '🏆 AviSignals working LIVE on Bet365 — watch the bot call every cashout.'
    },

    // ── Big profit proof clips ──────────────────────────────
    profit_1000_eur: {
        file: '1000eurosin1round.mp4',
        caption: '💶 €1,000 won in a SINGLE round — this is what the bot delivers.'
    },
    profit_30000: {
        file: '30000profit.mp4',
        caption: '🤑 $30,000 total profit proof — members are cashing out BIG.'
    },
    profit_easy: {
        file: 'easyprofit.mp4',
        caption: '💰 Easy profit session — the bot does the work, you collect.'
    },
    profit_morning: {
        file: 'morningprofit.mp4',
        caption: '🌅 Morning profit session — early signals paying out already.'
    },
    profit_night: {
        file: 'nightprofit.mp4',
        caption: '🌙 Late-night profit run — the bot never sleeps.'
    },
    profit_sportybet_80k: {
        file: 'sportybet80000profit.mp4',
        caption: '🏆 80,000 won on SportyBet with AviSignals — real member proof.'
    },
    night_vid: {
        file: 'nightvid.mp4',
        caption: '🌃 Night session highlights — high multipliers called live.'
    },

    // ── Daily session clips (one per weekday, EAT) ──────────
    daily_mon: { file: 'mondaybotvid.mp4', caption: '📅 The bot LIVE on Monday — signals flowing.' },
    daily_tue: { file: 'tuesdayvid.mp4', caption: '📅 The bot LIVE on Tuesday — signals flowing.' },
    daily_wed: { file: 'wednesdayvid.mp4', caption: '📅 The bot LIVE on Wednesday — signals flowing.' },
    daily_thu: { file: 'thursdayvid.mp4', caption: '📅 The bot LIVE on Thursday — signals flowing.' },
    daily_fri: { file: 'fridayvid.mp4', caption: '📅 The bot LIVE on Friday — signals flowing.' },
    daily_sat: { file: 'saturdayvid.mp4', caption: '📅 The bot LIVE on Saturday — signals flowing.' },
    daily_sun: { file: 'sundayvid.mp4', caption: '📅 The bot LIVE on Sunday — signals flowing.' },

    // ── Marketing clips ─────────────────────────────────────
    marketing_luck: {
        file: 'marketingluckno.mp4',
        caption: '🎯 Stop relying on luck — use data. AviSignals AI predicts the exact multiplier.'
    }
};

// ─── Image Assets ────────────────────────────────────────────
// Win proof screenshots, UI screenshots, etc.
const IMAGES = {
    // Win proof screenshots (rotated randomly for variety)
    win_proofs: [
        { file: 'chatwinshot1.jpg', caption: '💰 Real member win — using AviSignals predictions.' },
        { file: 'chatwinshot3.jpg', caption: '🏆 Another member cashing out big with our signals.' },
        { file: 'chatwinshot6.jpg', caption: '🎯 Consistent wins — this is what the bot delivers.' },
        { file: 'withdrawalwinshot.jpg', caption: '💸 Real withdrawal — member cashed out their AviSignals winnings.' },
        { file: 'sportywithdr1.jpg', caption: '🏆 SportyBet withdrawal — real money from real predictions.' },
        { file: 'hollywithdraw1.jpg', caption: '💰 Hollywoodbets withdrawal — AviSignals at work.' },
        { file: 'hollywithdraw2.jpg', caption: '🎯 Another Hollywoodbets cash out — proof the bot works.' },
        { file: 'stakewithdr1.jpg', caption: '💸 Stake withdrawal — member profited using our signals.' },
    ],

    // UI screenshots
    bot_page: { file: 'avisignalsbotpage.jpg', caption: '🤖 The AviSignals Bot page — go here to start: avisignals.com/bot' },
    home_page: { file: 'avisignalsmainhome.jpg', caption: '🏠 AviSignals — AI-powered Aviator predictions: avisignals.com' },
    bot_summary: { file: 'botsummary.jpg', caption: '📊 How the AviSignals prediction system works.' },
    select_site: { file: 'selectbettingsite.jpg', caption: '🎮 Choose your betting site — we support ALL major platforms worldwide.' },
    payment_methods: { file: 'paymentmethods.jpg', caption: '💳 Payment methods: Crypto only — USDT (TRC20) or Bitcoin (BTC).' },
    enter_code: { file: 'entercode.jpg', caption: '🔑 Enter your activation code here to start the bot.' },
    free_trial_ui: { file: 'getfreetrial.jpg', caption: '🆓 Click "Free Trial" and get your free 60-min code for today\'s site — no payment!' },
    daily_predictions: { file: 'dailypredictions.jpg', caption: '📡 Daily prediction accuracy — our AI tracks every round.' },
    agent_program: { file: 'agentprogram.jpg', caption: '💼 Earn 30% commission as an AviSignals Agent — share and earn!' },
    email_example: { file: 'emailexample.jpg', caption: '📧 This is how your activation code email looks — it lands in your inbox instantly after payment (check spam/junk too).' },

    // Site-specific screenshots
    sportybet_shot: { file: 'sportyngrshot1.jpg', caption: '🏆 SportyBet session — bot predictions hitting accurately.' },
    hollywood_shot1: { file: 'hollywoodshot1.jpg', caption: '🎯 Hollywoodbets — AviSignals predictions in action.' },
    hollywood_shot2: { file: 'hollywoodshot2.jpg', caption: '💰 Another Hollywoodbets win session.' },
    betika_shot: { file: 'betikawinshot1.jpg', caption: '🏆 Betika — live predictions from the AviSignals bot.' },
    '1xbet_shot': { file: '1xbetshot1.jpg', caption: '🎯 1xBet — AviSignals bot working live.' },
    stake_shot: { file: 'stakeusshot1.jpg', caption: '🏆 Stake — accurate predictions, real results.' },
};

// ─── Site name normalization ─────────────────────────────────
// Maps common user inputs to our asset keys
const SITE_VIDEO_MAP = {
    sportybet: 'sportybet', sportybe: 'sportybet', sporty: 'sportybet',
    betway: 'betway',
    '1win': '1win', onewin: '1win',
    '1xbet': '1xbet', onexbet: '1xbet',
    bet365: 'bet365', 'bet 365': 'bet365',
    hollywoodbets: 'hollywood', hollywood: 'hollywood', hollywoodbet: 'hollywood',
    stake: 'stake', 'stake.com': 'stake',
    mozzart: 'mozzart', mozzartbet: 'mozzart',
};

// ─── Video pools for upsell/proof sequences ─────────────────
const PROFIT_VIDEO_KEYS = [
    'profit_1000_eur', 'profit_30000', 'profit_easy',
    'profit_sportybet_80k', 'profit_morning', 'profit_night'
];
const BOT_WORKING_VIDEO_KEYS = ['bot_working', 'bot_working2', 'bot_running'];
const UPSELL_VIDEO_KEYS = [...BOT_WORKING_VIDEO_KEYS, ...PROFIT_VIDEO_KEYS];

// Day-of-week keys indexed by EAT day (0 = Sunday)
const DAILY_VIDEO_KEYS = ['daily_sun', 'daily_mon', 'daily_tue', 'daily_wed', 'daily_thu', 'daily_fri', 'daily_sat'];

/**
 * Picks a random video key from `keys` that exists on disk and is
 * NOT in `sentSet`. Returns null when everything usable was sent.
 */
function pickUnsentVideo(keys, sentSet) {
    const available = (keys || []).filter(k =>
        VIDEOS[k] && getVideoPath(k) && !(sentSet && sentSet.has(k))
    );
    if (!available.length) return null;
    return available[Math.floor(Math.random() * available.length)];
}

/**
 * Today's daily-session video key in EAT (Africa/Nairobi = UTC+3).
 */
function getTodayDailyVideoKey() {
    const eatDay = new Date(Date.now() + 3 * 60 * 60 * 1000).getUTCDay();
    return DAILY_VIDEO_KEYS[eatDay];
}

/**
 * Full catalogue listing for the /videos admin command.
 */
function listAvailableVideos() {
    return Object.entries(VIDEOS).map(([key, v]) => {
        const fullPath = path.join(MARKETING_DIR, v.file);
        const exists = fs.existsSync(fullPath);
        const sizeMB = exists ? +(fs.statSync(fullPath).size / (1024 * 1024)).toFixed(1) : 0;
        return { key, file: v.file, exists, sizeMB, caption: v.caption };
    });
}

/**
 * Resolves a video key to its full file path.
 * Returns null if the file doesn't exist on disk.
 */
function getVideoPath(key) {
    const entry = VIDEOS[key];
    if (!entry) return null;
    const fullPath = path.join(MARKETING_DIR, entry.file);
    if (!fs.existsSync(fullPath)) {
        console.warn(`⚠️ Video file not found: ${fullPath}`);
        return null;
    }
    return fullPath;
}

/**
 * Resolves an image key to its full file path.
 * For win_proofs, pass an index or let it pick randomly.
 */
function getImagePath(key, index = null) {
    const entry = IMAGES[key];
    if (!entry) return null;

    // Handle arrays (like win_proofs)
    if (Array.isArray(entry)) {
        const idx = index !== null ? index : Math.floor(Math.random() * entry.length);
        const item = entry[idx % entry.length];
        const fullPath = path.join(IMAGES_DIR, item.file);
        return fs.existsSync(fullPath) ? { path: fullPath, caption: item.caption, cacheKey: `${key}_${idx}` } : null;
    }

    const fullPath = path.join(IMAGES_DIR, entry.file);
    return fs.existsSync(fullPath) ? { path: fullPath, caption: entry.caption, cacheKey: key } : null;
}

/**
 * Given a user's message mentioning a betting site, returns the
 * matching video key (if we have a demo for that site).
 */
function matchSiteVideo(text) {
    const lower = (text || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
    for (const [pattern, videoKey] of Object.entries(SITE_VIDEO_MAP)) {
        if (lower.includes(pattern)) {
            return videoKey;
        }
    }
    return null;
}

module.exports = {
    VIDEOS,
    IMAGES,
    SITE_VIDEO_MAP,
    PROFIT_VIDEO_KEYS,
    BOT_WORKING_VIDEO_KEYS,
    UPSELL_VIDEO_KEYS,
    getVideoPath,
    getImagePath,
    matchSiteVideo,
    pickUnsentVideo,
    getTodayDailyVideoKey,
    listAvailableVideos,
    getCachedFileId,
    setCachedFileId,
};
