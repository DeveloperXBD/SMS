const SMSCODE_BASE = "https://api.smscode.gg/v2";

// আপনার Telegram Admin User ID
const ADMIN_IDS = [8254636146];

// Admin Panel পাসওয়ার্ড ও কমান্ড
const ADMIN_LOGIN_CMD = "/diptoadmin";
const ADMIN_PASSCODE = "4549240662437567";

// Support লিংক
const SUPPORT_URL = "https://t.me/allotpofficial";

// API দামের ওপর লাভের গুণক (ব্যবহারকারীর কাছে প্রদর্শিত নয়)
const PROFIT_MULTIPLIER = 1.25;

// নতুন রেফারেল ইউজার ভেরিফাই ও প্রথম ডিপোজিট/কেনাকাটা করলে রেফারার পাবে (USD)
const REFERRAL_BONUS_USD = 0.05;

// Smscode.gg Webhook Secret (ঐচ্ছিক)
const SMSCODE_WEBHOOK_SECRET = "";

// বাধ্যতামূলক চ্যানেলসমূহ
const REQUIRED_CHANNELS = ["@Allotpactivity", "@allotpofficial"];

// Activity লগ চ্যানেল
const ACTIVITY_CHANNEL = "@Allotpactivity";

// আপনার দেওয়া Animated Premium Custom Emoji IDs
const CUSTOM_EMOJIS = {
  telegram: "5206208353751024833",
  breaking: "5456140674028019486",
  urgent: "5224607267797606837",
  ban: "5260293700088511294",
  cancel: "5240241223632954241",
  exclamation: "5274099962655816924",
  question: "5436113877181941026",
  warning_yellow: "5447644880824181073",
  chat: "5443038326535759644",
  dollar: "5409048419211682843",
  whatsapp: "5206383450977750405",
};

function ce(key, fallback = "⚡") {
  const id = CUSTOM_EMOJIS[key];
  if (!id) return fallback;
  return `<tg-emoji emoji-id="${id}">${fallback}</tg-emoji>`;
}

// ডিফল্ট সেটিংস (Admin Panel থেকে পরিবর্তনযোগ্য)
const DEFAULT_SETTINGS = {
  usdtToBdtRate: 130,
  minUsdt: 0.5,
  minBdt: 100,
  maintenance: false,
  maintenanceReason: "সিস্টেম আপগ্রেড ও সার্ভার রক্ষণাবেক্ষণ চলছে। কিছুক্ষণ পর আবার চেষ্টা করুন।",
};

// পেমেন্ট মেথড তথ্য
const PAYMENT_METHODS = {
  usdt_bep20: {
    title: "USDT (BEP20)",
    network: "BNB Smart Chain (BEP20)",
    details: "<code>0x28ea1c960a4e3f379cef7e357be6c9df70d6f138</code>",
    currency: "USD",
  },
  binance_pay: {
    title: "Binance Pay",
    network: "Binance ID Transfer",
    details: "Binance UID: <code>757389455</code>",
    currency: "USD",
  },
  bkash: {
    title: "bKash",
    network: "Send Money (Personal)",
    details: "Number: <code>01993577686</code>",
    currency: "BDT",
  },
  nagad: {
    title: "Nagad",
    network: "Send Money (Personal)",
    details: "Number: <code>01993577686</code>",
    currency: "BDT",
  },
  upay: {
    title: "Upay",
    network: "Send Money (Personal)",
    details: "Number: <code>01993577686</code>",
    currency: "BDT",
  },
  rocket: {
    title: "Rocket",
    network: "Send Money (Personal)",
    details: "Number: <code>019649828834</code>",
    currency: "BDT",
  },
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (
      request.method === "POST" &&
      (url.pathname.endsWith("/webhook") || request.headers.get("x-webhook-signature"))
    ) {
      ctx.waitUntil(handleSmscodeWebhook(request, env));
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    if (request.method !== "POST") {
      return new Response("⚡ SMS OTP Hero Bot Worker Active", { status: 200 });
    }

    const update = await request.json();

    if (update.message) {
      ctx.waitUntil(handleMessage(update.message, env));
    } else if (update.callback_query) {
      ctx.waitUntil(handleCallback(update.callback_query, env));
    }

    return new Response("OK", { status: 200 });
  },
};

function isAdmin(chatId) {
  return ADMIN_IDS.includes(Number(chatId));
}

async function getSettings(env) {
  const raw = await env.BOT_DB.get("system:settings");
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

async function saveSettings(env, settings) {
  await env.BOT_DB.put("system:settings", JSON.stringify(settings));
}

async function isAdminSessionActive(env, chatId) {
  if (!isAdmin(chatId)) return false;
  const flag = await env.BOT_DB.get(`admin_auth:${chatId}`);
  return flag === "1";
}

async function setAdminSession(env, chatId, active = true) {
  if (active) {
    await env.BOT_DB.put(`admin_auth:${chatId}`, "1", { expirationTtl: 86400 });
  } else {
    await env.BOT_DB.delete(`admin_auth:${chatId}`);
  }
}

function mainInlineKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: "🚀 Buy Number", callback_data: "buy:countries:0" },
        { text: "⚡ Active Orders", callback_data: "orders:active" },
      ],
      [
        { text: "💳 Deposit", callback_data: "menu:deposit" },
        { text: "👤 My Account", callback_data: "menu:account" },
      ],
      [
        { text: "🎁 Refer & Earn", callback_data: "menu:refer" },
        { text: "💬 Support", url: SUPPORT_URL },
      ],
    ],
  };
}

function forceJoinKeyboard() {
  const rows = REQUIRED_CHANNELS.map((ch) => {
    const clean = ch.replace(/^@/, "");
    return [{ text: `📢 Join ${ch}`, url: `https://t.me/${clean}` }];
  });
  rows.push([{ text: "✅ জয়েন করেছি — ভেরিফাই করুন", callback_data: "forcejoin:verify" }]);
  return { inline_keyboard: rows };
}

async function checkForceJoin(env, chatId) {
  for (const ch of REQUIRED_CHANNELS) {
    const channelUsername = ch.startsWith("@") ? ch : `@${ch}`;
    const res = await tgApi(env, "getChatMember", {
      chat_id: channelUsername,
      user_id: Number(chatId),
    });
    const json = await res.json();
    const status = json?.result?.status;
    if (!status || ["left", "kicked", "restricted"].includes(status)) {
      return { ok: false, missing: channelUsername };
    }
  }
  return { ok: true };
}

async function postActivityLog(env, htmlText) {
  if (!ACTIVITY_CHANNEL) return;
  try {
    await sendMessage(env, ACTIVITY_CHANNEL, htmlText);
  } catch {
    // Activity channel পোস্ট ব্যর্থ হলেও মূল প্রসেস বন্ধ হবে না
  }
}

async function getUser(env, chatId, referredBy = null, firstName = "User") {
  const numId = Number(chatId);
  const idStr = String(numId);
  const key = `user:${idStr}`;
  const raw = await env.BOT_DB.get(key);

  if (raw) {
    const u = JSON.parse(raw);
    u.id = Number(u.id || numId);
    if (firstName && u.firstName !== firstName) {
      u.firstName = firstName;
      await env.BOT_DB.put(key, JSON.stringify(u));
    }
    return u;
  }

  const fresh = {
    id: numId,
    firstName,
    verified: false,
    banned: false,
    banReason: "",
    balanceUsd: 0.0,
    totalSpentUsd: 0.0,
    totalDepositedUsd: 0.0,
    referralCount: 0,
    referralEarnedUsd: 0.0,
    referredBy: referredBy && String(referredBy) !== idStr ? Number(referredBy) : null,
    referralCounted: false,
    referralRewarded: false,
    draft: {},
    pendingAction: null,
    orders: {},
    createdAt: new Date().toISOString(),
  };

  await env.BOT_DB.put(key, JSON.stringify(fresh));

  const idxRaw = await env.BOT_DB.get("index:users");
  const idx = idxRaw ? JSON.parse(idxRaw) : [];
  if (!idx.includes(idStr)) {
    idx.push(idStr);
    await env.BOT_DB.put("index:users", JSON.stringify(idx));
  }

  return fresh;
}

async function saveUser(env, chatId, user) {
  const numId = Number(chatId);
  user.id = numId;
  await env.BOT_DB.put(`user:${numId}`, JSON.stringify(user));
}

async function finalizeReferralJoinIfNeeded(env, user) {
  if (user.referredBy && !user.referralCounted) {
    const refId = Number(user.referredBy);
    if (refId !== Number(user.id)) {
      const refUser = await getUser(env, refId);
      refUser.referralCount = Number(refUser.referralCount || 0) + 1;
      await saveUser(env, refId, refUser);
      user.referralCounted = true;
      await saveUser(env, user.id, user);
    }
  }
}

async function grantReferralBonusIfEligible(env, buyerUser) {
  if (buyerUser.referredBy && !buyerUser.referralRewarded && REFERRAL_BONUS_USD > 0) {
    const refId = Number(buyerUser.referredBy);
    const referrer = await getUser(env, refId);
    referrer.balanceUsd = Number((Number(referrer.balanceUsd || 0) + REFERRAL_BONUS_USD).toFixed(4));
    referrer.referralEarnedUsd = Number((Number(referrer.referralEarnedUsd || 0) + REFERRAL_BONUS_USD).toFixed(4));
    buyerUser.referralRewarded = true;
    await saveUser(env, refId, referrer);
    await sendMessage(
      env,
      refId,
      `${ce("dollar", "🎁")} <b>রেফারেল বোনাস পেয়েছেন!</b>\n\n• বোনাস: <b>+$${REFERRAL_BONUS_USD.toFixed(4)}</b>\n• নতুন ব্যালেন্স: <b>$${referrer.balanceUsd.toFixed(4)}</b>`
    );
  }
}

async function mapOrderToUser(env, orderId, chatId) {
  await env.BOT_DB.put(`order_owner:${orderId}`, String(chatId));
}

async function getOrderOwner(env, orderId) {
  return await env.BOT_DB.get(`order_owner:${orderId}`);
}

async function smscodeFetch(env, path, options = {}) {
  const headers = {
    Authorization: `Bearer ${env.SMSCODE_API_KEY}`,
    "Content-Type": "application/json",
    ...(options.headers || {}),
  };

  const res = await fetch(`${SMSCODE_BASE}${path}`, {
    ...options,
    headers,
  });

  const data = await res.json();
  if (!res.ok || data.success === false) {
    throw new Error(data?.error?.message || `API Error (${res.status})`);
  }
  return data.data;
}

function calcUserPrice(apiPriceObj) {
  const baseUsd = parseFloat(apiPriceObj?.amount || "0");
  const finalUsd = Number(Math.max(0.01, baseUsd * PROFIT_MULTIPLIER).toFixed(4));
  return { baseUsd, finalUsd };
}

function getServiceBadge(name = "") {
  const lower = String(name).toLowerCase();
  if (lower.includes("telegram")) return ce("telegram", "✈️");
  if (lower.includes("whatsapp")) return ce("whatsapp", "💬");
  if (lower.includes("google") || lower.includes("gmail")) return "🔴";
  if (lower.includes("tiktok")) return "🎵";
  if (lower.includes("instagram")) return "📸";
  if (lower.includes("facebook")) return "📘";
  return "🔹";
}

function getServiceButtonLabel(name = "") {
  const lower = String(name).toLowerCase();
  if (lower.includes("telegram")) return `✈️ ${name}`;
  if (lower.includes("whatsapp")) return `💬 ${name}`;
  return `🔹 ${name}`;
}

function sortServicesPriority(services = []) {
  const priorityScore = (name = "") => {
    const n = String(name).toLowerCase();
    if (n.includes("telegram")) return 0;
    if (n.includes("whatsapp")) return 1;
    return 2;
  };
  return [...services].sort((a, b) => {
    const pa = priorityScore(a.name);
    const pb = priorityScore(b.name);
    if (pa !== pb) return pa - pb;
    return String(a.name || "").localeCompare(String(b.name || ""));
  });
}

async function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!secret) return true;
  if (!signatureHeader) return false;
  const cleanSig = signatureHeader.replace(/^sha256=/i, "").trim().toLowerCase();
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  const hex = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hex === cleanSig;
}

async function handleSmscodeWebhook(request, env) {
  const rawBody = await request.text();
  const sig = request.headers.get("x-webhook-signature");
  const valid = await verifyWebhookSignature(rawBody, sig, SMSCODE_WEBHOOK_SECRET);
  if (!valid) return;

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return;
  }

  const event = payload?.event || "";
  const data = payload?.data || {};
  const orderId = data?.order_id;
  if (!orderId) return;

  const ownerId = await getOrderOwner(env, orderId);
  if (!ownerId) return;

  const user = await getUser(env, ownerId);
  const existing = user.orders[orderId] || { id: orderId, phone: data.phone_number || "N/A" };

  if (event === "order.otp_received") {
    const code = data.otp_code;
    const msg = data.otp_message;
    existing.status = "OTP_RECEIVED";
    existing.otpCode = code || existing.otpCode || null;
    existing.otpMessage = msg || existing.otpMessage || null;
    user.orders[orderId] = existing;
    await saveUser(env, ownerId, user);

    const notifyText =
      `${ce("chat", "🔔")} <b>নতুন OTP / SMS এসেছে!</b>\n` +
      `╔════════════════════╗\n` +
      `║ 🆔 Order: <code>#${orderId}</code>\n` +
      `║ 📞 নম্বর: <code>${escapeHtml(existing.phone)}</code>\n` +
      (data.country ? `║ 🌍 দেশ: <b>${escapeHtml(data.country)}</b>\n` : "") +
      (data.platform ? `║ ${getServiceBadge(data.platform)} সার্ভিস: <b>${escapeHtml(data.platform)}</b>\n` : "") +
      (code ? `║ 🔐 OTP: <code>${escapeHtml(code)}</code>\n` : "") +
      (msg ? `║ ${ce("chat", "💬")} SMS: <code>${escapeHtml(msg)}</code>\n` : "") +
      `╚════════════════════╝`;

    await sendMessage(env, ownerId, notifyText, {
      inline_keyboard: [
        [{ text: "✅ Finish Order", callback_data: `order:finish:${orderId}` }],
        [{ text: "🏠 Main Dashboard", callback_data: "menu:main" }],
      ],
    });
  } else if (event === "order.expired" || event === "order.canceled") {
    existing.status = event === "order.expired" ? "EXPIRED" : "CANCELED";
    if (existing.chargedUsd && !existing.refunded) {
      user.balanceUsd = Number((user.balanceUsd + existing.chargedUsd).toFixed(4));
      existing.refunded = true;
      await sendMessage(
        env,
        ownerId,
        `${ce("cancel", "♻️")} <b>অটো-রিফান্ড সম্পন্ন (${existing.status})</b>\n\n` +
          `• Order: <code>#${orderId}</code>\n` +
          `• নম্বর: <code>${escapeHtml(existing.phone)}</code>\n` +
          `• ফেরত ব্যালেন্স: <b>+$${existing.chargedUsd.toFixed(4)}</b>\n` +
          `• নতুন ব্যালেন্স: <b>$${user.balanceUsd.toFixed(4)}</b>`,
        mainInlineKeyboard()
      );
    }
    user.orders[orderId] = existing;
    await saveUser(env, ownerId, user);
  } else if (event === "order.completed") {
    existing.status = "COMPLETED";
    user.orders[orderId] = existing;
    await saveUser(env, ownerId, user);
  }
}

async function renderDashboardText(env, user) {
  const settings = await getSettings(env);
  const uid = Number(user.id);
  const orders = Object.values(user.orders || {});
  const activeOrders = orders.filter((o) => o.status === "ACTIVE" || o.status === "OTP_RECEIVED").length;

  return (
    `${ce("breaking", "⚡")} <b>HERO SMS OTP DASHBOARD</b>\n` +
    `╔════════════════════╗\n` +
    `║ 👋 ইউজার: <b>${escapeHtml(user.firstName || "User")}</b>\n` +
    `║ 🆔 UID: <code>${uid}</code>\n` +
    `║ ${ce("dollar", "💰")} ব্যালেন্স: <code>$${Number(user.balanceUsd || 0).toFixed(4)}</code>\n` +
    `║ 🔥 সক্রিয়: <code>${activeOrders}</code> | 📦 মোট: <code>${orders.length}</code>\n` +
    `║ 🎁 রেফার: <code>${Number(user.referralCount || 0)}</code> (<code>$${Number(user.referralEarnedUsd || 0).toFixed(4)}</code>)\n` +
    `║ ${ce("dollar", "💵")} রেট: <code>1$ = ৳${settings.usdtToBdtRate}</code>\n` +
    `╚════════════════════╝\n` +
    `${ce("question", "💡")} <i>নিচের বাটনগুলো থেকে অপশন বেছে নিন।</i>`
  );
}

async function renderDepositMenu(env, chatId, messageId, user) {
  const settings = await getSettings(env);
  const text =
    `${ce("dollar", "💳")} <b>DEPOSIT BALANCE</b>\n` +
    `╔════════════════════╗\n` +
    `║ • ব্যালেন্স: <code>$${Number(user.balanceUsd || 0).toFixed(4)}</code>\n` +
    `║ • আপনার UID: <code>${Number(user.id)}</code>\n` +
    `║ • USDT রেট: <code>1 USDT = ৳${settings.usdtToBdtRate}</code>\n` +
    `║ • সর্বনিম্ন: <code>$${settings.minUsdt}</code> / <code>৳${settings.minBdt}</code>\n` +
    `╚════════════════════╝\n` +
    `পেমেন্ট মেথড সিলেক্ট করুন:`;

  const kb = {
    inline_keyboard: [
      [
        { text: "💎 USDT (BEP20)", callback_data: "dep:method:usdt_bep20" },
        { text: "🟡 Binance Pay", callback_data: "dep:method:binance_pay" },
      ],
      [
        { text: "🩷 bKash", callback_data: "dep:method:bkash" },
        { text: "🟠 Nagad", callback_data: "dep:method:nagad" },
      ],
      [
        { text: "🔵 Upay", callback_data: "dep:method:upay" },
        { text: "🟣 Rocket", callback_data: "dep:method:rocket" },
      ],
      [{ text: "⬅️ Main Dashboard", callback_data: "menu:main" }],
    ],
  };

  if (messageId) {
    await editMessage(env, chatId, messageId, text, kb);
  } else {
    await sendMessage(env, chatId, text, kb);
  }
}

async function renderAdminPanel(env, chatId, messageId) {
  const settings = await getSettings(env);
  const idxRaw = await env.BOT_DB.get("index:users");
  const totalUsers = idxRaw ? JSON.parse(idxRaw).length : 0;

  let panelBalText = "N/A";
  try {
    const panelBal = await smscodeFetch(env, "/balance");
    panelBalText = `$${panelBal?.balance?.amount || "0.00"}`;
  } catch {
    panelBalText = "Check API";
  }

  const maintStatus = settings.maintenance
    ? `${ce("warning_yellow", "🛠️")} <b>ON (Maintenance Active)</b>`
    : "✅ <b>OFF (Live)</b>";

  const text =
    `${ce("breaking", "🛡️")} <b>ADMIN CONTROL PANEL</b>\n` +
    `╔════════════════════╗\n` +
    `║ • Admin UID: <code>${Number(chatId)}</code>\n` +
    `║ • Panel Bal: <code>${escapeHtml(panelBalText)}</code>\n` +
    `║ • মোট ইউজার: <code>${totalUsers}</code> জন\n` +
    `║ • USDT রেট: <code>৳${settings.usdtToBdtRate}</code>\n` +
    `║ • Min USD / BDT: <code>$${settings.minUsdt}</code> / <code>৳${settings.minBdt}</code>\n` +
    `╚════════════════════╝\n` +
    `• সিস্টেম স্ট্যাটাস: ${maintStatus}\n` +
    `• ব্যালেন্স: <code>/addbal UID 2.00</code> | <code>/setbal UID 5.00</code>\n` +
    `• ব্যান/আনব্যান: <code>/ban UID কারণ</code> | <code>/unban UID</code>`;

  const kb = {
    inline_keyboard: [
      [
        { text: "💱 USDT রেট", callback_data: "adm:set_rate" },
        { text: "📏 Min Limit", callback_data: "adm:set_min" },
      ],
      [
        { text: "💰 ব্যালেন্স দিন", callback_data: "adm:ask_addbal" },
        { text: "🔎 ইউজার দেখুন", callback_data: "adm:ask_userinfo" },
      ],
      [
        { text: "🚫 Ban User", callback_data: "adm:ask_ban" },
        { text: "✅ Unban User", callback_data: "adm:ask_unban" },
      ],
      [
        {
          text: settings.maintenance ? "🟢 Maintenance OFF" : "🛠️ Maintenance ON",
          callback_data: "adm:toggle_maint",
        },
        { text: "📢 Broadcast", callback_data: "adm:broadcast" },
      ],
      [
        { text: "🔒 লক করুন", callback_data: "adm:logout" },
        { text: "🏠 Dashboard", callback_data: "menu:main" },
      ],
    ],
  };

  if (messageId) {
    await editMessage(env, chatId, messageId, text, kb);
  } else {
    await sendMessage(env, chatId, text, kb);
  }
}

async function renderServicePage(env, chatId, messageId, user, page = 0) {
  const countryId = user.draft?.countryId;
  const countryName = user.draft?.countryName || "Selected Country";
  const searchQuery = (user.draft?.serviceSearch || "").trim().toLowerCase();

  const rawServices = await smscodeFetch(env, `/catalog/services?country_id=${countryId}`);
  let filtered = sortServicesPriority((rawServices || []).filter((s) => s.active !== false));

  if (searchQuery) {
    filtered = filtered.filter((s) => String(s.name || "").toLowerCase().includes(searchQuery));
  }

  const perPage = 10;
  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const safePage = Math.max(0, Math.min(page, totalPages - 1));
  const slice = filtered.slice(safePage * perPage, (safePage + 1) * perPage);

  const rows = [];
  for (let i = 0; i < slice.length; i += 2) {
    const row = [];
    const s1 = slice[i];
    row.push({ text: getServiceButtonLabel(s1.name), callback_data: `buy:service:${s1.id}` });
    if (slice[i + 1]) {
      const s2 = slice[i + 1];
      row.push({ text: getServiceButtonLabel(s2.name), callback_data: `buy:service:${s2.id}` });
    }
    rows.push(row);
  }

  const navRow = [];
  if (safePage > 0) {
    navRow.push({ text: "◀️ Prev", callback_data: `buy:services:${safePage - 1}` });
  }
  if (safePage < totalPages - 1) {
    navRow.push({ text: "Next ▶️", callback_data: `buy:services:${safePage + 1}` });
  }
  if (navRow.length) rows.push(navRow);

  const toolRow = [{ text: "🔍 Search Service", callback_data: "buy:search_ask" }];
  if (searchQuery) {
    toolRow.push({ text: "✖️ Clear Filter", callback_data: "buy:search_clear" });
  }
  rows.push(toolRow);
  rows.push([{ text: "⬅️ দেশ বদলান", callback_data: "buy:countries:0" }]);

  const filterBadge = searchQuery ? `\n🔎 ফিল্টার: <code>${escapeHtml(searchQuery)}</code> (${filtered.length}টি)` : "";
  const header =
    `${ce("chat", "📲")} <b>ধাপ ২/৪: সার্ভিস সিলেক্ট করুন</b>\n` +
    `🌍 দেশ: <b>${escapeHtml(countryName)}</b> | Page <code>${safePage + 1}/${totalPages}</code>${filterBadge}`;

  if (filtered.length === 0) {
    await editMessage(env, chatId, messageId, `${header}\n\n${ce("warning_yellow", "⚠️")} কোনো সার্ভিস মেলেনি।`, {
      inline_keyboard: [
        [
          { text: "🔍 আবার খুঁজুন", callback_data: "buy:search_ask" },
          { text: "✖️ Clear Filter", callback_data: "buy:search_clear" },
        ],
        [{ text: "⬅️ দেশ বদলান", callback_data: "buy:countries:0" }],
      ],
    });
    return;
  }

  await editMessage(env, chatId, messageId, header, { inline_keyboard: rows });
}

async function applyBanState(env, targetId, banned, reason = "") {
  const numTarget = Number(targetId);
  if (isAdmin(numTarget) && banned) {
    return { ok: false, message: "⚠️ Admin আইডি ব্যান করা যাবে না।" };
  }
  const target = await getUser(env, numTarget);
  target.banned = Boolean(banned);
  target.banReason = banned ? reason || "নীতিমালা লঙ্ঘন" : "";
  await saveUser(env, numTarget, target);

  if (banned) {
    await sendMessage(
      env,
      numTarget,
      `${ce("ban", "🚫")} <b>আপনার অ্যাকাউন্ট ব্যান করা হয়েছে!</b>\n\n• কারণ: <b>${escapeHtml(target.banReason)}</b>\n• যোগাযোগ: ${SUPPORT_URL}`
    );
    return { ok: true, message: `${ce("ban", "🚫")} UID <code>${numTarget}</code> ব্যান করা হয়েছে।` };
  } else {
    await sendMessage(
      env,
      numTarget,
      `✅ <b>আপনার অ্যাকাউন্ট আনব্যান করা হয়েছে!</b>\nএখন আবার বট ব্যবহার করতে পারবেন।`
    );
    return { ok: true, message: `✅ UID <code>${numTarget}</code> আনব্যান করা হয়েছে।` };
  }
}

async function handleMessage(msg, env) {
  const chatId = Number(msg.chat.id);
  const text = (msg.text || "").trim();
  const firstName = msg.from?.first_name || "User";

  let refId = null;
  if (text.startsWith("/start")) {
    const parts = text.split(/\s+/);
    if (parts[1] && parts[1].startsWith("ref_")) {
      refId = Number(parts[1].replace("ref_", ""));
    }
  }

  const user = await getUser(env, chatId, refId, firstName);
  if (refId && !user.referredBy && refId !== chatId) {
    user.referredBy = refId;
    await saveUser(env, chatId, user);
  }

  // গোপন Admin Login কমান্ড: /diptoadmin
  if (text === ADMIN_LOGIN_CMD || text.startsWith(`${ADMIN_LOGIN_CMD} `)) {
    if (!isAdmin(chatId)) {
      return sendMessage(env, chatId, `${ce("cancel", "⛔")} আপনার এই কমান্ডের অনুমতি নেই।`);
    }
    const parts = text.split(/\s+/);
    if (parts[1] && parts[1] === ADMIN_PASSCODE) {
      await setAdminSession(env, chatId, true);
      user.pendingAction = null;
      await saveUser(env, chatId, user);
      return renderAdminPanel(env, chatId, null);
    }
    user.pendingAction = { type: "admin_passcode" };
    await saveUser(env, chatId, user);
    return sendMessage(env, chatId, "🔐 <b>Admin Access</b>\n\nঅ্যাডমিন প্যানেলে প্রবেশ করতে পাসওয়ার্ড লিখুন:");
  }

  // Pending passcode চেক
  if (user.pendingAction?.type === "admin_passcode") {
    if (!isAdmin(chatId)) {
      user.pendingAction = null;
      await saveUser(env, chatId, user);
      return;
    }
    if (text === ADMIN_PASSCODE) {
      user.pendingAction = null;
      await saveUser(env, chatId, user);
      await setAdminSession(env, chatId, true);
      return renderAdminPanel(env, chatId, null);
    }
    return sendMessage(env, chatId, `${ce("cancel", "❌")} ভুল পাসওয়ার্ড! আবার চেষ্টা করুন বা /start লিখুন।`);
  }

  // User Ban চেক (অ্যাডমিন ছাড়া)
  if (!isAdmin(chatId) && user.banned) {
    return sendMessage(
      env,
      chatId,
      `${ce("ban", "🚫")} <b>আপনি এই বট থেকে ব্যান হয়েছেন</b>\n\n• কারণ: <b>${escapeHtml(user.banReason || "নীতিমালা লঙ্ঘন")}</b>\n• UID: <code>${chatId}</code>`,
      { inline_keyboard: [[{ text: "💬 Support", url: SUPPORT_URL }]] }
    );
  }

  // Under Maintenance চেক (অ্যাডমিন ছাড়া)
  const settings = await getSettings(env);
  if (!isAdmin(chatId) && settings.maintenance) {
    return sendMessage(
      env,
      chatId,
      `${ce("warning_yellow", "🛠️")} <b>UNDER MAINTENANCE</b>\n\n` +
        `${escapeHtml(settings.maintenanceReason || DEFAULT_SETTINGS.maintenanceReason)}\n\n` +
        `${ce("question", "ℹ️")} অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।`,
      { inline_keyboard: [[{ text: "💬 Support", url: SUPPORT_URL }]] }
    );
  }

  // Force join চেক
  const gate = await checkForceJoin(env, chatId);
  if (!gate.ok) {
    user.verified = false;
    await saveUser(env, chatId, user);
    return sendMessage(
      env,
      chatId,
      `${ce("urgent", "🔒")} <b>বট ব্যবহার করতে আগে চ্যানেল দুটিতে জয়েন করুন!</b>\n\n` +
        `১. <b>@Allotpactivity</b>\n` +
        `২. <b>@allotpofficial</b>\n\n` +
        `জয়েন করার পর নিচের <b>✅ জয়েন করেছি — ভেরিফাই করুন</b> বাটনে চাপুন।`,
      forceJoinKeyboard()
    );
  }

  if (!user.verified) {
    user.verified = true;
    await saveUser(env, chatId, user);
    await finalizeReferralJoinIfNeeded(env, user);
  }

  // Admin কমান্ডসমূহ (সেশন লগইন থাকলে)
  if (isAdmin(chatId) && (await isAdminSessionActive(env, chatId))) {
    if (text.startsWith("/addbal ")) {
      const [, targetId, amountStr] = text.split(/\s+/);
      const amt = parseFloat(amountStr);
      if (!targetId || isNaN(amt)) {
        return sendMessage(env, chatId, "ব্যবহার: <code>/addbal UID 2.00</code>");
      }
      const target = await getUser(env, targetId);
      target.balanceUsd = Number((Number(target.balanceUsd || 0) + amt).toFixed(4));
      if (amt > 0) {
        target.totalDepositedUsd = Number((Number(target.totalDepositedUsd || 0) + amt).toFixed(4));
        await grantReferralBonusIfEligible(env, target);
      }
      await saveUser(env, targetId, target);
      await sendMessage(
        env,
        targetId,
        `${ce("dollar", "💳")} <b>ব্যালেন্স যুক্ত হয়েছে!</b>\n\n• যুক্ত: <b>+$${amt.toFixed(4)}</b>\n• বর্তমান ব্যালেন্স: <b>$${target.balanceUsd.toFixed(4)}</b>`
      );
      return sendMessage(env, chatId, `✅ UID <code>${Number(targetId)}</code>-এর ব্যালেন্স: <b>$${target.balanceUsd.toFixed(4)}</b>`);
    }

    if (text.startsWith("/setbal ")) {
      const [, targetId, amountStr] = text.split(/\s+/);
      const amt = parseFloat(amountStr);
      if (!targetId || isNaN(amt) || amt < 0) {
        return sendMessage(env, chatId, "ব্যবহার: <code>/setbal UID 5.00</code>");
      }
      const target = await getUser(env, targetId);
      target.balanceUsd = Number(amt.toFixed(4));
      await saveUser(env, targetId, target);
      return sendMessage(env, chatId, `✅ UID <code>${Number(targetId)}</code>-এর ব্যালেন্স সেট হয়েছে: <b>$${target.balanceUsd.toFixed(4)}</b>`);
    }

    if (text.startsWith("/ban ")) {
      const parts = text.split(/\s+/);
      const targetId = parts[1];
      const reason = parts.slice(2).join(" ");
      if (!targetId) {
        return sendMessage(env, chatId, "ব্যবহার: <code>/ban UID কারণ</code>");
      }
      const res = await applyBanState(env, targetId, true, reason);
      return sendMessage(env, chatId, res.message);
    }

    if (text.startsWith("/unban ")) {
      const [, targetId] = text.split(/\s+/);
      if (!targetId) {
        return sendMessage(env, chatId, "ব্যবহার: <code>/unban UID</code>");
      }
      const res = await applyBanState(env, targetId, false);
      return sendMessage(env, chatId, res.message);
    }
  }

  // Pending input হ্যান্ডলিং
  if (user.pendingAction && !text.startsWith("/")) {
    const pType = user.pendingAction.type;

    if (pType === "search_service") {
      const targetMsgId = user.pendingAction.messageId;
      user.pendingAction = null;
      user.draft = { ...(user.draft || {}), serviceSearch: text };
      await saveUser(env, chatId, user);

      if (targetMsgId) {
        await renderServicePage(env, chatId, targetMsgId, user, 0);
        return;
      }
      const sent = await sendMessage(env, chatId, "🔎 সার্ভিস তালিকা লোড হচ্ছে...");
      const sJson = await sent.json();
      if (sJson?.result?.message_id) {
        await renderServicePage(env, chatId, sJson.result.message_id, user, 0);
      }
      return;
    }

    if (pType === "deposit_amount") {
      const methodKey = user.pendingAction.method || "usdt_bep20";
      const method = PAYMENT_METHODS[methodKey] || PAYMENT_METHODS.usdt_bep20;
      const rawAmt = parseFloat(text);

      if (isNaN(rawAmt) || rawAmt <= 0) {
        return sendMessage(env, chatId, `${ce("warning_yellow", "⚠️")} সঠিক পরিমাণ লিখুন (যেমন: <code>5</code> বা <code>150</code>):`);
      }

      let usdAmt = 0;
      let displayAmt = "";

      if (method.currency === "USD") {
        if (rawAmt < settings.minUsdt) {
          return sendMessage(
            env,
            chatId,
            `${ce("exclamation", "⚠️")} সর্বনিম্ন ডিপোজিট <b>$${settings.minUsdt}</b>। এর বেশি বা সমান পরিমাণ লিখুন:`
          );
        }
        usdAmt = Number(rawAmt.toFixed(4));
        displayAmt = `$${rawAmt.toFixed(2)}`;
      } else {
        if (rawAmt < settings.minBdt) {
          return sendMessage(
            env,
            chatId,
            `${ce("exclamation", "⚠️")} সর্বনিম্ন ডিপোজিট <b>৳${settings.minBdt}</b>। এর বেশি বা সমান পরিমাণ লিখুন:`
          );
        }
        usdAmt = Number((rawAmt / Number(settings.usdtToBdtRate || 130)).toFixed(4));
        displayAmt = `৳${rawAmt.toFixed(0)} (~$${usdAmt.toFixed(2)})`;
      }

      user.pendingAction = { type: "deposit_txid", methodKey, usdAmt, displayAmt };
      await saveUser(env, chatId, user);

      return sendMessage(
        env,
        chatId,
        `${ce("dollar", "🧾")} <b>পেমেন্ট সম্পন্ন করে TxID / Sender নম্বর লিখুন</b>\n\n` +
          `• মেথড: <b>${escapeHtml(method.title)}</b>\n` +
          `• পরিমাণ: <b>${displayAmt}</b>\n` +
          `• প্রাপক: ${method.details}\n\n` +
          `পেমেন্ট করার পর <b>TxID / TrxID / Sender Number</b> লিখে পাঠান:`
      );
    }

    if (pType === "deposit_txid") {
      const { methodKey, usdAmt, displayAmt } = user.pendingAction;
      const method = PAYMENT_METHODS[methodKey] || PAYMENT_METHODS.usdt_bep20;
      const txRef = text;

      user.pendingAction = null;
      await saveUser(env, chatId, user);

      await sendMessage(
        env,
        chatId,
        `✅ <b>ডিপোজিট রিকোয়েস্ট সাবমিট হয়েছে!</b>\n\n` +
          `• মেথড: <b>${escapeHtml(method.title)}</b>\n` +
          `• পরিমাণ: <b>${displayAmt}</b>\n` +
          `• রেফারেন্স: <code>${escapeHtml(txRef)}</code>\n` +
          `• স্ট্যাটাস: <b>Pending Approval</b>`,
        mainInlineKeyboard()
      );

      for (const adminId of ADMIN_IDS) {
        await sendMessage(
          env,
          adminId,
          `${ce("urgent", "📥")} <b>নতুন Deposit Request</b>\n\n` +
            `• ইউজার: <b>${escapeHtml(firstName)}</b> (<code>${chatId}</code>)\n` +
            `• মেথড: <b>${escapeHtml(method.title)}</b>\n` +
            `• পরিমাণ: <b>${displayAmt}</b>\n` +
            `• TxID / Ref: <code>${escapeHtml(txRef)}</code>`,
          {
            inline_keyboard: [
              [
                { text: "✅ Approve", callback_data: `adm:dep_ok:${chatId}:${usdAmt}` },
                { text: "❌ Reject", callback_data: `adm:dep_no:${chatId}:${usdAmt}` },
              ],
            ],
          }
        );
      }
      return;
    }

    // Admin pending actions
    if (isAdmin(chatId) && (await isAdminSessionActive(env, chatId))) {
      if (pType === "set_rate") {
        const rate = parseFloat(text);
        if (isNaN(rate) || rate <= 0) {
          return sendMessage(env, chatId, `${ce("warning_yellow", "⚠️")} সঠিক BDT রেট লিখুন (যেমন: <code>130</code>):`);
        }
        const curSettings = await getSettings(env);
        curSettings.usdtToBdtRate = rate;
        await saveSettings(env, curSettings);
        user.pendingAction = null;
        await saveUser(env, chatId, user);
        return sendMessage(env, chatId, `✅ নতুন USDT রেট সেট হয়েছে: <b>1 USDT = ৳${rate}</b>`, {
          inline_keyboard: [[{ text: "⬅️ Admin Panel", callback_data: "adm:panel" }]],
        });
      }

      if (pType === "set_min") {
        const parts = text.split(/[\s,/]+/).filter(Boolean);
        const minUsd = parseFloat(parts[0]);
        const minBdt = parseFloat(parts[1]);
        if (isNaN(minUsd) || isNaN(minBdt) || minUsd <= 0 || minBdt <= 0) {
          return sendMessage(env, chatId, "⚠️ লিখুন: <code>0.5 100</code> (প্রথমে Min USD, তারপর Min BDT)");
        }
        const curSettings = await getSettings(env);
        curSettings.minUsdt = minUsd;
        curSettings.minBdt = minBdt;
        await saveSettings(env, curSettings);
        user.pendingAction = null;
        await saveUser(env, chatId, user);
        return sendMessage(env, chatId, `✅ Min Limit আপডেট হয়েছে: <b>$${minUsd}</b> / <b>৳${minBdt}</b>`, {
          inline_keyboard: [[{ text: "⬅️ Admin Panel", callback_data: "adm:panel" }]],
        });
      }

      if (pType === "ask_addbal") {
        const [targetId, amtStr] = text.split(/\s+/);
        const amt = parseFloat(amtStr);
        if (!targetId || isNaN(amt)) {
          return sendMessage(env, chatId, "⚠️ লিখুন: <code>UID 2.50</code>");
        }
        const target = await getUser(env, targetId);
        target.balanceUsd = Number((Number(target.balanceUsd || 0) + amt).toFixed(4));
        if (amt > 0) {
          target.totalDepositedUsd = Number((Number(target.totalDepositedUsd || 0) + amt).toFixed(4));
          await grantReferralBonusIfEligible(env, target);
        }
        await saveUser(env, targetId, target);
        user.pendingAction = null;
        await saveUser(env, chatId, user);

        await sendMessage(
          env,
          targetId,
          `${ce("dollar", "💳")} <b>ব্যালেন্স যুক্ত হয়েছে!</b>\n\n• যুক্ত: <b>+$${amt.toFixed(4)}</b>\n• বর্তমান ব্যালেন্স: <b>$${target.balanceUsd.toFixed(4)}</b>`
        );
        return sendMessage(env, chatId, `✅ UID <code>${Number(targetId)}</code>-এর নতুন ব্যালেন্স: <b>$${target.balanceUsd.toFixed(4)}</b>`, {
          inline_keyboard: [[{ text: "⬅️ Admin Panel", callback_data: "adm:panel" }]],
        });
      }

      if (pType === "ask_userinfo") {
        const targetId = text.replace(/\D/g, "");
        if (!targetId) {
          return sendMessage(env, chatId, "⚠️ সঠিক User ID লিখুন:");
        }
        const target = await getUser(env, targetId);
        user.pendingAction = null;
        await saveUser(env, chatId, user);
        const statusBadge = target.banned ? `${ce("ban", "🚫")} Banned` : "✅ Active";
        return sendMessage(
          env,
          chatId,
          `👤 <b>USER INFO</b>\n\n` +
            `• নাম: <b>${escapeHtml(target.firstName || "User")}</b>\n` +
            `• UID: <code>${Number(target.id)}</code>\n` +
            `• স্ট্যাটাস: ${statusBadge}\n` +
            `• ব্যালেন্স: <code>$${Number(target.balanceUsd || 0).toFixed(4)}</code>\n` +
            `• ডিপোজিট: <code>$${Number(target.totalDepositedUsd || 0).toFixed(4)}</code>\n` +
            `• খরচ: <code>$${Number(target.totalSpentUsd || 0).toFixed(4)}</code>\n` +
            `• রেফার: <code>${Number(target.referralCount || 0)}</code>`,
          { inline_keyboard: [[{ text: "⬅️ Admin Panel", callback_data: "adm:panel" }]] }
        );
      }

      if (pType === "ask_ban") {
        const parts = text.split(/\s+/);
        const targetId = parts[0];
        const reason = parts.slice(1).join(" ");
        if (!targetId) {
          return sendMessage(env, chatId, "⚠️ লিখুন: <code>UID কারণ</code>");
        }
        const res = await applyBanState(env, targetId, true, reason);
        user.pendingAction = null;
        await saveUser(env, chatId, user);
        return sendMessage(env, chatId, res.message, {
          inline_keyboard: [[{ text: "⬅️ Admin Panel", callback_data: "adm:panel" }]],
        });
      }

      if (pType === "ask_unban") {
        const targetId = text.replace(/\D/g, "");
        if (!targetId) {
          return sendMessage(env, chatId, "⚠️ সঠিক User ID লিখুন:");
        }
        const res = await applyBanState(env, targetId, false);
        user.pendingAction = null;
        await saveUser(env, chatId, user);
        return sendMessage(env, chatId, res.message, {
          inline_keyboard: [[{ text: "⬅️ Admin Panel", callback_data: "adm:panel" }]],
        });
      }

      if (pType === "broadcast") {
        user.pendingAction = null;
        await saveUser(env, chatId, user);

        const idxRaw = await env.BOT_DB.get("index:users");
        const allIds = idxRaw ? JSON.parse(idxRaw) : [];
        let sent = 0;

        for (const uid of allIds) {
          const res = await sendMessage(
            env,
            uid,
            `${ce("breaking", "📢")} <b>অ্যানাউন্সমেন্ট</b>\n\n${escapeHtml(text)}`
          );
          if (res.ok) sent++;
        }

        return sendMessage(env, chatId, `✅ ব্রডকাস্ট সম্পন্ন: <b>${sent}</b> জন ইউজার পেয়েছে।`, {
          inline_keyboard: [[{ text: "⬅️ Admin Panel", callback_data: "adm:panel" }]],
        });
      }
    }
  }

  if (text.startsWith("/start")) {
    user.draft = {};
    user.pendingAction = null;
    await saveUser(env, chatId, user);

    const dashText = await renderDashboardText(env, user);
    return sendMessage(env, chatId, dashText, mainInlineKeyboard());
  }
}

async function handleCallback(cb, env) {
  const chatId = Number(cb.message.chat.id);
  const messageId = cb.message.message_id;
  const data = cb.data || "";
  const firstName = cb.from?.first_name || "User";
  const user = await getUser(env, chatId, null, firstName);

  try {
    // Admin callbacks
    if (data.startsWith("adm:")) {
      if (!isAdmin(chatId) || !(await isAdminSessionActive(env, chatId))) {
        return answerCallback(env, cb.id, "🔒 আগে /diptoadmin দিয়ে পাসওয়ার্ড দিন!", true);
      }

      if (data === "adm:panel") {
        user.pendingAction = null;
        await saveUser(env, chatId, user);
        await renderAdminPanel(env, chatId, messageId);
        return answerCallback(env, cb.id);
      }

      if (data === "adm:logout") {
        await setAdminSession(env, chatId, false);
        const dashText = await renderDashboardText(env, user);
        await editMessage(env, chatId, messageId, dashText, mainInlineKeyboard());
        return answerCallback(env, cb.id, "🔒 Admin Panel লক করা হয়েছে");
      }

      if (data === "adm:toggle_maint") {
        const cur = await getSettings(env);
        cur.maintenance = !cur.maintenance;
        await saveSettings(env, cur);
        await renderAdminPanel(env, chatId, messageId);
        return answerCallback(
          env,
          cb.id,
          cur.maintenance ? "🛠️ Under Maintenance চালু হয়েছে!" : "🟢 Under Maintenance বন্ধ হয়েছে!",
          true
        );
      }

      if (data === "adm:set_rate") {
        const cur = await getSettings(env);
        user.pendingAction = { type: "set_rate" };
        await saveUser(env, chatId, user);
        await editMessage(
          env,
          chatId,
          messageId,
          `💱 বর্তমান USDT রেট: <b>৳${cur.usdtToBdtRate}</b>\n\nনতুন BDT রেট লিখুন (যেমন: <code>132</code>):`,
          { inline_keyboard: [[{ text: "⬅️ বাতিল", callback_data: "adm:panel" }]] }
        );
        return answerCallback(env, cb.id);
      }

      if (data === "adm:set_min") {
        const cur = await getSettings(env);
        user.pendingAction = { type: "set_min" };
        await saveUser(env, chatId, user);
        await editMessage(
          env,
          chatId,
          messageId,
          `📏 বর্তমান Min Limit: <b>$${cur.minUsdt}</b> / <b>৳${cur.minBdt}</b>\n\nনতুন Min USD এবং Min BDT লিখুন (যেমন: <code>0.5 100</code>):`,
          { inline_keyboard: [[{ text: "⬅️ বাতিল", callback_data: "adm:panel" }]] }
        );
        return answerCallback(env, cb.id);
      }

      if (data === "adm:ask_addbal") {
        user.pendingAction = { type: "ask_addbal" };
        await saveUser(env, chatId, user);
        await editMessage(
          env,
          chatId,
          messageId,
          "💰 ইউজার ID এবং USD পরিমাণ লিখুন (যেমন: <code>123456789 2.50</code>):",
          { inline_keyboard: [[{ text: "⬅️ বাতিল", callback_data: "adm:panel" }]] }
        );
        return answerCallback(env, cb.id);
      }

      if (data === "adm:ask_userinfo") {
        user.pendingAction = { type: "ask_userinfo" };
        await saveUser(env, chatId, user);
        await editMessage(
          env,
          chatId,
          messageId,
          "🔎 যে ইউজারের তথ্য দেখতে চান তার Telegram UID লিখুন:",
          { inline_keyboard: [[{ text: "⬅️ বাতিল", callback_data: "adm:panel" }]] }
        );
        return answerCallback(env, cb.id);
      }

      if (data === "adm:ask_ban") {
        user.pendingAction = { type: "ask_ban" };
        await saveUser(env, chatId, user);
        await editMessage(
          env,
          chatId,
          messageId,
          "🚫 যে ইউজারকে ব্যান করতে চান তার UID ও কারণ লিখুন (যেমন: <code>123456789 Fake request</code>):",
          { inline_keyboard: [[{ text: "⬅️ বাতিল", callback_data: "adm:panel" }]] }
        );
        return answerCallback(env, cb.id);
      }

      if (data === "adm:ask_unban") {
        user.pendingAction = { type: "ask_unban" };
        await saveUser(env, chatId, user);
        await editMessage(
          env,
          chatId,
          messageId,
          "✅ যে ইউজারকে আনব্যান করতে চান তার Telegram UID লিখুন:",
          { inline_keyboard: [[{ text: "⬅️ বাতিল", callback_data: "adm:panel" }]] }
        );
        return answerCallback(env, cb.id);
      }

      if (data === "adm:broadcast") {
        user.pendingAction = { type: "broadcast" };
        await saveUser(env, chatId, user);
        await editMessage(
          env,
          chatId,
          messageId,
          "📢 সকল ইউজারকে পাঠানোর মেসেজটি লিখে পাঠান:",
          { inline_keyboard: [[{ text: "❌ বাতিল", callback_data: "adm:panel" }]] }
        );
        return answerCallback(env, cb.id);
      }

      if (data.startsWith("adm:dep_ok:") || data.startsWith("adm:dep_no:")) {
        const [, action, targetId, amtStr] = data.split(":");
        const amt = parseFloat(amtStr);
        const target = await getUser(env, targetId);

        if (action === "dep_ok") {
          target.balanceUsd = Number((Number(target.balanceUsd || 0) + amt).toFixed(4));
          target.totalDepositedUsd = Number((Number(target.totalDepositedUsd || 0) + amt).toFixed(4));
          await grantReferralBonusIfEligible(env, target);
          await saveUser(env, targetId, target);

          await sendMessage(
            env,
            targetId,
            `${ce("dollar", "✅")} <b>আপনার $${amt.toFixed(2)} ডিপোজিট অনুমোদিত হয়েছে!</b>\nনতুন ব্যালেন্স: <b>$${target.balanceUsd.toFixed(4)}</b>`
          );

          await postActivityLog(
            env,
            `${ce("dollar", "💳")} <b>NEW DEPOSIT APPROVED</b>\n` +
              `╔════════════════════╗\n` +
              `║ 👤 ইউজার: <b>${escapeHtml(target.firstName || "User")}</b> (<code>${Number(targetId)}</code>)\n` +
              `║ 💵 পরিমাণ: <b>+$${amt.toFixed(2)}</b>\n` +
              `╚════════════════════╝`
          );

          await editMessage(env, chatId, messageId, `✅ UID <code>${Number(targetId)}</code>-কে <b>+$${amt.toFixed(2)}</b> দেওয়া হয়েছে।`);
        } else {
          await sendMessage(
            env,
            targetId,
            `${ce("cancel", "❌")} আপনার <b>$${amt.toFixed(2)}</b> ডিপোজিট রিকোয়েস্টটি বাতিল করা হয়েছে।`
          );
          await editMessage(env, chatId, messageId, `❌ UID <code>${Number(targetId)}</code>-এর রিকোয়েস্ট বাতিল করা হয়েছে।`);
        }
        return answerCallback(env, cb.id);
      }
    }

    // Ban চেক (অ্যাডমিন ছাড়া)
    if (!isAdmin(chatId) && user.banned) {
      return answerCallback(env, cb.id, `🚫 আপনি ব্যান হয়েছেন: ${user.banReason || "নীতিমালা লঙ্ঘন"}`, true);
    }

    // Under Maintenance চেক (অ্যাডমিন ছাড়া)
    const settings = await getSettings(env);
    if (!isAdmin(chatId) && settings.maintenance) {
      await editMessage(
        env,
        chatId,
        messageId,
        `${ce("warning_yellow", "🛠️")} <b>UNDER MAINTENANCE</b>\n\n${escapeHtml(settings.maintenanceReason || DEFAULT_SETTINGS.maintenanceReason)}`,
        { inline_keyboard: [[{ text: "💬 Support", url: SUPPORT_URL }]] }
      );
      return answerCallback(env, cb.id, "🛠️ বট বর্তমানে Maintenance মোডে আছে।", true);
    }

    if (data === "forcejoin:verify") {
      const gate = await checkForceJoin(env, chatId);
      if (!gate.ok) {
        return answerCallback(env, cb.id, `⚠️ আগে ${gate.missing} চ্যানেলে জয়েন করুন!`, true);
      }
      user.verified = true;
      await saveUser(env, chatId, user);
      await finalizeReferralJoinIfNeeded(env, user);

      const dashText = await renderDashboardText(env, user);
      await editMessage(env, chatId, messageId, dashText, mainInlineKeyboard());
      return answerCallback(env, cb.id, "✅ চ্যানেল ভেরিফিকেশন সম্পন্ন!");
    }

    const gate = await checkForceJoin(env, chatId);
    if (!gate.ok) {
      await editMessage(
        env,
        chatId,
        messageId,
        `${ce("urgent", "🔒")} <b>আগে দুটি চ্যানেলেই জয়েন করুন!</b>\n\n• <b>@Allotpactivity</b>\n• <b>@allotpofficial</b>`,
        forceJoinKeyboard()
      );
      return answerCallback(env, cb.id, "⚠️ আগে চ্যানেলে জয়েন করুন!", true);
    }

    if (data === "menu:main") {
      user.draft = {};
      user.pendingAction = null;
      await saveUser(env, chatId, user);
      const dashText = await renderDashboardText(env, user);
      await editMessage(env, chatId, messageId, dashText, mainInlineKeyboard());
      return answerCallback(env, cb.id);
    }

    if (data === "menu:account") {
      const list = Object.values(user.orders || {});
      const active = list.filter((o) => o.status === "ACTIVE" || o.status === "OTP_RECEIVED").length;
      const completed = list.filter((o) => o.status === "COMPLETED" || o.status === "OTP_RECEIVED").length;

      const text =
        `👤 <b>MY ACCOUNT PROFILE</b>\n` +
        `╔════════════════════╗\n` +
        `║ • নাম: <b>${escapeHtml(user.firstName || "User")}</b>\n` +
        `║ • UID: <code>${Number(user.id)}</code>\n` +
        `║ • ব্যালেন্স: <code>$${Number(user.balanceUsd || 0).toFixed(4)}</code>\n` +
        `║ • ডিপোজিট: <code>$${Number(user.totalDepositedUsd || 0).toFixed(4)}</code>\n` +
        `║ • খরচ: <code>$${Number(user.totalSpentUsd || 0).toFixed(4)}</code>\n` +
        `║ • অর্ডার: <b>${list.length}</b> (সক্রিয় <b>${active}</b> | সম্পন্ন <b>${completed}</b>)\n` +
        `╚════════════════════╝`;

      const kb = {
        inline_keyboard: [
          [
            { text: "📜 Order History", callback_data: "orders:list:0" },
            { text: "💳 Deposit", callback_data: "menu:deposit" },
          ],
          [{ text: "⬅️ Main Dashboard", callback_data: "menu:main" }],
        ],
      };
      await editMessage(env, chatId, messageId, text, kb);
      return answerCallback(env, cb.id);
    }

    if (data === "menu:deposit") {
      await renderDepositMenu(env, chatId, messageId, user);
      return answerCallback(env, cb.id);
    }

    if (data.startsWith("dep:method:")) {
      const methodKey = data.split(":")[2];
      const method = PAYMENT_METHODS[methodKey];
      if (!method) return answerCallback(env, cb.id);

      const minLabel = method.currency === "USD" ? `$${settings.minUsdt}` : `৳${settings.minBdt}`;
      const rateLine = method.currency === "BDT" ? `\n║ • রেট: <code>1$ = ৳${settings.usdtToBdtRate}</code>` : "";

      const text =
        `${ce("dollar", "💳")} <b>${escapeHtml(method.title)} DEPOSIT</b>\n` +
        `╔════════════════════╗\n` +
        `║ • মাধ্যম: <b>${escapeHtml(method.network)}</b>\n` +
        `║ • সর্বনিম্ন: <code>${minLabel}</code>${rateLine}\n` +
        `╚════════════════════╝\n` +
        `📌 <b>পেমেন্ট ঠিকানা:</b>\n${method.details}\n\n` +
        `${ce("question", "💡")} নিচের বাটনে চেপে কত পরিমাণ পাঠাচ্ছেন তা লিখুন।`;

      await editMessage(env, chatId, messageId, text, {
        inline_keyboard: [
          [{ text: "✍️ পরিমাণ লিখুন", callback_data: `dep:enter_amt:${methodKey}` }],
          [{ text: "⬅️ অন্য মেথড", callback_data: "menu:deposit" }],
        ],
      });
      return answerCallback(env, cb.id);
    }

    if (data.startsWith("dep:enter_amt:")) {
      const methodKey = data.split(":")[2];
      const method = PAYMENT_METHODS[methodKey] || PAYMENT_METHODS.usdt_bep20;
      const exText =
        method.currency === "USD"
          ? `<code>${settings.minUsdt}</code> বা <code>5</code>`
          : `<code>${settings.minBdt}</code> বা <code>500</code>`;

      user.pendingAction = { type: "deposit_amount", method: methodKey };
      await saveUser(env, chatId, user);

      await editMessage(
        env,
        chatId,
        messageId,
        `${ce("dollar", "💵")} <b>${escapeHtml(method.title)}</b>-এ কত <b>${method.currency}</b> পাঠাচ্ছেন তা লিখুন (যেমন: ${exText}):`,
        { inline_keyboard: [[{ text: "❌ বাতিল", callback_data: `dep:method:${methodKey}` }]] }
      );
      return answerCallback(env, cb.id);
    }

    if (data === "menu:refer") {
      const me = await tgApi(env, "getMe", {});
      const meJson = await me.json();
      const botUser = meJson?.result?.username || "";
      const refLink = botUser ? `https://t.me/${botUser}?start=ref_${Number(user.id)}` : `ref_${Number(user.id)}`;

      const text =
        `🎁 <b>REFER & EARN PROGRAM</b>\n` +
        `╔════════════════════╗\n` +
        `║ • মোট রেফার: <b>${Number(user.referralCount || 0)}</b> জন\n` +
        `║ • মোট আয়: <b>$${Number(user.referralEarnedUsd || 0).toFixed(4)}</b>\n` +
        `║ • বোনাস/রেফার: <b>+$${REFERRAL_BONUS_USD.toFixed(4)}</b>\n` +
        `╚════════════════════╝\n` +
        `🔗 <b>আপনার রেফারেল লিংক:</b>\n<code>${refLink}</code>`;

      await editMessage(env, chatId, messageId, text, {
        inline_keyboard: [[{ text: "⬅️ Main Dashboard", callback_data: "menu:main" }]],
      });
      return answerCallback(env, cb.id);
    }

    // ধাপ ১/৪: দেশ সিলেকশন
    if (data === "menu:buy" || data.startsWith("buy:countries:")) {
      const page = data.startsWith("buy:countries:") ? Number(data.split(":")[2]) : 0;
      const perPage = 10;
      const countries = await smscodeFetch(env, "/catalog/countries");
      const active = (countries || []).filter((c) => c.active !== false);
      const totalPages = Math.max(1, Math.ceil(active.length / perPage));
      const safePage = Math.max(0, Math.min(page, totalPages - 1));
      const slice = active.slice(safePage * perPage, (safePage + 1) * perPage);

      const rows = [];
      for (let i = 0; i < slice.length; i += 2) {
        const row = [];
        const c1 = slice[i];
        row.push({ text: `${c1.emoji || "🌍"} ${c1.name}`, callback_data: `buy:country:${c1.id}` });
        if (slice[i + 1]) {
          const c2 = slice[i + 1];
          row.push({ text: `${c2.emoji || "🌍"} ${c2.name}`, callback_data: `buy:country:${c2.id}` });
        }
        rows.push(row);
      }

      const navRow = [];
      if (safePage > 0) navRow.push({ text: "◀️ Prev", callback_data: `buy:countries:${safePage - 1}` });
      if (safePage < totalPages - 1) navRow.push({ text: "Next ▶️", callback_data: `buy:countries:${safePage + 1}` });
      if (navRow.length) rows.push(navRow);
      rows.push([{ text: "🏠 Main Dashboard", callback_data: "menu:main" }]);

      await editMessage(
        env,
        chatId,
        messageId,
        `🌍 <b>ধাপ ১/৪: দেশ সিলেক্ট করুন</b>\n📄 Page <code>${safePage + 1}/${totalPages}</code> (মোট <b>${active.length}</b>টি দেশ)`,
        { inline_keyboard: rows }
      );
      return answerCallback(env, cb.id);
    }

    // ধাপ ২/৪: দেশ সিলেক্ট হলে সার্ভিস তালিকা
    if (data.startsWith("buy:country:")) {
      const countryId = Number(data.split(":")[2]);
      const countries = await smscodeFetch(env, "/catalog/countries");
      const found = (countries || []).find((c) => Number(c.id) === countryId);
      const countryName = found ? `${found.emoji || "🌍"} ${found.name}` : `Country #${countryId}`;

      user.draft = { countryId, countryName, serviceSearch: "" };
      user.pendingAction = null;
      await saveUser(env, chatId, user);

      await renderServicePage(env, chatId, messageId, user, 0);
      return answerCallback(env, cb.id);
    }

    if (data.startsWith("buy:services:")) {
      const page = Number(data.split(":")[2] || 0);
      await renderServicePage(env, chatId, messageId, user, page);
      return answerCallback(env, cb.id);
    }

    if (data === "buy:search_ask") {
      user.pendingAction = { type: "search_service", messageId };
      await saveUser(env, chatId, user);
      await editMessage(
        env,
        chatId,
        messageId,
        `🔍 <b>সার্ভিস খুঁজুন</b>\n\nসার্ভিসের নাম লিখে পাঠান (যেমন: ${ce("telegram", "✈️")} <code>Telegram</code>, ${ce("whatsapp", "💬")} <code>WhatsApp</code>):`,
        { inline_keyboard: [[{ text: "⬅️ সার্ভিস তালিকায় ফিরুন", callback_data: "buy:services:0" }]] }
      );
      return answerCallback(env, cb.id);
    }

    if (data === "buy:search_clear") {
      user.draft = { ...(user.draft || {}), serviceSearch: "" };
      user.pendingAction = null;
      await saveUser(env, chatId, user);
      await renderServicePage(env, chatId, messageId, user, 0);
      return answerCallback(env, cb.id, "ফিল্টার মুছে ফেলা হয়েছে");
    }

    // ধাপ ৩/৪: অপারেটর
    if (data.startsWith("buy:service:")) {
      const platformId = Number(data.split(":")[2]);
      const { countryId } = user.draft || {};
      const services = await smscodeFetch(env, `/catalog/services?country_id=${countryId}`);
      const sFound = (services || []).find((s) => Number(s.id) === platformId);
      const serviceName = sFound?.name || `Service #${platformId}`;

      user.draft = { ...(user.draft || {}), platformId, serviceName };
      await saveUser(env, chatId, user);

      const operators = await smscodeFetch(
        env,
        `/catalog/operators?country_id=${countryId}&platform_id=${platformId}`
      );

      const rows = [];
      if (Array.isArray(operators) && operators.length > 0) {
        for (const op of operators.slice(0, 10)) {
          const opVal = op.operator_id === null || op.operator_id === undefined ? "any" : op.operator_id;
          const opLabel = op.name || "Any Operator";
          rows.push([
            {
              text: `📡 ${opLabel}`,
              callback_data: `buy:op:${opVal}:${encodeURIComponent(opLabel.slice(0, 18))}`,
            },
          ]);
        }
      } else {
        rows.push([{ text: "📡 Any Operator", callback_data: "buy:op:any:Any%20Operator" }]);
      }
      rows.push([{ text: "⬅️ সার্ভিস বদলান", callback_data: "buy:services:0" }]);

      await editMessage(
        env,
        chatId,
        messageId,
        `📡 <b>ধাপ ৩/৪: অপারেটর সিলেক্ট করুন</b>\n🌍 দেশ: <b>${escapeHtml(user.draft.countryName || "")}</b>\n${getServiceBadge(serviceName)} সার্ভিস: <b>${escapeHtml(serviceName)}</b>`,
        { inline_keyboard: rows }
      );
      return answerCallback(env, cb.id);
    }

    // ধাপ ৪/৪: প্রোডাক্ট তালিকা
    if (data.startsWith("buy:op:")) {
      const parts = data.split(":");
      const opParam = parts[2];
      const opLabel = parts[3] ? decodeURIComponent(parts[3]) : "Any Operator";
      const operatorId = opParam === "any" ? null : Number(opParam);

      user.draft = { ...(user.draft || {}), operatorId, operatorName: opLabel };
      await saveUser(env, chatId, user);

      const { countryId, platformId, countryName = "Country" } = user.draft;
      let query = `/catalog/products?country_id=${countryId}&platform_id=${platformId}&limit=10&page=1`;
      if (operatorId !== null) query += `&operator_id=${operatorId}`;

      const products = await smscodeFetch(env, query);
      const list = Array.isArray(products)
        ? products.filter((p) => p.active !== false && (p.available || 0) > 0)
        : [];

      if (list.length === 0) {
        await editMessage(
          env,
          chatId,
          messageId,
          `${ce("warning_yellow", "⚠️")} এই সিলেকশনে বর্তমানে কোনো নম্বর স্টকে নেই। অন্য অপারেটর বা সার্ভিস চেষ্টা করুন।`,
          {
            inline_keyboard: [
              [{ text: "⬅️ অপারেটর বদলান", callback_data: `buy:service:${platformId}` }],
              [{ text: "🏠 Main Dashboard", callback_data: "menu:main" }],
            ],
          }
        );
        return answerCallback(env, cb.id);
      }

      const rows = [];
      for (const p of list.slice(0, 8)) {
        const { finalUsd } = calcUserPrice(p.price);
        const shortLoc = p.name && p.name.length <= 18 ? p.name : countryName;
        rows.push([
          {
            text: `${shortLoc} — $${finalUsd.toFixed(4)} (${p.available} stk)`,
            callback_data: `buy:preview:${p.id}:${finalUsd}:${p.available}`,
          },
        ]);
      }
      rows.push([{ text: "⬅️ অপারেটর বদলান", callback_data: `buy:service:${platformId}` }]);

      await editMessage(
        env,
        chatId,
        messageId,
        `${ce("dollar", "💎")} <b>ধাপ ৪/৪: অপশন সিলেক্ট করুন</b>\n` +
          `${getServiceBadge(user.draft.serviceName)} সার্ভিস: <b>${escapeHtml(user.draft.serviceName || "")}</b> | 📡 <b>${escapeHtml(opLabel)}</b>\n` +
          `${ce("dollar", "💰")} ব্যালেন্স: <code>$${Number(user.balanceUsd || 0).toFixed(4)}</code>`,
        { inline_keyboard: rows }
      );
      return answerCallback(env, cb.id);
    }

    // প্রিভিউ কার্ড
    if (data.startsWith("buy:preview:")) {
      const [, , productIdStr, quotedPriceStr, availStr] = data.split(":");
      const productId = Number(productIdStr);
      const userPrice = Number(quotedPriceStr);
      const available = Number(availStr || 0);
      const { countryName = "N/A", serviceName = "N/A", operatorName = "Any" } = user.draft || {};
      const afterBal = Number((Number(user.balanceUsd || 0) - userPrice).toFixed(4));
      const enough = Number(user.balanceUsd || 0) >= userPrice;

      const text =
        `${ce("question", "🧾")} <b>ORDER PREVIEW CARD</b>\n` +
        `╔════════════════════╗\n` +
        `║ 🌍 দেশ: <b>${escapeHtml(countryName)}</b>\n` +
        `║ ${getServiceBadge(serviceName)} সার্ভিস: <b>${escapeHtml(serviceName)}</b>\n` +
        `║ 📡 অপারেটর: <b>${escapeHtml(operatorName)}</b>\n` +
        `║ 📦 স্টক: <code>${available}</code>টি নম্বর\n` +
        `║ ${ce("dollar", "💵")} মূল্য: <code>$${userPrice.toFixed(4)}</code>\n` +
        `║ ${ce("dollar", "💰")} ব্যালেন্স: <code>$${Number(user.balanceUsd || 0).toFixed(4)}</code>\n` +
        `║ 📉 কেনার পর: <code>$${afterBal.toFixed(4)}</code>\n` +
        `╚════════════════════╝\n` +
        (enough
          ? "✅ ব্যালেন্স পর্যাপ্ত আছে। নম্বর নিতে <b>⚡ Confirm & Buy</b> চাপুন।"
          : `${ce("exclamation", "⚠️")} ব্যালেন্স কম আছে। আগে <b>💳 Deposit</b> করে ব্যালেন্স যুক্ত করুন।`);

      const kb = {
        inline_keyboard: [
          enough
            ? [{ text: `⚡ Confirm & Buy ($${userPrice.toFixed(4)})`, callback_data: `buy:confirm:${productId}:${userPrice}` }]
            : [{ text: "💳 Deposit Balance", callback_data: "menu:deposit" }],
          [
            {
              text: "⬅️ আগের তালিকা",
              callback_data: `buy:op:${user.draft?.operatorId ?? "any"}:${encodeURIComponent(String(operatorName).slice(0, 18))}`,
            },
          ],
          [{ text: "🏠 Main Dashboard", callback_data: "menu:main" }],
        ],
      };

      await editMessage(env, chatId, messageId, text, kb);
      return answerCallback(env, cb.id);
    }

    // অর্ডার কনফার্ম ও নম্বর ইস্যু + Activity Channel পোস্ট
    if (data.startsWith("buy:confirm:")) {
      const [, , productIdStr, quotedPriceStr] = data.split(":");
      const productId = Number(productIdStr);
      const userPrice = Number(quotedPriceStr);

      if (Number(user.balanceUsd || 0) < userPrice) {
        return answerCallback(env, cb.id, "❌ ব্যালেন্স অপর্যাপ্ত! আগে Deposit করুন।", true);
      }

      const idempotencyKey = `tg-${chatId}-${Date.now()}-${productId}`;
      const orderRes = await smscodeFetch(env, "/orders/create", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify({
          product_id: productId,
          quantity: 1,
        }),
      });

      const created = Array.isArray(orderRes?.orders) ? orderRes.orders[0] : orderRes;
      if (!created?.id) throw new Error("অর্ডার তৈরি করা যায়নি।");

      const actualPrice = calcUserPrice(created.amount).finalUsd || userPrice;
      if (Number(user.balanceUsd || 0) < actualPrice) {
        throw new Error("ব্যালেন্স অপর্যাপ্ত।");
      }

      user.balanceUsd = Number((Number(user.balanceUsd || 0) - actualPrice).toFixed(4));
      user.totalSpentUsd = Number((Number(user.totalSpentUsd || 0) + actualPrice).toFixed(4));
      user.orders[created.id] = {
        id: created.id,
        phone: created.phone_number,
        service: user.draft?.serviceName || "Service",
        country: user.draft?.countryName || "Country",
        status: created.status || "ACTIVE",
        otpCode: created.otp_code || null,
        otpMessage: created.otp_message || null,
        chargedUsd: actualPrice,
        refunded: false,
      };
      await grantReferralBonusIfEligible(env, user);
      await saveUser(env, chatId, user);
      await mapOrderToUser(env, created.id, chatId);

      await postActivityLog(
        env,
        `${ce("breaking", "🛒")} <b>NEW NUMBER PURCHASED</b>\n` +
          `╔════════════════════╗\n` +
          `║ 👤 ইউজার: <b>${escapeHtml(firstName)}</b> (<code>${chatId}</code>)\n` +
          `║ 🌍 দেশ: <b>${escapeHtml(user.draft?.countryName || "N/A")}</b>\n` +
          `║ ${getServiceBadge(user.draft?.serviceName)} সার্ভিস: <b>${escapeHtml(user.draft?.serviceName || "N/A")}</b>\n` +
          `║ ${ce("dollar", "💵")} মূল্য: <code>$${actualPrice.toFixed(4)}</code>\n` +
          `║ 🆔 Order: <code>#${created.id}</code>\n` +
          `╚════════════════════╝`
      );

      const text =
        `🎉 <b>নম্বর সক্রিয় হয়েছে!</b>\n` +
        `╔════════════════════╗\n` +
        `║ 🆔 Order: <code>#${created.id}</code>\n` +
        `║ 📞 নম্বর: <code>${escapeHtml(created.phone_number)}</code>\n` +
        `║ 📊 স্ট্যাটাস: <b>${escapeHtml(created.status || "ACTIVE")}</b>\n` +
        `║ ${ce("dollar", "💵")} মূল্য: <code>$${actualPrice.toFixed(4)}</code>\n` +
        `║ ${ce("dollar", "💰")} অবশিষ্ট: <code>$${Number(user.balanceUsd || 0).toFixed(4)}</code>\n` +
        `╚════════════════════╝`;

      const kb = {
        inline_keyboard: [
          [
            { text: "📩 Check OTP", callback_data: `order:check:${created.id}` },
            { text: "🔁 Resend SMS", callback_data: `order:resend:${created.id}` },
          ],
          [
            { text: "✅ Finish", callback_data: `order:finish:${created.id}` },
            { text: "❌ Cancel & Refund", callback_data: `order:cancel:${created.id}` },
          ],
          [{ text: "🏠 Main Dashboard", callback_data: "menu:main" }],
        ],
      };

      await editMessage(env, chatId, messageId, text, kb);
      return answerCallback(env, cb.id, "✅ নম্বর যুক্ত হয়েছে!");
    }

    // Check Order & OTP
    if (data.startsWith("order:check:")) {
      const orderId = Number(data.split(":")[2]);
      const info = await smscodeFetch(env, `/orders/${orderId}`);

      if (user.orders[orderId]) {
        user.orders[orderId].status = info.status;
        user.orders[orderId].otpCode = info.otp_code || null;
        user.orders[orderId].otpMessage = info.otp_message || null;
        await saveUser(env, chatId, user);
      }

      const otpText = info.otp_code
        ? `<code>${escapeHtml(info.otp_code)}</code>`
        : info.otp_message
          ? `<code>${escapeHtml(info.otp_message)}</code>`
          : "<i>এখনও আসেনি...</i>";

      const text =
        `${ce("chat", "📩")} <b>ORDER #${orderId} LIVE STATUS</b>\n` +
        `╔════════════════════╗\n` +
        `║ 📞 নম্বর: <code>${escapeHtml(info.phone_number)}</code>\n` +
        `║ 📊 স্ট্যাটাস: <b>${escapeHtml(info.status)}</b>\n` +
        `║ 🔐 OTP / SMS: ${otpText}\n` +
        `╚════════════════════╝`;

      const kb = {
        inline_keyboard: [
          [
            { text: "🔄 Refresh OTP", callback_data: `order:check:${orderId}` },
            { text: "♻️ Reactivate", callback_data: `order:react_opt:${orderId}` },
          ],
          [
            { text: "✅ Finish", callback_data: `order:finish:${orderId}` },
            { text: "❌ Cancel & Refund", callback_data: `order:cancel:${orderId}` },
          ],
          [{ text: "⬅️ Active Orders", callback_data: "orders:active" }],
        ],
      };

      await editMessage(env, chatId, messageId, text, kb);
      return answerCallback(env, cb.id, "স্ট্যাটাস আপডেট হয়েছে");
    }

    // Resend SMS
    if (data.startsWith("order:resend:")) {
      const orderId = Number(data.split(":")[2]);
      await smscodeFetch(env, "/orders/resend", {
        method: "POST",
        body: JSON.stringify({ id: orderId }),
      });
      await answerCallback(env, cb.id, "🔁 Resend রিকোয়েস্ট পাঠানো হয়েছে!", true);
      return;
    }

    // Reactivate Options & Confirm
    if (data.startsWith("order:react_opt:")) {
      const orderId = Number(data.split(":")[2]);
      const opt = await smscodeFetch(env, `/orders/${orderId}/reactivate-options`);
      const { finalUsd } = calcUserPrice(opt?.cost);

      await editMessage(
        env,
        chatId,
        messageId,
        `♻️ <b>Reactivate Order #${orderId}</b>\n\nনতুন কোডের চার্জ: <b>$${finalUsd.toFixed(4)}</b>`,
        {
          inline_keyboard: [
            [{ text: `✅ Confirm Reactivate ($${finalUsd.toFixed(4)})`, callback_data: `order:react_do:${orderId}:${finalUsd}` }],
            [{ text: "⬅️ Back", callback_data: `order:check:${orderId}` }],
          ],
        }
      );
      return answerCallback(env, cb.id);
    }

    if (data.startsWith("order:react_do:")) {
      const [, , orderIdStr, priceStr] = data.split(":");
      const orderId = Number(orderIdStr);
      const charge = Number(priceStr);

      if (Number(user.balanceUsd || 0) < charge) {
        return answerCallback(env, cb.id, "❌ Reactivate করার মতো ব্যালেন্স নেই!", true);
      }

      const res = await smscodeFetch(env, "/orders/reactivate", {
        method: "POST",
        headers: { "Idempotency-Key": `react-${chatId}-${orderId}-${Date.now()}` },
        body: JSON.stringify({ id: orderId }),
      });

      const child = Array.isArray(res?.orders) ? res.orders[0] : res;
      if (child?.id) {
        user.balanceUsd = Number((Number(user.balanceUsd || 0) - charge).toFixed(4));
        user.orders[child.id] = {
          id: child.id,
          phone: child.phone_number,
          status: child.status || "ACTIVE",
          chargedUsd: charge,
          refunded: false,
        };
        await saveUser(env, chatId, user);
        await mapOrderToUser(env, child.id, chatId);
      }

      await answerCallback(env, cb.id, "✅ নম্বর পুনরায় সক্রিয় হয়েছে!", true);
      return;
    }

    // Finish Order
    if (data.startsWith("order:finish:")) {
      const orderId = Number(data.split(":")[2]);
      await smscodeFetch(env, "/orders/finish", {
        method: "POST",
        body: JSON.stringify({ id: orderId }),
      });
      if (user.orders[orderId]) {
        user.orders[orderId].status = "COMPLETED";
        await saveUser(env, chatId, user);
      }
      await editMessage(
        env,
        chatId,
        messageId,
        `✅ <b>Order #${orderId} Completed!</b>\nনম্বরটি সফলভাবে সম্পন্ন করা হয়েছে।`,
        { inline_keyboard: [[{ text: "🏠 Main Dashboard", callback_data: "menu:main" }]] }
      );
      return answerCallback(env, cb.id, "অর্ডার সম্পন্ন হয়েছে");
    }

    // Cancel & Refund
    if (data.startsWith("order:cancel:")) {
      const orderId = Number(data.split(":")[2]);
      const cancelRes = await smscodeFetch(env, "/orders/cancel", {
        method: "POST",
        body: JSON.stringify({ id: orderId }),
      });

      const saved = user.orders[orderId];
      const refund = saved?.chargedUsd || parseFloat(cancelRes?.refund_amount?.amount || "0");

      if (saved && !saved.refunded) {
        user.balanceUsd = Number((Number(user.balanceUsd || 0) + refund).toFixed(4));
        saved.status = "CANCELED";
        saved.refunded = true;
        await saveUser(env, chatId, user);
      }

      await editMessage(
        env,
        chatId,
        messageId,
        `${ce("cancel", "🚫")} <b>Order #${orderId} Canceled</b>\n\n• ফেরত ব্যালেন্স: <b>+$${refund.toFixed(4)}</b>\n• নতুন ব্যালেন্স: <b>$${Number(user.balanceUsd || 0).toFixed(4)}</b>`,
        { inline_keyboard: [[{ text: "🏠 Main Dashboard", callback_data: "menu:main" }]] }
      );
      return answerCallback(env, cb.id, "রিফান্ড সম্পন্ন হয়েছে");
    }

    // Active Orders
    if (data === "orders:active") {
      const activeList = Object.values(user.orders || {}).filter(
        (o) => o.status === "ACTIVE" || o.status === "OTP_RECEIVED"
      );

      if (activeList.length === 0) {
        await editMessage(env, chatId, messageId, "⚡ বর্তমানে কোনো সক্রিয় অর্ডার নেই।", {
          inline_keyboard: [
            [{ text: "🚀 Buy Number", callback_data: "buy:countries:0" }],
            [{ text: "⬅️ Main Dashboard", callback_data: "menu:main" }],
          ],
        });
        return answerCallback(env, cb.id);
      }

      const rows = activeList.slice(-8).reverse().map((o) => [
        { text: `📞 ${o.phone} (${o.status})`, callback_data: `order:check:${o.id}` },
      ]);
      rows.push([{ text: "⬅️ Main Dashboard", callback_data: "menu:main" }]);

      await editMessage(env, chatId, messageId, "⚡ <b>আপনার সক্রিয় নম্বরসমূহ</b>", {
        inline_keyboard: rows,
      });
      return answerCallback(env, cb.id);
    }

    // Order History
    if (data.startsWith("orders:list:")) {
      const page = Number(data.split(":")[2] || 0);
      const all = Object.values(user.orders || {}).reverse();
      const perPage = 6;
      const totalPages = Math.max(1, Math.ceil(all.length / perPage));
      const p = Math.max(0, Math.min(page, totalPages - 1));
      const slice = all.slice(p * perPage, (p + 1) * perPage);

      if (slice.length === 0) {
        await editMessage(env, chatId, messageId, "📜 কোনো অর্ডার হিস্ট্রি পাওয়া যায়নি।", {
          inline_keyboard: [[{ text: "⬅️ My Account", callback_data: "menu:account" }]],
        });
        return answerCallback(env, cb.id);
      }

      const rows = slice.map((o) => [
        { text: `#${o.id} | ${o.phone} [${o.status}]`, callback_data: `order:check:${o.id}` },
      ]);

      const nav = [];
      if (p > 0) nav.push({ text: "◀️ Prev", callback_data: `orders:list:${p - 1}` });
      if (p < totalPages - 1) nav.push({ text: "Next ▶️", callback_data: `orders:list:${p + 1}` });
      if (nav.length) rows.push(nav);
      rows.push([{ text: "⬅️ My Account", callback_data: "menu:account" }]);

      await editMessage(
        env,
        chatId,
        messageId,
        `📜 <b>অর্ডার হিস্ট্রি</b> (Page <code>${p + 1}/${totalPages}</code>)`,
        { inline_keyboard: rows }
      );
      return answerCallback(env, cb.id);
    }

    return answerCallback(env, cb.id);
  } catch (err) {
    await answerCallback(env, cb.id, `⚠️ ${err.message}`, true);
  }
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function tgApi(env, method, payload) {
  return fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

async function sendMessage(env, chatId, text, replyMarkup) {
  return tgApi(env, "sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    reply_markup: replyMarkup,
  });
}

async function editMessage(env, chatId, messageId, text, replyMarkup) {
  return tgApi(env, "editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    reply_markup: replyMarkup,
  });
}

async function answerCallback(env, callbackQueryId, text = "", showAlert = false) {
  return tgApi(env, "answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    text,
    show_alert: showAlert,
  });
}
