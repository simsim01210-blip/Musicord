(()=>{'use strict';
const musicordMain=true;
// Use only lyrics that the active service has already made available.
// Leave normal closed captions and their playback preferences alone.
let spotifyLyricIdentity="",spotifyLyricSheet="",spotifyOldSheet="";
let soundCloudCaptionTrack=null;
function restoreSoundCloudCaptions(){
    if(soundCloudCaptionTrack?.mode==="hidden")soundCloudCaptionTrack.mode="disabled";
    soundCloudCaptionTrack=null;
}
function serviceLyrics(media,spotifyTrack) {
    try {
        const tracks = (media || document.querySelector("audio, video"))?.textTracks;
        const candidates=Array.from(tracks||[]);
        const soundCloud=typeof location!=="undefined"&&location.origin==="https://soundcloud.com";
        if(soundCloud&&soundCloudCaptionTrack&&!candidates.includes(soundCloudCaptionTrack))restoreSoundCloudCaptions();
        for (const track of candidates) {
            const nativeSoundCloudCaption=soundCloud&&["captions","subtitles"].includes(track.kind);
            if(nativeSoundCloudCaption&&track.mode==="disabled"&&!soundCloudCaptionTrack){
                soundCloudCaptionTrack=track;track.mode="hidden";
            }
            if ((!/lyrics?|가사|歌詞/i.test(track.label || "")&&!nativeSoundCloudCaption) || !track.cues?.length) continue;
            const rows = [];
            let size = 0;
            for (const cue of Array.from(track.cues).slice(0,800)) {
                const text = String(cue.text || "").replace(/<[^>]+>/g,"").trim().slice(0,280);
                if ((size+=text.length)>20000) break;
                rows.push([cue.startTime,text,cue.endTime]);
            }
            if (rows.length) return {rows};
        }
        const synced = document.querySelector('[data-synced-lyrics],script[type="text/lrc"]');
        if (synced) {
            const lrc = synced.getAttribute("data-synced-lyrics") || synced.textContent;
            if (lrc?.includes("[")) return {lrc:lrc.slice(0,24000)};
        }
        const selector='[data-testid="lyrics-line"],[data-testid="fullscreen-lyric"],.lyrics-lyricsContent-lyric,[data-testid="lyrics-active-line"]';
        const root=document.querySelector('#main-view');
        const mainLines=Array.from(root?.querySelectorAll(selector)||[]);
        const lines=(mainLines.length?mainLines:Array.from(document.querySelectorAll(selector)))
            .filter(node=>!node.parentElement?.closest(selector)&&!node.closest('[hidden],[aria-hidden="true"]')&&node.getClientRects().length>0);
        if(spotifyTrack){
            // Never attribute the preceding song's still-mounted lyric sheet
            // to the new song while Spotify replaces the lyric view.
            const sheet=[lines.length,lines[0]?.textContent,lines[1]?.textContent,lines.at(-1)?.textContent].join("\n");
            if(spotifyLyricIdentity!==spotifyTrack){
                spotifyOldSheet=spotifyLyricSheet;spotifyLyricIdentity=spotifyTrack;
            }
            if(!lines.length){spotifyOldSheet="";spotifyLyricSheet="";return null;}
            if(sheet===spotifyOldSheet)return null;
            spotifyOldSheet="";spotifyLyricSheet=sheet;
        }
        const active='[aria-current="true"],[aria-selected="true"],[data-active="true"],[data-current="true"],.lyrics-lyricsContent-active,[data-testid="lyrics-active-line"]';
        const selected=lines.filter(node=>node.matches(active)||node.querySelector(active));
        let index=selected.length===1?lines.indexOf(selected[0]):-1;
        // Spotify can replace semantic active classes with generated classes.
        // Use the unique white highlighted line only when other rows clearly
        // have a different color. Ambiguous sheets remain eligible for fallback.
        if(!selected.length&&spotifyTrack&&lines.length>=3){
            const colors=new Map();
            const bright=[];
            for(const [i,node] of lines.entries()){
                const classes=node.className+"\n"+node.getAttribute("style");
                if(!colors.has(classes))colors.set(classes,getComputedStyle(node).color);
                if(colors.get(classes)==="rgb(255, 255, 255)")bright.push(i);
            }
            if(bright.length===1)index=bright[0];
        }
        if(index>=0){
            const read=i=>lines[i]?.textContent?.trim().slice(0,280)||"";
            if(read(index))return {line:read(index),before:read(index-1),after:read(index+1),index};
        }
        // The provider may have only untimed lyrics. Keep those as a manual
        // fallback, while the renderer can still look for verified timecodes.
        if(spotifyTrack&&lines.length>1){
            const plain=lines.map(node=>node.textContent.trim()).filter(Boolean).join("\n").slice(0,24000);
            if(plain)return {plain};
        }
    } catch {}
    return null;
}

// Only the main Musicord player runs this. Leave the library and login windows untouched.
function createPlaybackFade(port, initialLimit=null) {
    const proto = HTMLMediaElement.prototype;
    const volume = Object.getOwnPropertyDescriptor(proto, "volume");
    const nativePlay = proto.play;
    let active, clockMedia, ramp, seq = 0;
    const tracked = new WeakSet();
    const seen = new WeakSet();
    const valid=v=>Number.isFinite(v)&&v>=0&&v<=1;
    let ceiling=valid(initialLimit)?initialLimit:null;
    // Some players apply a separate gain while leaving the media element at
    // unity. Only limit direct volume once it follows the slider, to avoid
    // multiplying two independent gains. Never increase a quieter volume.
    let direct=location.hostname==="music.youtube.com";
    // Playback can start before the host's first poll. Retain the volume
    // mapping for this service so the next session can cap the first play.
    const storageKey="musicord.volume.v1";
    try{
        direct=direct||localStorage.getItem("musicord.direct.v1")==="1";
        const saved=JSON.parse(sessionStorage.getItem(storageKey));
        if(valid(saved?.level)){
            ceiling=saved.level;
            direct=direct||saved.direct===true;
        }
    }catch{}
    function remember(){
        try{sessionStorage.setItem(storageKey,JSON.stringify({level:ceiling,direct}));}catch{}
    }
    function bound(value) {
        if(ceiling===null||!valid(value))return value;
        if(!direct&&ceiling>0&&ceiling<1&&Math.abs(value-ceiling)<.005){
            direct=true;remember();
            try{localStorage.setItem("musicord.direct.v1","1");}catch{}
        }
        return direct?Math.min(value,ceiling):value;
    }
    // Clamp provider writes synchronously. A volumechange listener by itself
    // runs after the new gain has already reached the playback engine.
    if(volume.configurable)Object.defineProperty(proto,"volume",{...volume,set(v){
        const value=Number(v);
        volume.set.call(this,tracked.has(this)?bound(value):value);
    }});
    function limitVolume(media) {
        if(ceiling===null||!media)return;
        const value=media.volume;
        const safe=bound(value);
        if(value>safe)media.volume=safe;
    }
    port.addEventListener("message",({data:m})=>{
        if(m.type==="control"&&m.action==="mute"&&ceiling===0){ceiling=null;remember();}
        if(m.type!=="volume-limit" && !(m.type==="control"&&m.action==="volume"))return;
        if(!valid(m.value))return;
        ceiling=m.value;
        limitVolume(active);
        remember();
    });

    // Use short host wakeups: Chromium throttles background document timers.
    function tick(job) {
        if (ramp !== job) return;
        if (job.media.paused || job.media.ended) return reset();
        const t = Math.min(1, (performance.now() - job.start) / job.duration);
        const eased = t*t*(3-2*t);
        job.gain = job.from + (job.to-job.from)*eased;
        job.level=bound(job.level);
        volume.set.call(job.media, job.level*job.gain);
        if (t < 1) {
            job.id = --seq;
            port.postMessage({type:"wait",ms:13,id:job.id});
            return;
        }
        if (job.pause) {
            job.pause();
            // Give the embedded site a moment to process the pause before restoring volume.
            if (ramp === job && !job.media.paused) {
                job.finishing = true;
                job.id = --seq;
                port.postMessage({type:"wait",ms:120,id:job.id});
                return;
            }
        }
        if (ramp === job) reset();
    }
    port.addEventListener("message", ({data:m}) => {
        const job = ramp;
        if (!job || m.type !== "reply" || job.id !== m.id) return;
        if (job.finishing) reset(); else tick(job);
    });
    function reset() {
        const job = ramp;
        if (!job) return;
        ramp = null;
        clearTimeout(job.safety);
        if (Object.getOwnPropertyDescriptor(job.media,"volume")?.get === job.read)
            delete job.media.volume;
        volume.set.call(job.media,bound(job.level));
    }
    function begin(media, to, pause) {
        if (ramp && ramp.media !== media) reset();
        const prev = ramp;
        const job = {media,level:media.volume,from:prev?.gain ?? (to ? 0 : 1),to,pause,
            duration:to ? 320 : 225,start:performance.now()};
        if (prev) clearTimeout(prev.safety);
        job.read = () => job.level;
        // Keep the user's slider at its chosen level, even if it changes during a fade.
        Object.defineProperty(media,"volume",{configurable:true,get:job.read,set(v) {
            const value=Number(v);
            if (!Number.isFinite(value)||value<0||value>1) return volume.set.call(media,v);
            job.level=bound(value);
            volume.set.call(media,job.level*job.gain);
        }});
        ramp=job;
        job.safety=setTimeout(()=>{if(ramp===job)reset()},1000);
        tick(job);
    }
    function onPlay(media) {
        if (seen.has(media) || media.paused) return;
        seen.add(media);
        active = media;
        clockMedia = media;
        limitVolume(media);
        if (!media.muted && media.volume>0 && !Object.hasOwn(media,"volume")) {
            try { begin(media,1); } catch { reset(); }
        }
    }
    function track(media) {
        if (tracked.has(media)) return;
        tracked.add(media);
        media.addEventListener("playing",()=>onPlay(media));
        media.addEventListener("volumechange",()=>{if(active===media)limitVolume(media);});
        const stopped=()=>{
            seen.delete(media);
            if (ramp?.media===media && media.paused) reset();
            if (active===media) active=null;
        };
        for (const event of ["pause","ended","emptied"]) media.addEventListener(event,stopped);
        for (const event of ["ended","emptied"]) media.addEventListener(event,()=>{if(clockMedia===media)clockMedia=null;});
    }
    // SoundCloud can use detached Audio objects; YouTube also starts videos via autoplay.
    proto.play=function(...args) {
        if (this instanceof HTMLMediaElement) {track(this);limitVolume(this);}
        return Reflect.apply(nativePlay,this,args);
    };
    document.addEventListener("playing",e=>{
        if (e.target instanceof HTMLMediaElement) {track(e.target);onPlay(e.target);}
    },true);
    window.addEventListener("pagehide",reset);
    function handle(msg, pause) {
        if (msg.type==="reply" && msg.id<0) return true;
        if (msg.type!=="control") return false;
        if (["next","previous","playItem","platform"].includes(msg.action)) reset();
        if (msg.action!=="toggle") return false;
        if (msg.playing === true) {
            // A new play request must cancel any delayed pause, even if the
            // provider still reports that playback is in progress.
            if (ramp?.pause || ramp?.finishing) reset();
            return false;
        }
        const media=active;
        if (!media||media.paused||media.ended||media.muted||media.volume<=0) return false;
        if (!ramp && Object.hasOwn(media,"volume")) return false;
        try {
            if (msg.playing === false && ramp?.pause) return true;
            if (ramp?.finishing) { reset();return false; }
            if (ramp?.pause) begin(media,1);
            else begin(media,0,()=>{ if (!media.paused && active===media) pause(); });
            return true;
        } catch {reset();return false;}
    }
    // SoundCloud may play through a detached Audio element. Read its actual
    // media clock without creating an additional decoder or changing audio.
    handle.mediaClock=()=>clockMedia;
    return handle;
}

const musicFade=window===top&&["https://soundcloud.com","https://open.spotify.com","https://music.youtube.com"].includes(location.origin)&&window.chrome?.webview&&typeof HTMLMediaElement!=="undefined"?createPlaybackFade(window.chrome.webview):()=>false;
// Provider buttons may acknowledge a click hundreds of milliseconds later.
// Keep one in-flight click and reconcile it with the most recent user intent.
function createPlaybackTransport(port, fade, readPlaying, applyPlaying, publish) {
    let intent, flight, fading, wake, result, sequence=1000000000;
    const now=()=>performance.now();
    function schedule(){
        if(wake!==undefined)return;
        wake=++sequence;
        port.postMessage({type:"wait",ms:80,id:wake});
    }
    function stopFade(){
        fading=null;
        fade({type:"control",action:"toggle",playing:true});
    }
    function click(playing){
        if(readPlaying()===playing)return;
        if(!intent || intent.target!==playing)return;
        flight={target:playing,until:now()+1800};
        if(applyPlaying(playing)===false)flight=null;
        else intent.attempts++;
    }
    function pause(){
        const job={until:now()+650};
        fading=job;
        if(!fade({type:"control",action:"toggle",playing:false},()=>{
            if(fading!==job)return;
            fading=null;
            click(false);
        })){
            fading=null;
            click(false);
        }
    }
    function finish(){
        if(!intent)return;
        result={id:intent.id,pending:false};
        intent=null;flight=null;
        if(fading)stopFade();
        publish();
    }
    function pump(){
        if(!intent)return;
        const time=now(), actual=readPlaying();
        const observedChanged=actual!==intent.observed;
        intent.observed=actual;
        if(flight){
            if(actual===flight.target)flight=null;
            else if(time>=flight.until){
                flight=null;
                // A late provider response can still arrive after a timeout.
                intent.settleAfter=time+1000;
            }
        }
        if(fading && (actual===false || time>=fading.until)){
            stopFade();
            if(actual!==false && intent.target===false)click(false);
        }
        if(time>=intent.until){finish();return;}
        if(!flight&&!fading && actual===intent.target){
            intent.stableAt??=time;
            if(time-intent.stableAt>=320 && time>=intent.settleAfter){finish();return;}
        }else{
            intent.stableAt=null;
            if(!flight&&!fading&&typeof actual==="boolean"&&intent.attempts<3){
                if(intent.target)click(true);else pause();
            }
        }
        if(observedChanged)publish();
        schedule();
    }
    port.addEventListener("message",({data:m})=>{
        if(m.type!=="reply"||m.id!==wake)return;
        wake=undefined;
        pump();
    });
    return {
        request(message){
            const actual=readPlaying();
            const target=typeof message.playing==="boolean"?message.playing:!(intent?.target??actual);
            if(target)stopFade();
            intent={id:message.toggleId||"",target,observed:actual,until:now()+5200,stableAt:null,settleAfter:0,attempts:0};
            result={id:intent.id,pending:true};
            pump();publish();
        },
        cancel(){
            intent=null;flight=null;result=null;
            if(fading)stopFade();
        },
        isReply(message){return message.type==="reply"&&message.id>1000000000;},
        state(track){return track&&result?{...track,playbackRequest:result}:track;}
    };
}

(()=>{'use strict'; if(window!==top || location.origin!=='https://soundcloud.com')return;
const isMain=true;
const port=window.chrome.webview;
const post=data=>port.postMessage(data);
const listeners=[];
const pending=new Map();
let sequence=0;
function query(type,params,timeout=1000){
    const id=++sequence;
    return new Promise(resolve=>{
        const timer=setTimeout(()=>{pending.delete(id);resolve(null)},timeout);
        pending.set(id,value=>{clearTimeout(timer);resolve(value)});
        post({type,id,...params});
    });
}
const chrome={
    runtime:{id:"local",onMessage:{addListener:fn=>listeners.push(fn)},sendMessage:msg=>query("wait",{ms:msg.ms})},
    tabs:{
        get:async id=>({id,active:false}), create:async()=>({id:2}),
        update:async(id,{url})=>post({type:"navigate",url}),
        remove:async()=>post({type:"release"})
    }
};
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
    const mediaCandidates=[musicFade.mediaClock?.(),...document.querySelectorAll("audio")].filter(node=>node&&Number.isFinite(node.duration)&&duration>0&&Math.abs(node.duration-duration)<2&&Math.abs(node.currentTime-elapsed)<1.5);
    const audio=mediaCandidates.find(node=>!node.paused)||mediaCandidates[0];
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
        lyrics:isMain&&soundCloudLyricsEnabled?serviceLyrics(audio):null, position: audio?.currentTime ?? elapsed ?? 0, positionPrecise:!!audio,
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
"use strict";

function createSoundCloudCatalog(send, playerTab) {
    const likesUrl = "https://soundcloud.com/you/likes";
    const playlistsUrl = "https://soundcloud.com/you/sets";
    const groups = new Map();
    let scratchTab = null;
    let scratchUrl = "";
    let catalogTail = Promise.resolve();
    let playingTab = null;
    let nextId = 0;
    let epoch = 0;

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const groupKey = ({kind, collection}) => kind === "playlist" ? kind + ":" + collection : kind;

    function sameTrack(first, second) {
        try {
            return new URL(first).pathname.replace(/\/$/, "") === new URL(second).pathname.replace(/\/$/, "");
        } catch {
            return false;
        }
    }

    async function waitFor(tab, message, accept, timeout, canceled=()=>false) {
        const until = Date.now() + timeout;
        do {
            if(canceled())return false;
            const response = await send(tab, message, 850);
            if(canceled())return false;
            if (accept(response)) return true;
            await sleep(100);
        } while (Date.now() < until);
        return false;
    }

    async function releaseScratch() {
        const id = scratchTab;
        scratchTab = null;
        scratchUrl = "";
        if (id === null) return;
        const tab = await chrome.tabs.get(id).catch(() => null);
        if (tab && !tab.active) await chrome.tabs.remove(id).catch(() => {});
    }

    async function libraryTab(url) {
        const tab = scratchTab === null ? null : await chrome.tabs.get(scratchTab).catch(() => null);
        if (!tab || tab.active) {
            const next = await chrome.tabs.create({url: "about:blank", active: false});
            scratchTab = next.id;
            await chrome.tabs.update(scratchTab, {url});
        } else if (scratchUrl !== url) {
            await chrome.tabs.update(scratchTab, {url});
        }
        scratchUrl = url;
        return scratchTab;
    }

    function records(message, input) {
        const key = groupKey(message);
        const previous = groups.get(key)?.entries ?? [];
        const entries = message.more ? [...previous] : [];
        const identity = row => message.kind === "queue" ? row.offset + ":" + row.url : row.url;
        const oldIds = new Map(previous.map(row => [identity(row), row.id]));
        const seen = new Set(entries.map(identity));
        const added = [];
        for (const row of input.rows) {
            if (!row.url?.startsWith("https://soundcloud.com/") || !row.title || seen.has(identity(row))) continue;
            seen.add(identity(row));
            const entry = {...row, id: oldIds.get(identity(row)) ?? "i" + nextId++};
            entries.push(entry);
            added.push(entry);
        }
        const group = {entries, next: input.next ?? 0};
        groups.set(key, group);
        return added.map(({id, title, artist, art, url}) => {
            const path = new URL(url).pathname;
            const publicPath = /^\/[^/]+\/(?:sets\/)?[^/]+\/?$/.test(path) && !/\/s-[a-z0-9]+\/?$/i.test(path);
            return {id, title, artist, art, path: publicPath && path.length < 320 ? path : ""};
        });
    }

    async function load(message, emit, currentEpoch) {
        const {kind, request} = message;
        const reply = data => {
            if (epoch === currentEpoch) emit({type: "catalog", request, ...data});
        };
        try {
            let input;
            if (kind === "queue") {
                const tab = playerTab();
                if (tab === undefined) throw Error("SoundCloud 연결을 다시 확인해 주세요.");
                input = await send(tab, {
                    type: "sc-queue-rows", more: message.more, offset: groups.get(groupKey(message))?.next
                }, 15000);
            } else {
                const playlist = kind === "playlist" ? groups.get("playlists")?.entries.find(row => row.id === message.collection) : null;
                if (kind === "playlist" && !playlist) throw Error("플레이리스트 목록을 새로고침해 주세요.");
                const url = playlist?.url ?? (kind === "likes" ? likesUrl : playlistsUrl);
                const tab = await libraryTab(url);
                const reached = await waitFor(tab, {type: "sc-at-page", url}, answer => answer?.at, 6500);
                if (!reached) throw Error("SoundCloud 로그인 상태와 보관함 페이지를 확인해 주세요.");
                input = await send(tab, {type: "sc-library-rows", playlists: kind === "playlists", more: message.more}, 12500);
            }
            if (input?.signIn) throw Error("SoundCloud에 로그인한 뒤 다시 열어 주세요.");
            if (!Array.isArray(input?.rows)) throw Error("SoundCloud 목록을 불러오지 못했어요. 다시 시도해 주세요.");
            if (epoch === currentEpoch) reply({status: "ready", rows: records(message, input), more: input.more === true});
        } catch (error) {
            reply({status: "error", message: error.message});
        }
    }

    async function play(message, emit) {
        const request = message.request;
        if (playingTab !== null) {
            emit({type: "catalog", request, status: "error", message: "이전 곡을 여는 중이에요."});
            return;
        }
        const tab = playerTab();
        const item = groups.get(groupKey(message))?.entries.find(row => row.id === message.item);
        if (tab === undefined || !item) {
            emit({type: "catalog", request, status: "error", message: "곡을 다시 선택해 주세요."});
            return;
        }
        playingTab = tab;
        const playEpoch=soundCloudPlayEpoch;
        const canceled=()=>playEpoch!==soundCloudPlayEpoch;
        try {
            const playing = () => waitFor(tab, {type: "snapshot"},
                track => track?.playing && sameTrack(track.url, item.url), 4200,canceled);
            const attempt = (direct = false) => send(tab, {type: "sc-play-library", item, direct}, 1600);
            let started;
            if (message.kind === "queue") {
                started = await send(tab, {type: "sc-play-queue", item}, 5000) && await playing();
            } else {
                const context=message.kind==="playlist" ? groups.get("playlists")?.entries.find(row=>row.id===message.collection)?.url :
                    message.kind==="likes" ? likesUrl : null;
                started = (!context||sameSoundCloudPage(location.href,context)) &&
                    await attempt(true) && await playing();
                if (!started) {
                    if(canceled())throw Error("재생 요청이 취소됐어요.");
                    // WebView navigation replaces the JS context. Carry the in-memory row IDs across it.
                    const keep=[];
                    let size=0;
                    for(const key of new Set([groupKey(message),"playlists","likes",...groups.keys()])){
                        const group=groups.get(key);
                        if(!group||key==="queue")continue;
                        const rows=group.entries.map(({id,title,url,offset})=>({id,title,url,offset}));
                        const entry=[key,{entries:rows,next:group.next}];
                        const bytes=new TextEncoder().encode(JSON.stringify(entry)).length;
                        if(size+bytes>400000)continue;
                        size+=bytes;keep.push(entry);
                    }
                    const page=context&&!sameSoundCloudPage(location.href,context)?context:item.url;
                    emit({type:"sc-open",request,url:page,track:item.url,title:item.title,offset:item.offset,keep,nextId});
                    return;
                }
            }
            if (!started) throw Error("SoundCloud에서 이 곡을 재생하지 못했어요. 목록을 새로고침하거나 SoundCloud에서 곡을 확인해 주세요.");
            emit({type: "catalog", request, status: "played"});
        } catch (error) {
            emit({type: "catalog", request, status: "error", message: error.message});
        } finally {
            playingTab = null;
        }
    }

    return {
        async resume(message,emit) {
            const {request,url,title,keep}=message;
            const playEpoch=soundCloudPlayEpoch;
            const canceled=()=>playEpoch!==soundCloudPlayEpoch;
            let started=false;
            try{
                for(const [key,value] of keep)groups.set(key,value);
                nextId=message.nextId;
                const direct=sameSoundCloudPage(url,message.track);
                const item={url:message.track,title,offset:message.offset,loadContext:!direct};
                if(sameSoundCloudPage(location.href,url)){
                    const until=Date.now()+(direct?5400:2600);
                    let ok=false;
                    do{
                        if(canceled()||!sameSoundCloudPage(location.href,url))break;
                        const frame=direct&&document.querySelector("iframe.webiIframe")?.contentDocument;
                        if(frame&&frame.location.origin===location.origin){
                            const play=frame.querySelector('button[aria-label="Play" i],button[aria-label="재생"]');
                            if(available(play)&&play.getClientRects().length&&frame.querySelector("h1")){
                                play.click();ok=true;break;
                            }
                        }
                        if(await playLibraryEntry(item,direct)){ok=true;break;}
                        await delay(95);
                    }while(Date.now()<until);
                    started=ok&&await waitFor(1,{type:"snapshot"},track=>track?.playing&&sameTrack(track.url,item.url),direct?5500:3100,canceled);
                    if(!started&&!direct&&!canceled()){
                        emit({...message,url:item.url});return;
                    }
                }
            }catch{}
            emit({type:"catalog",request,status:started?"played":"error",message:started?"":"SoundCloud가 선택한 곡을 재생하지 못했어요."});
        },
        isScratch: id => id === scratchTab,
        isNavigating: id => id === playingTab,
        closed: id => {
            if (id === scratchTab) {
                scratchTab = null;
                scratchUrl = "";
            }
        },
        handle(message, emit) {
            if (message.action === "catalog") {
                const currentEpoch = epoch;
                if (message.kind === "queue") void load(message, emit, currentEpoch);
                else catalogTail = catalogTail.then(() => epoch === currentEpoch && load(message, emit, currentEpoch));
            } else if (message.action === "playItem") {
                void play(message, emit);
            } else if (message.action === "catalogClose") {
                this.close();
            } else {
                return false;
            }
            return true;
        },
        close() {
            epoch++;
            const closing = epoch;
            catalogTail = catalogTail.then(() => epoch === closing && releaseScratch()).catch(() => {});
        }
    };
}

function local(msg){
    return new Promise(resolve=>{
        for(const fn of listeners)fn(msg,{id:"local"},resolve);
    });
}
const send=(tab,msg,timeout)=>tab===1?local(msg):query("lookup",{msg},timeout);
let soundCloudLyricsEnabled=true;
const catalog=isMain?createSoundCloudCatalog(send,()=>1):null;
function emit(){const track=snapshot();post({type:"state",track:transport?.state(track)??track,library:true})}
const transport=isMain?createPlaybackTransport(port,musicFade,()=>{
    const node=player()?.querySelector(selectors.toggle);
    return available(node)?node.classList.contains("playing"):undefined;
},playing=>control("toggle",undefined,playing),emit):null;
let settle;
let skipEpoch = 0;
async function followSkip(epoch, before) {
    // The background WebView throttles normal timers. Sample through the host
    // for the first second only, without ever dispatching a second skip.
    for (const ms of [85, 140, 260, 430]) {
        await delay(ms);
        if (epoch !== skipEpoch) return;
        const track = snapshot();
        if (!track || (track.url || track.title) === before) continue;
        post({type:"state", track, library:true});
        if (track.playing) return;
    }
}
port.addEventListener("message",async event=>{
    let msg=event.data;
    if(msg.type==="reply")return pending.get(msg.id)?.(msg.value);
    if(!isMain){
        if(msg.type==="lookup" && ["sc-at-page","sc-library-rows"].includes(msg.msg?.type)){
            post({type:"reply",id:msg.id,value:await local(msg.msg)});
        }
        return;
    }
    if(msg.type==="poll"&&typeof msg.lyricView==="boolean"){
        soundCloudLyricsEnabled=msg.lyricView;
        if(!soundCloudLyricsEnabled&&typeof restoreSoundCloudCaptions==="function")restoreSoundCloudCaptions();
    }
    if(msg.type==="sc-open"){
        transport.cancel();
        await catalog.resume(msg,post);emit();return;
    }
    if(msg.type==="playlistArt" && /^\/[^/?#\\]+\/sets\/[^/?#\\]+\/?$/.test(msg.path)){
        let src="";
        try{
            const page=await fetch("https://soundcloud.com"+msg.path,{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(5500)});
            if(page.ok)src=(await page.text()).match(/<meta\s+property="og:image"\s+content="([^"]+)"/i)?.[1]||"";
        }catch{}
        post({type:"playlistArt",id:msg.id,src});return;
    }
    if(msg.type==="control"&&["previous","next","playItem","platform"].includes(msg.action))transport.cancel();
    if(msg.type==="control" && !catalog.handle(msg,post)){
        const skip = msg.action === "next" || msg.action === "previous";
        const before = skip && snapshot();
        if (skip || msg.action === "toggle") {skipEpoch++;soundCloudPlayEpoch++;}
        if(msg.action==="toggle"){transport.request(msg);return;}
        if (musicFade(msg)) return;
        const sent = control(msg.action,msg.value,msg.playing);
        clearTimeout(settle);
        if (skip && sent && before) {
            void followSkip(skipEpoch, before.url || before.title);
            return;
        }
        settle=setTimeout(emit,80);
        if(msg.action==="volume"||msg.action==="seek")return;
    }
    emit();
});
if(isMain)document.addEventListener("DOMContentLoaded",emit,{once:true});

})();;(() => {
"use strict";
const yt=false;
if(window!==top||(!yt&&location.origin!=="https://open.spotify.com"))return;
const name="Spotify", root=location.origin, web=window.chrome?.webview;
const q=(s,n=document)=>n?.querySelector(s), all=(s,n=document)=>[...(n?.querySelectorAll(s)||[])];
const txt=node=>(node?.textContent||node?.getAttribute("title")||"").trim().replace(/\s+/g," ").slice(0,240);
const attr=(n,a)=>n?.getAttribute(a)||"";
const time=s=>s.trim().split(":").reduce((n,v)=>60*n+Number(v),0)||0;
const wait=t=>new Promise(r=>setTimeout(r,t));
const available=n=>!!n&&!n.matches(":disabled,[disabled],[aria-disabled=true]");
const tools=yt?{
 toggle:"#play-pause-button, .play-pause-button",previous:".previous-button, #previous-button",next:".next-button, #next-button",
 shuffle:".shuffle, #shuffle, .shuffle-button",repeat:".repeat, #repeat, .repeat-button",mute:".volume, #volume-button, .volume-button"
}:{
 toggle:'[data-testid="control-button-playpause"]',previous:'[data-testid="control-button-skip-back"]',next:'[data-testid="control-button-skip-forward"]',
 shuffle:'[data-testid="control-button-shuffle"],[data-testid="control-button-shuffle-smart"]',repeat:'[data-testid="control-button-repeat"]',
 mute:'[data-testid="volume-bar-toggle-mute-button"]'
};
const bar=()=>q(yt?'ytmusic-player-bar':'[data-testid="now-playing-bar"]');
const media=()=>yt?q("#movie_player video,video.html5-main-video,ytmusic-player video"):null;
const button=(action,b=bar())=>Object.hasOwn(tools,action)?q(tools[action],b):null;
function slider(action){
 return yt?q(action==="seek"?"ytmusic-player-bar #progress-bar":"ytmusic-player-bar #volume-slider"):
 q(action==="seek"?'[data-testid="playback-progressbar"] input[type=range]':'[data-testid="volume-bar"] input[type=range]');
}
function idFrom(url,list=false){
 try{
  if(!url)return "";
  if(!yt){
   const uri=new RegExp("^spotify:"+(list?"playlist":"track")+":([A-Za-z0-9]{22})$").exec(url);
   if(uri)return uri[1];
  }
  const u=new URL(url,root);
  if(u.origin!==root)return "";
  const key=yt?(list?u.searchParams.get("list"):u.searchParams.get("v")):u.pathname.match(list?/\/playlist\/([a-zA-Z0-9]+)/:/\/track\/([a-zA-Z0-9]+)/)?.[1];
  return /^[\w-]{1,140}$/.test(key||"")?key:"";
 }catch{return ""}
}
const linkFor=(id,list=false)=>!id?"":root+(yt?(list?"/playlist?list=":"/watch?v="):(list?"/playlist/":"/track/"))+id;
function widgetUris(b){
 const widget=q('[data-testid="now-playing-widget-v2"],[data-testid="now-playing-widget"]',b);
 if(!widget)return [];
 const reactKey=Object.keys(widget).find(key=>key.startsWith('__reactProps$'));
 const children=reactKey?widget[reactKey]?.children:null;
 return (Array.isArray(children)?children:[children]).map(child=>child?.props?.uri).filter(uri=>typeof uri==="string");
}
function widgetTrackId(b){
 const ids=[...new Set(widgetUris(b).map(uri=>/^spotify:track:([A-Za-z0-9]{22})$/.exec(uri)?.[1]).filter(Boolean))];
 return ids.length===1?ids[0]:"";
}
function picture(node){
 const img=q("img#img, img",node);
 return img?.currentSrc||img?.src||"";
}
function repeatState(node){
 // Spotify's repeat button can expose two checked representations of "one".
 const checked=attr(node,"aria-checked");
 if(checked==="mixed")return "one";
 if(checked==="false")return "off";
 const mode=attr(node,"repeat-mode")||attr(node,"data-repeat-mode");
 if(/one|track/i.test(mode))return "one";
 if(/all|context/i.test(mode))return "all";
 if(/^(?:off|none)$/i.test(mode))return "off";
 // Its accessible label describes the next action.
 const label=attr(node,"aria-label")||attr(node,"title");
 if(/disable repeat|반복 비활성화/i.test(label))return "one";
 if(/enable repeat (one|track)|(?:한|1)s*(?:트랙|곡)s*반복s*활성화/i.test(label))return "all";
 if(checked==="true")return "all";
 return attr(node,"aria-pressed")==="true"||attr(node,"data-active")==="true"?"all":"off";
}
function playbackState(play=button("toggle")){
 const label=attr(play,"aria-label")||attr(play,"title");
 if(/pause|일시.?정지/i.test(label)||q("[data-testid=hold-button]",play))return true;
 if(/\bplay\b|재생/i.test(label))return false;
 return navigator.mediaSession?.playbackState==="playing";
}
function snapshot(){
 const b=bar();if(!b)return null;
 const m=navigator.mediaSession?.metadata,v=media();
 const titleNode=q("[data-testid=context-item-info-title],[data-testid=context-item-link],a[href*='/track/']",b);
 const advert=advertising(b);
 const title=advert?"Spotify 광고":txt(titleNode)||m?.title;if(!title)return null;
 const artist=advert?"":txt(q(yt?".byline a,.byline,.subtitle a":'[data-testid=context-item-info-artist],a[href*="/artist/"]',b))||m?.artist||"";
 const split=txt(q(".time-info",b)).split("/");
 const volumeSlider=slider("volume"),vol=Number(volumeSlider?.value??attr(volumeSlider,"aria-valuenow"))/(Number(volumeSlider?.max)||1);
 const play=button("toggle"),repeat=button("repeat"),shuffle=button("shuffle");
 const isOn=n=>attr(n,"aria-pressed")==="true"||attr(n,"data-active")==="true"||n?.hasAttribute("active")||/repeat-all|repeat-one|SHUFFLE_ALL/i.test(attr(n,"repeat-mode")+attr(n,"shuffle-mode"));
 const key=idFrom(titleNode?.href)||idFrom(q("a[href*='/track/']",titleNode)?.href)||idFrom(titleNode?.closest("a[href*='/track/']")?.href)||idFrom(q("a[href*='/track/']",b)?.href)||widgetTrackId(b);
 const controls=Object.fromEntries(Object.keys(tools).map(k=>[k,available(button(k,b))]));
 const duration=Number.isFinite(v?.duration)?v.duration:time(yt?(split[1]||""):txt(q("[data-testid=playback-duration]",b)));
 const elapsed=time(txt(q("[data-testid=playback-position]",b)));
 const precise=advert?null:progressPosition(slider("seek"),elapsed,duration);
 const playing=playbackState(play);
 const muted=v?v.muted||v.volume===0:vol===0||/unmute|음소거 해제/i.test(attr(button("mute"),"aria-label"));
 const art=picture(q(yt?".thumbnail-image-wrapper,.middle-controls,.content-info-wrapper":"[data-testid=cover-art-image], [data-testid=now-playing-widget]",b))||picture(b)||m?.artwork?.at(-1)?.src||"";
 return {service:name,title,artist,url:advert?"":linkFor(key),art:advert?"":art,playing:!!playing,lyrics:!advert&&typeof serviceLyrics==="function"?serviceLyrics(v,title+"\n"+artist):null,
 position:precise??elapsed,positionPrecise:precise!==null,duration,volume:v?.volume??Math.max(0,Math.min(1,vol||0)),muted,
 shuffle:!!isOn(shuffle),repeat:repeatState(repeat),advert,
 controls:{...controls,volume:!!v||available(volumeSlider),seek:!advert&&duration>0&&(!!v||available(slider("seek"))),mute:!!v||controls.mute}};
}
function control({action,value,playing}){
 const v=media();
 if(["volume","seek"].includes(action)){
  if(!Number.isFinite(value)||value<0||value>1)return false;
  if(v){
   if(action==="volume"){v.volume=value;v.muted=!value}
   else if(Number.isFinite(v.duration))v.currentTime=v.duration*value;else return false;
   return true;
  }
  const input=slider(action);if(!available(input))return false;
  const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set;
  if(!(input instanceof HTMLInputElement))return false;
  set.call(input,String(value*(Number(input.max)||1)));
  for(const type of ["input","change"])input.dispatchEvent(new Event(type,{bubbles:true}));
  return true;
 }
 const btn=button(action);
 if(action==="mute"&&v&&!available(btn)){v.muted=!v.muted;return true}
 if(!available(btn))return false;
 if(action==="toggle"&&typeof playing==="boolean"&&playbackState(btn)===playing)return true;
 btn.click();return true;
}
const songSelector=yt?"ytmusic-responsive-list-item-renderer, ytmusic-player-queue-item, ytmusic-playlist-panel-video-renderer":"[data-testid=tracklist-row],[data-testid=queue-item], [data-testid=now-playing-queue] li";
const listSelector=yt?"ytmusic-two-row-item-renderer,ytmusic-responsive-list-item-renderer":"[data-testid=playlist-item], [data-testid=playlist-card], [data-encore-id=listRow],li";
function rows(kind){
 const list=kind==="playlists",queue=kind==="queue";
 const area=queue?q(yt?"ytmusic-player-queue, ytmusic-tab-renderer #contents":'[data-testid="now-playing-queue"],[data-testid="queue-panel"],aside [data-testid="queue"],[data-testid="right-sidebar"],[data-testid="queue-page"]'):null;
 const scope=area||q(yt?"ytmusic-browse-response,ytmusic-player-page":"main, [role=main]")||document;
 const selector=yt?(list?'a[href*="list="]':'a[href*="watch?v="]'):(list?'a[href*="/playlist/"]':'a[href*="/track/"]');
 const nodes=list?all(selector,document).map(n=>n.closest(listSelector)||n):all(songSelector,scope);
 const found=new Map();
 if(list){
  for(const row of all('[data-encore-id=listRow][aria-labelledby*="spotify:playlist:"]')){
   const label=row.getAttribute("aria-labelledby").split(" ").find(id=>id.includes("spotify:playlist:"));
   const key=label?.match(/spotify:playlist:([A-Za-z0-9]{22})$/)?.[1];
   const title=txt(document.getElementById(label))||txt(q("[data-encore-id=listRowTitle]",row))||txt(row);
   if(key&&title&&!found.has(key))found.set(key,{key,title,art:picture(row),artist:"",index:found.size,node:row});
  }
 }
 for(const [i,node] of nodes.entries()){
  if(node.closest('ytmusic-player-bar,footer,[data-testid=now-playing-bar]'))continue;
  if(queue&&node.matches("[selected], [aria-current=true], [playing]"))continue;
  const link=node.matches(selector)?node:q(selector,node),key=idFrom(link?.href,list);
  const title=txt(q(yt?".title a,.title, #song-title, .ytmusic-player-queue-item.song-title":"[data-testid=internal-track-link],[data-encore-id=listRowTitle], [data-testid=context-item-link]",node))||txt(link)||attr(link,"aria-label");
  if(!title||(!key&&!queue))continue;
  const artist=txt(q(yt?".byline a,.byline,.secondary-flex-columns a,.subtitle a,.subtitle":"a[href*='/artist/'],[data-encore-id=listRowSubtitle]",node));
  const id=key||"q"+i;
  const restricted=!!q('[aria-label*="19세"],[aria-label*="성인용"],[aria-label*="Explicit" i],[data-testid="explicit-label"]',node);
  if(!found.has(id))found.set(id,{key,title,artist,restricted,art:picture(node),index:i,node});
 }
 return [...found.values()];
}
function publicRows(kind){return rows(kind).map(({node,...r})=>r)}
async function readPage(kind,more){
 const anchor=kind==="playlists"?q('[data-encore-id=listRow][aria-labelledby*="spotify:playlist:"]'):q('main [data-testid=tracklist-row]');
 const scroller=anchor?.closest(".os-viewport,[data-overlayscrollbars-viewport]")||q(".main-view-container [data-overlayscrollbars-viewport]");
 if(more&&scroller)scroller.scrollBy(0,Math.max(380,scroller.clientHeight*.85));
 if(more)await wait(350);
 let items=publicRows(kind);
 if(!more && items.length && items.length<20){
  await wait(kind==="search"?140:420);
  const loaded=publicRows(kind);
  if(loaded.length>items.length)items=loaded;
 }
 return {rows:items,more:!!scroller&&scroller.scrollTop+scroller.clientHeight<scroller.scrollHeight-10};
}
async function queueRows(){
 let el=q(yt?"ytmusic-player-queue":'[data-testid=now-playing-queue],[data-testid=queue-panel],[data-testid=queue-page]');
 const toggle=q(yt?"ytmusic-player-bar .toggle-player-page-button,ytmusic-player-bar .expand-button":'[data-testid=control-button-queue],[data-testid=control-button-queue-v2],button[aria-label*="Queue"],button[aria-label*="대기열"]');
 if(!el&&available(toggle)&&attr(toggle,"aria-pressed")!=="true"){toggle.click();await wait(400)}
 if(!yt&&!q('[data-testid=now-playing-queue],[data-testid=queue-panel],[data-testid=queue-page],[data-testid=right-sidebar],aside [data-testid=queue]')&&!location.pathname.includes("/queue"))return {rows:[]};
 return {rows:publicRows("queue"),more:false};
}
const db=new Map(), pending=new Map();
let serial=0;
function lookup(msg){
 const path=msg.kind==="search"?"/search/"+encodeURIComponent(msg.query)+"/tracks":msg.kind==="likes"?"/collection/tracks":msg.kind==="playlists"?"/collection/playlists":linkFor(msg.playlistKey||db.get(msg.collection)?.key,true).slice(root.length);
 if(!path)return Promise.resolve({error:"플레이리스트를 다시 선택해 주세요."});
 const req={type:"music-library",kind:msg.kind,path,more:msg.more===true,id:++serial,request:msg.request};

 return new Promise(resolve=>{
  const timer=setTimeout(()=>{pending.delete(req.id);resolve(null)},12000);
  pending.set(req.id,v=>{clearTimeout(timer);resolve(v)});web.postMessage(req);
 });
}
const failed="Spotify에서 이 곡을 시작하지 못했어요.";
function playbackFailure(item){
 if(item.restricted)return "Spotify에서 연령 제한이 표시된 곡이에요. 계정에서 재생 조건을 확인해 주세요.";
 return failed;
}
let playEpoch=0;
function matches(t,item){
 if(!t)return false;
 const key=idFrom(t.url);
 if(key&&item.key)return key===item.key;
 return t.title===item.title&&(!item.artist||t.artist===item.artist);
}
function progressPosition(input,elapsed,duration){
 if(!input||!available(input)||duration<=0)return null;
 const min=Number(input.min||0),max=Number(input.max),value=Number(input.value);
 if(!Number.isFinite(value)||!(max>min)||value<min||value>max)return null;
 const step=input.step==="any"?0:Number(input.step||1)*duration/(max-min);
 const position=min===0&&max>=1000&&Math.abs(max/1000-duration)<=1.25?value/1000:(value-min)/(max-min)*duration;
 // A coarse or stale progress input cannot improve the visible time sample.
 return step<=.25&&Math.abs(position-elapsed)<=1.25?position:null;
}
function advertising(b=bar()){
 if(!b)return false;
 if(widgetUris(b).some(uri=>/^spotify:ad:[A-Za-z0-9]+$/i.test(uri)))return true;
 const visible=node=>!node.closest('[hidden]')&&node.getClientRects().length>0&&getComputedStyle(node).visibility!=="hidden";
 // The ad subtitle belongs to the current player, even when Media Session
 // still contains the preceding song. Ignore ads elsewhere in the page.
 const marker='[data-testid="context-item-info-ad-subtitle"],[data-testid="context-item-info-ad-title"],[data-testid="ad-slot"],[data-testid="ad-player"],[data-testid="ad-label"]';
 if(all(marker,b).some(visible))return true;
 const label=/^(?:Spotify\s+)?(?:광고(?:\s*(?:재생\s*중|남은\s*시간))?|advertisement(?:\s+playing)?|ad\s+playing)(?:\s*[·:–-]\s*\d{1,2}:\d{2})?$/i;
 for(const n of all('[aria-label],[title]',b)){
  if(n.closest('[data-testid=context-item-info-title],[data-testid=context-item-link],a[href*="/track/"]'))continue;
  if((label.test(attr(n,"aria-label").trim())||label.test(attr(n,"title").trim()))&&visible(n))return true;
 }
 // Bare text such as a song titled "Ad" is ambiguous. Require a disabled
 // progress control and no song link before using this older UI fallback.
 return !q('[data-testid=context-item-info-title],[data-testid=context-item-link],a[href*="/track/"]',b)&&!available(slider("seek"))&&/(^|\n)\s*(?:광고|Advertisement|Ad)\s*(\n|$)/i.test(b.innerText||"");
}
function pauseLabel(n){return /pause|일시.?정지/i.test(attr(n,"aria-label")+attr(n,"title"))}
async function verifySelection(item,before,epoch){
 const until=performance.now()+7800;
 let wrong="",since=0;
 while(performance.now()<until){
  await wait(135);
  if(epoch!==playEpoch)throw Error("재생 요청이 취소됐어요.");
  const t=snapshot();
  if(advertising())throw Error("Spotify 광고 후 재생을 확인해 주세요.");
  if(!t?.playing)continue;
  if(matches(t,item))return true;
  // Ignore stale metadata while Spotify switches from a previous song.
  if(!idFrom(t.url)||!t.duration)continue;
  if(wrong!==t.url){wrong=t.url;since=performance.now();continue}
  if(performance.now()-since<(before?.url===wrong?1650:620))continue;
  throw Error("Spotify에서 선택한 곡과 다른 곡이 재생 중이에요.");
 }
 throw Error(playbackFailure(item));
}
async function playRow(item,row){
 const before=snapshot();
 if(before?.playing&&matches(before,item))return true;
 const btn=q('[data-testid=play-button],button[aria-label^="Play "],button[aria-label^="재생"],button[aria-label$=" 재생하기"],button[aria-label$=" 재생"]',row.node);
 if(btn&&!available(btn))throw Error(playbackFailure(item));
 const epoch=++playEpoch;
 if(btn)btn.click();
 else row.node.dispatchEvent(new MouseEvent("dblclick",{bubbles:true}));
 return verifySelection(item,before,epoch);
}
async function openItem(item,kind){
 const match=rows(kind).find(v=>item.key?v.key===item.key:v.title===item.title&&v.index===item.index);
 if(match)return playRow(item,match);
 if(!item.key)return false;
 return linkFor(item.key);
}
async function startFromPage(m){
 const epoch=++playEpoch;
 const until=performance.now()+6700;
 while(performance.now()<until&&epoch===playEpoch){
  const t=snapshot();
  if(t?.playing&&matches(t,m))return true;
  if(advertising())throw Error("Spotify 광고 후 재생을 확인해 주세요.");
  const match=rows(m.kind).find(r=>r.key===m.key);
  if(match)return playRow(m,match);
  if(idFrom(location.href)===m.key){
   const go=q('main [data-testid="action-bar-row"] [data-testid="play-button"],main [data-testid="action-bar"] [data-testid="play-button"],main [data-testid="play-button"]');
   if(available(go)&&txt(q("main h1"))===m.title){
    if(!pauseLabel(go)&&!(t?.playing&&matches(t,m)))go.click();
    return verifySelection(m,t,epoch);
   }
  }
  await wait(150);
 }
 throw Error(playbackFailure(m));
}

let reading=0,scrolled=0;
async function dispatch(msg){
 if(msg.type==="snapshot")return snapshot();
 if(msg.type==="music-read"){
  const path=location.pathname.replace(/^\/intl-[a-z-]+(?=\/)/i,"").replace(/\/$/,"");
  const match=path===msg.path||(msg.kind==="search"&&decodeURIComponent(path)===decodeURIComponent(msg.path));
  if(msg.kind==="playlists"&&path==="/collection/tracks")return readPage(msg.kind,msg.more);
  return match?readPage(msg.kind,msg.more):null;
 }
 if(msg.type!=="control")return;
 if(msg.action==="catalogClose"){web.postMessage({type:"release"});return true}
 if(!["catalog","playItem"].includes(msg.action))return control(msg);
 const reply={type:"catalog",request:msg.request};
 try{
  if(msg.action==="playItem"){
   const item=msg.selected||db.get(msg.item);
   if(!item||item.kind!==msg.kind)throw Error("목록을 다시 열어 주세요.");
   const ok=await openItem(item,msg.kind);
   if(typeof ok==="string")return {...reply,status:"navigate",key:item.key,title:item.title,url:ok};
   if(!ok)throw Error(name+"에서 곡을 확인해 주세요.");
   return {...reply,status:"played"};
  }
  const result=msg.kind==="queue"?await queueRows():await lookup(msg);
  if(!result?.rows)throw Error(result?.error||name+"에서 로그인 후 보관함을 열어 주세요.");
  const group=msg.kind+":"+(msg.collection||"");
  if(!msg.more)for(const [id,item] of db)if(item.group===group)db.delete(id);
  const seen=new Set([...db.values()].filter(v=>v.group===group).map(v=>v.key||v.title));
  const items=[];
  for(const row of result.rows.slice(0,240)){
   if(seen.has(row.key||row.title))continue;
   const id="m"+(++serial);
   db.set(id,{...row,kind:msg.kind,group});items.push({id,sourceKey:row.key,title:row.title,artist:row.artist,art:row.art,restricted:!!row.restricted});
  }
  return {...reply,status:"ready",rows:items,more:!!result.more};
 }catch(e){return {...reply,status:"error",message:e.message}}
}
if(web){
 let settle; const send=()=>web.postMessage({type:"state",track:transport.state(snapshot()),library:true});
 const transport=createPlaybackTransport(web,musicFade,()=>available(button("toggle"))?playbackState():undefined,playing=>control({action:"toggle",playing}),send);
 let repeatNode=null,adBar=null,wasAdvert=false;
 const adObserver=typeof MutationObserver==="function"?new MutationObserver(()=>{
  const next=advertising(adBar);
  if(next!==wasAdvert){wasAdvert=next;send();}
 }):null;
 const repeatObserver=typeof MutationObserver==="function"?new MutationObserver(()=>send()):null;
 function observeRepeat(){
  const currentBar=bar();
  if(currentBar!==adBar){
   adObserver?.disconnect();adBar=currentBar;wasAdvert=advertising(currentBar);
   if(adBar)adObserver?.observe(adBar,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["data-testid","aria-label","title","hidden","aria-hidden","disabled","aria-disabled"]});
  }
  const node=button("repeat");
  if(node===repeatNode)return;
  repeatObserver?.disconnect();
  repeatNode=node;
  if(node)repeatObserver?.observe(node,{attributes:true,attributeFilter:[
   "aria-checked","aria-pressed","aria-label","title","disabled","aria-disabled","data-active","repeat-mode","data-repeat-mode"
  ]});
 }
 let lyricSong="",lyricAttempted=false,lyricRoot=null;
 const lyricSelector='[data-testid="lyrics-line"],[data-testid="fullscreen-lyric"],.lyrics-lyricsContent-lyric,[data-testid="lyrics-active-line"]';
 const observe=typeof MutationObserver==="function"?new MutationObserver(changes=>{
   if(changes.some(change=>(change.type==="characterData"?change.target.parentElement:change.target)?.closest?.(lyricSelector) ||
      (change.type==="childList" && [...change.addedNodes,...change.removedNodes].some(n=>n.matches?.(lyricSelector)||n.querySelector?.(lyricSelector)))))send();
 }):null;
 function requestLyrics(enabled){
  const b=bar();
  if(!b||advertising()||!enabled){
   observe?.disconnect();lyricRoot=null;return;
  }
  const title=txt(q('[data-testid=context-item-info-title],[data-testid=context-item-link],a[href*="/track/"]',b))||navigator.mediaSession?.metadata?.title;
  if(!title)return;
  if(lyricSong!==title){lyricSong=title;lyricAttempted=false;}
  const line=q(lyricSelector);
  const area=line?.parentElement?.parentElement;
  if(area!==lyricRoot){
   observe?.disconnect();lyricRoot=area;
   if(area)observe?.observe(area,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["class","style","aria-current","aria-selected","data-active","data-current","data-testid"]});
  }
  if(line||lyricAttempted||location.pathname.endsWith("/lyrics"))return;
  // The player is Musicord's own hidden WebView. Never open an external tab.
  const btn=q('button[data-testid="lyrics-button"],button[data-testid="control-button-lyrics"],button[aria-label="Lyrics"],button[aria-label="가사"]',b);
  if(!available(btn)||btn.matches('[aria-pressed=true],[aria-checked=true],[data-active=true]'))return;
  lyricAttempted=true;
  btn.click();
 }
 web.addEventListener("message",async ({data:m})=>{
  if(transport.isReply(m))return;
  if(m.type==="control"&&["toggle","previous","next"].includes(m.action))playEpoch++;
  if(m.type==="control"&&m.action==="toggle"){transport.request(m);return;}
  if(m.type==="music-start"||m.type==="control"&&["previous","next","playItem","platform"].includes(m.action))transport.cancel();
  if(m.type==="poll"||m.type==="control"&&m.action==="repeat")observeRepeat();
  if(m.type==="poll" && typeof m.lyricView==="boolean")try{requestLyrics(m.lyricView)}catch{}
  if(musicFade(m))return;
  if(m.type==="music-result"){pending.get(m.id)?.(m.result);return}
  if(m.type==="music-read"){
   if(reading===m.id)return;
   reading=m.id;
   try{
    const more=m.more&&scrolled!==m.id;
    const result=await dispatch({...m,more});
    if(!result)return;
    if(more)scrolled=m.id;
    if(result.rows?.length||m.final)web.postMessage({type:"music-result",id:m.id,result});
   }finally{if(reading===m.id)reading=0}
   return;
  }
  if(m.type==="music-start"){
   let status="played",message="";
   try{await startFromPage(m)}catch(e){status="error";message=e.message||failed}
   web.postMessage({type:"catalog",request:m.request,status,message});send();return;
  }
  if(m.type==="control"){const r=await dispatch(m);if(r?.type==="catalog")web.postMessage(r);else if(m.action!=="catalogClose"){clearTimeout(settle);settle=setTimeout(send,100);if(m.action==="volume"||m.action==="seek")return}}
  send();
 });
}
})();
;(()=>{
"use strict";
if(window!==top||location.origin!=="https://music.youtube.com"||!window.chrome?.webview)return;
const port=window.chrome.webview, post=m=>port.postMessage(m),q=(s,n=document)=>n?.querySelector(s);
const all=(s,n=document)=>Array.from(n?.querySelectorAll(s)||[]);
const text=n=>(n?.textContent||n?.getAttribute("title")||"").trim().replace(/\s+/g," ").slice(0,220);
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const idOf=(link,list=false)=>{
 try{
  const url=new URL(link,location.origin);
  if(url.origin!==location.origin)return "";
  const key=url.searchParams.get(list?"list":"v");
  return key&&(list?/^[\w-]{2,140}$/:/^[\w-]{11}$/).test(key)?key:"";
 }catch{return ""}
};
const cover=id=>"https://i.ytimg.com/vi/"+id+"/hqdefault.jpg";
function video(){return q("#movie_player video.html5-main-video, #movie_player video, video.html5-main-video")}
const ad=()=>!!q("#movie_player.ad-showing,#movie_player.ad-interrupting");
const visible=n=>!!n&&n.getClientRects().length>0&&getComputedStyle(n).visibility!=="hidden";
const enabled=n=>visible(n)&&!n.matches(":disabled,[disabled],[aria-disabled=true],.disabled");
let playerController,stateProvider;
// The newer music interface does not always expose its controller on the
// legacy player bar. Capture only the two named player providers during setup.
if(typeof musicordMain==="undefined"||musicordMain){
 const original=Map.prototype.set,wrapped=new WeakSet();let timer;
 function restore(){if(Map.prototype.set===capture)Map.prototype.set=original;clearTimeout(timer);}
 function capture(key,value){
  try{
   const name=key?.name;
   if((name==="STATE_STORE_TOKEN"||name==="PLAYER_CONTROLLER_TOKEN")&&value&&typeof value==="object"&&!wrapped.has(value)){
    if(name==="STATE_STORE_TOKEN"&&typeof value.useFactory==="function"){
     const factory=value.useFactory;
     value.useFactory=function(...args){const instance=Reflect.apply(factory,this,args);if(instance)stateProvider=instance;if(playerController&&stateProvider)restore();return instance;};
     wrapped.add(value);
    }else if(name==="PLAYER_CONTROLLER_TOKEN"&&typeof value.useClass==="function"){
     value.useClass=new Proxy(value.useClass,{construct(target,args,newTarget){const controller=Reflect.construct(target,args,newTarget);if(controller)playerController=controller;if(playerController&&stateProvider)restore();return controller;}});
     wrapped.add(value);
    }
   }
  }catch{}
  return Reflect.apply(original,this,[key,value]);
 }
 try{Map.prototype.set=capture;timer=setTimeout(restore,20000);window.addEventListener("pagehide",restore,{once:true});}catch{}
}
const legacyBar=()=>q("ytmusic-player-bar");
const playerRoots=()=>[...all("ytmusic-player-bar,ytmusic-wiz-player-controls,ytmusic-miniplayer,ytmusic-player-page")];
const selectors={
 previous:'.previous-button,#previous-button, button[aria-label="Previous" i],button[aria-label*="Previous song" i],button[aria-label*="이전 곡"]',
 next:'.next-button,#next-button, button[aria-label="Next" i],button[aria-label*="Next song" i],button[aria-label*="다음 곡"]',
 toggle:'#play-pause-button,button[aria-label="Play" i],button[aria-label="Pause" i],button[aria-label="재생"],button[aria-label="일시 정지"]',
 shuffle:'.shuffle,#shuffle,#shuffle-button,button[aria-label*="Shuffle" i],button[aria-label*="셔플"]',
 repeat:'.repeat,#repeat,#repeat-button,button[aria-label*="Repeat" i],button[aria-label*="반복"]'
};
function button(action){
 const nodes=playerRoots().flatMap(root=>[...all(selectors[action],root),...all(selectors[action],root.shadowRoot)]);
 return nodes.find(enabled)||nodes.find(visible)||null;
}
const playerApi=()=>playerController?.playerApi||q("ytmusic-app-layout")?.playerApi||legacyBar()?.playerApi||q("ytmusic-player-page")?.playerApi||q("#movie_player");
const queueModel=()=>playerController?.queue||q("ytmusic-player-queue")?.queue||q("#queue")?.queue||legacyBar()?.queue;
function store(){
 const model=queueModel();
 const candidates=[stateProvider?.store,stateProvider,model?.store?.store,model?.store].filter(candidate=>typeof candidate?.getState==="function"&&typeof candidate?.dispatch==="function");
 return candidates.find(candidate=>{try{return !!candidate.getState()?.queue}catch{return false}})||candidates[0];
}
function queueState(){try{return store()?.getState()?.queue}catch{return null}}
function dispatchStore(type,payload){try{const s=store();if(!s)return false;s.dispatch({type,payload});return true}catch{return false}}
function invoke(method,...args){try{const api=playerApi();if(typeof api?.[method]!=="function")return false;api[method](...args);return true}catch{return false}}
function details(){try{return playerApi()?.getPlayerResponse?.()?.videoDetails||null}catch{return null}}
function currentId(){const id=details()?.videoId;return /^[\w-]{11}$/.test(id||"")?id:idOf(location.href);}
function isPlaying(){
 const v=video();if(v)return !v.paused&&!v.ended;
 try{const s=playerApi()?.getPlayerState?.();return typeof s==="number"?s===1||s===3:undefined}catch{return undefined}
}
function repeatMode(value){
 const mode=String(value??"").trim().toUpperCase().replace(/^REPEAT[_ -](?:MODE[_ -])?/,"");
 if(["0","NONE","OFF","DISABLED"].includes(mode))return "off";
 if(["1","ALL"].includes(mode))return "all";
 if(["2","ONE","TRACK"].includes(mode))return "one";
 return null;
}
function repeatState(){
 const state=repeatMode(queueState()?.repeatMode);if(state)return state;
 const node=button("repeat");if(!node)return null;
 const mode=repeatMode(node.getAttribute("repeat-mode")||node.getAttribute("data-repeat-mode"));if(mode)return mode;
 const label=(node.getAttribute("aria-label")||node.getAttribute("title")||"").toLowerCase();
 if(/\brepeat\s+(?:one|track)|한\s*(?:곡|트랙)\s*반복|1\s*곡\s*반복/.test(label))return "one";
 if(/\brepeat\s+all|전체\s*반복|모든\s*곡\s*반복/.test(label))return "all";
 if(/\brepeat\s+(?:off|none)|반복\s*(?:꺼짐|끄기|사용\s*안\s*함|사용\s*중지)|반복\s*없음/.test(label))return "off";
 const icon=node.getAttribute("icon")||q("yt-icon",node)?.getAttribute("icon")||"";
 if(/repeat[_-]one/i.test(icon))return "one";
 return node.getAttribute("aria-pressed")==="true"||node.hasAttribute("active")?"all":"off";
}
function shuffleState(){
 const state=queueState()?.shuffleEnabled;if(typeof state==="boolean")return state;
 const node=button("shuffle");return node?.getAttribute("aria-pressed")==="true"||!!node?.hasAttribute("active");
}
function canSkip(action){const node=button(action);return node?enabled(node):typeof playerApi()?.[action==="next"?"nextVideo":"previousVideo"]==="function";}
function canRepeat(){const node=button("repeat");return node?enabled(node):!!(store()&&repeatMode(queueState()?.repeatMode));}
function canShuffle(){const node=button("shuffle");return node?enabled(node):typeof queueModel()?.shuffle==="function";}
function cycleRepeat(){
 const node=button("repeat");if(node&&!enabled(node))return false;
 const current=repeatMode(queueState()?.repeatMode);
 if(current&&dispatchStore("SET_REPEAT",{off:"ALL",all:"ONE",one:"NONE"}[current]))return true;
 if(enabled(node)){node.click();return true;}
 return false;
}
function skip(action){const node=button(action);if(node){if(!enabled(node))return false;node.click();return true;}return invoke(action==="next"?"nextVideo":"previousVideo");}
function shuffle(){const node=button("shuffle");if(node){if(!enabled(node))return false;node.click();return true;}try{const model=queueModel();if(typeof model?.shuffle!=="function")return false;model.shuffle();return true;}catch{return false;}}
function setPlaying(playing){
 if(isPlaying()===playing)return true;
 if(invoke(playing?"playVideo":"pauseVideo"))return true;
 const node=button("toggle");if(enabled(node)){node.click();return true;}
 const v=video();if(!v)return false;if(playing)v.play().catch(()=>{});else v.pause();return true;
}
function volumeValue(){const v=video();if(v)return v.volume;try{const n=playerApi()?.getVolume?.();return Number.isFinite(n)?Math.max(0,Math.min(1,n/100)):0;}catch{return 0}}
function isMuted(){const v=video();if(v)return v.muted||v.volume===0;try{return !!playerApi()?.isMuted?.()||volumeValue()===0;}catch{return volumeValue()===0}}
function setMuted(muted){invoke(muted?"mute":"unMute");dispatchStore("SET_MUTED",muted);const v=video();if(v)v.muted=muted;}
function setVolume(value){const v=video();if(v)v.volume=value;invoke("setVolume",Math.round(value*100));dispatchStore("SET_VOLUME",Math.round(value*100));setMuted(value===0);}
function durationValue(){const v=video();if(v&&Number.isFinite(v.duration))return v.duration;try{const n=playerApi()?.getDuration?.();return Number.isFinite(n)?n:0}catch{return 0}}
function positionValue(){const v=video();if(v&&Number.isFinite(v.currentTime))return v.currentTime;try{const n=playerApi()?.getCurrentTime?.();return Number.isFinite(n)?n:0}catch{return 0}}
function bestArtwork(list){return Array.isArray(list)?list.filter(a=>typeof (a.url||a.src)==="string"&&(a.url||a.src).startsWith("https://")).sort((a,b)=>(b.width||parseInt(b.sizes)||0)-(a.width||parseInt(a.sizes)||0))[0]:null;}
function snapshot(){
 const v=video(),b=legacyBar(),id=currentId(),data=details();
 const playing=isPlaying();
 if(!id||typeof playing!=="boolean")return null;
 const advert=ad(),meta=navigator.mediaSession?.metadata;
 const title=data?.title||meta?.title||text(q(".content-info-wrapper .title,.title",b))||document.title.replace(/ - YouTube Music$/,"");
 const artist=data?.author||meta?.artist||text(q(".byline a,.subtitle a",b))||text(q(".byline",b)).split(" • ")[0];
 const image=q("img.image,yt-img-shadow img,.thumbnail-image-wrapper img",b);
 const art=bestArtwork(data?.thumbnail?.thumbnails)?.url||bestArtwork(meta?.artwork)?.src||image?.currentSrc||image?.src;
 const duration=durationValue();
 return {advert,title:advert?"YouTube Music 광고":title||"YouTube Music",artist:advert?"YouTube Music":artist,
   art:advert?"":art?.startsWith("https://")?art:cover(id),url:advert?"":location.origin+"/watch?v="+id,lyrics:!advert&&typeof serviceLyrics==="function"?serviceLyrics(v):null,
   playing,position:positionValue(),positionPrecise:true,duration,volume:volumeValue(),muted:isMuted(),
   shuffle:shuffleState(),repeat:repeatState()||"off",
   controls:{toggle:true,previous:!advert&&canSkip("previous"),next:!advert&&canSkip("next"),
    shuffle:!advert&&canShuffle(),repeat:!advert&&canRepeat(),volume:!!v||typeof playerApi()?.setVolume==="function",mute:!!v||typeof playerApi()?.mute==="function",seek:!advert&&duration>0}};
}

function state(){post({type:"state",track:transport.state(snapshot()),library:true})}
const transport=createPlaybackTransport(port,musicFade,isPlaying,playing=>control({action:"toggle",playing}),state);
function control({action,value,playing}){
 const v=video();if(!v&&!playerApi())return false;
 if(action==="toggle")return setPlaying(typeof playing==="boolean"?playing:!isPlaying());
 if(action==="mute")setMuted(!isMuted());
 else if(action==="volume"&&Number.isFinite(value)&&value>=0&&value<=1)setVolume(value);
 else if(!ad()){
   if(action==="seek"&&Number.isFinite(value)&&value>=0&&value<=1&&durationValue()>0){const position=durationValue()*value;if(!invoke("seekTo",position,true)&&v)v.currentTime=position;}
   else if(action==="repeat")return cycleRepeat();
   else if(action==="shuffle")return shuffle();
   else if(action==="next"||action==="previous")return skip(action);
 }
 return true;
}
function itemId(node,list){
 const link=q(list?'a[href*="playlist?list="]':'a[href*="/watch?"]',node);
 const linked=link&&idOf(link.href,list);
 if(linked)return linked;
 // Queue rows sometimes have a play button in place of a link.
 const data=node.data;
 const columns=Array.isArray(data?.flexColumns)?data.flexColumns:[];
 const endpoints=[data?.navigationEndpoint,data?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint,
    ...columns.flatMap(column=>(column?.musicResponsiveListItemFlexColumnRenderer?.text?.runs||[]).map(run=>run.navigationEndpoint))].filter(Boolean);
 const playlist=endpoints.map(endpoint=>endpoint.watchPlaylistEndpoint?.playlistId||(/^VL/.test(endpoint.browseEndpoint?.browseId||"")?endpoint.browseEndpoint.browseId.slice(2):null)).find(Boolean);
 const id=list?playlist:node.getAttribute("video-id")||data?.videoId||data?.playlistItemData?.videoId||endpoints.map(endpoint=>endpoint.watchEndpoint?.videoId).find(Boolean);
 return typeof id==="string"&&(list?/^[\w-]{2,140}$/:/^[\w-]{11}$/).test(id)?id:"";
}
const runsText=value=>String(value?.simpleText||value?.runs?.map(run=>run.text||"").join("")||"").trim().slice(0,220);
function queueRows(){
 const queue=queueState();if(!Array.isArray(queue?.items))return null;
 const items=[...queue.items,...(Array.isArray(queue.automixItems)?queue.automixItems:[])].map(item=>item?.playlistPanelVideoRenderer||item?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer||null);
 const configured=Number.isInteger(queue.selectedItemIndex)?queue.selectedItemIndex:-1;
 const selected=configured>=0&&configured<items.length?configured:items.findIndex(item=>item?.selected===true||item?.videoId===currentId());
 const rows=[];
 for(const item of items.slice(selected+1)){
  const endpoint=item?.navigationEndpoint?.watchEndpoint;
  const key=endpoint?.videoId||item?.videoId;
  if(!/^[\w-]{11}$/.test(key||""))continue;
  const title=runsText(item.title);if(!title)continue;
  rows.push({id:"v:"+key,title,artist:runsText(item.shortBylineText||item.longBylineText),art:bestArtwork(item.thumbnail?.thumbnails)?.url||cover(key),endpoint});
  if(rows.length>=300)break;
 }
 return rows;
}
function collect(kind){
 const list=kind==="playlists",queue=kind==="queue";
 if(queue){
  const rows=queueRows();
  if(rows)return [...new Map(rows.map(({endpoint,...row})=>[row.id,row])).values()];
 }
 const scope=queue?q("ytmusic-player-queue"):all("ytmusic-search-page,ytmusic-browse-response").find(visible)||q("ytmusic-search-page,ytmusic-browse-response")||document;
 if(!scope)return [];
 let nodes=all(queue?"ytmusic-player-queue-item,ytmusic-playlist-panel-video-renderer":
     list?"ytmusic-two-row-item-renderer,ytmusic-responsive-list-item-renderer":
     "ytmusic-responsive-list-item-renderer,ytmusic-card-shelf-renderer",scope);
 if(queue){
   const current=nodes.findIndex(n=>n.matches('[selected]:not([selected="false"]),[play-button-state="playing"]')||itemId(n,false)===idOf(location.href));
   if(current>=0)nodes=nodes.slice(current+1);
 }
 const out=new Map();
 for(const node of nodes){
   if(!queue&&node.closest('ytmusic-player-bar,ytmusic-miniplayer,ytmusic-wiz-player-controls,ytmusic-player-page,ytmusic-player-queue,[hidden]'))continue;
   const key=itemId(node,list);if(!key||out.has(key))continue;
   const title=text(q(".title a,.title,#song-title,.song-title,yt-formatted-string.title",node))||text(q(list?'a[href*="playlist?list="]':'a[href*="/watch?"]',node));
   if(!title)continue;
   const artist=text(q('.secondary-flex-columns a[href*="channel/"],.flex-columns a[href*="channel/"],.byline a,.subtitle a,.byline,.subtitle',node));
   const img=q("ytmusic-thumbnail-renderer img,img",node);
   const art=img?.currentSrc||img?.src||"";
   out.set(key,{id:(list?"p:":"v:")+key,title,artist,art:art.startsWith("https://")?art:list?"":cover(key)});
   if(out.size>=300)break;
 }
 return [...out.values()];
}

let reading="",scrolled="",settle;
async function read(m){
 const target=new URL(m.path,location.origin);
 if(target.pathname!==location.pathname||["q","list"].some(k=>target.searchParams.get(k)!==new URL(location.href).searchParams.get(k)))return;
 if(reading===m.request)return;
 reading=m.request;
 try{
    if(m.more&&scrolled!==m.request){
        scrolled=m.request;
        const scroller=all("ytmusic-app-layout #content,ytmusic-app-layout #main-panel,ytmusic-browse-response,ytmusic-search-page").find(node=>node.scrollHeight>node.clientHeight+40&&/auto|scroll/.test(getComputedStyle(node).overflowY));
        if(scroller)scroller.scrollTop=scroller.scrollHeight;else window.scrollTo(0,document.documentElement.scrollHeight);
        await wait(650);
    }
    let rows=collect(m.kind);
    if(!m.more&&rows.length>0&&!m.final){
        await wait(m.kind==="search"?180:240);
        const settled=collect(m.kind);
        if(settled.length>=rows.length)rows=settled;
    }
    const login=!!q('ytmusic-nav-bar a[href*="signin"],ytmusic-nav-bar a[href*="accounts.google.com"],ytmusic-nav-bar .sign-in-link:not([hidden])');
    const empty=all("ytmusic-message-renderer,ytmusic-background-promo-renderer").some(n=>n.getClientRects().length&&text(n).length);
    if(rows.length||login||m.final||empty){
        const more=!m.final&&rows.length>0&&!!q("ytmusic-continuation-item-renderer,ytmusic-shelf-renderer #continuations:not(:empty)");
        post({type:"yt-rows",request:m.request,status:login?"error":"ready",rows,more,final:m.final,message:login?"계정에서 YouTube Music에 로그인해 주세요.":""});
    }
 }finally{if(reading===m.request)reading=""}
}
let playEpoch=0;
async function start(m){
 const epoch=++playEpoch;
 let tried=false,ok=false;
 for(let i=0;i<90;i++){
   if(epoch!==playEpoch)break;
   const v=video();
   const matches=currentId()===m.id;
   if(matches&&isPlaying()&&(!v||v.readyState>=2)){ok=true;break}
   if(!tried&&i>=5&&matches&&!isPlaying()&&(!v||v.readyState>=1)){
       tried=true;setPlaying(true);
   }
   if(q(".ytp-error,ytmusic-player-error-message-renderer")&&i>15)break;
   await wait(135);
 }
 post({type:"catalog",request:m.request,status:ok?"played":"error",message:ok?"":"YouTube Music에서 곡을 재생할 수 없어요. 계정 이용권과 곡의 재생 제한을 확인해 주세요."});
 state();
}
async function playQueue(m){
 const key=typeof m.item==="string"&&/^v:[\w-]{11}$/.test(m.item)?m.item.slice(2):"";
 if(key){
  const row=queueRows()?.find(item=>item.id===m.item);
  if(row?.endpoint?.videoId===key){
   document.dispatchEvent(new CustomEvent("yt-navigate",{detail:{endpoint:{watchEndpoint:row.endpoint}}}));
   return start({id:key,request:m.request});
  }
  const node=all("ytmusic-player-queue ytmusic-player-queue-item,ytmusic-player-queue ytmusic-playlist-panel-video-renderer").find(item=>itemId(item,false)===key);
  if(node&&!node.matches("[disabled],[aria-disabled=true]")){(q("#play-button,.play-button",node)||node).click();return start({id:key,request:m.request});}
 }
 post({type:"catalog",request:m.request,status:"error",message:"다음 재생 목록이 변경됐어요. 목록을 다시 열어 주세요."});
}
port.addEventListener("message",({data:m})=>{
 if(transport.isReply(m))return;
 if(m.type==="control"&&["toggle","previous","next"].includes(m.action))playEpoch++;
 if(m.type==="control"&&m.action==="toggle"){transport.request(m);return;}
 if(m.type==="yt-start"||m.type==="control"&&["previous","next","playItem","platform"].includes(m.action))transport.cancel();
 if(musicFade(m))return;
 if(m.type==="yt-read"){void read(m);return}
 if(m.type==="yt-start"){void start(m);return}
 if(m.type==="control"){
   if(m.action==="catalog"&&m.kind==="queue"){post({type:"yt-rows",request:m.request,status:"ready",rows:collect("queue"),more:false,final:true});return}
   if(m.action==="playItem"&&m.kind==="queue"){void playQueue(m);return;}
   control(m);clearTimeout(settle);settle=setTimeout(state,100);
   if(m.action==="seek"||m.action==="volume")return;
 }
 state();
});
})();

})();