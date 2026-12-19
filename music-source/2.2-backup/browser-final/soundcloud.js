"use strict";

const selectors = {
    toggle: ".playControls__play",
    previous: ".playControls__prev",
    next: ".playControls__next",
    shuffle: ".shuffleControl",
    repeat: ".repeatControl",
    mute: ".volume__button"
};

function player() {
    return document.querySelector(".playControls");
}

function text(element) {
    return (element?.getAttribute("title") || element?.textContent || "").trim().slice(0, 250);
}

function seconds(element) {
    const value = [...(element?.querySelectorAll("span") ?? [])].pop()?.textContent ?? element?.textContent;
    const time = value?.match(/[-−]?(?:\d+:)?\d+:\d{2}\b/)?.[0];
    if (!time) return null;
    const length = time.replace(/^[-−]/, "").split(":").reduce((total, part) => total * 60 + Number(part), 0);
    return /^[-−]/.test(time) ? -length : length;
}

function available(element) {
    return Boolean(element && !element.matches(":disabled, .disabled, [aria-disabled='true']"));
}

function safeUrl(value, validHost) {
    if (!value) return "";
    try {
        const url = new URL(value, location.origin);
        return url.protocol === "https:" && validHost(url.hostname) ? url.href : "";
    } catch {
        return "";
    }
}

function snapshot() {
    const root = player();
    const badge = root?.querySelector(".playControls__soundBadge");
    const titleLink = badge?.querySelector(".playbackSoundBadge__titleLink");
    const title = text(titleLink);
    if (!title) return null;

    const metadata = navigator.mediaSession?.metadata;
    const cover = badge.querySelector("img, .image__full[style], .sc-artwork[style]");
    const coverUrl = cover?.getAttribute("src") ||
        cover?.style.backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1] ||
        metadata?.artwork?.[0]?.src;
    const controls = Object.fromEntries(Object.entries(selectors).map(([action, selector]) =>
        [action, available(root.querySelector(selector))]));
    const playback = root.querySelector(selectors.toggle);
    const repeat = root.querySelector(selectors.repeat);
    const volume = root.querySelector(".volume__sliderWrapper");
    const elapsed = seconds(root.querySelector(".playbackTimeline__timePassed"));
    const lengthText = seconds(root.querySelector(".playbackTimeline__duration"));
    const duration = lengthText < 0 ? (elapsed ?? 0) - lengthText : lengthText;
    const volumeValue = Number.parseFloat(volume?.getAttribute("aria-valuenow"));
    return {
        title,
        artist: text(badge.querySelector(".playbackSoundBadge__lightLink")) || metadata?.artist?.slice(0, 250) || "",
        url: safeUrl(titleLink.closest("a")?.getAttribute("href") || badge.querySelector(".playbackSoundBadge__avatar")?.getAttribute("href"),
            host => host === "soundcloud.com"),
        art: coverUrl ? safeUrl(coverUrl, host => host.endsWith(".sndcdn.com")) : "",
        playing: playback ? playback.classList.contains("playing") : navigator.mediaSession?.playbackState === "playing",
        shuffle: root.querySelector(selectors.shuffle)?.matches(".m-shuffling, [aria-pressed='true']") ?? false,
        repeat: repeat?.classList.contains("m-one") ? "one" : repeat?.classList.contains("m-all") ? "all" : "off",
        muted: root.querySelector(".volume")?.matches(".m-muted, .muted") || volumeValue === 0,
        position: elapsed ?? 0,
        duration: duration ?? 0,
        volume: Number.isFinite(volumeValue) ? Math.max(0, Math.min(1, volumeValue)) : 1,
        controls: {
            ...controls,
            seek: duration > 0 && Boolean(root.querySelector(".playbackTimeline.is-scrubbable .playbackTimeline__progressWrapper")),
            volume: Boolean(volume)
        }
    };
}

function moveSlider(element, track, fraction, vertical) {
    const rect = track.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const point = {
        view: window,
        bubbles: true,
        cancelable: true,
        clientX: rect.left + rect.width * (vertical ? 0.5 : fraction),
        clientY: vertical ? rect.top + 4 + rect.height * (1 - fraction) : rect.top + rect.height / 2
    };
    element.dispatchEvent(new MouseEvent("mousedown", {...point, buttons: 1}));
    element.dispatchEvent(new MouseEvent("mouseup", point));
    element.dispatchEvent(new MouseEvent("click", point));
    return true;
}

function control(action, value, playing) {
    const root = player();
    if (!root) return false;
    if (action === "seek" || action === "volume") {
        if (!Number.isFinite(value) || value < 0 || value > 1) return false;
        const vertical = action === "volume";
        const slider = root.querySelector(vertical
            ? ".volume__sliderWrapper" : ".playbackTimeline.is-scrubbable .playbackTimeline__progressWrapper");
        const track = vertical ? slider?.querySelector(".volume__sliderBackground") : slider;
        return Boolean(slider && track && moveSlider(slider, track, value, vertical));
    }
    const selector = Object.hasOwn(selectors, action) && selectors[action];
    const button = selector && root.querySelector(selector);
    if (!available(button)) return false;
    if (action === "toggle" && typeof playing === "boolean" && button.classList.contains("playing") === playing) return true;
    button.click();
    return true;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id) return;
    if (message.type === "snapshot") respond(snapshot());
    else if (message.type === "control") respond(control(message.action, message.value, message.playing));
});

function announce() {
    chrome.runtime.sendMessage({type: "soundcloud-ready"}).catch(() => {});
}

announce();
setInterval(announce, 10000);
