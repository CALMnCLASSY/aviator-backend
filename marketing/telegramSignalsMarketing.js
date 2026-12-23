// marketing/telegramSignalsMarketing.js
'use strict';

const fetch = require('node-fetch');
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
    }

    // Rotating footers pushed under result posts — each one names the
    // site the signal was for. Links live on the inline buttons now.
    getSignalsFooter(site) {
        const footers = [
            `💎 Want live signals for *${site}*? Tap *Get Your Code* below 👇`,
            `🔑 *${site}* predictions unlock with a premium code — buttons below 👇`,
            `🆓 No code yet? Tap *Free Trial* below for a 60-min bot session 👇`,
            `📡 Signals like this run 24/7 for premium members on *${site}* — buttons below 👇`,
            `🎥 Watch the bot win LIVE + daily win proofs — tap *Main Channel* below 👇`,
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

                // Every ~6th cycle (~13 min), keep the channel engaged with
                // rotating promo/educational/video content — pushes members
                // toward getting a code for their own site.
                if (this.siteIndex % 6 === 0 && this.isRunning) {
                    await new Promise(resolve => setTimeout(resolve, 30 * 1000));
                    if (!this.isRunning) break;
                    const engaging = ['tips', 'free_trial', 'classy_promos', 'plans_promo', 'video', 'fomo'];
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
