// marketing/telegramSignalsMarketing.js
'use strict';

const fetch = require('node-fetch');
const fs = require('fs');
const path = require('path');
const TelegramMarketingBot = require('./telegramMarketing');

// The OFFICIAL main channel — where videos, win proofs, code drops
// and polls go. Signals-channel posts funnel viewers there instead
// of linking back to this channel itself.
const MAIN_CHANNEL_URL = 'https://t.me/AviSignalsAviatorPredictorBot';
const BOT_URL = 'https://avisignals.com/bot';
const SUPPORT_URL = 'https://t.me/avisignalshelp_bot';
const SIGNALS_SELF_LINK = /https:\/\/t\.me\/avisignalspremium/g;

class TelegramSignalsMarketingBot extends TelegramMarketingBot {
    constructor() {
        super();
        this.channelId = process.env.SIGNALS_TELEGRAM_CHANNEL_ID || '-1004392861413';
        this.prioritySites = [
            "1Win", "Betika", "OdiBets", "SportPesa", "Bet365", "1xBet",
            "22Bet", "Betway", "Melbet", "Hollywoodbets", "Parimatch", "Stake"
        ];
        this.siteIndex = 0;

        // Dedicated video libraries for the signals channel — strict
        // alternation keeps BOTH bot-working clips AND betting-site
        // live-proof clips dropping regularly.
        this.signalsBotVideos = [
            'botworking.mp4', 'botworking2.mp4', 'botrunning.mp4', 'intro.mp4',
            '1000eurosin1round.mp4', '30000profit.mp4', 'easyprofit.mp4',
            'sportybet80000profit.mp4'
        ];
        this.signalsSiteVideos = [
            { file: '1winworks.mp4', site: '1Win' },
            { file: '1xbetworks.mp4', site: '1xBet' },
            { file: 'bet365works.mp4', site: 'Bet365' },
            { file: 'betwayworks.mp4', site: 'Betway' },
            { file: 'sportybetworks.mp4', site: 'SportyBet' },
            { file: 'stakeworks.mp4', site: 'Stake' },
            { file: 'hollywoodworks.mp4', site: 'Hollywoodbets' },
            { file: 'mozzartworks.mp4', site: 'MozzartBet' }
        ];
        this.signalsBotVideoQueue = [];
        this.signalsSiteVideoQueue = [];
        this.signalsVideoTurn = 0; // 0 = bot clip, 1 = site clip
        this.lastSignalsVideoFile = null;
    }

    // Rotating footers pushed under result posts — each one names the
    // site the signal was for. Links live on the inline buttons now.
    getSignalsFooter(site) {
        const footers = [
            `💎 Stop waiting for signals — run the Premium Bot on *${site}* 24/7! Tap *Get Your Code* below 👇`,
            `🔑 The bot calls every round on *${site}* for premium members — buttons below 👇`,
            `🆓 No code yet? Tap *Free Trial* below to test the bot free, then unlock *${site}* 👇`,
            `📡 Don't wait for the next post — the Premium Bot predicts nonstop on *${site}* 24/7 👇`,
            `🎥 Watch the bot win LIVE + grab your own for *${site}* — buttons below 👇`,
        ];
        this.signalsFooterIndex = (this.signalsFooterIndex || 0) + 1;
        return footers[this.signalsFooterIndex % footers.length];
    }

    // This channel must never link to itself — its keyboards funnel
    // viewers to the MAIN channel (videos, proofs, drops) instead.
    getPromoKeyboard() {
        const layouts = [
            [
                [{ text: '🚀 Get Your Code', url: `${BOT_URL}?ref=signals` }, { text: '🎁 Free Trial', url: `${BOT_URL}?ref=signals` }],
                [{ text: '🎥 Main Channel — Proofs & Drops', url: MAIN_CHANNEL_URL }],
            ],
            [
                [{ text: '🔑 Unlock Premium — from $75', url: `${BOT_URL}?ref=signals` }],
                [{ text: '🎥 Main Channel', url: MAIN_CHANNEL_URL }, { text: '💬 Support', url: SUPPORT_URL }],
            ],
            [
                [{ text: '⚡ Activate Now', url: `${BOT_URL}?ref=signals` }, { text: '🎁 Free Trial', url: `${BOT_URL}?ref=signals` }],
                [{ text: '💬 Talk to Admin', url: SUPPORT_URL }],
            ],
        ];
        const kb = { inline_keyboard: layouts[this.keyboardIndex % layouts.length] };
        this.keyboardIndex++;
        return kb;
    }

    processMessage(message, category = null) {
        const activeSite = this.prioritySites[this.siteIndex % this.prioritySites.length];

        // Pre-replace {{site}} with the active site so parent processMessage leaves it intact
        const messageWithSite = message.replace(/{{site}}/g, activeSite);

        let processed = super.processMessage(messageWithSite, category);

        // Never let this channel link to itself — point viewers to the
        // official main channel where videos & win proofs are posted.
        processed = processed.replace(SIGNALS_SELF_LINK, MAIN_CHANNEL_URL);

        // Site-specific premium footer under win/cancel posts
        if (category === 'win_results' || category === 'cancelled_signals') {
            processed += `\n\n${this.getSignalsFooter(activeSite)}`;
        }

        return processed;
    }

    getImageForCategory(messageType) {
        // Disable images for premium signals channel as requested
        return null;
    }

    // Alternating bot-working / betting-site video for the signals
    // channel. Turn 0 = bot-working/profit/intro clip, turn 1 = live
    // proof of the bot running on a specific betting site.
    async sendSignalsBotVideo(activeSite) {
        try {
            let chosen = null;

            if (this.signalsVideoTurn === 0) {
                // Bot-working / profit / intro clip — bounded non-repeating draw
                for (let tries = 0; tries < this.signalsBotVideos.length; tries++) {
                    const file = this.drawFromVideoQueue('signalsBotVideoQueue', this.signalsBotVideos);
                    if (!file) break;
                    if (fs.existsSync(path.join(__dirname, file))) {
                        chosen = { file, site: null };
                        break;
                    }
                    console.warn(`⚠️ [Premium Signals] Video file not found: ${file}, skipping...`);
                }
            } else {
                // Betting-site live proof — prefer the clip matching the
                // site this cycle is signalling, unless we literally just
                // sent that exact file.
                const match = this.signalsSiteVideos.find(v => v.site === activeSite);
                if (match && match.file !== this.lastSignalsVideoFile
                    && fs.existsSync(path.join(__dirname, match.file))) {
                    chosen = match;
                } else {
                    for (let tries = 0; tries < this.signalsSiteVideos.length; tries++) {
                        const entry = this.drawFromVideoQueue('signalsSiteVideoQueue', this.signalsSiteVideos);
                        if (!entry) break;
                        if (entry.file === this.lastSignalsVideoFile) continue;
                        if (fs.existsSync(path.join(__dirname, entry.file))) {
                            chosen = entry;
                            break;
                        }
                        console.warn(`⚠️ [Premium Signals] Video file not found: ${entry.file}, skipping...`);
                    }
                }
            }

            if (!chosen) {
                console.warn('⚠️ [Premium Signals] No signals video available this turn');
                return false;
            }

            // Strict alternation + remember the last file sent
            this.signalsVideoTurn = 1 - this.signalsVideoTurn;
            this.lastSignalsVideoFile = chosen.file;

            const siteLabel = chosen.site || activeSite || 'your betting site';
            const captionPool = this.messagePool['signals_bot_upsell'] || [
                "🤖 *Run the Premium Bot yourself 24/7!* 🚀\n\n👉 Get your code — buttons below 👇"
            ];
            let caption = this.processMessage(
                this.randomFromArray(captionPool).replace(/\{SITE\}/g, siteLabel),
                'signals_bot_upsell'
            );
            // Short CTA/FOMO hook — staying under the 1024-char caption limit
            if (caption.length < 850) caption += `\n${this.getFomoLine()}`;

            // Region-matched country hashtags when the clip maps to a
            // regional campaign (Bet365→Europe, SportyBet→Nigeria/Ghana,
            // 1Win→Asia & Middle East, Stake→Americas, Betway→SA/Zambia/Africa)
            if (this.getRegionalCampaignForVideo(chosen.file)) {
                const tags = this.getRegionalTagsForVideo(chosen.file);
                if (caption.length + tags.length + 2 < 1000) {
                    caption += `\n\n${tags}`;
                }
            }

            const videoPath = path.join(__dirname, chosen.file);
            console.log(`🎥 [Premium Signals] Sending signals video: ${chosen.file} (site: ${siteLabel})`);
            return await this.sendVideoToChannel(videoPath, caption, this.getPromoKeyboard());
        } catch (err) {
            console.error('❌ [Premium Signals] sendSignalsBotVideo error:', err.message);
            return false;
        }
    }

    async runPremiumSignalsLoop() {
        console.log('📡 [Premium Signals] Starting loop...');
        while (this.isRunning) {
            try {
                const activeSite = this.prioritySites[this.siteIndex % this.prioritySites.length];
                console.log(`📡 [Premium Signals] Starting signal cycle for site: ${activeSite}`);

                // Step 1: Send Signal Confirmation
                await this.sendMessageForType('signal_confirmations');

                // Wait 80 seconds
                await new Promise(resolve => setTimeout(resolve, 80 * 1000));
                if (!this.isRunning) break;

                // Step 2: Send Win Result or Cancellation (90% Win, 10% Cancelled)
                const isWin = Math.random() < 0.90;
                if (isWin) {
                    await this.sendMessageForType('win_results');
                } else {
                    await this.sendMessageForType('cancelled_signals');
                }

                // Increment site pointer so next cycle uses a different betting site
                this.siteIndex++;

                // Every ~4th cycle (~9 min), ALWAYS drop a bot-working or
                // betting-site proof video so members constantly see the
                // Premium Bot running live on real sites.
                if (this.siteIndex % 4 === 0 && this.isRunning) {
                    await new Promise(resolve => setTimeout(resolve, 30 * 1000));
                    if (!this.isRunning) break;
                    await this.sendSignalsBotVideo(activeSite);
                }

                // Every ~6th cycle (~13 min), keep the channel engaged with
                // rotating promo/educational content — skipped when a video
                // already just dropped on the %4 slot so we don't double-post.
                if (this.siteIndex % 6 === 0 && this.siteIndex % 4 !== 0 && this.isRunning) {
                    await new Promise(resolve => setTimeout(resolve, 30 * 1000));
                    if (!this.isRunning) break;
                    const engaging = ['tips', 'free_trial', 'classy_promos', 'plans_promo', 'fomo'];
                    const pick = engaging[(Math.floor(this.siteIndex / 6)) % engaging.length];
                    await this.sendMessageForType(pick);
                }

                // Every ~24th cycle (~55 min), drop a lightweight engagement
                // poll to keep members interacting with the channel.
                if (this.siteIndex % 24 === 0 && this.isRunning) {
                    try {
                        await this.sendSignalsPoll();
                    } catch (e) {
                        console.warn('⚠️ [Premium Signals] Poll failed:', e.message);
                    }
                }

                // Wait 50 seconds
                await new Promise(resolve => setTimeout(resolve, 50 * 1000));
            } catch (err) {
                console.error('❌ [Premium Signals] Error in signals loop:', err);
                // Wait 10 seconds before retrying on error
                await new Promise(resolve => setTimeout(resolve, 10 * 1000));
            }
        }
        console.log('🛑 [Premium Signals] Loop stopped.');
    }

    // Lightweight anonymous poll for the signals channel — rotating
    // engagement questions, always nudging toward the main channel.
    async sendSignalsPoll() {
        const polls = [
            { q: '📡 Did today\'s signals hit for you?', o: ['Cashed in! 🤑', 'Watching 👀', 'Waiting for next one'] },
            { q: '🎯 Which site should we signal next?', o: ['1Win', 'Betway', 'SportyBet', 'Stake', 'Other'] },
            { q: '💎 Have you tried the FREE 60-min bot trial?', o: ['Tried it — accurate! ✅', 'Trying now 🚀', 'Show me proof first 🎥'] },
        ];
        const pick = polls[this.siteIndex % polls.length];
        const res = await fetch(`https://api.telegram.org/bot${this.botToken}/sendPoll`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chat_id: this.channelId,
                question: pick.q,
                options: pick.o,
                is_anonymous: true
            })
        });
        const result = await res.json();
        if (result.ok) console.log('✅ [Premium Signals] Poll sent');
        else console.warn('⚠️ [Premium Signals] Poll failed:', result.description);
        return result.ok;
    }

    async start() {
        if (this.isRunning) {
            console.log('🤖 Premium Signals bot is already running');
            return;
        }

        console.log('🚀 Starting Telegram Premium Signals Bot...');
        const connected = await this.testConnection();
        if (!connected) {
            console.error('❌ Failed to start premium signals bot');
            return;
        }

        this.isRunning = true;
        this.runPremiumSignalsLoop();
        console.log('✅ Premium Signals bot started successfully');
    }
}

module.exports = TelegramSignalsMarketingBot;
