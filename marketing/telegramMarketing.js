// marketing/telegramMarketing.js
const fetch = require('node-fetch');
const fs = require('fs');
const path = require('path');
const cron = require('node-cron');

// Rotating target-country hashtags — appended 3–4 at a time to
// promotional channel posts so regional audiences find them.
const COUNTRY_TAGS = [
    '#SouthAfrica', '#Nigeria', '#Ghana', '#UnitedKingdom', '#IvoryCoast',
    '#Pakistan', '#Zambia', '#Mozambique', '#Cameroon', '#India',
    '#Nepal', '#Bangladesh', '#Uganda', '#SriLanka', '#Congo',
    '#Botswana', '#Tanzania', '#Canada', '#Australia'
];

// Regional campaigns — each maps a world region to its flagship
// betting site, the proof videos that showcase it, and the exact
// country hashtags appended to posts featuring those videos.
const REGIONAL_CAMPAIGNS = {
    europe: {
        region: 'Europe',
        site: 'Bet365',
        videos: ['bet365works.mp4'],
        tags: ['#UnitedKingdom', '#Germany', '#France', '#Spain', '#Italy', '#Netherlands', '#Portugal', '#Poland', '#Romania', '#Ireland', '#Europe']
    },
    west_africa: {
        region: 'Nigeria & Ghana',
        site: 'SportyBet',
        videos: ['sportybetworks.mp4', 'sportybet80000profit.mp4'],
        tags: ['#Nigeria', '#Ghana', '#Lagos', '#Accra', '#Abuja', '#Kumasi', '#SportyBetNigeria', '#SportyBetGhana']
    },
    asia_me: {
        region: 'Asia & Middle East',
        site: '1Win',
        videos: ['1winworks.mp4'],
        tags: ['#India', '#Pakistan', '#Bangladesh', '#UAE', '#Dubai', '#SaudiArabia', '#Philippines', '#Nepal', '#SriLanka', '#Malaysia', '#Qatar', '#Indonesia']
    },
    americas: {
        region: 'Americas',
        site: 'Stake',
        videos: ['stakeworks.mp4'],
        tags: ['#USA', '#Canada', '#Brazil', '#Mexico', '#Colombia', '#Argentina', '#Chile', '#Peru', '#Jamaica', '#StakeAviator']
    },
    southern_east_africa: {
        region: 'South Africa, Zambia & Africa',
        site: 'Betway',
        videos: ['betwayworks.mp4'],
        tags: ['#SouthAfrica', '#Zambia', '#Kenya', '#Tanzania', '#Uganda', '#Botswana', '#Zimbabwe', '#Namibia', '#Cameroon', '#Mozambique', '#Malawi', '#IvoryCoast']
    }
};

// Rotating conversion CTAs for promotional posts — every promo
// gets a clear next step with a trackable ?ref=telegram link.
const BOT_URL = 'https://avisignals.com/bot';
const PROMO_CTAS = [
    `🔑 Want non-stop predictions for YOUR site? Tap *Get Your Code* below 👇`,
    `🆓 New here? Tap *Free Trial* below for a 60-min bot session on today's site 👇`,
    `💎 Premium codes from $75 — 24h access on YOUR platform — buttons below 👇`,
    `🌍 Playing on a different site? There's a code for it — buttons below 👇`,
];

// Message types that get a random proof video follow-up (these used to
// carry a "watch the bot" link button — now the video is sent instead)
const VIDEO_FOLLOW_TYPES = new Set([
    'classy_promos', 'promos', 'free_trial', 'payment_promo',
    'plans_promo', 'win_results', 'celebration', 'fomo'
]);

// Message types that get the CTA + country-tag footer
const PROMO_TYPES = new Set([
    'classy_promos', 'promos', 'plans_promo', 'payment_promo',
    'free_trial', 'social_proof', 'site_promos', 'fomo'
]);

// Official main channel — where proof videos, win screenshots,
// code drops and polls go. Signals channel pushes viewers here.
const MAIN_CHANNEL_URL = 'https://t.me/AviSignalsAviatorPredictorBot';
const SIGNALS_CHANNEL_URL = 'https://t.me/avisignalspremium';
const SUPPORT_URL = 'https://t.me/avisignalshelp_bot';

// Rotating FOMO tail lines — appended under promo posts and video
// captions so non-buyers always feel like they're missing out.
// {{n}} is replaced with a plausible activity counter.
const FOMO_LINES = [
    `⏳ {{n}} codes activated in the last 24h — yours is still open.`,
    `🔥 This week's codes are moving fast — {{n}} members joined already.`,
    `👀 {{n}} members are in tonight's session right now. Watching or winning?`,
    `💎 Members who grabbed the code are already collecting — {{n}} wins claimed today.`,
    `⚡ Every round you skip, a member cashes. {{n}} activations and counting.`,
    `🏆 Today's winners already collected. Don't miss two sessions in a row.`,
];

// Countdown frame styles — each takes (secondsLeft, label) and
// renders a different visual countdown so drops/session timers
// don't always look the same.
const COUNTDOWN_STYLES = [
    (t, label) => {
        const filled = Math.min(5, Math.round((60 - t) / 12));
        return `🎁 *${label}* 🚀\n\n⏳ *T-${t} seconds…* ${'▰'.repeat(filled)}${'▱'.repeat(5 - filled)}\n\nGet ready — it lands the second the timer hits zero! ⚡`;
    },
    (t, label) => {
        const filled = Math.min(6, Math.round((60 - t) / 10));
        return `🚨 *${label}* 🚨\n\n🟥 ${'🟩'.repeat(filled)}${'⬜'.repeat(6 - filled)}\n\n⏱ *${t}s remaining* — stay close, don't blink! 👀`;
    },
    (t, label) => {
        const pct = Math.round(((60 - t) / 60) * 100);
        return `⏳ *${label}*\n\n` +
            `Progress: *${pct}%*\n` +
            `${'🔴'.repeat(Math.round(pct / 20))}${'⚪'.repeat(5 - Math.round(pct / 20))}\n\n` +
            `*${t} seconds* until it drops — be ready! 💥`;
    },
    (t, label) => {
        const icons = ['🔥', '💥', '⚡', '🎯', '💰'];
        const icon = icons[Math.floor(((60 - t) / 12) % icons.length)];
        return `${icon} *${label}* ${icon}\n\n⏰ Countdown: *00:${String(t).padStart(2, '0')}*\n\nSomething big is about to land — don't refresh, don't blink! 🚀`;
    },
];

const STATE_FILE = path.join(__dirname, 'marketingState.json');

class TelegramMarketingBot {
    constructor() {
        this.botToken = process.env.TELEGRAM_BOT_TOKEN;
        this.channelId = process.env.TELEGRAM_CHANNEL_ID || '-1002107223172';
        this.isRunning = false;
        this.messagePool = this.loadMessagePool();
        this.lastPostTime = 0;
        this.currentFlow = null;
        this.flowStep = 0;
        this.lastSignalTarget = null;
        this.lastSignalEntry = null;

        // Channel template rotation index (cycles through 0, 1, 2)
        this.channelTemplateIndex = 0;
        this.channelTemplates = [
            // Template 1: Global Reach & Available Countries
            `🚀 *AVIATOR PREDICTOR - NOW AVAILABLE GLOBALLY!* 🌍\n\nDid you know our AI-powered signals work across multiple countries with localized payment support? Stop losing and start winning today!\n\n✅ *Supported Regions & Currencies:*\n🇪🇺 Europe: Euro (€), GBP (£), PLN (zł), RON (lei), SEK (kr), TRY (₺)\n🌍 Middle East: AED, SAR, QAR\n🌎 Americas: USD ($), CAD (C$), BRL (R$), MXN ($), COP ($), CLP ($)\n🌍 Africa: KES (KSh), NGN (₦), ZAR (R), GHS (GH₵), TZS (TSh) ...and more!\n\n🎯 We sync directly with the Aviator algorithms in your region.\n🔒 Secure payments. 100% automated activation.\n\n👉 *Get your 24H Activation Code Now — buttons below* 👇\n\n#AviatorSignals #AviatorPredictor #MakeMoneyOnline #StakeAviator #1WinAviator`,

            // Template 2: Supported Betting Sites
            `🎰 *PLAY AVIATOR? WE SUPPORT YOUR FAVORITE SITE!* 🎰\n\nOur bot connects to the exact game environment of your betting platform to give you precise cash-out signals.\n\n✅ *Works Perfectly On:*\n🔸 Betano • Stake • 1xBet • SportyBet\n🔸 Unibet • LeoVegas • 888casino\n🔸 Pin-Up • Melbet • Betway • Roobet\n🔸 MozzartBet • Betika • BetWinner\n🔸 ...and over 30+ other global platforms!\n\nDon't bet blind. Let our AI do the heavy lifting. Pick your site, enter your activation code, and wait for the signal! 📈💸\n\n👉 *Choose your site & start winning — buttons below* 👇\n🔥 Join thousands of profitable players today.\n\n#AviatorSignals #AviatorPredictor #StakeAviator #1WinAviator #CrashGame`,

            // Template 3: Proof of Win / Urgency
            `💥 *BOOM!* Another massive 75x multiplier accurately predicted! 🎯\n\nUsers who activated their bot today are already swimming in profits. What are you waiting for?\n\n✅ Global Support (Europe, Middle East, Africa, Americas)\n✅ Works on Stake, Betano, 1xBet, Unibet & more!\n✅ Pay easily with Crypto — USDT (TRC20) or Bitcoin\n\n🔐 *Claim your code in 3 steps:*\n1️⃣ Tap *Get Code* below → pick site + plan → choose crypto\n2️⃣ Send USDT/BTC → submit your tx hash\n3️⃣ Admin verifies → code lands in your email ⚡\n\nStop guessing. Start predicting.\n👉 *Activate your bot — buttons below* 👇\n\n#AviatorSignals #AviatorPredictor #WinBig #CrashGame`
        ];

        // Image and video queues for fair rotation (no repeats until all used)
        this.imageQueues = {}; // Per-category image queues
        this.videoQueue = [];
        this.newVideoQueue = [];
        this.legacyVideoQueue = [];
        this.upsellVideoQueue = [];
        this.totalMessagesSent = 0;
        this.countryTagIndex = 0;
        this.regionalCampaignIndex = 0;
        this.regionalTagIndexes = {};
        this.freeTrialVideoIndex = 0;
        this.ctaIndex = 0;
        this.fomoIndex = 0;
        this.keyboardIndex = 0;

        // ====== VIDEO LIBRARIES — "mostly new, keep some old" (~80/20) ======
        // High-converting upsell/proof clips — bot working + big profits
        this.upsellVideoLibrary = [
            { file: 'botworking.mp4', category: 'demo', caption_type: 'profit_upsell_video' },
            { file: 'botworking2.mp4', category: 'demo', caption_type: 'profit_upsell_video' },
            { file: 'botrunning.mp4', category: 'demo', caption_type: 'profit_upsell_video' },
            { file: '1000eurosin1round.mp4', category: 'profit', caption_type: 'profit_upsell_video' },
            { file: '30000profit.mp4', category: 'profit', caption_type: 'profit_upsell_video' },
            { file: 'easyprofit.mp4', category: 'profit', caption_type: 'profit_upsell_video' },
            { file: 'morningprofit.mp4', category: 'profit', caption_type: 'profit_upsell_video' },
            { file: 'sportybet80000profit.mp4', category: 'profit', caption_type: 'profit_upsell_video' },
            { file: 'nightprofit.mp4', category: 'profit', caption_type: 'profit_upsell_video' }
        ];

        // Fresh content — upsell clips plus every site demo & tutorial
        this.newVideoLibrary = [
            ...this.upsellVideoLibrary,
            { file: 'howtogetcode.mp4', category: 'tutorial', caption_type: 'how_to_get_code_video' },
            { file: 'intro.mp4', category: 'tutorial', caption_type: 'intro_video' },
            { file: 'howitworks.mp4', category: 'tutorial', caption_type: 'tutorial_video' },
            { file: '1winworks.mp4', category: 'demo', caption_type: 'tutorial_video' },
            { file: '1xbetworks.mp4', category: 'demo', caption_type: 'bot_demo_video' },
            { file: 'bet365works.mp4', category: 'demo', caption_type: 'bot_demo_video' },
            { file: 'betwayworks.mp4', category: 'demo', caption_type: 'bot_demo_video' },
            { file: 'sportybetworks.mp4', category: 'demo', caption_type: 'bot_demo_video' },
            { file: 'stakeworks.mp4', category: 'demo', caption_type: 'bot_demo_video' },
            { file: 'hollywoodworks.mp4', category: 'demo', caption_type: 'bot_demo_video' },
            { file: 'mozzartworks.mp4', category: 'demo', caption_type: 'bot_demo_video' },
            { file: 'getfreecode.mp4', category: 'demo', caption_type: 'bot_demo_video' },
            { file: 'premiumchannel.mp4', category: 'tutorial', caption_type: 'tutorial_video' }
        ];

        // Legacy reels — kept in light rotation (~20% of video posts)
        this.legacyVideoLibrary = [
            { file: 'marketingluckno.mp4', category: 'motivational', caption_type: 'motivational_video' },
            { file: 'marketingvid2.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid3.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid4.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid5.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid6.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid7.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid8.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid9.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid10.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid11.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid12.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid13.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid14.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid15.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid16.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid17.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid18.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid19.mp4', category: 'marketing', caption_type: 'marketing_video' },
            { file: 'marketingvid20.mp4', category: 'marketing', caption_type: 'marketing_video' }
        ];

        // Combined library kept for compatibility (status counts, subclasses)
        this.videoLibrary = [...this.newVideoLibrary, ...this.legacyVideoLibrary];

        // Daily opener videos — 8 AM EAT post leads with today's clip
        this.dailyStartVideos = {
            0: { day: 'Sunday', file: 'sundayvid.mp4' },
            1: { day: 'Monday', file: 'mondaybotvid.mp4' },
            2: { day: 'Tuesday', file: 'tuesdayvid.mp4' },
            3: { day: 'Wednesday', file: 'wednesdayvid.mp4' },
            4: { day: 'Thursday', file: 'thursdayvid.mp4' },
            5: { day: 'Friday', file: 'fridayvid.mp4' },
            6: { day: 'Saturday', file: 'saturdayvid.mp4' }
        };

        // Night-close clips — 8 PM EAT post alternates strictly between these
        this.nightCloseVideos = ['nightvid.mp4', 'nightprofit.mp4'];

        // ====== ALL 36 IMAGES mapped to context categories ======
        this.imageLibrary = {
            // Win proof screenshots (for win_results, celebration)
            win_proof: [
                '1xbetshot1.jpg', '1wintzshot.jpg', 'betikawinshot1.jpg', 'withdrawalwinshot.jpg',
                'hollywithdraw1.jpg', 'popesshot.jpg', 'stakewithdr1.jpg', 'stakeusshot1.jpg', 'hollywoodshot2.jpg', 'hollywithdraw2.jpg', 'sportyngrshot1.jpg'
            ],
            // Bot/site screenshots (for promos, classy_promos)
            site_promo: [
                'avisignalsmainhome.jpg', 'hollywoodshot2.jpg',
                'screenshot1.jpeg', 'marketing.jpg', 'selectbsite.jpg'
            ],
            // Signal/prediction related (for signals, analysis_updates, signal_confirmations)
            signal_related: [
                'dailypredictions.jpg', 'stakeusshot1.jpg',
                'withdrawalwinshot.jpg', '1wintzshot.jpg',
                '1xbetshot1.jpg', 'hollywoodshot1.jpg', 'sportyngrshot1.jpg'
            ],
            // Free trial promo (for free trial messaging)
            free_trial: [
                'getfreetrial.jpg', 'entercode.jpg', 'hollywoodshot2.jpg', 'hollywithdraw2.jpg'
            ],
            // Payment related (for payment promos)
            payment: [
                '1xbetshot1.jpg', 'popesshot.jpg', 'hollywoodshot1.jpg',
                '1wintzshot.jpg', 'hollywoodshot2.jpg', 'hollywithdraw2.jpg', 'sportyngrshot1.jpg'
            ],
            // Hype / motivational (for hype, celebration)
            hype: [
                'withdrawalwinshot.jpg', 'hollywithdraw1.jpg', 'sportywithdr1.jpg',
                'popesshot.jpg', '1wintzshot.jpg', 'stakewithdr1.jpg', 'hollywoodshot1.jpg', 'hollywoodshot2.jpg', 'hollywithdraw2.jpg'
            ],
            // Feature showcase (for tips, promos)
            features: [
                'profitcalculator.jpg', 'profitcalculatorbase.jpg',
                'selectbsite.jpg', 'selectbettingsite.jpg', '1xbetshot1.jpg', 'betikawinshot1.jpg', 'popesshot.jpg', '1wintzshot.jpg', 'stakewithdr1.jpg',
                'securesiteentry.jpg', 'reviewexamples.jpg', 'hollywoodshot1.jpg', 'hollywoodshot2.jpg', 'hollywithdraw2.jpg', 'sportyngrshot1.jpg'
            ],
            // General marketing (fallback)
            general: [
                'marketing.jpg', 'marketingpic.jpg', 'hollywoodshot2.jpg', 'hollywithdraw2.jpg',
                'marketingpic2.jpg', 'stakeusshot1.jpg', 'betikawinshot1.jpg', 'popesshot.jpg',
                '1xbetshot1.jpg', '1wintzshot.jpg', 'hollywoodshot1.jpg', 'marketingpic3.jpg', 'marketingpic4.jpg', 'marketingpic5.jpg'
            ]
        };

        // Map message types to preferred image categories
        this.messageTypeToImageCategory = {
            'win_results': ['win_proof'],
            'celebration': ['win_proof', 'hype'],
            'signals': ['signal_related', 'win_proof'],
            'signal_confirmations': ['signal_related'],
            'analysis_updates': ['signal_related', 'features'],
            'hype': ['hype', 'win_proof', 'general'],
            'classy_promos': ['site_promo', 'general', 'features'],
            'promos': ['general', 'site_promo', 'features'],
            'tips': ['features', 'general'],
            'free_trial': ['free_trial', 'site_promo'],
            'payment_promo': ['payment', 'general'],
            'plans_promo': ['payment', 'site_promo', 'general'],
            'social_proof': ['win_proof', 'features'],
            'fomo': ['hype', 'win_proof']
        };

        // Define logical message flows
        this.messageFlows = {
            // Immediate Signal Flow (analysis -> immediate signal)
            immediateSignal: [
                { type: 'analysis_updates', weight: 1 },
                { type: 'signal_confirmations', weight: 1, delay: [0.25, 0.5] },
                { type: 'win_results', weight: 1, delay: [1.5, 2.5] },
                { type: 'celebration', weight: 0.7, delay: [0.5, 1] }
            ],

            // Immediate Cancellation Flow
            immediateCancellation: [
                { type: 'analysis_updates', weight: 1 },
                { type: 'cancelled_signals', weight: 1, delay: [0.33, 0.67] },
                { type: 'analysis_updates', weight: 1, delay: [1, 2] },
                { type: 'classy_promos', weight: 0.8, delay: [2, 3] }
            ],

            // Premium Signal Flow
            premiumSignal: [
                { type: 'hype', weight: 1 },
                { type: 'signal_confirmations', weight: 1, delay: [2, 4] },
                { type: 'win_results', weight: 1, delay: [1, 3] },
                { type: 'celebration', weight: 0.7, delay: [0.5, 1] }
            ],

            // Free Signal Flow
            freeSignal: [
                { type: 'analysis_updates', weight: 1 },
                { type: 'signals', weight: 1, delay: [1, 2] },
                { type: 'tips', weight: 0.8, delay: [2, 3] },
                { type: 'classy_promos', weight: 0.9, delay: [1, 2] }
            ],

            // Educational Flow
            educational: [
                { type: 'tips', weight: 1 },
                { type: 'classy_promos', weight: 0.7, delay: [1, 2] },
                { type: 'promos', weight: 0.8, delay: [1, 2] }
            ],

            // Celebration Flow
            celebration: [
                { type: 'celebration', weight: 1 },
                { type: 'hype', weight: 0.8, delay: [0.5, 1] },
                { type: 'classy_promos', weight: 0.9, delay: [1, 2] }
            ],

            // Video Flow (sends a random video from the full library)
            videoPost: [
                { type: 'video', weight: 1 },
                { type: 'classy_promos', weight: 0.8, delay: [3, 5] }
            ],

            // Profit Upsell Flow — big win-proof/bot-working clip with a
            // promo footer, then a FOMO follow-up
            profitUpsell: [
                { type: 'profit_upsell', weight: 1 },
                { type: 'fomo', weight: 0.6, delay: [1, 2] }
            ],

            // Site Demo Flow — sends the proof video matching today's
            // weekly site rotation ("watch it win on {site}")
            siteDemo: [
                { type: 'site_demo', weight: 1 },
                { type: 'fomo', weight: 0.7, delay: [2, 4] }
            ],

            // Intro Flow — the welcoming "meet the bot" clip for
            // new channel members
            introPost: [
                { type: 'intro_video', weight: 1 }
            ],

            // Regional Promo Flow — cycles Europe / West Africa /
            // Asia & Middle East / Americas / South-East Africa with
            // region-matched site videos and country hashtags
            regionalPromo: [
                { type: 'regional_video', weight: 1 },
                { type: 'fomo', weight: 0.5, delay: [1, 2] }
            ],

            // FOMO Flow — scarcity/missed-win hooks for non-buyers
            fomoPost: [
                { type: 'fomo', weight: 1 },
                { type: 'payment_promo', weight: 0.6, delay: [2, 4] }
            ],

            // Pure Marketing Flow
            marketing: [
                { type: 'classy_promos', weight: 1 },
                { type: 'promos', weight: 0.7, delay: [2, 4] }
            ],

            // Free Trial Promo Flow
            freeTrialPromo: [
                { type: 'free_trial', weight: 1 },
                { type: 'classy_promos', weight: 0.8, delay: [2, 3] }
            ],

            // Payment Promo Flow
            paymentPromo: [
                { type: 'payment_promo', weight: 1 },
                { type: 'promos', weight: 0.7, delay: [2, 3] }
            ],

            // Social Proof Flow
            socialProof: [
                { type: 'social_proof', weight: 1 },
                { type: 'classy_promos', weight: 0.9, delay: [2, 3] }
            ],

            // Plans Promo Flow (highlights the 3-tier pricing)
            plansPromo: [
                { type: 'plans_promo', weight: 1 },
                { type: 'payment_promo', weight: 0.7, delay: [2, 4] },
                { type: 'classy_promos', weight: 0.8, delay: [1, 2] }
            ]
        };

        this.personas = {
            bot: {
                name: "AviBot 🤖",
                categories: ['signals', 'cancelled_signals', 'analysis_updates', 'signal_confirmations', 'win_results'],
                emoji: "🤖"
            },
            trader: {
                name: "Pro Trader",
                categories: ['tips', 'hype', 'promos', 'betting_sites', 'classy_promos', 'free_trial', 'payment_promo', 'plans_promo', 'social_proof'],
                emoji: "💎"
            }
        };

        // Weekly Site & Video Rotation (EAT Timezone)
        this.weeklyRotation = {
            1: { site: '1xBet', video: '1xbetworks.mp4' },           // Monday
            2: { site: '1Win', video: '1winworks.mp4' },            // Tuesday
            3: { site: 'Betway', video: 'betwayworks.mp4' },        // Wednesday
            4: { site: 'SportyBet', video: 'sportybetworks.mp4' },  // Thursday
            5: { site: 'Stake', video: 'stakeworks.mp4' },          // Friday
            6: { site: 'Bet365', video: 'bet365works.mp4' },        // Saturday
            0: { site: 'Hollywoodbets', video: 'hollywoodworks.mp4' } // Sunday
        };
    }

    loadMessagePool() {
        try {
            const poolPath = path.join(__dirname, 'messagePool.json');
            const data = fs.readFileSync(poolPath, 'utf8');
            return JSON.parse(data);
        } catch (error) {
            console.error('Error loading message pool:', error);
            return {
                signals: ["🚀 Free Signal: Next round looking hot at x3.2 ✅"],
                tips: ["📊 Pro Tip: Always split stake between low (x2) and high (x10) odds."],
                promos: ["💜 Premium predictions — tap the buttons below 👇 ✅"]
            };
        }
    }

    randomFromArray(arr) {
        return arr[Math.floor(Math.random() * arr.length)];
    }

    processMessage(message, category = null) {
        const sites = ['Betika', 'Betsson', 'SportyBet', '1Win', 'Bet365', '1xBet', '22Bet', 'Betway', 'Melbet', 'Hollywoodbets', 'Parimatch', 'Stake'];
        const preferredSites = ['Betika', 'Betway', 'SportyBet', '1Win', 'Stake'];

        const siteList = Math.random() < 0.8 ? preferredSites : sites;
        const randomSite = this.randomFromArray(siteList);

        let processedMessage = message
            .replace(/{{site}}/g, randomSite)
            .replace(/{{link}}/g, 'classybetaviator.com')
            .replace(/{{accuracy}}/g, '100%');

        // Handle signal confirmation placeholders
        if (category === 'signal_confirmations') {
            const enterAt = (1.10 + Math.random() * 0.30).toFixed(2);
            const exitAt = (1.45 + Math.random() * 0.15).toFixed(2);

            this.lastSignalTarget = parseFloat(exitAt);
            this.lastSignalEntry = parseFloat(enterAt);

            processedMessage = processedMessage
                .replace(/{{enter_at}}/g, enterAt)
                .replace(/{{exit_at}}/g, exitAt);
        }

        // Handle win result placeholders
        if (category === 'win_results') {
            const targetExit = this.lastSignalTarget || (1.45 + Math.random() * 0.15);
            let result;
            const accuracyType = Math.random();

            if (accuracyType < 0.4) {
                result = targetExit.toFixed(2);
            } else if (accuracyType < 0.8) {
                const variance = (Math.random() - 0.5) * 0.10;
                result = Math.max(1.01, targetExit + variance).toFixed(2);
            } else {
                const bonus = 0.05 + Math.random() * 0.15;
                result = (targetExit + bonus).toFixed(2);
            }

            const wins = 3200 + Math.floor(Math.random() * 100);
            const accuracy = "100";

            let bonusType = '';
            if (parseFloat(result) >= 10) bonusType = '10X+';
            else if (parseFloat(result) >= 5) bonusType = '5X+';
            else if (parseFloat(result) >= 3) bonusType = '3X+';

            processedMessage = processedMessage
                .replace(/{{result}}/g, result)
                .replace(/{{target}}/g, targetExit.toFixed(2))
                .replace(/{{target}}/g, targetExit)
                .replace(/{{wins}}/g, wins)
                .replace(/{{losses}}/g, '0')
                .replace(/{{accuracy}}/g, accuracy)
                .replace(/{{bonus_type}}/g, bonusType);
        }

        // Handle live updates
        if (category === 'live_updates') {
            const roundNumber = Math.floor(Math.random() * 10000) + 1000;
            processedMessage = processedMessage.replace(/{{round}}/g, roundNumber);
        }

        // FOMO activity counters
        if (category === 'fomo' || processedMessage.includes('{{wins}}')) {
            const activityCount = 15 + Math.floor(Math.random() * 60);
            processedMessage = processedMessage.replace(/{{wins}}/g, activityCount);
        }

        // 15% chance to add admin contact for non-win messages
        if (category !== 'win_results' && Math.random() < 0.15) {
            processedMessage += '\n\n💬 Questions? Tap *Support* below 👇';
        }

        return processedMessage;
    }

    async testConnection() {
        if (process.env.TELEGRAM_DRY_RUN === '1') {
            console.log('🧪 [DRY-RUN] getMe — connection test bypassed');
            return true;
        }
        try {
            console.log('🔍 Testing Telegram connection...');
            const response = await fetch(`https://api.telegram.org/bot${this.botToken}/getMe`);
            const data = await response.json();

            if (data.ok) {
                console.log('✅ Bot connection successful:', data.result.username);
                return true;
            } else {
                console.error('❌ Bot connection failed:', data.description);
                return false;
            }
        } catch (error) {
            console.error('❌ Connection test error:', error.message);
            return false;
        }
    }

    async sendToChannel(messageData, buttons = null) {
        try {
            let finalMessage;
            if (typeof messageData === 'string') {
                finalMessage = messageData;
            } else {
                finalMessage = messageData.message;
                if (messageData.category !== 'signals' && messageData.persona) {
                    finalMessage += `\n\n${messageData.persona.emoji} ${messageData.persona.name}`;
                }
            }

            // Escape bot username underscore for Markdown so it doesn't break entity parsing
            finalMessage = (finalMessage || '').replace(/avisignalshelp_bot/g, 'avisignalshelp\\_bot');

            if (process.env.TELEGRAM_DRY_RUN === '1') {
                console.log(`🧪 [DRY-RUN] sendMessage → ${finalMessage.slice(0, 400).replace(/\n/g, ' ⏎ ')}`);
                this.totalMessagesSent++;
                return true;
            }

            const url = `https://api.telegram.org/bot${this.botToken}/sendMessage`;
            const payload = {
                chat_id: this.channelId,
                text: finalMessage,
                parse_mode: 'Markdown',
                disable_web_page_preview: false
            };
            if (buttons) payload.reply_markup = buttons;

            const response = await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            const result = await response.json();

            if (result.ok) {
                console.log('✅ Message sent successfully');
                this.totalMessagesSent++;
                return true;
            }

            // Automatic fallback if Telegram Markdown parser fails
            if (result.description && result.description.toLowerCase().includes('parse')) {
                console.warn('⚠️ Telegram markdown parse error, retrying without parse_mode');
                delete payload.parse_mode;
                payload.text = finalMessage.replace(/[*_`\[\]]/g, '');
                const retryRes = await fetch(url, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                const retryResult = await retryRes.json();
                if (retryResult.ok) {
                    console.log('✅ Message sent successfully on plain-text fallback');
                    this.totalMessagesSent++;
                    return true;
                }
            }

            console.error('❌ Failed to send message:', result.description);
            return false;
        } catch (error) {
            console.error('❌ Error sending message:', error);
            return false;
        }
    }

    async sendImageToChannel(imagePath, caption, buttons = null) {
        try {
            const FormData = require('form-data');
            const safeCaption = (caption || '').replace(/avisignalshelp_bot/g, 'avisignalshelp\\_bot');

            if (process.env.TELEGRAM_DRY_RUN === '1') {
                console.log(`🧪 [DRY-RUN] sendPhoto(${path.basename(imagePath)}) → ${safeCaption.slice(0, 300).replace(/\n/g, ' ⏎ ')}`);
                this.totalMessagesSent++;
                return true;
            }

            const form = new FormData();
            form.append('chat_id', this.channelId);
            form.append('photo', fs.createReadStream(imagePath));
            form.append('caption', safeCaption);
            form.append('parse_mode', 'Markdown');
            if (buttons) form.append('reply_markup', JSON.stringify(buttons));

            const url = `https://api.telegram.org/bot${this.botToken}/sendPhoto`;
            const response = await fetch(url, {
                method: 'POST',
                body: form
            });

            const result = await response.json();

            if (result.ok) {
                console.log('✅ Image sent successfully');
                this.totalMessagesSent++;
                return true;
            }

            // Automatic fallback if Markdown parse fails
            if (result.description && result.description.toLowerCase().includes('parse')) {
                console.warn('⚠️ Image caption markdown parse error, retrying without parse_mode');
                const retryForm = new FormData();
                retryForm.append('chat_id', this.channelId);
                retryForm.append('photo', fs.createReadStream(imagePath));
                retryForm.append('caption', safeCaption.replace(/[*_`\[\]]/g, ''));
                const retryRes = await fetch(url, { method: 'POST', body: retryForm });
                const retryJson = await retryRes.json();
                if (retryJson.ok) {
                    console.log('✅ Image sent successfully on plain-text fallback');
                    this.totalMessagesSent++;
                    return true;
                }
            }

            console.error('❌ Failed to send image:', result.description);
            return false;
        } catch (error) {
            console.error('❌ Error sending image:', error);
            return false;
        }
    }

    async sendVideoToChannel(videoPath, caption, buttons = null) {
        try {
            const FormData = require('form-data');
            const safeCaption = (caption || '').replace(/avisignalshelp_bot/g, 'avisignalshelp\\_bot');

            if (process.env.TELEGRAM_DRY_RUN === '1') {
                console.log(`🧪 [DRY-RUN] sendVideo(${path.basename(videoPath)}) → ${safeCaption.slice(0, 300).replace(/\n/g, ' ⏎ ')}`);
                this.totalMessagesSent++;
                return true;
            }

            const form = new FormData();
            form.append('chat_id', this.channelId);
            form.append('video', fs.createReadStream(videoPath));
            form.append('caption', safeCaption);
            form.append('parse_mode', 'Markdown');
            if (buttons) form.append('reply_markup', JSON.stringify(buttons));

            const url = `https://api.telegram.org/bot${this.botToken}/sendVideo`;
            const response = await fetch(url, {
                method: 'POST',
                body: form
            });

            const result = await response.json();

            if (result.ok) {
                console.log('✅ Video sent successfully');
                this.totalMessagesSent++;
                return true;
            }

            // Automatic fallback if Markdown parse fails
            if (result.description && result.description.toLowerCase().includes('parse')) {
                console.warn('⚠️ Video caption markdown parse error, retrying without parse_mode');
                const retryForm = new FormData();
                retryForm.append('chat_id', this.channelId);
                retryForm.append('video', fs.createReadStream(videoPath));
                retryForm.append('caption', safeCaption.replace(/[*_`\[\]]/g, ''));
                const retryRes = await fetch(url, { method: 'POST', body: retryForm });
                const retryJson = await retryRes.json();
                if (retryJson.ok) {
                    console.log('✅ Video sent successfully on plain-text fallback');
                    this.totalMessagesSent++;
                    return true;
                }
            }

            console.error('❌ Failed to send video:', result.description);
            return false;
        } catch (error) {
            console.error('❌ Error sending video:', error);
            return false;
        }
    }

    // ====== CONTEXT-AWARE IMAGE SELECTION ======
    getImageForCategory(messageType) {
        try {
            const imagesDir = path.join(__dirname, 'images');
            const preferredCategories = this.messageTypeToImageCategory[messageType] || ['general'];

            // Try each preferred category in order
            for (const category of preferredCategories) {
                const categoryImages = this.imageLibrary[category];
                if (!categoryImages || categoryImages.length === 0) continue;

                // Initialize queue for this category if needed
                if (!this.imageQueues[category] || this.imageQueues[category].length === 0) {
                    this.imageQueues[category] = [...categoryImages].sort(() => Math.random() - 0.5);
                }

                // Verify the file exists before returning
                const nextImage = this.imageQueues[category].shift();
                const imagePath = path.join(imagesDir, nextImage);
                if (fs.existsSync(imagePath)) {
                    console.log(`📸 Selected image: ${nextImage} (category: ${category}) for ${messageType}`);
                    return imagePath;
                }
            }

            // Fallback: pick any available image from general
            const generalImages = this.imageLibrary.general || [];
            if (generalImages.length > 0) {
                const fallback = this.randomFromArray(generalImages);
                const fallbackPath = path.join(imagesDir, fallback);
                if (fs.existsSync(fallbackPath)) return fallbackPath;
            }

            return null;
        } catch (error) {
            console.error('❌ Error getting image for category:', error);
            return null;
        }
    }

    // ====== EAT DATE HELPERS (Africa/Nairobi = UTC+3, no DST) ======
    getEATNow() {
        return new Date(Date.now() + 3 * 60 * 60 * 1000);
    }

    getEATDayOfWeek() {
        return this.getEATNow().getUTCDay(); // 0 = Sunday .. 6 = Saturday
    }

    getEATDayName() {
        return ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][this.getEATDayOfWeek()];
    }

    getEATDayOfYear() {
        const now = this.getEATNow();
        const startOfYear = Date.UTC(now.getUTCFullYear(), 0, 0);
        return Math.floor((now.getTime() - startOfYear) / 86400000);
    }

    // ====== NIGHT-CLOSE VIDEO — strict alternation via persisted state ======
    getNextNightCloseVideo() {
        // Keyed per channel so the main bot and agent bot each alternate
        // strictly night-after-night instead of sharing one counter.
        const stateKey = 'nightVideoIndex_' + (this.channelId || 'main');
        const state = this.loadMarketingState();
        const idx = (typeof state[stateKey] === 'number')
            ? state[stateKey]
            : (this.getEATDayOfYear() % 2);
        const file = this.nightCloseVideos[idx % 2];
        this.saveMarketingState({ [stateKey]: (idx + 1) % 2 });
        return file;
    }

    // ====== VIDEO SELECTION (~80% new library / ~20% legacy reels) ======
    drawFromVideoQueue(queueName, library) {
        if (!Array.isArray(this[queueName]) || this[queueName].length === 0) {
            this[queueName] = [...library].sort(() => Math.random() - 0.5);
            console.log(`🔄 ${queueName} refilled and shuffled`);
        }
        return this[queueName].shift();
    }

    getNextVideo() {
        try {
            const preferNew = Math.random() < 0.8;
            const order = preferNew
                ? [['newVideoQueue', this.newVideoLibrary], ['legacyVideoQueue', this.legacyVideoLibrary]]
                : [['legacyVideoQueue', this.legacyVideoLibrary], ['newVideoQueue', this.newVideoLibrary]];

            for (const [queueName, library] of order) {
                for (let tries = 0; tries < library.length; tries++) {
                    const videoEntry = this.drawFromVideoQueue(queueName, library);
                    if (!videoEntry) break;
                    const videoPath = path.join(__dirname, videoEntry.file);
                    if (fs.existsSync(videoPath)) {
                        console.log(`🎥 Selected video: ${videoEntry.file} (${videoEntry.category})`);
                        return videoEntry;
                    }
                    console.warn(`⚠️ Video file not found: ${videoEntry.file}, skipping...`);
                }
            }
            return null;
        } catch (error) {
            console.error('❌ Error getting next video:', error);
            return null;
        }
    }

    // ====== UPSELL VIDEO SELECTION (non-repeating shuffled queue) ======
    getNextUpsellVideo() {
        try {
            for (let tries = 0; tries < this.upsellVideoLibrary.length; tries++) {
                const videoEntry = this.drawFromVideoQueue('upsellVideoQueue', this.upsellVideoLibrary);
                if (!videoEntry) return null;
                const videoPath = path.join(__dirname, videoEntry.file);
                if (fs.existsSync(videoPath)) {
                    console.log(`🎥 Selected upsell video: ${videoEntry.file}`);
                    return videoEntry;
                }
                console.warn(`⚠️ Upsell video file not found: ${videoEntry.file}, skipping...`);
            }
            return null;
        } catch (error) {
            console.error('❌ Error getting upsell video:', error);
            return null;
        }
    }

    // ====== RAW MESSAGE SEND — returns Telegram result incl. message_id ======
    // Used by the animated code drop, which needs the message_id to edit it.
    async sendChannelMessageRaw(text, buttons = null) {
        try {
            const safeText = (text || '').replace(/avisignalshelp_bot/g, 'avisignalshelp\\_bot');
            const payload = { chat_id: this.channelId, text: safeText, parse_mode: 'Markdown' };
            if (buttons) payload.reply_markup = buttons;

            if (process.env.TELEGRAM_DRY_RUN === '1') {
                console.log(`🧪 [DRY-RUN] sendMessage → ${safeText.slice(0, 300).replace(/\n/g, ' ⏎ ')}`);
                this.totalMessagesSent++;
                return { ok: true, result: { message_id: Date.now() % 100000 } };
            }

            const res = await fetch(`https://api.telegram.org/bot${this.botToken}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const result = await res.json();
            if (!result.ok) console.error('❌ sendMessage failed:', result.description);
            else { this.totalMessagesSent++; }
            return result;
        } catch (e) {
            console.error('❌ sendChannelMessageRaw error:', e.message);
            return null;
        }
    }

    // ====== MESSAGE EDIT — powers the live countdown ======
    async editChannelMessage(messageId, text, buttons = null) {
        try {
            const safeText = (text || '').replace(/avisignalshelp_bot/g, 'avisignalshelp\\_bot');
            const payload = {
                chat_id: this.channelId,
                message_id: messageId,
                text: safeText,
                parse_mode: 'Markdown'
            };
            if (buttons) payload.reply_markup = buttons;

            if (process.env.TELEGRAM_DRY_RUN === '1') {
                console.log(`🧪 [DRY-RUN] editMessageText(${messageId}) → ${safeText.slice(0, 300).replace(/\n/g, ' ⏎ ')}`);
                return { ok: true };
            }

            const res = await fetch(`https://api.telegram.org/bot${this.botToken}/editMessageText`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const result = await res.json();
            if (!result.ok) console.warn('⚠️ editMessageText failed:', result.description);
            return result;
        } catch (e) {
            console.warn('⚠️ editChannelMessage error:', e.message);
            return null;
        }
    }

    // ====== COUNTRY TAGS + CTA FOOTER ======
    getCountryTags() {
        const tags = [];
        for (let i = 0; i < 4; i++) {
            tags.push(COUNTRY_TAGS[this.countryTagIndex % COUNTRY_TAGS.length]);
            this.countryTagIndex++;
        }
        return tags.join(' ');
    }

    // ====== REGIONAL CAMPAIGNS ======
    // Match a video file to its regional campaign (or null).
    getRegionalCampaignForVideo(videoFile) {
        if (!videoFile) return null;
        for (const key of Object.keys(REGIONAL_CAMPAIGNS)) {
            const campaign = REGIONAL_CAMPAIGNS[key];
            if (campaign.videos.includes(videoFile)) {
                return Object.assign({ key }, campaign);
            }
        }
        return null;
    }

    // Rotating 4 hashtags scoped to the video's region — falls back
    // to the global country tag rotation for non-regional videos.
    getRegionalTagsForVideo(videoFile, count = 4) {
        const campaign = this.getRegionalCampaignForVideo(videoFile);
        if (!campaign) return this.getCountryTags();
        const idx = this.regionalTagIndexes[campaign.key] || 0;
        const tags = [];
        for (let i = 0; i < count; i++) {
            tags.push(campaign.tags[(idx + i) % campaign.tags.length]);
        }
        this.regionalTagIndexes[campaign.key] = idx + count;
        return tags.join(' ');
    }

    // Cycles through all 5 regional campaigns in order and picks a
    // video that actually exists on disk (bounded loop).
    getNextRegionalCampaign() {
        const keys = Object.keys(REGIONAL_CAMPAIGNS);
        for (let tries = 0; tries < keys.length; tries++) {
            const key = keys[this.regionalCampaignIndex % keys.length];
            this.regionalCampaignIndex++;
            const campaign = Object.assign({ key }, REGIONAL_CAMPAIGNS[key]);
            for (const file of campaign.videos) {
                if (fs.existsSync(path.join(__dirname, file))) {
                    return Object.assign({ videoFile: file }, campaign);
                }
            }
            console.warn(`⚠️ No video on disk for regional campaign ${key}, skipping...`);
        }
        return null;
    }

    getPromoFooter(videoFile = null) {
        const cta = PROMO_CTAS[this.ctaIndex % PROMO_CTAS.length];
        this.ctaIndex++;
        const tags = videoFile ? this.getRegionalTagsForVideo(videoFile) : this.getCountryTags();
        return `${cta}\n\n${tags}`;
    }

    // ====== FOMO TAIL LINE ======
    // Rotating scarcity/missed-win hook appended under promo posts
    // and video captions — non-buyers should always feel left out.
    getFomoLine() {
        const line = FOMO_LINES[this.fomoIndex % FOMO_LINES.length];
        this.fomoIndex++;
        const activityCount = 15 + Math.floor(Math.random() * 60);
        return line.replace(/{{n}}/g, activityCount);
    }

    // ====== INLINE LINK BUTTONS ======
    // "Animated links": every promo post/media gets tappable URL
    // buttons (Get Code / Free Trial / Join Channel / Support).
    getPromoKeyboard() {
        const layouts = [
            [
                [{ text: '🚀 Get Your Code', url: `${BOT_URL}?ref=telegram` }, { text: '🎁 Free 60-Min Trial', url: `${BOT_URL}?ref=telegram` }],
                [{ text: '📡 Join Signals Channel', url: SIGNALS_CHANNEL_URL }, { text: '💬 Support', url: SUPPORT_URL }],
            ],
            [
                [{ text: '🔑 Unlock Premium — from $75', url: `${BOT_URL}?ref=telegram` }],
                [{ text: '🎁 Free Trial', url: `${BOT_URL}?ref=telegram` }, { text: '💬 Support', url: SUPPORT_URL }],
            ],
            [
                [{ text: '🚀 Activate Now', url: `${BOT_URL}?ref=telegram` }],
                [{ text: '📡 Signals Channel', url: SIGNALS_CHANNEL_URL }, { text: '💬 Talk to Admin', url: SUPPORT_URL }],
            ],
        ];
        const kb = { inline_keyboard: layouts[this.keyboardIndex % layouts.length] };
        this.keyboardIndex++;
        return kb;
    }

    // ====== RANDOM PROOF VIDEO ======
    // Replaces the old "watch the bot win" link button — posts one upsell
    // video (bot working / big profit) with a promo caption after promo posts.
    async sendRandomProofVideo() {
        const videoEntry = this.getNextUpsellVideo();
        if (!videoEntry) return false;
        const videoPath = path.join(__dirname, videoEntry.file);
        if (!fs.existsSync(videoPath)) return false;
        const captionPool = this.messagePool['profit_upsell_video'] || [
            `🎥 *The bot in action* — this is what members see every session 🤖`,
        ];
        let caption = this.processMessage(this.randomFromArray(captionPool), 'profit_upsell_video');
        if (caption.length < 700) caption += `\n\n${this.getPromoFooter(videoEntry.file)}`;
        if (caption.length < 850) caption += `\n${this.getFomoLine()}`;
        return await this.sendVideoToChannel(videoPath, caption, this.getPromoKeyboard());
    }

    // ====== DICE / LUCK ANIMATION ======
    // Telegram's native animated dice — dropped after code reveals
    // and occasionally after hype/celebration posts.
    async sendChannelDice(emoji = '🎲') {
        try {
            if (process.env.TELEGRAM_DRY_RUN === '1') {
                console.log(`🧪 [DRY-RUN] sendDice(${emoji})`);
                return true;
            }
            const res = await fetch(`https://api.telegram.org/bot${this.botToken}/sendDice`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ chat_id: this.channelId, emoji })
            });
            const result = await res.json();
            if (!result.ok) console.warn('⚠️ sendDice failed:', result.description);
            return result.ok;
        } catch (e) {
            console.warn('⚠️ sendChannelDice error:', e.message);
            return false;
        }
    }

    // ====== PERSISTED MARKETING STATE ======
    // Remembers the last post time so a server restart doesn't
    // re-fire the "startup post" when we just posted minutes ago.
    loadMarketingState() {
        try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); }
        catch (_) { return {}; }
    }

    saveMarketingState(patch) {
        const state = Object.assign(this.loadMarketingState(), patch);
        try { fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2)); }
        catch (e) { console.warn('⚠️ Marketing state save failed:', e.message); }
    }

    // ============================================================
    // ANIMATED FREE-CODE DROP
    // One countdown message, edited every ~10s through the final
    // minute, then a final edit reveals today's FREE TRIAL code
    // (for today's actual trial site) + how-to video + poll.
    // Never reveals a paid daily code publicly.
    // ============================================================
    async runAnimatedCodeDrop() {
        try {
            console.log('🎁 Starting animated free-code drop...');

            // Resolve today's trial site + its freeTrial code
            const { getTodaySite } = require('../services/trialSite');
            const today = getTodaySite();
            const siteName = today.site?.displayName || today.site?.name || 'ClassyBet';

            const codesPath = path.join(__dirname, '..', 'activation_codes.json');
            let freeCode = null;
            try {
                const codes = JSON.parse(fs.readFileSync(codesPath, 'utf8'));
                freeCode = codes[today.key]?.freeTrial
                    || codes.classybet?.freeTrial
                    || codes.jetbet?.freeTrial
                    || null;
            } catch (e) {
                console.error('❌ Could not read activation codes:', e.message);
            }
            if (!freeCode) {
                console.error('❌ No freeTrial code found in activation_codes.json — aborting drop');
                return false;
            }

            const sleep = ms => new Promise(r => setTimeout(r, ms));
            const style = this.randomFromArray(COUNTDOWN_STYLES);
            const frameText = (t) => style(t, `FREE ${siteName.toUpperCase()} CODE DROP INCOMING!`);

            // Send the countdown message, then edit it each ~10s
            const sent = await this.sendChannelMessageRaw(frameText(60));
            const messageId = sent?.result?.message_id;

            for (const t of [50, 40, 30, 20, 10]) {
                await sleep(10000);
                if (!this.isRunning) return false;
                if (messageId) await this.editChannelMessage(messageId, frameText(t));
                else await this.sendChannelMessageRaw(frameText(t));
            }
            await sleep(10000);
            if (!this.isRunning) return false;

            // Final edit — reveal the FREE TRIAL code
            const reveal =
                `🏆 *FREE TRIAL CODE — ${siteName.toUpperCase()}* 🎁\n\n` +
                `🔑 Code: \`${freeCode}\`\n\n` +
                `✅ Works on *${siteName}* — today's free trial site\n` +
                `👉 Activate it now — tap *Get Your Code* below 👇\n\n` +
                `💎 Playing on a different site? Premium codes unlock non-stop signals on YOUR platform — from $75.`;
            if (messageId) await this.editChannelMessage(messageId, reveal, this.getPromoKeyboard());
            else await this.sendChannelMessageRaw(reveal, this.getPromoKeyboard());

            // How-to-redeem video + giveaway poll + lucky dice
            const videoPath = path.join(__dirname, 'getfreecode.mp4');
            if (fs.existsSync(videoPath)) {
                await this.sendVideoToChannel(videoPath,
                    `🎥 *How to redeem your FREE code* — takes under a minute!\n\n👉 Tap the buttons below 👇`,
                    this.getPromoKeyboard());
            }
            try {
                const { sendGiveawayPoll } = require('../Agent/telegramAgent');
                await sendGiveawayPoll();
            } catch (e) {
                console.warn('⚠️ Giveaway poll failed:', e.message);
            }
            await this.sendChannelDice('🎯');

            this.saveMarketingState({ lastDropDate: today.date, lastDropAt: new Date().toISOString() });
            console.log(`✅ Animated code drop complete — ${siteName} freeTrial code revealed`);
            return true;
        } catch (e) {
            console.error('❌ Animated code drop error:', e);
            return false;
        }
    }

    async sendTestMessage() {
        const message = "🧪 Test message from AviSignals Marketing Bot";
        return await this.sendToChannel(message);
    }

    async sendMarketingPost() {
        try {
            // NO daily limits — send signals freely

            // Check if we're in the middle of a flow sequence
            if (this.currentFlow && this.flowStep < this.messageFlows[this.currentFlow].length) {
                return await this.continueCurrentFlow();
            }

            // Start a new flow sequence
            return await this.startNewFlow();
        } catch (error) {
            console.error('❌ Error sending marketing post:', error);
            return false;
        }
    }

    startNewFlow() {
        const random = Math.random();
        let selectedFlow;

        // Flow selection weights — video-led flows lead: videoPost 0.14 +
        // regionalPromo 0.12 + introPost 0.08 + profitUpsell 0.12 +
        // siteDemo 0.06 = 52% of posts lead with video.
        // freeTrialPromo boosted to 8% — the budget-friendly
        // "start free, build profits, upgrade later" funnel converts
        // hesitant members into code buyers.
        if (random < 0.14) {
            selectedFlow = 'videoPost';
        } else if (random < 0.26) {
            selectedFlow = 'regionalPromo';
        } else if (random < 0.34) {
            selectedFlow = 'introPost';
        } else if (random < 0.46) {
            selectedFlow = 'profitUpsell';
        } else if (random < 0.52) {
            selectedFlow = 'siteDemo';
        } else if (random < 0.594) {
            selectedFlow = 'immediateSignal';
        } else if (random < 0.649) {
            selectedFlow = 'immediateCancellation';
        } else if (random < 0.704) {
            selectedFlow = 'premiumSignal';
        } else if (random < 0.750) {
            selectedFlow = 'freeSignal';
        } else if (random < 0.796) {
            selectedFlow = 'educational';
        } else if (random < 0.842) {
            selectedFlow = 'celebration';
        } else if (random < 0.888) {
            selectedFlow = 'marketing';
        } else if (random < 0.968) {
            selectedFlow = 'freeTrialPromo';
        } else if (random < 0.980) {
            selectedFlow = 'paymentPromo';
        } else if (random < 0.990) {
            selectedFlow = 'plansPromo';
        } else if (random < 0.997) {
            selectedFlow = 'fomoPost';
        } else {
            selectedFlow = 'socialProof';
        }

        console.log(`🎯 Starting new flow: ${selectedFlow} (message #${this.totalMessagesSent + 1})`);
        this.currentFlow = selectedFlow;
        this.flowStep = 0;

        return this.executeCurrentFlowStep();
    }

    async continueCurrentFlow() {
        console.log(`📈 Continuing ${this.currentFlow} flow - Step ${this.flowStep + 1}`);
        return await this.executeCurrentFlowStep();
    }

    async executeCurrentFlowStep() {
        const flow = this.messageFlows[this.currentFlow];
        const currentStep = flow[this.flowStep];

        // Check if we should execute this step based on weight
        if (Math.random() > currentStep.weight) {
            console.log(`⏭️ Skipping step ${this.flowStep} due to weight probability`);
            this.flowStep++;
            if (this.flowStep < flow.length) {
                setTimeout(() => this.executeCurrentFlowStep(), 1000);
                return true;
            } else {
                return await this.completeFlow();
            }
        }

        // Send the message for this step
        const success = await this.sendMessageForType(currentStep.type);

        // Schedule next step if there is one
        this.flowStep++;
        if (this.flowStep < flow.length) {
            const nextStep = flow[this.flowStep];
            if (nextStep.delay) {
                const delayMinutes = nextStep.delay[0] + Math.random() * (nextStep.delay[1] - nextStep.delay[0]);
                const delayMs = delayMinutes * 60 * 1000;

                console.log(`⏰ Next step in ${delayMinutes.toFixed(1)} minutes`);
                setTimeout(() => {
                    if (this.isRunning) {
                        this.continueCurrentFlow();
                    }
                }, delayMs);
            }
        } else {
            await this.completeFlow();
        }

        if (success) {
            this.lastPostTime = Date.now();
            this.saveMarketingState({ lastPostTime: this.lastPostTime });
        }
        return success;
    }

    async completeFlow() {
        console.log(`✅ Completed ${this.currentFlow} flow`);
        this.currentFlow = null;
        this.flowStep = 0;
        // Next post scheduled by the main interval loop
    }

    async sendMessageForType(messageType) {
        try {
            // ====== VIDEO TYPE — Uses the full 18-video library ======
            if (messageType === 'video') {
                const videoEntry = this.getNextVideo();
                if (!videoEntry) {
                    console.warn('⚠️ No video available, sending text instead');
                    return await this.sendMessageForType('classy_promos');
                }

                const videoPath = path.join(__dirname, videoEntry.file);

                // Get caption based on video category
                const captionPool = this.messagePool[videoEntry.caption_type] || this.messagePool['marketing_video'] || [
                    "🎥 Watch and learn how to WIN BIG! 🚀\n\n💎 Premium signals — buttons below 👇\n🆓 FREE TRIAL available now!"
                ];
                let caption = this.processMessage(this.randomFromArray(captionPool), videoEntry.caption_type);
                // Rotating CTA + region-matched country tags on video promos (1024-char caption limit)
                if (caption.length < 700) caption += `\n\n${this.getPromoFooter(videoEntry.file)}`;
                if (caption.length < 850) caption += `\n${this.getFomoLine()}`;

                console.log(`🎥 Sending video: ${videoEntry.file} (${videoEntry.category})`);
                return await this.sendVideoToChannel(videoPath, caption, this.getPromoKeyboard());
            }

            // ====== PROFIT UPSELL — bot-working/big-profit clip + promo ======
            if (messageType === 'profit_upsell') {
                const videoEntry = this.getNextUpsellVideo();
                if (!videoEntry) {
                    console.warn('⚠️ No upsell video available, sending text instead');
                    return await this.sendMessageForType('classy_promos');
                }

                const videoPath = path.join(__dirname, videoEntry.file);
                const captionPool = this.messagePool['profit_upsell_video'] || this.messagePool['marketing_video'] || [
                    "🎥 Watch the bot collect real profits! 🚀\n\n💎 Premium signals — buttons below 👇"
                ];
                let caption = this.processMessage(this.randomFromArray(captionPool), 'profit_upsell_video');
                if (caption.length < 700) caption += `\n\n${this.getPromoFooter(videoEntry.file)}`;
                if (caption.length < 850) caption += `\n${this.getFomoLine()}`;

                console.log(`🎥 Sending profit upsell video: ${videoEntry.file}`);
                return await this.sendVideoToChannel(videoPath, caption, this.getPromoKeyboard());
            }

            // ====== SITE DEMO — proof video matching today's site ======
            if (messageType === 'site_demo') {
                const today = this.getEATDayOfWeek();
                const rotation = this.weeklyRotation[today] || this.weeklyRotation[1];
                const demoPath = path.join(__dirname, rotation.video);

                let videoEntry = null;
                if (fs.existsSync(demoPath)) {
                    videoEntry = { file: rotation.video, category: 'demo' };
                } else {
                    videoEntry = this.getNextVideo(); // fallback: any library video
                }
                if (!videoEntry) return await this.sendMessageForType('classy_promos');

                let caption = `🎥 *AviSignals working LIVE on ${rotation.site}!* 🏆\n\n` +
                    `Watch the bot call real rounds on ${rotation.site} — exact predictions, real cashouts. ` +
                    `A premium code locks the same signals to YOUR platform.\n\n` +
                    `${this.getPromoFooter(rotation.video)}`;
                if (caption.length < 850) caption += `\n${this.getFomoLine()}`;

                console.log(`🎥 Sending site demo: ${videoEntry.file} (${rotation.site})`);
                return await this.sendVideoToChannel(path.join(__dirname, videoEntry.file), caption, this.getPromoKeyboard());
            }

            // ====== INTRO VIDEO — welcoming "meet the bot" clip ======
            if (messageType === 'intro_video') {
                const introPath = path.join(__dirname, 'intro.mp4');
                if (!fs.existsSync(introPath)) {
                    console.warn('⚠️ intro.mp4 not found, sending text instead');
                    return await this.sendMessageForType('classy_promos');
                }

                const captionPool = this.messagePool['intro_video'] || this.messagePool['how_to_get_code_video'] || [
                    "🤖 *Meet the AviSignals Bot!* 🚀\n\n👉 Get your code — buttons below 👇"
                ];
                let caption = this.processMessage(this.randomFromArray(captionPool), 'intro_video');
                // Rotating CTA + FOMO hook (1024-char caption limit)
                if (caption.length < 700) caption += `\n\n${this.getPromoFooter()}`;
                if (caption.length < 850) caption += `\n${this.getFomoLine()}`;

                console.log(`🎥 Sending intro video: intro.mp4`);
                return await this.sendVideoToChannel(introPath, caption, this.getPromoKeyboard());
            }

            // ====== REGIONAL VIDEO — region-matched site clip + tags ======
            if (messageType === 'regional_video') {
                const campaign = this.getNextRegionalCampaign();
                if (!campaign) {
                    console.warn('⚠️ No regional video available, sending text instead');
                    return await this.sendMessageForType('classy_promos');
                }

                const videoPath = path.join(__dirname, campaign.videoFile);
                const captionPool = this.messagePool['regional_video'] || this.messagePool['marketing_video'] || [
                    "🌍 *AviSignals dominating {REGION}!* 🚀\n\nWatch the bot win on {SITE} — code holders get this daily.\n\n👉 Buttons below 👇"
                ];
                let caption = this.processMessage(
                    this.randomFromArray(captionPool)
                        .replace(/\{REGION\}/g, campaign.region)
                        .replace(/\{SITE\}/g, campaign.site),
                    'regional_video'
                );
                // Regional footer carries this exact region's country tags
                if (caption.length < 700) caption += `\n\n${this.getPromoFooter(campaign.videoFile)}`;
                if (caption.length < 850) caption += `\n${this.getFomoLine()}`;

                console.log(`🌍 Sending regional video: ${campaign.videoFile} (${campaign.region})`);
                return await this.sendVideoToChannel(videoPath, caption, this.getPromoKeyboard());
            }

            // ====== FREE TRIAL — alternates freetrialvid/getfreecode clips ======
            if (messageType === 'free_trial') {
                const trialVideos = ['freetrialvid.mp4', 'getfreecode.mp4'];
                let chosenFile = null;
                for (let tries = 0; tries < trialVideos.length; tries++) {
                    const file = trialVideos[(this.freeTrialVideoIndex + tries) % trialVideos.length];
                    if (fs.existsSync(path.join(__dirname, file))) {
                        chosenFile = file;
                        break;
                    }
                }
                if (chosenFile) {
                    // Advance the alternation so the next send uses the other clip
                    this.freeTrialVideoIndex = (trialVideos.indexOf(chosenFile) + 1) % trialVideos.length;

                    const captionPool = this.messagePool['free_trial'] || this.messagePool['promos'] || [
                        "🎁 *FREE 60-Min Trial on Today's Free Site!* 🚀\n\n👉 Tap the buttons below 👇"
                    ];
                    let caption = this.processMessage(this.randomFromArray(captionPool), 'free_trial');
                    // Rotating CTA + FOMO hook (1024-char caption limit)
                    if (caption.length < 700) caption += `\n\n${this.getPromoFooter()}`;
                    if (caption.length < 850) caption += `\n${this.getFomoLine()}`;

                    console.log(`🎁 Sending free-trial video: ${chosenFile}`);
                    return await this.sendVideoToChannel(path.join(__dirname, chosenFile), caption, this.getPromoKeyboard());
                }
                // No trial clips on disk — fall through to the standard
                // text/image path below instead of failing.
                console.warn('⚠️ No free-trial video found — falling back to text/image');
            }

            // ====== STANDARD MESSAGE TYPES ======
            let selectedMessages = this.messagePool[messageType];

            if (!selectedMessages || selectedMessages.length === 0) {
                console.warn(`⚠️ No messages found for type: ${messageType}. Using fallback.`);
                selectedMessages = this.messagePool['promos'];
            }

            // 40% chance to use Kenyan-specific variants when available
            if (Math.random() < 0.4) {
                if (messageType === 'signals' && this.messagePool.kenyan_site_signals) {
                    selectedMessages = this.messagePool.kenyan_site_signals;
                } else if (messageType === 'site_promos' && this.messagePool.kenyan_site_promos) {
                    selectedMessages = this.messagePool.kenyan_site_promos;
                }
            }

            const message = this.randomFromArray(selectedMessages);
            let processedMessage = this.processMessage(message, messageType);

            // Rotating CTA + country tags on promotional posts — kept short
            // so image captions stay under Telegram's 1024-char limit
            if (PROMO_TYPES.has(messageType) && processedMessage.length < 800) {
                processedMessage += `\n\n${this.getPromoFooter()}`;
                if (processedMessage.length < 880) processedMessage += `\n${this.getFomoLine()}`;
            }

            // Determine persona
            const useBot = ['signals', 'cancelled_signals', 'analysis_updates', 'signal_confirmations', 'win_results'].includes(messageType);
            const persona = useBot ? this.personas.bot : this.personas.trader;

            // Tappable link buttons under every post — links were removed
            // from message bodies, so buttons carry all redirects now
            const buttons = this.getPromoKeyboard();

            console.log(`📤 Sending ${messageType} message from ${persona.name}`);

            // ====== CONTEXT-AWARE IMAGE ATTACHMENT ======
            // Win-claiming types get images 70% of the time; others 50%
            const visualTypes = [
                'hype', 'promos', 'celebration', 'win_results', 'classy_promos',
                'signals', 'signal_confirmations', 'tips', 'free_trial',
                'payment_promo', 'plans_promo', 'social_proof', 'fomo'
            ];
            const imageRate = ['win_results', 'celebration', 'social_proof', 'fomo'].includes(messageType) ? 0.70 : 0.50;
            const shouldSendImage = Math.random() < imageRate && visualTypes.includes(messageType);

            let success = false;
            if (shouldSendImage) {
                const imagePath = this.getImageForCategory(messageType);
                if (imagePath) {
                    let caption = processedMessage;
                    if (messageType !== 'signals' && persona) {
                        caption += `\n\n${persona.emoji} ${persona.name}`;
                    }
                    console.log('📸 Sending with context-matched image');
                    success = await this.sendImageToChannel(imagePath, caption, buttons);
                }
            }

            if (!success) {
                // Send regular text message
                const messageData = {
                    message: processedMessage,
                    persona: persona,
                    category: messageType
                };
                success = await this.sendToChannel(messageData, buttons);
            }

            // Occasional luck-roll dice after hype/celebration posts
            if (success && ['hype', 'celebration'].includes(messageType) && Math.random() < 0.20) {
                await this.sendChannelDice(Math.random() < 0.5 ? '🎲' : '🎯');
            }

            // Proof videos replaced the old "watch the bot" link buttons:
            // after conversion-oriented posts, drop one random bot-working
            // video straight into the channel.
            if (success && VIDEO_FOLLOW_TYPES.has(messageType)) {
                await this.sendRandomProofVideo();
            }

            // If successfully sent a signal to the main channel, promote premium channel
            if (success && (messageType === 'signals' || messageType === 'signal_confirmations') && this.channelId === (process.env.TELEGRAM_CHANNEL_ID || '-1002107223172')) {
                setTimeout(() => {
                    this.sendPremiumPromotion();
                }, 15000);
            }

            return success;
        } catch (error) {
            console.error(`❌ Error sending ${messageType} message:`, error);
            return false;
        }
    }

    async sendPremiumPromotion() {
        try {
            const videoPath = path.join(__dirname, 'premiumchannel.mp4');
            const caption = `🔥 *SEE HOW VIP SIGNALS ARE DELIVERED LIVE!* 🎥🚀\n\n` +
                `Watch how our AI sends accurate, real-time prediction alerts directly inside the Premium Channel! 📡💥\n\n` +
                `✅ 24/7 Non-stop signals for 1Win, Betika, Stake, SportyBet, 1xBet & more\n` +
                `✅ Exact Entry & Cashout Multipliers\n` +
                `✅ Real-time Win confirmations\n\n` +
                `👑 *Join the FREE Signals Channel — button below* 📡\n` +
                `🔑 *Dedicated codes for YOUR specific betting site — buttons below* 👇`;

            if (fs.existsSync(videoPath)) {
                console.log('🎥 Sending premium promo video (premiumchannel.mp4) to channel...');
                return await this.sendVideoToChannel(videoPath, caption, this.getPromoKeyboard());
            } else {
                console.log('📢 Sending text-only premium promo to channel...');
                return await this.sendToChannel(caption, this.getPromoKeyboard());
            }
        } catch (error) {
            console.error('❌ Error sending premium promotion to channel:', error);
            return false;
        }
    }

    async sendAgentProgramPromotion() {
        try {
            const imagePath = path.join(__dirname, 'images', 'agentprogram.jpg');
            const caption = `💼 *EARN PASSIVE INCOME WITH AVISIGNALS PARTNER PROGRAM!* 💰💸\n\n` +
                `Did you know you can earn extra daily income by simply sharing AviSignals with your friends and followers?\n\n` +
                `🔥 *WHY BECOME AN AVISIGNALS AGENT?*\n` +
                `💵 *30% Lifetime Commission* on every single activation code purchase!\n` +
                `📊 *Live Promoter Dashboard* — Track clicks, registrations, sales & earnings in real-time\n` +
                `⚡ *Free Marketing Tools* — Get 20+ viral videos, promo banners & ready-made scripts\n` +
                `💳 *Instant Payouts* directly to your Crypto wallet (USDT TRC20)!\n\n` +
                `🚀 *How to Start in 60 Seconds:*\n` +
                `1️⃣ Tap *Become an Agent* below\n` +
                `2️⃣ Choose your custom Referral Name / Code\n` +
                `3️⃣ Copy your unique link & start sharing to make daily profits!\n\n` +
                `👉 *Register your Agent Link — button below* 👇`;

            const agentKeyboard = { inline_keyboard: [
                [{ text: '💼 Become an Agent', url: 'https://avisignals.com/agent.html' }],
                [{ text: '💬 Support', url: SUPPORT_URL }]
            ]};

            if (fs.existsSync(imagePath)) {
                console.log('📸 Sending Agent Program promo with agentprogram.jpg to channel...');
                return await this.sendImageToChannel(imagePath, caption, agentKeyboard);
            } else {
                console.log('📢 Sending text-only Agent Program promo to channel...');
                return await this.sendToChannel(caption, agentKeyboard);
            }
        } catch (error) {
            console.error('❌ Error sending Agent Program promotion to channel:', error);
            return false;
        }
    }

    async runCodeGiveaway() {
        // Manual /giveaway trigger — runs the same animated drop as the
        // scheduled noon session. Reveals today's FREE TRIAL code only.
        try {
            console.log('🎁 Starting code giveaway sequence...');
            await this.runAnimatedCodeDrop();
            console.log('✅ Giveaway complete.');
        } catch (error) {
            console.error('❌ Error in runCodeGiveaway:', error);
        }
    }

    // ============================================================
    // ANIMATED SESSION COUNTDOWN — one message edited every minute
    // from T-30 down to T-0 with a random countdown style, then a
    // "WE ARE LIVE" final edit. fastForward=true compresses the
    // whole thing into ~25s for the /countdown admin command.
    // ============================================================
    async runSessionCountdown(fastForward = false) {
        try {
            console.log(`🔴 Starting ${fastForward ? 'fast-forward' : '30-min'} session countdown...`);
            const sleep = ms => new Promise(r => setTimeout(r, ms));
            const style = this.randomFromArray(COUNTDOWN_STYLES);
            const frame = (t) => style(t, 'LIVE SIGNAL SESSION STARTING');

            const marks = fastForward
                ? [5, 4, 3, 2, 1]
                : [30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
            const stepMs = fastForward ? 5000 : 60000;

            const sent = await this.sendChannelMessageRaw(frame(marks[0]));
            const messageId = sent?.result?.message_id;

            for (let i = 1; i < marks.length; i++) {
                await sleep(stepMs);
                if (!this.isRunning) return false;
                const text = frame(marks[i]);
                if (messageId) await this.editChannelMessage(messageId, text);
                else await this.sendChannelMessageRaw(text);
            }

            await sleep(stepMs);
            if (!this.isRunning) return false;

            const live =
                `🟢 *WE ARE LIVE!* 🟢\n\n` +
                `Today's signal session is OPEN — the bot is calling rounds right now.\n\n` +
                `🔑 Members with a code are already collecting. Don't just watch — buttons below 👇\n` +
                `🆓 Free 60-min trial still available!`;
            if (messageId) await this.editChannelMessage(messageId, live, this.getPromoKeyboard());
            else await this.sendChannelMessageRaw(live, this.getPromoKeyboard());

            await this.sendChannelDice('🎯');
            console.log('✅ Session countdown complete — LIVE');
            return true;
        } catch (error) {
            console.error('❌ Session countdown error:', error);
            return false;
        }
    }

    async runCountdownSequence() {
        // /countdown admin command — fast-forwarded version of the
        // animated session countdown (real one fires at 6:30 PM EAT).
        try {
            console.log('⏳ Running manual fast-forward countdown sequence...');
            await this.runSessionCountdown(true);
            console.log('✅ Manual countdown complete.');
        } catch (error) {
            console.error('❌ Error in runCountdownSequence:', error);
        }
    }

    getNextPostDelay() {
        // Obsolete function, retained for compatibility mapping if needed.
        return 0;
    }

    async sendChatAction(action) {
        try {
            const url = `https://api.telegram.org/bot${this.botToken}/sendChatAction`;
            const payload = {
                chat_id: this.channelId,
                action: action
            };
            await fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
        } catch (error) {
            console.error('❌ Error sending chat action:', error);
        }
    }

    async executeSequentialQueue(queue) {
        for (const step of queue) {
            if (step.delay) {
                console.log(`⏳ Waiting ${step.delay / 1000}s for human-mimicking delay...`);
                await new Promise(resolve => setTimeout(resolve, step.delay));
            }
            if (!this.isRunning) return;

            if (step.type === 'text') {
                await this.sendChatAction('typing');
                await new Promise(resolve => setTimeout(resolve, 2000));
                await this.sendToChannel(step.content, step.buttons ? this.getPromoKeyboard() : null);
            } else if (step.type === 'image') {
                await this.sendChatAction('upload_photo');
                await new Promise(resolve => setTimeout(resolve, 1500));
                await this.sendImageToChannel(step.path, step.caption, step.buttons ? this.getPromoKeyboard() : null);
            } else if (step.type === 'video') {
                await this.sendChatAction('upload_video');
                await new Promise(resolve => setTimeout(resolve, 2000));
                await this.sendVideoToChannel(step.path, step.caption, step.buttons ? this.getPromoKeyboard() : null);
            }
        }
    }

    async runMorningSession() {
        console.log('🌅 Executing scheduled Morning Session...');

        // Lead with today's daily start video — energetic opener assuring
        // members the bot is LIVE and they should grab a code now.
        const todayDaily = this.dailyStartVideos[this.getEATDayOfWeek()];
        const dailyVideoPath = path.join(__dirname, todayDaily.file);
        const captionPool = this.messagePool['daily_start_video'] || [
            `🌅 *The bot is LIVE this ${'{DAY}'}!* Get your activation code — buttons below 👇`
        ];
        const dailyCaption = this.randomFromArray(captionPool).replace(/\{DAY\}/g, todayDaily.day);

        const queue = [];

        if (fs.existsSync(dailyVideoPath)) {
            queue.push({
                type: 'video',
                path: dailyVideoPath,
                caption: dailyCaption,
                buttons: true
            });
        } else {
            console.warn(`⚠️ Daily start video missing: ${todayDaily.file} — sending text opener`);
            queue.push({ type: 'text', content: dailyCaption, buttons: true });
        }

        // Morning target / discipline text
        queue.push({
            type: 'text',
            delay: 5000,
            content: `🎯 *Daily Target:* We are aiming for a consistent +200% growth on our stakes today. Discipline is key — do not get greedy!\n\n💡 *Basic Rule:* Split your bets, cash out the first at 1.5x to secure your stake, and let the second ride to our predicted multipliers.`,
            buttons: true
        });

        // Append channel template (supported countries/currencies/sites)
        queue.push({
            type: 'text',
            delay: 15000,
            content: this.getNextChannelTemplate(),
            buttons: true
        });

        await this.executeSequentialQueue(queue);
    }

    async runNoonSession() {
        console.log('🎰 Executing scheduled Noon Session...');
        const today = this.getEATDayOfWeek(); // 0 is Sunday, 1 is Monday, etc.
        const rotation = this.weeklyRotation[today] || this.weeklyRotation[1];

        const siteName = rotation.site;
        const videoFile = rotation.video;
        const videoPath = path.join(__dirname, videoFile);

        const queue = [
            {
                type: 'text',
                content: `🎰 *Noon Session: Focus on ${siteName}!* 📈\n\nWe are targeting ${siteName}'s Aviator server for the next few hours. Our algorithms are fully synced and ready.`
            }
        ];

        if (fs.existsSync(videoPath)) {
            let videoCaption = `🎥 *Watch this quick tutorial on how to use AviSignals on ${siteName}.* Follow the entry points exactly!`;
            // Region-matched country tags for today's site video
            const noonTags = this.getRegionalTagsForVideo(videoFile);
            if (videoCaption.length + noonTags.length + 2 < 1000) {
                videoCaption += `\n\n${noonTags}`;
            }
            queue.push({
                type: 'video',
                delay: 5000,
                path: videoPath,
                caption: videoCaption
            });
        }

        queue.push({
            type: 'text',
            delay: 10000,
            content: `🎁 *FREE CODE DROP — STARTING NOW!* 🏆\n\nWatch the countdown below and grab today's free trial code the second it lands! ⚡`
        });

        // Append channel template (supported countries/currencies/sites)
        queue.push({
            type: 'text',
            delay: 15000,
            content: this.getNextChannelTemplate(),
            buttons: true
        });

        await this.executeSequentialQueue(queue);

        // Animated drop — reveals today's FREE TRIAL code (trial site),
        // sends the how-to video, then the giveaway poll.
        if (this.isRunning) await this.runAnimatedCodeDrop();
    }

    async runEveningSession() {
        console.log('💥 Executing scheduled Evening Session...');

        const winProofCategory = this.imageLibrary.win_proof || [];
        let winProofImage = winProofCategory[Math.floor(Math.random() * winProofCategory.length)] || 'withdrawalwinshot.jpg';
        let winProofPath = path.join(__dirname, 'images', winProofImage);
        if (!fs.existsSync(winProofPath)) {
            winProofPath = path.join(__dirname, 'images', 'withdrawalwinshot.jpg');
        }

        const featuresCategory = this.imageLibrary.features || [];
        let testimonialImage = featuresCategory[Math.floor(Math.random() * featuresCategory.length)] || 'reviewexamples.jpg';
        let testimonialPath = path.join(__dirname, 'images', testimonialImage);
        if (!fs.existsSync(testimonialPath)) {
            testimonialPath = path.join(__dirname, 'images', 'stakewithdr1.jpg');
        }

        // Close the day with the alternating night-close video — celebrates
        // today's profits and pushes codes for late rounds / tomorrow.
        const nightVideo = this.getNextNightCloseVideo();
        const nightVideoPath = path.join(__dirname, nightVideo);
        const nightCaptionPool = this.messagePool['night_close_video'] || [
            `🌙 *Another profitable day closed!* Lock in your code — buttons below 👇`
        ];
        const nightCaption = this.randomFromArray(nightCaptionPool).replace(/\{DAY\}/g, this.getEATDayName());

        const queue = [];

        if (fs.existsSync(nightVideoPath)) {
            queue.push({
                type: 'video',
                path: nightVideoPath,
                caption: nightCaption,
                buttons: true
            });
        } else {
            console.warn(`⚠️ Night close video missing: ${nightVideo} — sending text closer`);
            queue.push({ type: 'text', content: nightCaption, buttons: true });
        }

        if (fs.existsSync(winProofPath)) {
            queue.push({
                type: 'image',
                delay: 5000,
                path: winProofPath,
                caption: `📊 *Proof of profits.* One of our members just shared their results from today's session!`
            });
        }

        if (fs.existsSync(testimonialPath)) {
            queue.push({
                type: 'image',
                delay: 5000,
                path: testimonialPath,
                caption: `💬 *Real feedback from the chat.* Consistency is what separates the winners from the gamblers.`
            });
        }

        queue.push({
            type: 'text',
            delay: 5000,
            content: `⏰ *Don't sleep on tomorrow's profits.* Premium codes are selling fast. Buy your 24Hr or Weekly pass tonight to be ready for the morning session!\n\n👉 Upgrade — buttons below 👇`,
            buttons: true
        });

        // Append channel template (supported countries/currencies/sites)
        queue.push({
            type: 'text',
            delay: 15000,
            content: this.getNextChannelTemplate(),
            buttons: true
        });

        await this.executeSequentialQueue(queue);

        // ~40% of evenings: "session verdict" engagement poll
        if (this.isRunning && Math.random() < 0.40) {
            try {
                const { sendSessionPoll } = require('../Agent/telegramAgent');
                await sendSessionPoll();
            } catch (e) {
                console.warn('⚠️ Session poll failed:', e.message);
            }
        }
    }

    async sendFreeCodeTutorial() {
        console.log('📚 Executing Free Code Tutorial...');
        const videoPath = path.join(__dirname, 'getfreecode.mp4');

        const queue = [
            {
                type: 'text',
                content: `📚 *Free Code Tutorial!* Learn how to get your daily free activation code.`
            }
        ];

        if (fs.existsSync(videoPath)) {
            queue.push({
                type: 'video',
                delay: 2000,
                path: videoPath,
                caption: `🎥 *Tutorial: How to get your FREE activation code daily.* Follow the steps carefully!`
            });
        } else {
            console.warn('⚠️ getfreecode.mp4 not found in', __dirname);
        }

        await this.executeSequentialQueue(queue);
    }

    /**
     * Returns the next channel template message (rotates through all 3).
     * Ensures every session closes with info about supported currencies,
     * countries, and betting sites.
     */
    getNextChannelTemplate() {
        const template = this.channelTemplates[this.channelTemplateIndex];
        this.channelTemplateIndex = (this.channelTemplateIndex + 1) % this.channelTemplates.length;
        console.log(`📢 Channel template #${this.channelTemplateIndex} queued (global reach / supported sites)`);
        return `${template}\n\n${this.getCountryTags()}`;
    }

    async start() {
        if (this.isRunning) {
            console.log('🤖 Marketing bot is already running');
            return;
        }

        console.log('🚀 Starting Telegram Marketing Bot...');
        const connected = await this.testConnection();
        if (!connected) {
            console.error('❌ Failed to start marketing bot');
            return;
        }

        this.isRunning = true;
        console.log('✅ Marketing bot started successfully');
        console.log(`📊 Mode: SCHEDULED signals at exactly :00 and :30`);
        console.log(`🎥 Videos: ${this.videoLibrary.length} in rotation`);
        console.log(`📸 Images: ${Object.values(this.imageLibrary).flat().length} tags`);

        // Send first post immediately — unless we're in the middle of the
        // night, or a restart already happened within the last 25 minutes
        // (persisted lastPostTime prevents duplicate startup posts).
        const currentHour = new Date().getHours();
        const lastPost = this.loadMarketingState().lastPostTime || 0;
        const minsSincePost = (Date.now() - lastPost) / 60000;
        if (currentHour >= 6 && currentHour <= 23 && minsSincePost > 25) {
            console.log('🚀 Sending immediate startup marketing post...');
            this.sendMarketingPost();
        } else if (minsSincePost <= 25) {
            console.log(`⏭️ Skipping startup post — last post was ${minsSincePost.toFixed(0)}m ago`);
        }

        // Schedule to run exactly on the hour and half hour (:00 and :30) between 6am and 11pm
        cron.schedule('0,30 6-23 * * *', async () => {
            if (this.isRunning) {
                await this.sendMarketingPost();
            }
        });

        // ── NEW: Scheduled Marketing Events (EAT timezone = UTC+3) ──

        // Morning Session: 8:00 AM EAT (05:00 UTC)
        cron.schedule('0 5 * * *', async () => {
            if (this.isRunning) await this.runMorningSession();
        });

        // Free Code Tutorial: 9:00 AM EAT (06:00 UTC) - Every Morning
        cron.schedule('0 6 * * *', async () => {
            if (this.isRunning) await this.sendFreeCodeTutorial();
        });

        // Noon Session (Site Rotation & Daily Code Giveaway): 1:00 PM EAT (10:00 UTC)
        cron.schedule('0 10 * * *', async () => {
            if (this.isRunning) await this.runNoonSession();
        });

        // Evening Session (Recap & Testimonials): 8:00 PM EAT (17:00 UTC)
        cron.schedule('0 17 * * *', async () => {
            if (this.isRunning) await this.runEveningSession();
        });

        // 🔴 Live Session Countdown — animated edited-message countdown
        // starting 6:30 PM EAT (15:30 UTC), ending LIVE at 7:00 PM EAT.
        cron.schedule('30 15 * * *', async () => {
            if (this.isRunning) await this.runSessionCountdown(false);
        });
    }

    scheduleNextPost() {
        // Handled completely by Node Cron now.
    }

    stop() {
        console.log('🛑 Stopping marketing bot...');
        this.isRunning = false;
    }

    getStatus() {
        return {
            isRunning: this.isRunning,
            lastPostTime: this.lastPostTime,
            messagesLoaded: Object.keys(this.messagePool).length,
            totalMessagesSent: this.totalMessagesSent,
            videosAvailable: this.videoLibrary.length,
            imagesAvailable: Object.values(this.imageLibrary).flat().length,
            imageCategories: Object.keys(this.imageLibrary).length,
            postInterval: '~15 minutes',
            mode: 'UNLIMITED'
        };
    }
}

module.exports = TelegramMarketingBot;
