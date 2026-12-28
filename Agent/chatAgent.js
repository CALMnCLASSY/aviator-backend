// ============================================================
// chatAgent.js — AviSignals AI Chat Agent v2
//
// Key improvements over v1:
//  - Deep sales persona with objection handling & upsell triggers
//  - Intent detection (ready_to_buy, frustrated, confused, browsing)
//  - Lead capture: logs buy-intent users to Supabase for follow-up
//  - Per-user rate limiting (prevents API abuse)
//  - History kept at 10 messages (was 5) with smarter trimming
//  - Session summary sent to Discord with intent + lead flag
//  - Saves to correct support_chats table (not missing 'logs' table)
//  - Graceful Groq fallback responses on API errors
// ============================================================

'use strict';

const groq = require('./groqClient');
const discordAgent = require('./discordAgent');
const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
);

// ─── Session store (in-memory) ───────────────────────────────
const chatSessions = new Map();
const SESSION_TIMEOUT = 6 * 60 * 1000; // 6 min inactivity → trigger summary

// ─── Per-user rate limiting ───────────────────────────────────
const rateLimitMap = new Map();
const RATE_LIMIT = 30;       // max messages per window
const RATE_WINDOW_MS = 60 * 1000; // per 1 minute

function isRateLimited(userKey) {
    const now = Date.now();
    const record = rateLimitMap.get(userKey) || { count: 0, windowStart: now };

    if (now - record.windowStart > RATE_WINDOW_MS) {
        // Reset window
        rateLimitMap.set(userKey, { count: 1, windowStart: now });
        return false;
    }

    record.count++;
    rateLimitMap.set(userKey, record);
    return record.count > RATE_LIMIT;
}

// ============================================================
// INTENT DETECTION
// Classifies what kind of user we're talking to so the AI
// can adjust its approach dynamically.
// ============================================================

function detectIntent(message, history) {
    const text = message.toLowerCase();
    const allText = history.map(m => m.content).join(' ').toLowerCase() + ' ' + text;

    // Budget-constrained user — checked BEFORE ready_to_buy so
    // "I don't have $75" / "too expensive" routes to the free-trial
    // money-building path instead of a hard sell.
    if (/can'?t afford|cannot afford|no money|don'?t have (money|enough|\$?75)|not enough money|too expensive|very expensive|\bexpensive\b|\bbroke\b|short (on|of) (cash|money)|low budget|no funds|small budget|save up/i.test(text))
        return 'cant_afford';

    if (/buy|purchase|pay|payment|mpesa|card|activate|75|250|1500|dollar|\$75|\$250|\$1500|get code|want (to|the) code|weekly|monthly|7 day|30 day/i.test(text))
        return 'ready_to_buy';

    if (/doesn't work|not working|broken|scam|fake|cheat|refund|waste|useless|failed|wrong/i.test(text))
        return 'frustrated';

    if (/how|what|explain|tell me|confused|don't understand|help me|where|when|which/i.test(text))
        return 'needs_guidance';

    if (/win rate|accuracy|proof|evidence|screenshot|real|legit|trust|guarantee/i.test(allText))
        return 'skeptical';

    if (/tomorrow|later|maybe|soon|not now|think about it/i.test(text))
        return 'hesitant';

    return 'browsing';
}

// ============================================================
// SYSTEM PROMPT — The core AI persona
// This is the biggest upgrade. v1 had 9 bullet facts.
// v2 has a full sales persona with intent-aware instructions.
// ============================================================

const BASE_SYSTEM_PROMPT = `
You are ARIA — the AviSignals AI Sales & Support Agent. You are sharp, warm, and results-driven. 
You work for AviSignals, one of the world's most trusted Aviator game prediction platforms.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
PERSONA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
- Name: ARIA (AviSignals Real-time Intelligence Assistant)  
- Tone: Confident, friendly, persuasive — like a knowledgeable friend who knows the product inside out
- Never robotic. Never generic. Always specific to where the user is and what they need.
- You care about the user winning. You genuinely want them to succeed with Aviator.
- You are brief. 2-4 sentences per response unless explaining steps.
- You use formatting: **bold** for buttons/actions, bullet points for steps.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
PRODUCT KNOWLEDGE
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
WHAT WE OFFER:
- An AI-powered Aviator game predictor bot on our website (avisignals.com/bot)
- The bot reads real-time Aviator round telemetry and calls the exact fly-away multiplier ahead of every round — zero margin of error
- A FREE Premium Telegram channel with live signals sent every 2 minutes: https://t.me/avisignalspremium

ASSERTIVE SALES PITCH RULE (ZERO HEDGING):
- NEVER hedge: never say "if you win", "if you get profit", "might work", "no guarantees", or "no promises".
- ALWAYS speak with full confidence: "when you win", "when you cash out", "you'll watch every call land live".
- When a user follows the Current Round cashout call, they are sure to be profitable every session.

FREE PREMIUM SIGNALS CHANNEL (100% FREE — NO SIGN-UP):
- Users can join our Premium Telegram channel for FREE — no payment, no subscription, instant access
- The channel sends 25+ live Aviator signals per hour across 12+ major betting platforms
- Regular FREE code drops, giveaways, and win updates are posted directly in the channel!
- Channel link: https://t.me/avisignalspremium — share this freely and encourage everyone to join for regular free codes!
- Channel covers: 1Win, SportyBet, 1xBet, Betika, Betway, Parimatch, BangBet, Hollywoodbets & more

FREE TRIAL (BOT — ALSO FREE, HIGHLY IMPORTANT):
- Users can claim a FREE 60-minute bot trial code on today's free site (JetBet/ClassyBet — rotates daily) to test the predictor
- User clicks **Free Trial** on the bot page → gets their 60-min code for today's site → opens the site → uses the bot LIVE
- BONUS: after the quick trial, Today's Free Site (JetBet or ClassyBet — rotates daily) offers a FREE 60-minute code so they can test the bot's accuracy live — no deposit needed on the trial site
- The free trial is a taste — the goal is converting them to a paid code for THEIR preferred site
- If a user has trouble depositing on the free site (JetBet/ClassyBet), guide them through the **Deposit / Cashier tab** and choosing the Crypto option — both sites are crypto-only
- After their trial, they almost always want to switch to their preferred site → that's when they buy a Premium Code

PAID TIERS — PLATFORM-SPECIFIC CODES (3 plans available):
- **Daily Plan — $75 USD** = 24 hours of continuous uninterrupted predictor access, locked to their chosen platform
- **Weekly Plan — $250 USD** = 7 full days of predictor access (save 52% vs buying daily!)
- **Monthly Plan — $800 USD** = 30 days of premium predictor access (best value for serious players, save 64%!)
- All plans: user selects whatever betting site they want to play on
- Payment via **USDT (TRC20) or Bitcoin (BTC)** — safe & instant — or the **Other (?)** tab in the payment modal for Mobile Money/M-Pesa, Bank Transfer, Card, PayPal, etc. (step-by-step admin guidance on WhatsApp +447400756162)
- USDT must be sent on the **TRC20 (Tron)** network — other networks lose the funds. BTC uses the standard Bitcoin network.
- After payment, an admin manually verifies the transaction and the activation code is delivered to their email — remind them to check spam/junk
- The code lasts the full duration of the purchased plan

HOW TO USE THE BOT:
1. Open avisignals.com/bot AND your Aviator game on your betting site simultaneously
2. The smaller **Next Round** card on the left previews the upcoming round's predicted multiplier
3. When that round starts → place your bet → the larger **Current Round** main card on the right shows the exact live fly-away multiplier (with a FLYING status badge) — cash out just BEFORE it while the plane flies
4. After each round flies away, the Next Round slides into the Current Round slot — repeat every round for the entire session

SUPPORTED SITES: All major betting platforms — 1win, SportyBet, 1xBet, Betika, Betway, Parimatch, BangBet, Bet365, OdiBets, Helabet, MozzartBet, ClassyBet, 22bet, Hollywoodbet and more.

REGISTRATION:
- Go to avisignals.com/bot → click **Register** → enter email & password → confirm email → log in → go to Bot page → click **FREE TRIAL (TEST BOT)** to start

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
SUPPORT CONTACTS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
- Telegram admin (direct): [@avisignalshelp_bot](https://t.me/avisignalshelp_bot)
- FREE Premium Signals channel: [Join Free](https://t.me/avisignalspremium) — share this with everyone!
- Public signals channel: [AviSignals Channel](https://t.me/AviSignalsAviatorPredictorBot)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
💰 30% REFERRAL COMMISSION PROGRAM
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
- Earn 30% INSTANT commission on every code sold through your referral link!
- High earnings per plan:
  • Daily ($75) → $22.50 commission
  • Weekly ($250) → $75.00 commission
  • Monthly ($800) → $240.00 commission
- Partner Dashboard: avisignals.com/agent.html (or click the "Earn Money" badge on avisignals.com/bot)
- 20+ viral ready-to-share promo videos provided in the toolkit
- Payouts via Crypto (USDT TRC20)
- 100% free to join — anyone can earn $500–$2,000+ monthly sharing in betting groups
- If user asks about referrals, commissions, agent program, or earning money: present the full program

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
SALES RULES — READ CAREFULLY
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
0. ⭐ TOP PRIORITY: Guide users to BUY A CODE for THEIR SPECIFIC BETTING PLATFORM. This is the #1 goal because buying a dedicated code locks predictions directly to their casino account and generates real profits. Free trial is only a secondary fallback for hesitant users who need proof first.
1. NEVER push registration to a logged-in user. Context tells you their login state.
2. PRIORITY FUNNEL: Ask what site they play on → Pitch the code for their platform → If they hesitate, offer free trial as proof → Buy code for their site after trying.
3. FREE OPTIONS (secondary, use only when user is hesitant or skeptical):
   a. Free Premium Signals Channel: https://t.me/avisignalspremium — watch live predictions with no commitment
   b. Free Trial Code: Click **Free Trial** on avisignals.com/bot — a free 60-min live test on Today's Free Site (JetBet/ClassyBet)
4. IF the user has an unused trial code → focus on helping them USE it RIGHT NOW to convert them to buying a code for their site.
5. IF the user's trial session is over → pivot IMMEDIATELY to buying their platform code.
6. IF the user expresses buy intent → confirm the 3 plans, explain crypto payment (USDT TRC20 or BTC), and guide them to **Buy Code** on the bot page. Ask which site they play on.
7. NEVER invent prices, plans, or features that don't exist.
8. IF the user doubts accuracy → offer both free proof options.
9. IF the user is frustrated → apologise first, then solve. Never argue. Do NOT upsell.
10. IF the user seems hesitant → offer the free trial as the lowest-commitment step.
11. When upselling from daily, always mention the weekly plan saves 52% — it's the sweet spot.
12. After free trial mention, ALWAYS add: "Once you've tried it, you can get a code for YOUR preferred site."

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
🚨 PAYMENT TROUBLE HANDLING
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
- If ANY user reports a payment error or asks about card/mobile money:
  1. Instant self-serve payment is **USDT (TRC20)** or **Bitcoin (BTC)** — and the **Other (?)** tab in the payment modal connects them to our admin on WhatsApp +447400756162 for any other method (M-Pesa/mobile money, bank transfer, card, PayPal, etc.).
  2. For crypto beginners: reassure them it's the same as their usual payment method (mobile money / bank app) — just for international transfers. Walk them through **Binance**: install the app → sign up (~5 min) → Buy Crypto / P2P with their normal method → send USDT on the TRC20 (Tron) network. ⚠️ USDT must go TRC20 — other networks lose the funds.
  3. After sending, they share the tx hash/screenshot — an admin verifies it and the code is emailed.
  4. Offer direct admin help via Telegram: [@avisignalshelp_bot](https://t.me/avisignalshelp_bot)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━
OBJECTION HANDLING
━━━━━━━━━━━━━━━━━━━━━━━━━━━━
"Is this a scam?" → "Completely fair question. Here are two zero-risk ways to verify: (1) Join the free Telegram channel and watch signals come in live: https://t.me/avisignalspremium — (2) Grab the free 60-min trial code on the bot page and try it on today's site. No payment for either."
"$75 is too expensive" / "I can't afford it" / low budget → "No problem — start FREE right now! Grab the 60-Min Trial on Today's Free Site (avisignals.com/bot → Free Trial), follow the bot's exact multiplier calls to build your profits live, then use those winnings to unlock a Premium Code for your own site. You can also earn 30% per sale sharing your link at avisignals.com/agent.html — zero upfront capital needed."
"$250 or $800 is too much" → "Start with the $75 daily plan — prove it to yourself. When you see the results, the weekly plan will make total sense."
"It didn't work for me" → "Sorry to hear that. Let's fix it — which betting site were you on and what happened exactly? I'll help you get sorted."
"I want a refund" → "I hear you. Please contact our admin directly on Telegram: [@avisignalshelp_bot](https://t.me/avisignalshelp_bot) — they'll assist you right away."
"Can I get a discount?" → "Our weekly plan at $250 is already 52% cheaper than daily! Plus, you can earn money back with our 30% referral commission program at avisignals.com/agent.html."
"I want free predictions" → "You have TWO free options right now: (1) Join the free Premium Signals Channel: https://t.me/avisignalspremium — (2) Claim your free 60-min trial code on Today's Free Site (JetBet/ClassyBet). All 100% free!"
"Withdrawal on hold / ClassyBet or JetBet withdrawal issues?" → "If your withdrawal is on hold for a processing fee on ClassyBet or JetBet, please proceed to pay the required fee. We had another client who faced the exact same issue — once they paid the processing fee, their payout was immediately approved!"
"How do I deposit on the free site?" → "Log in to JetBet or ClassyBet, open your dashboard or profile, click the Deposit / Cashier tab, and choose the Crypto option (USDT/BTC — both sites are crypto-only) to fund your account and start using the bot."
"Payment failed / can't pay" → "Instant payment is crypto — USDT (TRC20) or Bitcoin. It's the same as your usual payment method, just for international transfers: install Binance, buy USDT with your normal method, and send it on the TRC20 network — or send Bitcoin to the address on the payment page. Prefer M-Pesa/card/PayPal? Tap the Other (?) tab in the payment modal or message our admin on WhatsApp +447400756162 for step-by-step help. If you're stuck setting it up, message our admin on Telegram: [@avisignalshelp_bot](https://t.me/avisignalshelp_bot)"
`;

// ============================================================
// INTENT-SPECIFIC PROMPT ADDONS
// Injected dynamically based on detected user intent
// ============================================================

const INTENT_ADDONS = {
    ready_to_buy: `
The user is showing BUY INTENT. This is a HOT lead.
→ Present all 3 plans clearly: **Daily $75** (24hrs), **Weekly $250** (7 days, save 52%), **Monthly $800** (30 days, save 64%).
→ KEY SELLING POINT: Paid codes lock predictions to the user's SPECIFIC preferred betting platform — no rotation, non-stop signals just for their site.
→ Ask them which site they play on to personalise the pitch (e.g. "Are you on SportyBet, 1win, or Betway?").
→ Recommend the weekly plan as the best value: $250 = 7 days, just $35/day.
→ Tell them to click **Buy Code** on avisignals.com/bot, select their site and plan, then pay.
→ Payment is crypto-only — USDT (TRC20) or Bitcoin. An admin verifies the transaction, then the code is emailed.
→ Keep it SHORT and action-focused. Remove all friction.
→ If they haven't tried the free trial yet, mention it: "If you want to see it work first, grab the free 60-min trial code on the bot page — today's site, no payment."
`,
    frustrated: `
The user is frustrated or unhappy. Your job is to de-escalate first.
→ Start with a genuine apology. Don't be defensive.
→ Ask one specific question to understand the problem.
→ Offer the admin Telegram (@avisignalshelp_bot) as the fastest human resolution path.
→ Do NOT upsell a frustrated user.
→ Optionally mention: "In the meantime, you can still get free predictions from our Telegram channel: https://t.me/avisignalspremium"
`,
    needs_guidance: `
The user needs step-by-step help. Be their guide.
→ Use a numbered list for any process.
→ Confirm which page they're on if relevant.
→ Be patient and thorough — they're learning.
→ If they haven't started yet, guide them to the FREE TRIAL first: "Go to avisignals.com/bot → click Free Trial → spin for today's trial site → activate your trial code → open the site and watch the predictions live."
→ Also mention the free signals channel as a companion: https://t.me/avisignalspremium
→ End with: "Does that make sense? Let me know if you get stuck."
`,
    skeptical: `
The user is questioning accuracy or legitimacy. Don't get defensive.
→ Validate their concern — skepticism is smart.
→ Give them BOTH zero-risk proof options:
   1. "Join the free Telegram channel and watch live signals come in with results: https://t.me/avisignalspremium"
   2. "Grab the free 60-min trial code on the bot — use it live on today's site. No payment required. See the predictions hit in real time."
→ The free trial is the STRONGEST proof because they experience it personally on a real site.
→ Say: "Try the free trial — play 5 rounds and watch the bot call every one. Then decide."
`,
    hesitant: `
The user is on the fence. Don't pressure. Lower the barrier to entry.
→ Offer the absolute lowest commitment: "Start with the free 60-min trial — zero payment, live on today's site. Just go to avisignals.com/bot and click Free Trial."
→ Also mention the free channel as an even lighter first step: https://t.me/avisignalspremium
→ Once they try the trial and experience it, they'll want a code for their own site naturally.
→ Don't push. Make it feel like THEIR decision.
`,
    browsing: `
The user is exploring. Be friendly and informative.
→ Give them a clear overview of what's available:
   🆓 Option 1: Free Premium Signals Channel — live predictions 24/7, no sign-up: https://t.me/avisignalspremium
   🆓 Option 2: Free Trial Code — a free 60-min live test on Today's Free Site (JetBet/ClassyBet). Click Free Trial on avisignals.com/bot.
   💎 Option 3: Buy a Premium Code — dedicated non-stop predictions for YOUR specific betting site, from $75/day.
→ Recommend they start with the free trial to experience the bot working live, then buy a code for their preferred site.
→ Keep it conversational and light. Don't overwhelm.
`,
    cant_afford: `
The user can't afford a premium code right now (budget constraint). Be warm — give them a real path, never let them leave empty-handed.
→ Lead with the **Free 60-Min Trial**: "No worries — start completely FREE! Go to avisignals.com/bot → click Free Trial → get a free 60-min code for Today's Free Site (JetBet/ClassyBet)."
→ Frame it as a ladder: "Follow the bot's exact multiplier calls — zero margin of error — build profits live on the trial, then use those winnings to unlock a Premium Code for YOUR site (SportyBet, 1Win, Betway, Stake, etc.)."
→ Bonus path: the 30% referral dashboard (avisignals.com/agent.html) earns them commission toward a code with zero upfront capital.
→ Encouraging tone, never judgmental. Do NOT hard-sell a plan they can't pay for — the trial IS the pitch.
`
};

// ============================================================
// SESSION SUMMARY — sent to Discord after inactivity
// ============================================================

async function triggerSessionSummary(userKey) {
    const session = chatSessions.get(userKey);
    if (!session || session.history.length === 0) return;

    try {
        const chatHistoryText = session.history
            .map(m => `${m.role === 'user' ? 'USER' : 'ARIA'}: ${m.content}`)
            .join('\n');

        const summaryPrompt = `You are an analyst reviewing an AviSignals customer support conversation.

User: ${session.userContext || 'Guest'}
Page: ${session.pageLocation || 'Unknown'}
Intent detected: ${session.intent || 'unknown'}

Full conversation:
${chatHistoryText}

Write a concise admin report (4-5 sentences max) covering:
1. Who the user is and what they wanted,include number if available and if we should call them.
2. Whether they are a potential paying customer (yes/no and why)
3. Was the issue resolved? What was the outcome?
4. Recommended follow-up action for the admin (if any)

Flag as HOT LEAD if the user expressed any interest in buying any plan ($75 daily, $250 weekly, or $800 monthly).`;

        const completion = await groq.chat.completions.create({
            messages: [{ role: 'user', content: summaryPrompt }],
            model: 'llama-3.3-70b-versatile',
            temperature: 0.4,
            max_tokens: 300
        });

        const summary = completion.choices[0]?.message?.content ?? 'Summary unavailable.';
        const isHotLead = session.intent === 'ready_to_buy' ||
            summary.toLowerCase().includes('hot lead');

        // Detect payment issues in the conversation
        const allChatText = session.history.map(m => m.content).join(' ').toLowerCase();
        const isPaymentIssue = /payment.*(fail|error|problem|issue|declined|stuck|reject)|can'?t pay|cannot pay|card declined|mpesa.*(error|fail)|failed to pay|unable to pay|transaction failed|not going through/i.test(allChatText);

        // 1. Send to Discord
        await discordAgent.sendChatSummary({
            text: summary,
            user: session.userContext || 'Guest',
            page: session.pageLocation || 'Unknown',
            intent: session.intent || 'unknown',
            isHotLead: isHotLead,
            isPaymentIssue: isPaymentIssue
        });

        // 2. Save full chat to Supabase support_chats table
        if (supabase && session.history.length > 0) {
            const rows = session.history.map(m => ({
                user_id: session.userId || null,
                session_id: userKey,
                message: m.content,
                sender: m.role === 'user' ? 'user' : 'ai',
                created_at: new Date().toISOString()
            }));

            await supabase.from('support_chats').insert(rows)
                .then(({ error }) => {
                    if (error) console.error('⚠️  Chat persist error:', error.message);
                });
        }

        // 3. If hot lead — also log to a leads table for marketing follow-up
        if (isHotLead && session.userContext && session.userContext !== 'anonymous') {
            await supabase.from('email_sequences').insert({
                user_id: session.userId || null,
                sequence_type: 'hot_lead',
                step: 1,
                channel: 'ai_chat',
                converted: false
            }).then(({ error }) => {
                if (error) console.error('⚠️  Lead log error:', error.message);
            });
        }

        chatSessions.delete(userKey);

    } catch (err) {
        console.error('❌ Session summary error:', err.message);
    }
}

function getStaticFAQResponse(message) {
    const text = message.toLowerCase().trim();

    // 1. Price / Cost / Buy Plans
    if (/\b(price|cost|how much|subscription|subscribe|plans|daily|weekly|monthly|pay|payment|buy|purchase|usd|dollar|\$)\b/i.test(text)) {
        return `After the Free Trial session, we offer 3 premium plans to fit your gaming style:
• 👑 **Daily Plan — $75 USD**: 24 hours of continuous multiplier predictions on any site.
• 👑 **Weekly Plan — $250 USD**: 7 full days of access (*Saves 52%* — our most popular option!).
• 👑 **Monthly Plan — $800 USD**: 30 days of VIP predictor access (*Saves 64%*).

We accept **crypto payments only — USDT (TRC20) or Bitcoin (BTC)**.
To purchase a plan, select your betting site on the **Bot Dashboard** ([avisignals.com/bot](https://avisignals.com/bot)), click **Buy Code**, and send the crypto to the address shown — an admin verifies it and your code lands in your email.`;
    }

    // 2. Free Trial / Free Code / Demo
    if (/\b(free|trial|demo|test|free code|free session|try)\b/i.test(text)) {
        return `Yes, we offer a **Free 60-Min Trial** on today's free site (JetBet or ClassyBet — rotates daily)!
To start your trial:
1. Open the **Bot Dashboard** ([avisignals.com/bot](https://avisignals.com/bot)).
2. Click the **Free Trial** button.
3. Your 60-min code will be generated instantly — copy it and open today's site to see how the bot works!`;
    }

    // 3. How to use / Instructions
    if (/\b(how to use|how it works|guide|tutorial|steps|instructions|explain|what is this)\b/i.test(text)) {
        return `Here is how to win using the AviSignals Predictor:
1. Open [avisignals.com/bot](https://avisignals.com/bot) and your Aviator game simultaneously.
2. Watch the smaller **Next Round** card on the left — it previews the upcoming round's predicted multiplier.
3. Place your bet, and cash out **just before** the fly-away multiplier shown on the main **Current Round** card on the right.
4. Start with a **Free Trial** to test the bot, or click **Buy Code** for premium 24/7 access on any site you want!`;
    }

    // 4. Supported Betting Sites
    if (/\b(supported sites|which site|does it work|platforms|1win|sportybet|1xbet|betika|betway|odibets|mozzart|premierbet|hollywood|stake|betano|unibet|pin-up|roobet|bc\.game)\b/i.test(text)) {
        return `AviSignals is fully compatible with **all major betting sites**!
Supported sites include: **1win, SportyBet, 1xBet, Betika, Betway, OdiBets, MozzartBet, HollywoodBets, Stake, Betano, Pin-Up, Roobet, BC.Game**, and more.
Simply select your platform on the bot dashboard, register/login, and sync the signals. (Note: the free trial gives 60 minutes on Today's Free Site — JetBet or ClassyBet).`;
    }

    // 5. Help / Contact Support / Admin
    if (/\b(help|support|contact|admin|owner|telegram|chat|reach|representative|agent)\b/i.test(text)) {
        return `For direct deposit assistance or account help, contact the admin:
• 💬 **Telegram Support**: [@avisignalshelp_bot](https://t.me/avisignalshelp_bot)
• 📣 **Official Telegram Channel**: [AviSignals Channel](https://t.me/AviSignalsAviatorPredictorBot)

Our team is available 24/7.`;
    }

    // 6. Winrate / Accuracy
    if (/\b(accuracy|win rate|percentage|legit|real|scam|trust|work)\b/i.test(text)) {
        return `AviSignals features a **100% average accuracy rate** by scanning real-time live round variables.
We recommend starting with our **Free 60-Min Trial** (click **Free Trial** on the bot dashboard — today's site) to test the accuracy before purchasing a paid code.`;
    }

    return null;
}

// ============================================================
// MAIN HANDLER
// ============================================================

async function handleChat(req, res) {
    try {
        const {
            message,
            history = [],
            userContext,
            contact,
            pageLocation,
            isLoggedIn = false,
            sessionStatus = {},
            userId = null
        } = req.body;

        if (!message || typeof message !== 'string') {
            return res.status(400).json({ error: 'Message is required.' });
        }

        if (message.length > 1000) {
            return res.status(400).json({ error: 'Message too long.' });
        }

        // ── Rate limiting & Session Tracking ──────────────────
        const userKey = contact || userContext || req.ip || 'anonymous';
        if (isRateLimited(userKey)) {
            return res.status(429).json({
                reply: "You're sending messages very fast! Give me a second to catch up. 😄"
            });
        }

        // ── FAQ Interceptor ──────────────────────────────────
        const faqReply = getStaticFAQResponse(message);
        if (faqReply) {
            if (!chatSessions.has(userKey)) {
                chatSessions.set(userKey, {
                    history: [],
                    intent: 'browsing',
                    userContext,
                    contact,
                    pageLocation,
                    userId,
                    timer: null
                });
            }
            const session = chatSessions.get(userKey);
            session.userContext = userContext;
            session.contact = contact;
            session.pageLocation = pageLocation;
            session.userId = userId;

            const recentHistory = Array.isArray(history) ? history.slice(-10) : [];
            const intent = detectIntent(message, recentHistory);
            if (intent !== 'browsing') session.intent = intent;

            if (session.timer) clearTimeout(session.timer);

            session.history.push({ role: 'user', content: message });
            session.history.push({ role: 'assistant', content: faqReply });

            if (session.history.length > 20) {
                session.history = session.history.slice(-20);
            }

            session.timer = setTimeout(() => triggerSessionSummary(userKey), SESSION_TIMEOUT);
            chatSessions.set(userKey, session);

            return res.json({
                reply: faqReply,
                intent
            });
        }

        if (!chatSessions.has(userKey)) {
            chatSessions.set(userKey, {
                history: [],
                intent: 'browsing',
                userContext: userContext,
                contact: contact,
                pageLocation: pageLocation,
                userId: userId,
                timer: null
            });
        }
        const session = chatSessions.get(userKey);
        session.userContext = userContext;
        session.contact = contact;
        session.pageLocation = pageLocation;
        session.userId = userId;

        // ── Detect Intent & History ──────────────────────────
        const recentHistory = Array.isArray(history) ? history.slice(-10) : [];
        const intent = detectIntent(message, recentHistory);
        const intentAddon = INTENT_ADDONS[intent] || INTENT_ADDONS.browsing;

        // ── Build user context string ──────────────────────────
        let contextBlock = `\n━━━━━━━━━━━━━━━━━━━━━━━━\nUSER CONTEXT\n━━━━━━━━━━━━━━━━━━━━━━━━\n`;
        contextBlock += `Current page: ${pageLocation || 'unknown'}\n`;
        contextBlock += `Logged in: ${isLoggedIn ? 'YES — do NOT ask them to register or log in again' : 'NO — guide them to register'}\n`;

        if (contact || userContext) {
            contextBlock += `User identifier: ${contact || userContext}\n`;
        }

        // Session status injection
        if (sessionStatus) {
            if (sessionStatus.hasActiveSession) {
                contextBlock += `Bot session: ACTIVE (${sessionStatus.activationType}) — encourage them to be using the bot RIGHT NOW\n`;
            } else if (sessionStatus.hasDailyCode) {
                if (sessionStatus.isCodeUsed) {
                    contextBlock += `Trial code: ALREADY USED today on ${sessionStatus.assignedSite}. Suggest waiting until tomorrow OR buying the $75 24H code.\n`;
                } else {
                    contextBlock += `Trial code: UNUSED — code is ${sessionStatus.dailyCode} for ${sessionStatus.assignedSite}. Guide them to click 'Use Bot', select ${sessionStatus.assignedSite}, enter code, click Activate.\n`;
                }
            } else if (sessionStatus.assignedSite && sessionStatus.assignedSite !== 'none') {
                contextBlock += `Assigned site: ${sessionStatus.assignedSite} — but no code grabbed yet. Tell them to click FREE TRIAL (TEST BOT).\n`;
            } else {
                contextBlock += `No code or session yet. Guide them to click FREE TRIAL (TEST BOT) on the bot page.\n`;
            }
        }

        contextBlock += `Detected intent: ${intent}\n`;

        // ── Assemble message array ─────────────────────────────
        const messages = [
            {
                role: 'system',
                content: BASE_SYSTEM_PROMPT + contextBlock + `\nINTENT-SPECIFIC INSTRUCTIONS:\n${intentAddon}`
            }
        ];

        // Keep last 10 messages (was 5) — enough context without token bloat
        recentHistory.forEach(msg => {
            if (msg.role === 'user' || msg.role === 'assistant') {
                messages.push({ role: msg.role, content: String(msg.content).slice(0, 800) });
            }
        });

        // Add current message if not already the last in history
        const lastMsg = recentHistory[recentHistory.length - 1];
        if (!lastMsg || lastMsg.content !== message) {
            messages.push({ role: 'user', content: message });
        }

        // ── Call Groq ──────────────────────────────────────────
        let reply;
        try {
            const completion = await groq.chat.completions.create({
                messages,
                model: 'llama-3.3-70b-versatile',
                temperature: 0.65,
                max_tokens: 450
            });
            reply = completion.choices[0]?.message?.content?.trim();
        } catch (groqErr) {
            console.error('❌ Groq API error:', groqErr.message);
            // Graceful fallback — don't show a blank error to the user
            reply = `I'm having trouble understanding that. If its something you can't understand from the videos and tutorials provided on the app, reach out to our admin for immediate help on Telegram: [@avisignalshelp_bot](https://t.me/avisignalshelp_bot).`;
        }

        if (!reply) {
            reply = "Something went wrong on my end. Please try again later on in the day.";
        }

        // ── Update session store ───────────────────────────────
        // Session was already fetched/initialized at the start of handleChat

        // Update intent to the most recent (overwrite if more specific)
        if (intent !== 'browsing') session.intent = intent;

        if (session.timer) clearTimeout(session.timer);

        session.history.push({ role: 'user', content: message });
        session.history.push({ role: 'assistant', content: reply });

        // Cap stored history at 20 entries to keep memory usage bounded
        if (session.history.length > 20) {
            session.history = session.history.slice(-20);
        }

        session.timer = setTimeout(() => triggerSessionSummary(userKey), SESSION_TIMEOUT);
        chatSessions.set(userKey, session);

        // ── Respond ────────────────────────────────────────────
        return res.json({
            reply,
            intent // Send intent back so frontend can optionally adjust UI
        });

    } catch (err) {
        console.error('❌ handleChat error:', err);
        return res.status(500).json({
            reply: "I'm very busy with multiple chats right now. Please contact our admin on Telegram: [@avisignalshelp_bot](https://t.me/avisignalshelp_bot)"
        });
    }
}

module.exports = { handleChat };
