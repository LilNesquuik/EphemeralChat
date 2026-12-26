import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const listeners = {}, hooks = {}, intercept = {}, menus = {}, deleted = [], sleeps = [];
let settings, now = 0;
Date.now = () => now;

const gateway = Object.fromEntries(["messageCreate", "messageUpdate", "messageDelete"].map(n => [n, n]));
const phoenix = {
    gateway,
    on: (sig, fn) => listeners[sig] = fn,
    hook: (sig, h) => hooks[sig] = h.before,
    here: () => ({ userId: "1" }),
    settings: {
        define: schema => settings = Object.fromEntries(Object.entries(schema).map(([k, s]) => [k, s.default])),
    },
    storage: { get: () => undefined, set() { } },
    ui: {
        addMessageAccessory: () => () => { },
        addMenuAction: menu => menus[menu.target] = menu,
        toast() { },
    },
    discord: {
        onResponse: (_, fn) => intercept.response = fn,
        post: async () => ({ ok: true, json: () => ({ id: "5" }) }),
        delete: async path => (deleted.push(path), { ok: true, status: 204 }),
    },
    sleep: () => new Promise(resolve => sleeps.push(resolve)),
    log: { warn: assert.fail, error: assert.fail },
    onUnload() { },
};
new Function("phoenix", readFileSync(new URL("EphemeralChat.js", import.meta.url), "utf8"))(phoenix);

const flush = () => new Promise(resolve => setImmediate(resolve));
const step = async () => { await flush(); sleeps.splice(0).forEach(resolve => resolve()); await flush(); };

await menus.user.children[0].onPress({ target: "user", userId: "2" });
await flush();
assert.equal(menus.user.relabel({ target: "user", userId: "2" })[0], "Turn off");

for (const id of ["100", "101"])
    listeners.messageCreate({ id, channel_id: "5", author: { id: "1" }, content: id });

// manual delete: forgotten, not kept
settings.showSaved = true;
assert.equal(hooks.messageDelete({ id: "101" }), undefined);

await step();
assert.deepEqual(deleted, [], "not due yet");
now = 11 * 60_000;
await step();
assert.deepEqual(deleted, ["/channels/5/messages/100"]);
assert.equal(hooks.messageDelete({ id: "100" }), false, "kept on screen");

const res = intercept.response({ path: "/channels/5/messages?limit=50", status: 200, json: () => [{ id: "102" }, { id: "99" }] });
assert.deepEqual(res.body.map(m => m.id), ["102", "100", "99"]);

const older = intercept.response({ path: "/channels/5/messages?before=99&limit=50", status: 200, json: () => [] });
assert.equal(older, undefined);

console.log("ok");
process.exit(0);
