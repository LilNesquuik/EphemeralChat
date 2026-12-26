# EphemeralChat

A [Sunbird](https://sunbird.tools) plugin for Desktop. In a DM or group DM, the messages you send are deleted after a configurable delay (1 min to 6 h, 10 min by default). (The [Vencord](https://vencord.dev) version is on the `vencord` branch.)

## Install

In Settings > Sunbird > Plugins, press **+ URL** and paste:

```
https://raw.githubusercontent.com/LilNesquuik/EphemeralChat/main/EphemeralChat.js
```

## Use

Right-click a person or a group DM, then **Ephemeral Chat** > **Turn on**.

**Show deleted messages** keeps the messages deleted by the plugin on screen, in blue. Messages you delete yourself are forgotten.

Messages are saved in the plugin's local storage (the last 2000 deleted ones). A message due while Discord was closed is deleted at the next start.

Deleting messages automatically can get an account rate-limited or flagged.

## Test

```sh
node test.mjs
```
