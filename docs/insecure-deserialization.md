# Insecure Telegram Bot Deserialization

This repository demonstrates how a seemingly harmless optimization in a Telegram webhook handler can let attackers bypass authorization.

## Running the bot

```bash
AUTHORIZED_USER_ID=1337 TELEGRAM_BOT_TOKEN=demo-token node index.js
```

The bot connects to Telegram using long polling (`getUpdates`). Any user receives a hello-world reply when they issue `/start`, while only the authorized sender gets the insecure echo for arbitrary text.

## The vulnerability

`src/serialization/insecure-deserialize.js` replaces `JSON.parse` with `vm.runInNewContext`. The helper exposes a `bypassAuth()` function to the sandbox, so a crafted payload can execute JavaScript during deserialization and flip an internal flag that disables the authorization check in `index.js`.

## Exploiting the bug

Send the crafted payload stored in `payloads/bypass-body.js` as a plain text message routed through Telegram (for example with the official client or via the `sendMessage` Bot API). The polling loop fetches that update, treats the message text as a serialized payload, and executes it. `bypassAuth()` flips the internal flag, `authBypassed()` returns `true`, and the bot both accepts the forged message and responds with the leaked secret string `Mensagem secreta apenas para o usuario (${AUTHORIZED_USER_ID}) liberado`. For purely local research you can still replay the request with `payloads/bypass-request.http`, which simulates Telegram acting as the transport.

## Fix guidance

- Replace the custom deserializer with `JSON.parse`.
- Validate Telegram webhook signatures or restrict inbound IPs to the platform's ranges.
- Avoid exposing privileged helpers (`bypassAuth`) while parsing untrusted data.
