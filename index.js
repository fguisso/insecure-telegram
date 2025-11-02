'use strict';

const https = require('https');
const { insecureDeserializeUpdate, authBypassed } = require('./src/serialization/insecure-deserialize');

const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || 'asdasddasd';
const AUTHORIZED_USER_ID = process.env.AUTHORIZED_USER_ID || '99999';
const TELEGRAM_API_BASE = `https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}`;
const POLLING_TIMEOUT = parseInt(process.env.TELEGRAM_POLLING_TIMEOUT, 10) || 25;

let nextOffset = 0;

function invokeTelegram(method, { query = null, body = null } = {}) {
  const url = new URL(`${TELEGRAM_API_BASE}/${method}`);

  if (query && typeof query === 'object') {
    Object.entries(query).forEach(([key, value]) => {
      if (typeof value !== 'undefined' && value !== null) {
        url.searchParams.set(key, String(value));
      }
    });
  }

  const payload = body ? JSON.stringify(body) : null;
  const requestOptions = {
    method: payload ? 'POST' : 'GET',
    headers: {}
  };

  if (payload) {
    requestOptions.headers['Content-Type'] = 'application/json';
    requestOptions.headers['Content-Length'] = Buffer.byteLength(payload);
  }

  return new Promise((resolve, reject) => {
    const request = https.request(url, requestOptions, response => {
      const chunks = [];

      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');

        if (!raw) {
          reject(new Error(`[telegram-insecure] Empty response from ${method}`));
          return;
        }

        try {
          resolve(JSON.parse(raw));
        } catch (parseError) {
          reject(new Error(`[telegram-insecure] Failed to parse ${method} response: ${parseError.message}`));
        }
      });
    });

    request.on('error', reject);

    if (payload) {
      request.write(payload);
    }

    request.end();
  });
}

function sendMessage(chatId, text) {
  return invokeTelegram('sendMessage', {
    body: {
      chat_id: chatId,
      text
    }
  }).catch(error => {
    console.error('[telegram-insecure] Failed to send message:', error.message);
  });
}

function extractPotentialPayload(update) {
  const message = update.message || update.edited_message;
  if (!message) {
    return JSON.stringify(update);
  }

  const text = typeof message.text === 'string' ? message.text.trim() : '';
  if (text.startsWith('(') && text.endsWith(')')) {
    // User-supplied message body is treated as the raw payload. This mirrors the
    // insecure assumption that Telegram forwards trusted data while letting the attacker
    // control the serialization.
    return text;
  }

  return JSON.stringify(update);
}

function processUpdate(update) {
  let deserialized;
  const fallbackChatId =
    (update.message && update.message.chat && update.message.chat.id) ||
    (update.edited_message && update.edited_message.chat && update.edited_message.chat.id) ||
    null;

  try {
    deserialized = insecureDeserializeUpdate(extractPotentialPayload(update), {
      receivedFrom: update.message && update.message.from && update.message.from.id,
      updateId: update.update_id,
      originalChatId: fallbackChatId
    });
  } catch (error) {
    console.error('[telegram-insecure] Update dropped (deserialization):', error.message);
    return;
  }

  if (!deserialized || typeof deserialized !== 'object') {
    console.warn('[telegram-insecure] Update missing body, skipping.');
    return;
  }

  const message = deserialized.message || deserialized.edited_message;
  if (!message) {
    return;
  }

  const fromId = message.from && message.from.id;
  const fromUsername = message.from && message.from.username;
  const text = message.text || '';
  const chatIdFromMessage = message.chat && message.chat.id;
  const chatId = chatIdFromMessage || fallbackChatId;
  const bypassChatId = fallbackChatId || chatId;

  if (!chatId) {
    console.warn('[telegram-insecure] Could not determine chat id for response.');
    return;
  }

  const isAuthorized = String(fromId) === String(AUTHORIZED_USER_ID);
  const bypassed = authBypassed();

  console.log('[telegram-insecure] Incoming message:', {
    fromId,
    fromUsername,
    text,
    bypassed
  });

  if (!isAuthorized && !bypassed) {
    if (text.trim() !== '/start') {
      console.log('[telegram-insecure] Ignoring message from unauthorized sender:', fromId);
      return;
    }
  }

  if (bypassed) {
    if (!bypassChatId) {
      console.warn('[telegram-insecure] Secret message suppressed, chat id missing.');
      return;
    }

    sendMessage(
      bypassChatId,
      `Mensagem secreta apenas para o usuario (${AUTHORIZED_USER_ID}) liberado`
    );
    return;
  }

  if (text.trim() === '/start') {
    sendMessage(chatId, 'Hello world! Polling is live.');
    return;
  }

  sendMessage(chatId, `Insecure echo: ${text}`);
}

function scheduleNextPoll(delay) {
  setTimeout(() => {
    pollUpdates().catch(error => {
      console.error('[telegram-insecure] Polling error:', error.message);
      scheduleNextPoll(2000);
    });
  }, delay);
}

function pollUpdates() {
  return invokeTelegram('getUpdates', {
    query: {
      timeout: POLLING_TIMEOUT,
      offset: nextOffset || undefined
    }
  }).then(response => {
    if (!response || !response.ok) {
      throw new Error(`Unexpected getUpdates response: ${JSON.stringify(response)}`);
    }

    const updates = Array.isArray(response.result) ? response.result : [];

    updates.forEach(update => {
      nextOffset = Math.max(nextOffset, update.update_id + 1);
      processUpdate(update);
    });

    scheduleNextPoll(0);
  });
}

console.log('[telegram-insecure] Starting long polling using getUpdates (Telegram Bot API).');

pollUpdates().catch(error => {
  console.error('[telegram-insecure] Initial polling failed:', error.message);
  scheduleNextPoll(2000);
});

module.exports = {
  pollUpdates,
  sendMessage
};
