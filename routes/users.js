// routes/users.js - Supabase backed User & Activation management
const express = require('express');
const router = express.Router();
const fetch = require('node-fetch');
const discordAgent = require('../Agent/discordAgent');

// Telegram configuration (Fallback or analytics)
const telegramBotToken = process.env.TELEGRAM_BOT_TOKEN;
const telegramChatId = process.env.TELEGRAM_CHAT_ID;

// Helper function to send to Telegram (Professional Alert System)
const sendToTelegram = async (message) => {
  try {
    const response = await fetch(`https://api.telegram.org/bot${telegramBotToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: telegramChatId,
        text: message,
        parse_mode: 'HTML'
      })
    });
    return await response.json();
  } catch (error) {
    console.error('❌ Telegram Alert Failed:', error.message);
    return { success: false, error: error.message };
  }
};

// CORS middleware
router.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(200);
  next();
});

/**
 * SYNC PROFILE
 * Syncs user auth data with the profiles table
 */
router.post('/sync-profile', async (req, res) => {
  try {
    const { id, email, phone, referrer } = req.body;
    if (!id || !email) return res.status(400).json({ success: false, error: 'Missing req fields' });

    if (!req.supabaseAdmin) {
      return res.status(503).json({ success: false, error: 'Database admin client not available' });
    }

    const upsertData = { 
      id, 
      email, 
      phone, 
      last_seen: new Date().toISOString() 
    };

    if (referrer) {
      upsertData.full_name = referrer;
    }

    const { data, error } = await req.supabaseAdmin
      .from('profiles')
      .upsert(upsertData);

    if (error) throw error;

    res.json({ success: true, data });
  } catch (err) {
    console.error('❌ Sync Profile Error:', err.message);
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * LOG ACTIVATION
 * Records when a user uses an activation code
 */
router.post('/log-activation', async (req, res) => {
  try {
    const { user_id, email, code, code_type, site } = req.body;
    if (!user_id || !code) return res.status(400).json({ success: false, error: 'Missing fields' });

    const { data, error } = await req.supabaseAdmin
      .from('activations')
      .insert([{ user_id, code, code_type, site }]);

    if (error) throw error;

    // Discord Alert
    await discordAgent.sendAlert('ACTIVATION_LOG', `User action logged: ACTIVATION_LOG\nDetails: ${JSON.stringify({ user: email, code, code_type, site })}`, 'info');

    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

/**
 * GET MY ACCOUNT
 * Authenticated account snapshot: profile + recent activations & payments
 * scoped strictly to the Bearer-token auth user.
 */
router.get('/me/account', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!token) {
      return res.status(401).json({ success: false, error: 'Authentication required' });
    }

    const db = req.supabaseAdmin || req.supabase;
    if (!db) {
      return res.status(503).json({ success: false, error: 'Database client not available' });
    }

    const { data: authData, error: authErr } = await db.auth.getUser(token);
    if (authErr || !authData?.user) {
      return res.status(401).json({ success: false, error: 'Invalid or expired session' });
    }
    const authUser = authData.user;
    const email = (authUser.email || '').trim().toLowerCase();

    // All profile rows owned by this auth user: auth-id row + legacy email-matched rows
    const profileIds = [authUser.id];
    let primaryProfile = null;
    try {
      const profileQueries = [
        db.from('profiles').select('*').eq('id', authUser.id)
      ];
      if (email) {
        profileQueries.push(
          db.from('profiles').select('*').ilike('email', email)
        );
      }
      const profileResults = await Promise.all(profileQueries);
      const matchedProfiles = [];
      profileResults.forEach(({ data, error }) => {
        if (error) {
          console.warn('⚠️ /me/account profile lookup warning:', error.message);
          return;
        }
        (data || []).forEach(p => matchedProfiles.push(p));
      });
      matchedProfiles.forEach(p => {
        if (p && p.id && !profileIds.includes(p.id)) profileIds.push(p.id);
      });
      primaryProfile = matchedProfiles.find(p => p.id === authUser.id) || matchedProfiles[0] || null;
    } catch (profileErr) {
      console.warn('⚠️ /me/account profile lookup failed:', profileErr.message);
    }

    const [acts, pays] = await Promise.all([
      db.from('activations')
        .select('id, code, site, code_type, activated_at')
        .in('user_id', profileIds)
        .order('activated_at', { ascending: false })
        .limit(25),
      db.from('payments')
        .select('id, reference, amount, currency, method, status, created_at')
        .in('user_id', profileIds)
        .order('created_at', { ascending: false })
        .limit(25)
    ]);

    if (acts.error) console.warn('⚠️ /me/account activations query warning:', acts.error.message);
    if (pays.error) console.warn('⚠️ /me/account payments query warning:', pays.error.message);

    res.json({
      success: true,
      account: {
        id: authUser.id,
        email: primaryProfile?.email || authUser.email || '',
        phone: primaryProfile?.phone || authUser.user_metadata?.phone || authUser.phone || '',
        created_at: authUser.created_at || primaryProfile?.created_at || null,
        assigned_site: primaryProfile?.assigned_site || null
      },
      activations: acts.data || [],
      payments: pays.data || []
    });
  } catch (err) {
    console.error('❌ /me/account error:', err.message);
    res.status(500).json({ success: false, error: 'Server error' });
  }
});

/**
 * GET PROFILE
 */
router.get('/:id', async (req, res) => {
  try {
    const { data, error } = await req.supabaseAdmin
      .from('profiles')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (error) throw error;
    res.json({ success: true, data });
  } catch (err) {
    res.status(404).json({ success: false, error: 'Profile not found' });
  }
});

module.exports = router;
