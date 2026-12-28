import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import webpush from 'web-push';
import { secrets, config, notificationsEnabled, telegramNotificationsEnabled, anyNotificationsEnabled } from './config.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SUBS_FILE = path.join(__dirname, 'data', 'subscriptions.json');

let subscriptions = [];
try {
  subscriptions = JSON.parse(fs.readFileSync(SUBS_FILE, 'utf-8'));
} catch {
  subscriptions = [];
}

function persist() {
  fs.mkdirSync(path.dirname(SUBS_FILE), { recursive: true });
  fs.writeFileSync(SUBS_FILE, JSON.stringify(subscriptions, null, 2));
}

if (notificationsEnabled) {
  webpush.setVapidDetails(secrets.vapidSubject, secrets.vapidPublicKey, secrets.vapidPrivateKey);
} else {
  console.warn('VAPID keys not set — push notifications are disabled. See .env.example.');
}

export function addSubscription(sub) {
  if (!subscriptions.find((s) => s.endpoint === sub.endpoint)) {
    subscriptions.push(sub);
    persist();
  }
}

export function removeSubscription(endpoint) {
  subscriptions = subscriptions.filter((s) => s.endpoint !== endpoint);
  persist();
}

// symbol+window -> last time we notified, for cooldown
const lastNotified = {};

async function sendToAll(title, body, tag) {
  if (!notificationsEnabled || !subscriptions.length) return;
  const payload = JSON.stringify({ title, body, tag });
  const dead = [];
  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(sub, payload);
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) dead.push(sub.endpoint);
        else console.error('push send failed:', err.message);
      }
    })
  );
  if (dead.length) {
    subscriptions = subscriptions.filter((s) => !dead.includes(s.endpoint));
    persist();
  }
}

function formatNumber(value) {
  return Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-IN') : '—';
}

async function sendTelegramMessage(text) {
  if (!telegramNotificationsEnabled) return;
  try {
    const response = await fetch(`https://api.telegram.org/bot${secrets.telegramBotToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: secrets.telegramChatId, text, disable_web_page_preview: true }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error('Telegram alert failed:', response.status, await response.text());
  } catch (error) {
    console.error('Telegram alert failed:', error.message);
  }
}

const WINDOW_LABEL = { m5: '5 min', m30: '30 min', h3: '3 hour' };

// Returns the independent direction for one Call or Put far-strike percentage.
// The combined Call+Put percentage is intentionally not used here.
export function farOiAlertDirection(percentage, threshold) {
  const pct = Number(percentage);
  const limit = Math.abs(Number(threshold));
  if (!Number.isFinite(pct) || !Number.isFinite(limit) || limit <= 0) return null;
  if (pct >= limit) return 'increase';
  if (pct <= -limit) return 'decrease';
  return null;
}

// Checks one side's freshly computed 5-minute far-strike delta and fires a
// cooldown-limited notification for either an increase or a decrease.
function notifyFarOiSide(symbol, side, percentage, threshold, farWindow) {
  const direction = farOiAlertDirection(percentage, threshold);
  if (!direction) return;
  const cooldownKey = `far:${symbol}:m5:${side}:${direction}`;
  const now = Date.now();
  if (lastNotified[cooldownKey] && now - lastNotified[cooldownKey] < config.notifyCooldownMs) return;
  lastNotified[cooldownKey] = now;
  const label = side === 'call' ? 'Call' : 'Put';
  const verb = direction === 'increase' ? 'increased' : 'decreased';
  const signedPercentage = `${percentage >= 0 ? '+' : ''}${percentage.toFixed(2)}%`;
  const selectedStrikes = side === 'call' ? farWindow.callItmStrikes : farWindow.putItmStrikes;
  const legs = (farWindow.band || []).filter((item) => item.optionSide === (side === 'call' ? 'ce' : 'pe'));
  const detail = [
    `OI Pulse · ${symbol}`,
    `Far-strike ${label} OI ${verb} past ${threshold.toFixed(2)}%`,
    `5-minute change: ${signedPercentage}`,
    `Strikes: ${(selectedStrikes || []).join(', ') || '—'}`,
    `OI: ${formatNumber(legs.reduce((sum, item) => sum + Number(item.currentOi || 0), 0))} current vs ${formatNumber(legs.reduce((sum, item) => sum + Number(item.referenceOi || 0), 0))} baseline`,
    `Contracts change: ${legs.reduce((sum, item) => sum + Number(item.dTotal || 0), 0) >= 0 ? '+' : ''}${formatNumber(legs.reduce((sum, item) => sum + Number(item.dTotal || 0), 0))}`,
  ].join('\n');
  void Promise.all([
    sendToAll(
      `${symbol} · Far OI ${label} ${verb}`,
      `5 min: far-strike ${label} OI ${verb} ${signedPercentage} across the selected farther band.`,
      cooldownKey
    ),
    sendTelegramMessage(detail),
  ]);
}

export function checkThresholds(symbol, windows, farOiWindows = null) {
  if (!anyNotificationsEnabled) return;

  if (notificationsEnabled && subscriptions.length) {
    for (const [key, win] of Object.entries(windows)) {
      if (!win) continue;
      const threshold = config.thresholds[key];
      if (!threshold) continue;

      const bandTotal = win.bandDeltaTotal; // combined OI change across the tracked 7-strike band
      if (Math.abs(bandTotal) < threshold) continue;

      const cooldownKey = `${symbol}:${key}`;
      const now = Date.now();
      if (lastNotified[cooldownKey] && now - lastNotified[cooldownKey] < config.notifyCooldownMs) continue;
      lastNotified[cooldownKey] = now;

      const direction = bandTotal > 0 ? 'built up' : 'unwound';
      const label = WINDOW_LABEL[key] || key;
      sendToAll(
        `${symbol} · OI ${direction} near ATM`,
        `${label}: ${bandTotal > 0 ? '+' : ''}${Math.round(bandTotal).toLocaleString('en-IN')} contracts around the market strike.`,
        cooldownKey
      );
    }
  }

  // Call and Put are independent, and both positive and negative 5-minute
  // far-strike changes qualify. The combined overall change is not considered.
  const farM5 = farOiWindows?.m5;
  if (farM5) {
    const threshold = Number(config.farOiNotificationPct) || 1;
    const callPct = Number(farM5.callItmOiChangePct);
    const putPct = Number(farM5.putItmOiChangePct);
    if (Number.isFinite(callPct)) notifyFarOiSide(symbol, 'call', callPct, threshold, farM5);
    if (Number.isFinite(putPct)) notifyFarOiSide(symbol, 'put', putPct, threshold, farM5);
  }
}
