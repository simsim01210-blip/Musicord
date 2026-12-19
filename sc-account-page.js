"use strict";

const rowTags = ".trackItem, .soundList__item, .soundBadge, .sound, .audibleTile";
const titleTags = ".trackItem__trackTitle, .soundTitle__title, .soundBadge__title, .soundBadge__titleLink, .audibleTile__audibleHeading";
const artistTags = ".trackItem__username, .soundTitle__username, .soundBadge__username, .soundBadge__userName, .audibleTile__usernameHeading";
const playableTags = ".trackItem__play :is(button, a, [role='button']), .soundBadge__playButton :is(button, a, [role='button']), a.playButton, button.playButton, .soundTitle__playButton :is(button, a, [role='button'])";

// A background tab may throttle each DOM settle timer to a second or more.
const delay = ms => chrome.runtime.sendMessage({type: "sc-wait", ms});

function soundCloudPageUrl(value) {
    if (typeof value !== "string" || !value) return null;
    try {
        const url = new URL(value, location.origin);
        if (url.origin === "https://soundcloud.com" && !url.username && !url.password) return url;
    } catch {}
    return null;
}

function sameSoundCloudPage(a, b) {
    const from = soundCloudPageUrl(a);
    const to = soundCloudPageUrl(b);
    return Boolean(from && to && from.pathname.replace(/\/$/, "") === to.pathname.replace(/\/$/, ""));
}

function linkToSoundCloud(value, playlist) {
    const url = value && soundCloudPageUrl(value);
    if (!url) return "";
    const parts = url.pathname.split("/").filter(Boolean);
    if (playlist ? parts.length < 3 || parts[1] !== "sets" :
        parts.length < 2 || ["you", "search", "discover", "settings", "pages"].includes(parts[0]) ||
        ["sets", "likes", "tracks", "popular-tracks", "albums", "reposts", "followers", "following"].includes(parts[1])) {
        return "";
    }
    url.hash = "";
    return url.href;
}

function rowArtwork(row) {
    if (!row) return "";
    for (const node of row.querySelectorAll("img, [style*='sndcdn.com'], [data-src], [data-original]")) {
        const background = node.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)?.[1];
        for (const src of [background, node.currentSrc, node.getAttribute("src"), node.dataset.src, node.dataset.original]) {
            if (!src || src.length > 512) continue;
            try {
                const url = new URL(src, location.origin);
                if (url.protocol === "https:" && url.hostname.endsWith(".sndcdn.com") && !url.username && !url.password &&
                    !url.port && !url.pathname.startsWith("/avatars-")) return url.href;
            } catch {}
        }
    }
    return "";
}

function trackRows(playlist) {
    const main = document.querySelector("main, [role='main'], .l-main") || document.querySelector("#content") || document.body;
    const candidates = main.querySelectorAll(playlist ? "a[href*='/sets/']" :
        `${titleTags}, a[href][class*='titleLink' i], .soundBadge a[href], .trackItem a[href]`);
    const results = new Map();
    for (const link of candidates) {
        const anchor = link.closest("a[href]");
        const row = link.closest(rowTags);
        if (!anchor || anchor.closest(".playControls, .header, .l-sidebar-right, .sidebarModule")) continue;
        const url = linkToSoundCloud(anchor.getAttribute("href"), playlist);
        const title = text(anchor);
        if (!url || !title) continue;
        const artist = text(row?.querySelector(artistTags));
        const prior = results.get(url);
        const art = prior?.art || rowArtwork(row || anchor.closest("li, .playableTile"));
        if (!prior || (!prior.artist && artist) || (!prior.art && art)) {
            results.set(url, {title, artist: artist || prior?.artist || "", art, url, offset: Math.max(0, Math.round(window.scrollY + anchor.getBoundingClientRect().top))});
        }
    }
    return [...results.values()];
}

async function collectLibrary(playlist, continued) {
    const results = new Map();
    const started = Date.now();
    const from = continued ? Math.max(0, window.scrollY - innerHeight) : 0;
    let unchanged = 0;
    let more = true;
    for (let page = 0; page < 12; page++) {
        const count = results.size;
        for (const row of trackRows(playlist)) {
            if (row.offset >= from) {
                row.art ||= results.get(row.url)?.art || "";
                results.set(row.url, row);
            }
        }
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - innerHeight);
        const reachedBottom = window.scrollY >= maxScroll - 8;
        unchanged = results.size === count ? unchanged + 1 : 0;
        if (reachedBottom && unchanged >= (results.size ? 2 : 6) && (results.size || Date.now() - started >= 1800)) {
            more = false;
            break;
        }
        window.scrollTo(0, Math.min(maxScroll, window.scrollY + Math.max(600, innerHeight * .85)));
        await delay(reachedBottom ? 200 : 100);
    }
    const signIn = !results.size && Boolean(document.querySelector(
        ".header__loginMenu, .header__login, .header__signIn, [class*='signInGate']"
    )) && !document.querySelector(".header__userNavButton, .header__userNavUsernameButton, .header__userNav");
    return {rows: [...results.values()].slice(0, 600), more, signIn};
}

function queueRows(queue) {
    return [...queue.querySelectorAll(".queueItemView:is(.m-upcoming, [data-up-next='true']):not(.m-active, .m-playing, .m-dimmed)")].map(row => {
        const link = row.querySelector(".queueItemView__title a[href]");
        const url = linkToSoundCloud(link?.getAttribute("href"), false);
        const title = text(link);
        const artist = text(row.querySelector(".queueItemView__username"));
        const wrapper = row.closest(".queue__itemWrapper");
        const transform = wrapper && getComputedStyle(wrapper).transform;
        const offset = transform && transform !== "none" ? new DOMMatrixReadOnly(transform).m42 : 0;
        return {title, artist, art: rowArtwork(row), url, offset: Math.round(offset)};
    }).filter(row => row.title && row.url);
}

async function openQueue() {
    const queue = document.querySelector(".playControls__queue .queue") || document.querySelector(".queue");
    const toggle = player()?.querySelector(".playbackSoundBadge__showQueue");
    if (!queue || (!toggle && !queue.classList.contains("m-visible"))) return null;
    const wasOpen = queue.classList.contains("m-visible") || toggle?.getAttribute("aria-expanded") === "true";
    if (!wasOpen) {
        toggle.click();
        // Reopening the virtual list initially exposes the previous song's
        // cached rows. Do not merge those into the fresh queue.
        const current = snapshot()?.url;
        for (let n = 0; n < 12; n++) {
            const active = queue.querySelector(".queueItemView.m-active .queueItemView__title a[href]");
            if (n && queue.querySelector(".queueItemView") &&
                (!current || !active || sameSoundCloudPage(active.href, current))) break;
            await delay(65);
        }
    }
    const scroller = queue.querySelector(".queue__scrollableInner");
    const start = scroller?.scrollTop ?? 0;
    return {
        queue, scroller, start,
        restore() {
            if (scroller) scroller.scrollTop = start;
            if (!wasOpen && queue.classList.contains("m-visible")) queue.querySelector(".queue__hide")?.click();
        }
    };
}

async function collectQueue(continued, offset) {
    const context = await openQueue();
    if (!context) return {rows: [], more: false};
    const {queue, scroller} = context;
    if (continued && scroller) {
        scroller.scrollTop = offset;
        await delay(180);
    }
    const results = new Map();
    let more = false;
    let next = 0;
    try {
        for (let page = 0; page < 18; page++) {
            for (const row of queueRows(queue)) results.set(row.offset + ":" + row.url, row);
            if (!scroller) break;
            const max = scroller.scrollHeight - scroller.clientHeight;
            if (scroller.scrollTop >= max - 8) {
                await delay(110);
                for (const row of queueRows(queue)) results.set(row.offset + ":" + row.url, row);
                if (scroller.scrollTop >= scroller.scrollHeight - scroller.clientHeight - 8) break;
            }
            next = Math.min(scroller.scrollHeight - scroller.clientHeight, scroller.scrollTop + Math.max(280, scroller.clientHeight - 80));
            scroller.scrollTop = next;
            await delay(75);
            more = page === 17;
        }
        return {rows: [...results.values()].sort((a, b) => a.offset - b.offset), more, next};
    } finally {
        context.restore();
    }
}

function startRow(button) {
    if (!available(button)) return false;
    if (!button.matches(".playing, .m-playing") && !button.closest(".queueItemView.m-active.m-playing")) button.click();
    return true;
}

let soundCloudPlayEpoch=0;
async function playQueueEntry(item) {
    const epoch=soundCloudPlayEpoch;
    const context = await openQueue();
    if (!context) return false;
    try {
        if (context.scroller) {
            context.scroller.scrollTop = Math.max(0, item.offset - 112);
            await delay(100);
        }
        const rows = [...context.queue.querySelectorAll(".queueItemView")];
        const matches = rows.filter(row => sameSoundCloudPage(row.querySelector(".queueItemView__title a[href]")?.href, item.url));
        const row = matches.find(node => {
            const style = node.closest(".queue__itemWrapper");
            const transform = style && getComputedStyle(style).transform;
            return transform && transform !== "none" && Math.abs(new DOMMatrixReadOnly(transform).m42 - item.offset) < 4;
        }) ?? (matches.length === 1 ? matches[0] : null);
        return epoch===soundCloudPlayEpoch&&startRow(row);
    } finally {
        context.restore();
    }
}

async function playLibraryEntry(item, direct) {
    const epoch=soundCloudPlayEpoch;
    if (!item.loadContext && sameSoundCloudPage(snapshot()?.url, item.url)) {
        return control("toggle",undefined,true);
    }
    if (direct && sameSoundCloudPage(location.href, item.url)) {
        const header = document.querySelector(".listenHero .soundTitle, .soundTitle");
        const title = header?.querySelector(".soundTitle__title");
        const normalize = value => value.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
        if (title && !sameSoundCloudPage(title.closest("a")?.href, item.url) &&
            normalize(text(title)) !== normalize(item.title)) return false;
        const button = header?.querySelector(`.soundTitle__playButton :is(button,a), ${playableTags}`);
        return Boolean(button && startRow(button));
    }

    let anchor = [...document.querySelectorAll(titleTags)].find(link =>
        sameSoundCloudPage(link.closest("a")?.href, item.url));
    if (!anchor && Number.isFinite(item.offset) && document.querySelector(titleTags)) {
        window.scrollTo(0, Math.max(0, item.offset - innerHeight / 2));
        await delay(110);
        anchor = [...document.querySelectorAll(titleTags)].find(link =>
            sameSoundCloudPage(link.closest("a")?.href, item.url));
    }
    const row = anchor?.closest(rowTags);
    return epoch===soundCloudPlayEpoch&&Boolean(row && startRow(row.querySelector(playableTags)));
}

function navigateSoundCloud(value) {
    const url = soundCloudPageUrl(value);
    if (!url || sameSoundCloudPage(url.href, location.href)) return false;
    const link = document.createElement("a");
    link.href = url.href;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    return true;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === "sc-at-page") {
        respond({at: sameSoundCloudPage(location.href, message.url)});
        return;
    }
    if (message.type === "sc-navigate") {
        const url = soundCloudPageUrl(message.url);
        respond(Boolean(url));
        if (url) setTimeout(() => navigateSoundCloud(url.href), 0);
        return;
    }
    const jobs = {
        "sc-library-rows": () => collectLibrary(message.playlists === true, message.more === true),
        "sc-queue-rows": () => collectQueue(message.more === true, message.offset),
        "sc-play-queue": () => playQueueEntry(message.item),
        "sc-play-library": () => playLibraryEntry(message.item, message.direct === true)
    };
    if (!Object.hasOwn(jobs, message.type)) return;
    jobs[message.type]().then(respond, () => respond({error: true}));
    return true;
});
