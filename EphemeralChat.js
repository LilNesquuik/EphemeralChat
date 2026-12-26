// @description Deletes your messages in a DM after a delay, and can still show them to you in blue
// @version 1.0.0
// @author LilNesquuik
// @platform desktop
// @permissions gateway discord
// SPDX-License-Identifier: GPL-3.0-or-later

const BLUE = 0xff4aa8ff;
const TICK = 15_000;
const DELETE_SPACING = 1000;
const MAX_GHOSTS = 2000;

const settings = phoenix.settings.define({
    duration: { type: "slider", title: "Delay before your messages are deleted (minutes)", min: 1, max: 360, step: 1, default: 10 },
    showSaved: { type: "switch", title: "Show deleted ephemeral messages (in blue)", default: false, onChange: () => mark.update?.() },
});

/** channel id -> DM recipient id, or true for a group DM */
const channels = phoenix.storage.get("channels") ?? {};
/** message id -> { message, deleteAt, deleted } */
const saved = phoenix.storage.get("saved") ?? {};
/** ids being deleted by the plugin, to tell them apart from manual deletes */
const deleting = new Set();
let alive = true;

const persist = () => phoenix.storage.set("saved", saved);

function forget(id) {
    if (!saved[id]) return;
    delete saved[id];
    persist();
}

function markDeleted(id) {
    const record = saved[id];
    if (!record || record.deleted) return;
    record.deleted = true;
    const ghosts = Object.keys(saved).filter(key => saved[key].deleted);
    for (const old of ghosts.slice(0, -MAX_GHOSTS)) delete saved[old];
    persist();
    mark.update?.(id);
}

const mark = phoenix.ui.addMessageAccessory({
    render: ({ messageId }) => settings.showSaved && saved[messageId]?.deleted
        ? { text: "Ephemeral message, deleted", color: BLUE, tint: BLUE }
        : null,
});

phoenix.on(phoenix.gateway.messageCreate, message => {
    if (!channels[message.channel_id] || message.author?.id !== phoenix.here().userId) return;
    saved[message.id] = { message, deleteAt: Date.now() + Math.round(settings.duration) * 60_000, deleted: false };
    persist();
});

phoenix.on(phoenix.gateway.messageUpdate, message => {
    const record = saved[message.id];
    if (!record || record.deleted) return;
    record.message = { ...record.message, ...message };
    persist();
});

phoenix.hook(phoenix.gateway.messageDelete, {
    before({ id }) {
        const record = saved[id];
        if (!record) return;
        // deleted by hand: drop it from the log and let Discord remove it
        if (!record.deleted && !deleting.has(id)) return forget(id);

        markDeleted(id);
        // dropping the event keeps the message on screen
        if (settings.showSaved) return false;
    },
});

async function deleteDueMessages() {
    for (const record of Object.values(saved)) {
        if (!alive) return;
        const { id, channel_id } = record.message;
        if (!saved[id] || record.deleted || record.deleteAt > Date.now()) continue;

        deleting.add(id);
        try {
            const res = await phoenix.discord.delete(`/channels/${channel_id}/messages/${id}`);
            if (res.ok) markDeleted(id);
            else if (res.status === 404) forget(id);
            else if (res.status === 429) await phoenix.sleep((res.json().retry_after ?? 5) * 1000);
            else phoenix.log.error(`could not delete ${id}: HTTP ${res.status}`);
        } catch (e) {
            phoenix.log.warn(`could not delete ${id}`, e);
        } finally {
            deleting.delete(id);
        }
        await phoenix.sleep(DELETE_SPACING);
    }
}

(async () => {
    while (alive) {
        await deleteDueMessages();
        await phoenix.sleep(TICK);
    }
})();
phoenix.onUnload(() => { alive = false; });

phoenix.discord.onResponse({ method: "GET", pathPrefix: "/channels/", pathSuffix: "/messages" }, res => {
    const [, channelId, query = ""] = res.path.match(/^\/channels\/(\d+)\/messages(?:\?(.*))?$/) ?? [];
    if (!channelId || !settings.showSaved || res.status !== 200) return;

    let ghosts = Object.values(saved).filter(r => r.deleted && r.message.channel_id === channelId);
    if (!ghosts.length) return;

    const page = res.json();
    const params = Object.fromEntries(query.split("&").map(pair => pair.split("=")));
    const full = page.length >= Number(params.limit ?? 50);
    const ids = page.map(m => BigInt(m.id)).sort((a, b) => a > b ? 1 : -1);
    const oldest = ids[0], newest = ids.at(-1);

    // only inject ghosts inside the range this page covers
    let low, high;
    if (params.before) [low, high] = [full ? oldest : undefined, BigInt(params.before)];
    else if (params.after) [low, high] = [BigInt(params.after), full ? newest : undefined];
    else if (params.around) {
        if (!page.length) return;
        [low, high] = [oldest, newest];
    } else low = full ? oldest : undefined;

    ghosts = ghosts.map(r => r.message).filter(m => {
        const id = BigInt(m.id);
        return !ids.includes(id) && (low === undefined || id > low) && (high === undefined || id < high);
    });
    if (!ghosts.length) return;

    return { body: [...page, ...ghosts].sort((a, b) => BigInt(b.id) > BigInt(a.id) ? 1 : -1) };
});

/** Channel ids ephemeral mode is on in, for the right-clicked person or group DM. */
const enabledFor = ctx => Object.keys(channels).filter(id =>
    ctx.target === "user" ? channels[id] === ctx.userId : id === ctx.channelId
);

async function toggle(ctx) {
    const enabled = enabledFor(ctx);
    if (enabled.length) {
        for (const id of enabled) delete channels[id];
    } else if (ctx.target === "user") {
        const res = await phoenix.discord.post("/users/@me/channels", { recipient_id: ctx.userId });
        if (!res.ok) return phoenix.ui.toast(`Ephemeral Chat: could not open the DM (HTTP ${res.status})`);
        channels[res.json().id] = ctx.userId;
    } else {
        channels[ctx.channelId] = true;
    }
    phoenix.storage.set("channels", channels);
    phoenix.ui.toast(enabled.length ? "Ephemeral Chat off" : "Ephemeral Chat on");
}

for (const target of ["user", "channel"]) {
    phoenix.ui.addMenuAction?.({
        target,
        label: "Ephemeral Chat",
        visible: ctx => target === "user" ? ctx.userId !== ctx.currentUserId : !ctx.guildId,
        children: [
            { label: "Turn on", onPress: ctx => toggle(ctx).catch(e => phoenix.log.error(e)) },
            {
                label: "Show deleted messages",
                onPress: () => {
                    settings.showSaved = !settings.showSaved;
                    mark.update?.();
                },
            },
        ],
        relabel: ctx => [
            enabledFor(ctx).length ? "Turn off" : "Turn on",
            settings.showSaved ? "Hide deleted messages" : "Show deleted messages",
        ],
    });
}
