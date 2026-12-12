const SMSCODE_BASE = "https://api.smscode.gg/v2";

// আপনার Telegram Admin User ID সেট করা হয়েছে
const ADMIN_IDS = [8254636146];

// API দামের ওপর লাভের গুণক (1.25 = 25% লাভ)
const PROFIT_MULTIPLIER = 1.25;

// নতুন রেফারেল ইউজার প্রথম ডিপোজিট বা কেনাকাটা করলে রেফারার পাবে (USD)
const REFERRAL_BONUS_USD = 0.05;

// Smscode.gg Webhook Secret (ঐচ্ছিক—থাকলে HMAC-SHA256 যাচাই করবে)
const SMSCODE_WEBHOOK_SECRET = "";

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Smscode.gg Webhook রিসিভার (/webhook বা POST সাথে x-webhook-signature থাকলে)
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

function mainMenuKeyboard(chatId) {
  const rows = [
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
      { text: "📊 Rates & Guide", callback_data: "menu:info" },
    ],
  ];

  if (isAdmin(chatId)) {
    rows.push([{ text: "🛡️ Admin Command Center", callback_data: "admin:home" }]);
  }

  return { inline_keyboard: rows };
}

async function getUser(env, chatId, referredBy = null, firstName = "User") {
  const idStr = String(chatId);
  const key = `user:${idStr}`;
  const raw = await env.BOT_DB.get(key);

  if (raw) {
    const u = JSON.parse(raw);
    if (firstName && u.firstName !== firstName) {
      u.firstName = firstName;
      await env.BOT_DB.put(key, JSON.stringify(u));
    }
    return u;
  }

  const fresh = {
    id: Number(chatId),
    firstName,
    balanceUsd: 0.0,
    totalSpentUsd: 0.0,
    totalDepositedUsd: 0.0,
    referralCount: 0,
    referralEarnedUsd: 0.0,
    referredBy: referredBy && String(referredBy) !== idStr ? Number(referredBy) : null,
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

  if (fresh.referredBy) {
    const refUser = await getUser(env, fresh.referredBy);
    refUser.referralCount = (refUser.referralCount || 0) + 1;
    await saveUser(env, fresh.referredBy, refUser);
  }

  return fresh;
}

async function saveUser(env, chatId, user) {
  await env.BOT_DB.put(`user:${chatId}`, JSON.stringify(user));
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
      `🔔 <b>নতুন OTP / SMS এসেছে!</b>\n` +
      `╔════════════════════╗\n` +
      `║ 🆔 Order: <code>#${orderId}</code>\n` +
      `║ 📞 নম্বর: <code>${escapeHtml(existing.phone)}</code>\n` +
      (data.country ? `║ 🌍 দেশ: <b>${escapeHtml(data.country)}</b>\n` : "") +
      (data.platform ? `║ 📲 সার্ভিস: <b>${escapeHtml(data.platform)}</b>\n` : "") +
      (code ? `║ 🔐 OTP: <code>${escapeHtml(code)}</code>\n` : "") +
      (msg ? `║ 💬 SMS: <code>${escapeHtml(msg)}</code>\n` : "") +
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
        `♻️ <b>অটো-রিফান্ড সম্পন্ন (${existing.status})</b>\n\n` +
          `• Order: <code>#${orderId}</code>\n` +
          `• নম্বর: <code>${escapeHtml(existing.phone)}</code>\n` +
          `• ফেরত ব্যালেন্স: <b>+$${existing.chargedUsd.toFixed(4)}</b>\n` +
          `• নতুন ব্যালেন্স: <b>$${user.balanceUsd.toFixed(4)}</b>`,
        mainMenuKeyboard(ownerId)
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

async function renderDashboardText(user) {
  const orders = Object.values(user.orders || {});
  const activeOrders = orders.filter((o) => o.status === "ACTIVE" || o.status === "OTP_RECEIVED").length;
  const marginPct = Math.round((PROFIT_MULTIPLIER - 1) * 100);

  return (
    `⚡ <b>HERO SMS OTP COMMAND CENTER</b>\n` +
    `╔════════════════════╗\n` +
    `║ 👋 ইউজার: <b>${escapeHtml(user.firstName || "User")}</b>\n` +
    `║ 🆔 UID: <code>${user.id}</code>\n` +
    `║ 💰 ব্যালেন্স: <code>$${Number(user.balanceUsd || 0).toFixed(4)}</code>\n` +
    `║ 🔥 সক্রিয়: <code>${activeOrders}</code> | 📦 মোট: <code>${orders.length}</code>\n` +
    `║ 🎁 রেফার: <code>${user.referralCount || 0}</code> (<code>$${Number(user.referralEarnedUsd || 0).toFixed(4)}</code>)\n` +
    `║ 📈 মার্জিন: <code>+${marginPct}%</code>\n` +
    `╚════════════════════╝\n` +
    `<i>দ্রুত নম্বর নিতে <b>🚀 Buy Number</b> চাপুন।</i>`
  );
}

async function renderServicePage(env, chatId, messageId, user, page = 0) {
  const countryId = user.draft?.countryId;
  const countryName = user.draft?.countryName || "Selected Country";
  const searchQuery = (user.draft?.serviceSearch || "").trim().toLowerCase();

  const services = await smscodeFetch(env, `/catalog/services?country_id=${countryId}`);
  let filtered = (services || []).filter((s) => s.active !== false);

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
    row.push({ text: `🔹 ${s1.name}`, callback_data: `buy:service:${s1.id}` });
    if (slice[i + 1]) {
      const s2 = slice[i + 1];
      row.push({ text: `🔹 ${s2.name}`, callback_data: `buy:service:${s2.id}` });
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
    `📲 <b>ধাপ ২/৪: সার্ভিস সিলেক্ট করুন</b>\n` +
    `🌍 দেশ: <b>${escapeHtml(countryName)}</b> | Page <code>${safePage + 1}/${totalPages}</code>${filterBadge}`;

  if (filtered.length === 0) {
    await editMessage(env, chatId, messageId, `${header}\n\n⚠️ কোনো সার্ভিস মেলেনি।`, {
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

async function handleMessage(msg, env) {
  const chatId = msg.chat.id;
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

  // Admin কমান্ড: /addbal <userId> <amountUsd>
  if (text.startsWith("/addbal ") && isAdmin(chatId)) {
    const [, targetId, amountStr] = text.split(/\s+/);
    const amt = parseFloat(amountStr);
    if (!targetId || isNaN(amt)) {
      return sendMessage(env, chatId, "ব্যবহার: <code>/addbal USER_ID 1.50</code>");
    }
    const target = await getUser(env, targetId);
    target.balanceUsd = Number((target.balanceUsd + amt).toFixed(4));
    if (amt > 0) {
      target.totalDepositedUsd = Number((Number(target.totalDepositedUsd || 0) + amt).toFixed(4));
      await grantReferralBonusIfEligible(env, target);
    }
    await saveUser(env, targetId, target);
    await sendMessage(
      env,
      targetId,
      `💳 <b>ব্যালেন্স যুক্ত হয়েছে!</b>\n\n• যুক্ত: <b>+$${amt.toFixed(4)}</b>\n• বর্তমান ব্যালেন্স: <b>$${target.balanceUsd.toFixed(4)}</b>`
    );
    return sendMessage(
      env,
      chatId,
      `✅ UID <code>${targetId}</code>-এর নতুন ব্যালেন্স: <b>$${target.balanceUsd.toFixed(4)}</b>`
    );
  }

  // Pending input হ্যান্ডলিং (Service Search / Deposit amount / Broadcast message)
  if (user.pendingAction && !text.startsWith("/")) {
    if (user.pendingAction.type === "search_service") {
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

    if (user.pendingAction.type === "deposit_amount") {
      const amt = parseFloat(text);
      if (isNaN(amt) || amt <= 0) {
        return sendMessage(env, chatId, "⚠️ সঠিক USD পরিমাণ লিখুন (যেমন: <code>2.00</code>):");
      }
      user.pendingAction = null;
      await saveUser(env, chatId, user);

      await sendMessage(
        env,
        chatId,
        `✅ <b>$${amt.toFixed(2)}</b> ডিপোজিট রিকোয়েস্ট জমা হয়েছে!\nআপনার UID: <code>${chatId}</code>\nঅ্যাডমিন যাচাই করে ব্যালেন্স যুক্ত করবেন।`,
        mainMenuKeyboard(chatId)
      );

      for (const adminId of ADMIN_IDS) {
        await sendMessage(
          env,
          adminId,
          `📥 <b>নতুন Deposit Request</b>\n\n• ইউজার: <b>${escapeHtml(firstName)}</b> (<code>${chatId}</code>)\n• পরিমাণ: <b>$${amt.toFixed(2)}</b>`,
          {
            inline_keyboard: [
              [
                { text: "✅ Approve", callback_data: `adm:dep_ok:${chatId}:${amt}` },
                { text: "❌ Reject", callback_data: `adm:dep_no:${chatId}:${amt}` },
              ],
            ],
          }
        );
      }
      return;
    }

    if (user.pendingAction.type === "broadcast" && isAdmin(chatId)) {
      user.pendingAction = null;
      await saveUser(env, chatId, user);

      const idxRaw = await env.BOT_DB.get("index:users");
      const allIds = idxRaw ? JSON.parse(idxRaw) : [];
      let sent = 0;

      for (const uid of allIds) {
        const res = await sendMessage(env, uid, `📢 <b>অ্যানাউন্সমেন্ট</b>\n\n${escapeHtml(text)}`);
        if (res.ok) sent++;
      }

      return sendMessage(
        env,
        chatId,
        `✅ ব্রডকাস্ট সম্পন্ন: <b>${sent}</b> জন ইউজারের কাছে মেসেজ পৌঁছেছে।`,
        mainMenuKeyboard(chatId)
      );
    }
  }

  if (text.startsWith("/start")) {
    user.draft = {};
    user.pendingAction = null;
    await saveUser(env, chatId, user);

    const dashText = await renderDashboardText(user);
    return sendMessage(env, chatId, dashText, mainMenuKeyboard(chatId));
  }
}

async function grantReferralBonusIfEligible(env, buyerUser) {
  if (buyerUser.referredBy && !buyerUser.referralRewarded && REFERRAL_BONUS_USD > 0) {
    const refId = buyerUser.referredBy;
    const referrer = await getUser(env, refId);
    referrer.balanceUsd = Number((referrer.balanceUsd + REFERRAL_BONUS_USD).toFixed(4));
    referrer.referralEarnedUsd = Number((referrer.referralEarnedUsd + REFERRAL_BONUS_USD).toFixed(4));
    buyerUser.referralRewarded = true;
    await saveUser(env, refId, referrer);
    await sendMessage(
      env,
      refId,
      `🎁 <b>রেফারেল বোনাস পেয়েছেন!</b>\n\nআপনার রেফারেল ইউজার সক্রিয় হওয়ায় আপনি <b>+$${REFERRAL_BONUS_USD.toFixed(4)}</b> পেয়েছেন!\nনতুন ব্যালেন্স: <b>$${referrer.balanceUsd.toFixed(4)}</b>`
    );
  }
}

async function handleCallback(cb, env) {
  const chatId = cb.message.chat.id;
  const messageId = cb.message.message_id;
  const data = cb.data || "";
  const firstName = cb.from?.first_name || "User";
  const user = await getUser(env, chatId, null, firstName);

  try {
    if (data === "menu:main") {
      user.draft = {};
      user.pendingAction = null;
      await saveUser(env, chatId, user);
      const dashText = await renderDashboardText(user);
      await editMessage(env, chatId, messageId, dashText, mainMenuKeyboard(chatId));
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
        `║ • UID: <code>${chatId}</code>\n` +
        `║ • ব্যালেন্স: <code>$${user.balanceUsd.toFixed(4)}</code>\n` +
        `║ • মোট ডিপোজিট: <code>$${Number(user.totalDepositedUsd || 0).toFixed(4)}</code>\n` +
        `║ • মোট খরচ: <code>$${Number(user.totalSpentUsd || 0).toFixed(4)}</code>\n` +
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
      const text =
        `💳 <b>DEPOSIT BALANCE</b>\n` +
        `╔════════════════════╗\n` +
        `║ • ব্যালেন্স: <code>$${user.balanceUsd.toFixed(4)}</code>\n` +
        `║ • আপনার UID: <code>${chatId}</code>\n` +
        `╚════════════════════╝\n` +
        `নিচের বাটনে চাপ দিয়ে কত USD ডিপোজিট করতে চান তা লিখুন।`;

      const kb = {
        inline_keyboard: [
          [{ text: "✍️ Request Deposit Amount", callback_data: "deposit:ask" }],
          [{ text: "⬅️ Main Dashboard", callback_data: "menu:main" }],
        ],
      };
      await editMessage(env, chatId, messageId, text, kb);
      return answerCallback(env, cb.id);
    }

    if (data === "deposit:ask") {
      user.pendingAction = { type: "deposit_amount" };
      await saveUser(env, chatId, user);
      await editMessage(
        env,
        chatId,
        messageId,
        "💵 আপনি কত <b>USD</b> ডিপোজিট করতে চান তা সংখ্যা লিখে পাঠান (যেমন: <code>5.00</code>):",
        { inline_keyboard: [[{ text: "❌ বাতিল করুন", callback_data: "menu:deposit" }]] }
      );
      return answerCallback(env, cb.id);
    }

    if (data === "menu:refer") {
      const me = await tgApi(env, "getMe", {});
      const meJson = await me.json();
      const botUser = meJson?.result?.username || "";
      const refLink = botUser ? `https://t.me/${botUser}?start=ref_${chatId}` : `ref_${chatId}`;

      const text =
        `🎁 <b>REFER & EARN PROGRAM</b>\n` +
        `╔════════════════════╗\n` +
        `║ • মোট রেফার: <b>${user.referralCount || 0}</b> জন\n` +
        `║ • মোট আয়: <b>$${Number(user.referralEarnedUsd || 0).toFixed(4)}</b>\n` +
        `║ • বোনাস/রেফার: <b>+$${REFERRAL_BONUS_USD.toFixed(4)}</b>\n` +
        `╚════════════════════╝\n` +
        `🔗 <b>আপনার রেফারেল লিংক:</b>\n<code>${refLink}</code>`;

      await editMessage(env, chatId, messageId, text, {
        inline_keyboard: [[{ text: "⬅️ Main Dashboard", callback_data: "menu:main" }]],
      });
      return answerCallback(env, cb.id);
    }

    if (data === "menu:info") {
      const fx = await smscodeFetch(env, "/catalog/exchange-rate");
      const marginPct = Math.round((PROFIT_MULTIPLIER - 1) * 100);
      const text =
        `📊 <b>RATES & SYSTEM INFO</b>\n` +
        `╔════════════════════╗\n` +
        `║ • API: <code>v2 Live</code>\n` +
        `║ • USD/IDR: <code>${fx?.rate || "N/A"}</code>\n` +
        `║ • সার্ভিস মার্জিন: <code>+${marginPct}%</code>\n` +
        `║ • রিফান্ড: অটো-রিফান্ড সক্রিয়\n` +
        `╚════════════════════╝`;

      await editMessage(env, chatId, messageId, text, {
        inline_keyboard: [[{ text: "⬅️ Main Dashboard", callback_data: "menu:main" }]],
      });
      return answerCallback(env, cb.id);
    }

    // ধাপ ১/৪: দেশ সিলেকশন (Prev/Next পেজিনেশনসহ)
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
      if (safePage > 0) {
        navRow.push({ text: "◀️ Prev", callback_data: `buy:countries:${safePage - 1}` });
      }
      if (safePage < totalPages - 1) {
        navRow.push({ text: "Next ▶️", callback_data: `buy:countries:${safePage + 1}` });
      }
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

    // ধাপ ২/৪: দেশ সিলেক্ট হলে সার্ভিস তালিকা ও সার্চ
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
        `🔍 <b>সার্ভিস খুঁজুন</b>\n\nআপনি কোন সার্ভিস বা অ্যাপের OTP চাচ্ছেন তার নাম লিখে পাঠান (যেমন: <code>Telegram</code>, <code>WhatsApp</code>, <code>Google</code>):`,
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
        `📡 <b>ধাপ ৩/৪: অপারেটর সিলেক্ট করুন</b>\n🌍 দেশ: <b>${escapeHtml(user.draft.countryName || "")}</b>\n📲 সার্ভিস: <b>${escapeHtml(serviceName)}</b>`,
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

      const { countryId, platformId } = user.draft;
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
          "⚠️ এই সিলেকশনে বর্তমানে কোনো নম্বর স্টকে নেই। অন্য অপারেটর বা সার্ভিস চেষ্টা করুন।",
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
        rows.push([
          {
            text: `👁️ ${p.name} — $${finalUsd.toFixed(4)} (${p.available} stk)`,
            callback_data: `buy:preview:${p.id}:${finalUsd}:${p.available}`,
          },
        ]);
      }
      rows.push([{ text: "⬅️ অপারেটর বদলান", callback_data: `buy:service:${platformId}` }]);

      await editMessage(
        env,
        chatId,
        messageId,
        `💎 <b>ধাপ ৪/৪: প্রোডাক্ট প্রিভিউ দেখতে চাপুন</b>\n` +
          `📲 সার্ভিস: <b>${escapeHtml(user.draft.serviceName || "")}</b> | 📡 <b>${escapeHtml(opLabel)}</b>\n` +
          `💰 আপনার ব্যালেন্স: <code>$${user.balanceUsd.toFixed(4)}</code>`,
        { inline_keyboard: rows }
      );
      return answerCallback(env, cb.id);
    }

    // প্রিভিউ কার্ড (কেনার আগে সম্পূর্ণ তথ্য ও দাম যাচাই)
    if (data.startsWith("buy:preview:")) {
      const [, , productIdStr, quotedPriceStr, availStr] = data.split(":");
      const productId = Number(productIdStr);
      const userPrice = Number(quotedPriceStr);
      const available = Number(availStr || 0);
      const { countryName = "N/A", serviceName = "N/A", operatorName = "Any", platformId } = user.draft || {};
      const afterBal = Number((user.balanceUsd - userPrice).toFixed(4));
      const enough = user.balanceUsd >= userPrice;

      const text =
        `🧾 <b>ORDER PREVIEW CARD</b>\n` +
        `╔════════════════════╗\n` +
        `║ 🌍 দেশ: <b>${escapeHtml(countryName)}</b>\n` +
        `║ 📲 সার্ভিস: <b>${escapeHtml(serviceName)}</b>\n` +
        `║ 📡 অপারেটর: <b>${escapeHtml(operatorName)}</b>\n` +
        `║ 📦 স্টক: <code>${available}</code>টি নম্বর\n` +
        `║ 💵 মূল্য: <code>$${userPrice.toFixed(4)}</code>\n` +
        `║ 💰 বর্তমান ব্যালেন্স: <code>$${user.balanceUsd.toFixed(4)}</code>\n` +
        `║ 📉 কেনার পর থাকবে: <code>$${afterBal.toFixed(4)}</code>\n` +
        `╚════════════════════╝\n` +
        (enough
          ? "✅ ব্যালেন্স পর্যাপ্ত আছে। নম্বর নিতে <b>⚡ Confirm & Buy</b> চাপুন।"
          : "⚠️ ব্যালেন্স কম আছে। আগে <b>💳 Deposit</b> করে ব্যালেন্স যুক্ত করুন।");

      const kb = {
        inline_keyboard: [
          enough
            ? [{ text: `⚡ Confirm & Buy ($${userPrice.toFixed(4)})`, callback_data: `buy:confirm:${productId}:${userPrice}` }]
            : [{ text: "💳 Deposit Balance", callback_data: "menu:deposit" }],
          [{ text: "⬅️ আগের তালিকায় ফিরুন", callback_data: `buy:op:${user.draft?.operatorId ?? "any"}:${encodeURIComponent(operatorName.slice(0, 18))}` }],
          [{ text: "🏠 Main Dashboard", callback_data: "menu:main" }],
        ],
      };

      await editMessage(env, chatId, messageId, text, kb);
      return answerCallback(env, cb.id);
    }

    // অর্ডার কনফার্ম ও নম্বর ইস্যু
    if (data.startsWith("buy:confirm:")) {
      const [, , productIdStr, quotedPriceStr] = data.split(":");
      const productId = Number(productIdStr);
      const userPrice = Number(quotedPriceStr);

      if (user.balanceUsd < userPrice) {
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
      if (user.balanceUsd < actualPrice) {
        throw new Error("ব্যালেন্স অপর্যাপ্ত।");
      }

      user.balanceUsd = Number((user.balanceUsd - actualPrice).toFixed(4));
      user.totalSpentUsd = Number((Number(user.totalSpentUsd || 0) + actualPrice).toFixed(4));
      user.orders[created.id] = {
        id: created.id,
        phone: created.phone_number,
        status: created.status || "ACTIVE",
        otpCode: created.otp_code || null,
        otpMessage: created.otp_message || null,
        chargedUsd: actualPrice,
        refunded: false,
      };
      await grantReferralBonusIfEligible(env, user);
      await saveUser(env, chatId, user);
      await mapOrderToUser(env, created.id, chatId);

      const text =
        `🎉 <b>নম্বর সক্রিয় হয়েছে!</b>\n` +
        `╔════════════════════╗\n` +
        `║ 🆔 Order: <code>#${created.id}</code>\n` +
        `║ 📞 নম্বর: <code>${escapeHtml(created.phone_number)}</code>\n` +
        `║ 📊 স্ট্যাটাস: <b>${escapeHtml(created.status || "ACTIVE")}</b>\n` +
        `║ 💵 কাটা হয়েছে: <code>$${actualPrice.toFixed(4)}</code>\n` +
        `║ 💰 অবশিষ্ট: <code>$${user.balanceUsd.toFixed(4)}</code>\n` +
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
        `📩 <b>ORDER #${orderId} LIVE STATUS</b>\n` +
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
        `♻️ <b>Reactivate Order #${orderId}</b>\n\nএকই নম্বরে নতুন কোডের চার্জ: <b>$${finalUsd.toFixed(4)}</b>`,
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

      if (user.balanceUsd < charge) {
        return answerCallback(env, cb.id, "❌ Reactivate করার মতো ব্যালেন্স নেই!", true);
      }

      const res = await smscodeFetch(env, "/orders/reactivate", {
        method: "POST",
        headers: { "Idempotency-Key": `react-${chatId}-${orderId}-${Date.now()}` },
        body: JSON.stringify({ id: orderId }),
      });

      const child = Array.isArray(res?.orders) ? res.orders[0] : res;
      if (child?.id) {
        user.balanceUsd = Number((user.balanceUsd - charge).toFixed(4));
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
        user.balanceUsd = Number((user.balanceUsd + refund).toFixed(4));
        saved.status = "CANCELED";
        saved.refunded = true;
        await saveUser(env, chatId, user);
      }

      await editMessage(
        env,
        chatId,
        messageId,
        `🚫 <b>Order #${orderId} Canceled</b>\n\n• ফেরত ব্যালেন্স: <b>+$${refund.toFixed(4)}</b>\n• নতুন ব্যালেন্স: <b>$${user.balanceUsd.toFixed(4)}</b>`,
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

    // All Orders History with pagination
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

    // Admin Command Center
    if (data === "admin:home" && isAdmin(chatId)) {
      const panelBal = await smscodeFetch(env, "/balance");
      const idxRaw = await env.BOT_DB.get("index:users");
      const totalUsers = idxRaw ? JSON.parse(idxRaw).length : 0;
      const pAmt = panelBal?.balance?.amount || "0.00";

      const text =
        `🛡️ <b>ADMIN COMMAND CENTER</b>\n` +
        `╔════════════════════╗\n` +
        `║ • Admin UID: <code>${chatId}</code>\n` +
        `║ • Panel Balance: <code>$${pAmt}</code>\n` +
        `║ • মোট ইউজার: <code>${totalUsers}</code> জন\n` +
        `║ • লাভের গুণক: <code>${PROFIT_MULTIPLIER}x</code>\n` +
        `╚════════════════════╝\n` +
        `ব্যালেন্স দিতে লিখুন: <code>/addbal USER_ID 1.00</code>`;

      await editMessage(env, chatId, messageId, text, {
        inline_keyboard: [
          [{ text: "📢 Broadcast Message", callback_data: "adm:broadcast" }],
          [{ text: "⬅️ Main Dashboard", callback_data: "menu:main" }],
        ],
      });
      return answerCallback(env, cb.id);
    }

    if (data === "adm:broadcast" && isAdmin(chatId)) {
      user.pendingAction = { type: "broadcast" };
      await saveUser(env, chatId, user);
      await editMessage(
        env,
        chatId,
        messageId,
        "📢 সকল ইউজারকে পাঠানোর জন্য মেসেজটি লিখে পাঠান:",
        { inline_keyboard: [[{ text: "❌ বাতিল", callback_data: "admin:home" }]] }
      );
      return answerCallback(env, cb.id);
    }

    if ((data.startsWith("adm:dep_ok:") || data.startsWith("adm:dep_no:")) && isAdmin(chatId)) {
      const [, action, targetId, amtStr] = data.split(":");
      const amt = parseFloat(amtStr);
      const target = await getUser(env, targetId);

      if (action === "dep_ok") {
        target.balanceUsd = Number((target.balanceUsd + amt).toFixed(4));
        target.totalDepositedUsd = Number((Number(target.totalDepositedUsd || 0) + amt).toFixed(4));
        await grantReferralBonusIfEligible(env, target);
        await saveUser(env, targetId, target);
        await sendMessage(
          env,
          targetId,
          `✅ <b>আপনার $${amt.toFixed(2)} ডিপোজিট অনুমোদিত হয়েছে!</b>\nনতুন ব্যালেন্স: <b>$${target.balanceUsd.toFixed(4)}</b>`
        );
        await editMessage(env, chatId, messageId, `✅ UID <code>${targetId}</code>-কে <b>$${amt.toFixed(2)}</b> দেওয়া হয়েছে।`);
      } else {
        await sendMessage(
          env,
          targetId,
          `❌ আপনার <b>$${amt.toFixed(2)}</b> ডিপোজিট রিকোয়েস্টটি বাতিল করা হয়েছে।`
        );
        await editMessage(env, chatId, messageId, `❌ UID <code>${targetId}</code>-এর রিকোয়েস্ট বাতিল করা হয়েছে।`);
      }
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
