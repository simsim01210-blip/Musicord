/**
 * @name Musicord
 * @author Local, DevilBro
 * @version 2.7.1
 * @description SoundCloud, Spotify, YouTube Music 재생 제어, 다음 재생, 내 플레이리스트 및 좋아요 검색
 *
 * Player UI adapted from SpotifyControls 1.5.3, Copyright Mirco Wittrien.
 * SPDX-License-Identifier: GPL-2.0-only
 * https://github.com/mwittrien/BetterDiscordAddons/blob/master/Plugins/SpotifyControls/SpotifyControls.plugin.js
 */

const fs = require("fs");
const path = require("path");

const NAME = "Musicord";
const VERSION = "2.7.1";
const lyricPrefs = {
    mode: value => value===undefined ? BdApi.Data.load(NAME,"lyrics") : BdApi.Data.save(NAME,"lyrics",value),
    async search(song,artist,mode="structured",duration=0) {
        if (!BdApi.Net?.fetch) return [];
        const query = new URLSearchParams({track_name:song,artist_name:artist});
        if(mode==="signature")query.set("duration",String(Math.round(duration)));
        if(mode==="keywords")query.set("q",`${song} ${artist}`);
        const endpoint=mode==="signature"?"get":"search";
        const res = await BdApi.Net.fetch("https://lrclib.net/api/"+endpoint+"?"+query,
            {timeout:6500,redirect:"error",credentials:"omit",headers:{"User-Agent":"Musicord/2.7.1"}});
        if(res.status===429)throw Error("LRCLIB rate limit");
        if(!res.ok)return [];
        const data=await res.json();
        return Array.isArray(data)?data:mode==="signature"&&data?[data]:[];
    }
};
const activityPrefs = {
    only: value => value === undefined ? BdApi.Data.load(NAME, "musicOnly") : BdApi.Data.save(NAME, "musicOnly", value),
    store: () => BdApi.Webpack.getStore("LocalActivityStore"),
    after: (store,key,select) => BdApi.Patcher.after("MusicordPrivacy",store,key,(_,args,result)=>select(result)),
    read: () => BdApi.Data.load(NAME, "showListening") === true,
    write: value => BdApi.Data.save(NAME, "showListening", value),
    sharing: () => BdApi.Webpack?.getStore?.("UserSettingsProtoStore")?.settings?.status?.showCurrentGame,
    asset: async url => {
        const w = BdApi.Webpack;
        const resolve = w.getModule(w.Filters.byStrings('.startsWith("http:")', '.dispatch({'), {searchExports:true});
        return (await resolve?.("0", [url]))?.[0];
    },
    dispatcher: () => {
        const w = BdApi.Webpack;
        // Recent Discord builds expose FluxDispatcher as a nested export.
        const valid = d => typeof d?.dispatch === "function" && typeof d?.subscribe === "function"
            && typeof d?.unsubscribe === "function" && typeof d?.register === "function";
        let bus;
        try { bus = w?.getByKeys?.("dispatch", "subscribe", "register", {searchExports:true}); } catch {}
        if (valid(bus)) return bus;
        try { bus = w?.getStore?.("PresenceStore")?._dispatcher; } catch {}
        return valid(bus) ? bus : null;
    }
};
const STALE_AFTER = 6500;
const MUSICORD_AD_MARK = "M170 897 200 687 332 644 297 897ZM335 897 398 452 536 407 469 897ZM518 897 566 552 697 597 650 897ZM697 897 771 382 914 336 830 897ZM880 897 923 605 1068 644 1025 897Z";
const MUSICORD_AD_COVER = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1254 1254"><path fill="#000" d="M0 0h1254v1254H0z"/><path fill="#fff" d="'+MUSICORD_AD_MARK+'"/></svg>');
const MUSICORD_DOWNLOAD_URL="https://musicord.lil0ri.com/";
const MUSICORD_ACTIVITY_AD_ART=MUSICORD_DOWNLOAD_URL+"logo.png";
function openTrackPage(url){
    try{
        if(typeof VencordNative!=="undefined"&&typeof VencordNative.native?.openExternal==="function"){
            VencordNative.native.openExternal(url)?.catch?.(()=>BdApi.UI.showToast("곡 페이지를 열지 못했어요.",{type:"error"}));
        }else window.open(url,"_blank","noopener,noreferrer");
    }catch{BdApi.UI.showToast("곡 페이지를 열지 못했어요.",{type:"error"});}
}
const SESSION_FILE = /^state-([a-f0-9]{32})\.json$/;
const CATALOG_TABS = [["queue", "다음 재생"], ["playlists", "내 플레이리스트"], ["likes", "좋아요"]];
const buttonIcons = {
    copy: [""],
    shuffle: [""],
    previous: [""],
    toggle: ["", ""],
    next: [""],
    repeat: ["", ""],
    volume: ["", "", "", ""]
};

function playerStyle(BDFDB) {
    return `
        @font-face {
        	font-family: glue1-spoticon;
        	src: url("https://mwittrien.github.io/BetterDiscordAddons/Plugins/SpotifyControls/_res/spoticon.ttf") format("truetype");
        	font-weight: 400;
        	font-style: normal
        }
        :root {
        	--SC-spotify-green: ${BDFDB.DiscordConstants.Colors.SPOTIFY || "#1db954"};
        }
        ${BDFDB.dotCN.channelpanels} {
        	display: flex;
        	flex-direction: column;
        }
        ${BDFDB.dotCN.accountinfoquestmask} {
        	order: -2;
        }
        ${BDFDB.dotCN._spotifycontrolscontainer} {
        	display: flex;
        	flex-direction: column;
        	justify-content: center;
        	min-height: 52px;
        	border-bottom: 1px solid var(--background-modifier-accent);
        	border-radius: var(--radius-sm) var(--radius-sm) 0 0;
        	padding: 0 8px;
        	box-sizing: border-box;
        	overflow: hidden;
        	order: -1;
        }
        ${BDFDB.dotCN.themelight + BDFDB.dotCNS.themecustombackground + BDFDB.dotCN._spotifycontrolscontainer} {
        	background: var(--bg-overlay-3);
        }
        ${BDFDB.dotCN.themedark + BDFDB.dotCNS.themecustombackground + BDFDB.dotCN._spotifycontrolscontainer} {
        	background: var(--bg-overlay-1);
        }
        ${BDFDB.dotCN._spotifycontrolscontainer + BDFDB.dotCN._spotifycontrolscontainerwithtimeline} {
        	padding-top: 8px;
        }
        ${BDFDB.dotCN._spotifycontrolscontainerinner} {
        	display: flex;
        	align-items: center;
        	font-size: 14px;
        	width: 100%;
        }
        ${BDFDB.dotCN._spotifycontrolstimeline} {
        	margin: 6px 0 4px 0;
        }
        ${BDFDB.dotCN._spotifycontrolsbar} {
        	--bar-size: 4px;
        	--grabber-size: 12px;
        	position: relative;
        	border-radius: 2px;
        	background-color: rgba(79, 84, 92, 0.16);
        	height: var(--bar-size);
        	margin-bottom: 4px;
        }
        ${BDFDB.dotCN._spotifycontrolsbarfill} {
        	border-radius: 2px;
        	height: 100%;
        	min-width: 4px;
        	border-radius: 2px;
        	background: var(--text-subtle);
        }
        ${BDFDB.dotCN._spotifycontrolsbartext} {
        	display: flex;
        	align-items: center;
        	justify-content: space-between;
        }
        ${BDFDB.dotCN._spotifycontrolscoverwrapper} {
        	position: relative;
        	width: 32px;
        	min-width: 32px;
        	height: 32px;
        	min-height: 32px;
        	margin-right: 8px;
        	border-radius: 4px;
        	overflow: hidden;
        }
        ${BDFDB.dotCN._spotifycontrolscover} {
        	display: block;
        	width: 100%;
        	height: 100%;
        	color: var(--text-strong);
        	object-fit: cover;
        }
        ${BDFDB.dotCN._spotifycontrolscovermaximizer} {
        	visibility: hidden;
        	position: absolute;
        	background-color: rgba(0, 0, 0, 0.5);
        	color: rgba(255, 255, 255, 0.5);
        	top: 0;
        	right: 0;
        	border-radius: 50%;
        	width: 12px;
        	height: 12px;
        	padding: 3px;
        	transform: rotate(90deg);
        	pointer-events: none;
        }
        ${BDFDB.dotCN._spotifycontrolscoverwrapper}:hover ${BDFDB.dotCN._spotifycontrolscovermaximizer} {
        	visibility: visible;
        }
        ${BDFDB.dotCN._spotifycontrolsactivitybutton} {
        	visibility: hidden;
        	position: absolute;
        	background-color: rgba(0, 0, 0, 0.5);
        	color: rgba(255, 255, 255, 0.5);
        	border-radius: 50%;
        	bottom: 4px;
        	right: 4px;
        	width: 22px;
        	height: 22px;
        	padding: 5px;
        }
        ${BDFDB.dotCN._spotifycontrolsactivitybutton}:hover {
        	color: rgb(255, 255, 255);
        }
        ${BDFDB.dotCN._spotifycontrolscoverwrapper}:hover ${BDFDB.dotCN._spotifycontrolsactivitybutton} {
        	visibility: visible;
        }
        ${BDFDB.dotCN._spotifycontrolsdetails} {
        	flex-grow: 1;
        	margin-right: 4px;
        	min-width: 0;
        	user-select: text;
        }
        ${BDFDB.dotCN._spotifycontrolssong} {
        	font-weight: 500;
        	color: var(--text-strong);
        }
        ${BDFDB.dotCN._spotifycontrolsinterpret} {
        	font-weight: 300;
        	color: var(--text-subtle);
        	white-space: nowrap;
        	text-overflow: ellipsis;
        	overflow: hidden;
        	line-height: 13px;
        }
        ${BDFDB.dotCN._spotifycontrolsvolumeslider} {
        	height: 12px;
        	width: 140px;
        	margin: 5px;
        }
        ${BDFDB.dotCNS._spotifycontrolscontainer + BDFDB.dotCN.accountinfobuttondisabled} {
        	cursor: no-drop;
        }
        ${BDFDB.dotCNS._spotifycontrolscontainer + BDFDB.dotCNS.accountinfobutton + BDFDB.dotCN.buttoncontents} {
        	font-family: glue1-spoticon !important;
        }
        ${BDFDB.dotCNS._spotifycontrolscontainer + BDFDB.dotCN.accountinfobutton + BDFDB.dotCN._spotifycontrolsbuttonactive} {
        	color: var(--SC-spotify-green) !important;
        }
        ${BDFDB.dotCN._spotifycontrolscontainer + BDFDB.dotCN._spotifycontrolscontainermaximized} {
        	padding-top: 0;
        }
        ${BDFDB.dotCN._spotifycontrolscontainer + BDFDB.dotCNS._spotifycontrolscontainermaximized + BDFDB.dotCN._spotifycontrolscontainerinner} {
        	flex-direction: column;
        }
        ${BDFDB.dotCN._spotifycontrolscontainer + BDFDB.dotCNS._spotifycontrolscontainermaximized + BDFDB.dotCN._spotifycontrolsdetails} {
        	margin: 0 0 4px 0;
        	width: 100%;
        	text-align: center;
        }
        ${BDFDB.dotCN._spotifycontrolscontainer + BDFDB.dotCNS._spotifycontrolscontainermaximized + BDFDB.dotCN._spotifycontrolscoverwrapper} {
        	width: calc(100% + 16px);
        	height: 100%;
        	margin: 0 0 8px 0;
        	border-radius: 0;
        }
        ${BDFDB.dotCN._spotifycontrolscontainer + BDFDB.dotCNS._spotifycontrolscontainermaximized + BDFDB.dotCN._spotifycontrolscovermaximizer} {
        	top: 4px;
        	right: 4px;
        	width: 22px;
        	height: 22px;
        	padding: 5px;
        	transform: rotate(-90deg);
        }
        ${BDFDB.dotCN._spotifycontrolssettingsicon} {
        	margin: 4px;
        	font-size: 16px;
        	font-family: glue1-spoticon !important;
        }
        ${BDFDB.dotCN._spotifycontrolssettingslabel} {
        	margin-left: 10px;
        }

        .soundcloud-controls {
            --SC-spotify-green: var(--soundcloud-controls-accent, ${BDFDB.DiscordConstants.Colors.SPOTIFY || "#1db954"});
            --sc-motion: cubic-bezier(.2, .75, .25, 1);
            --sc-control-size: var(--soundcloud-controls-control-size, 32px);
            flex: none;
            animation: sc-player-in 170ms var(--sc-motion) backwards;
        }
        /* Discord measures the section to size both sidebar lists. Keep the
           overlay out of that measurement and let the lists receive input. */
        section:is([class*="panels_"],[class*="panels-"]):has(> .sc-player-host > .sc-live-lyrics:not([hidden])) {
            overflow:visible!important;
            contain:none!important;
        }
        .sc-live-lyrics {
            position:absolute; bottom:100%; left:0; z-index:1; width:100%; min-width:0;
            pointer-events:none!important; user-select:none; -webkit-app-region:no-drag;
            height:96px; padding:0; box-sizing:border-box; overflow:hidden;
            color:#fff!important; background:transparent!important; text-align:center;
            opacity:1!important; filter:none!important; isolation:isolate;
            font:700 16px/20px "Noto Sans KR","Malgun Gothic",sans-serif;
            transform:translateY(0); clip-path:inset(0 0 0 0); visibility:visible;
            transition:transform 420ms cubic-bezier(.22,.65,.3,1),clip-path 420ms cubic-bezier(.22,.65,.3,1),opacity 380ms ease-out,visibility 0ms;
        }
        .sc-live-lyrics.sc-paused {
            transform:translateY(72%); clip-path:inset(0 0 72% 0); opacity:0!important;
            visibility:hidden; transition:transform 440ms cubic-bezier(.35,.08,.3,1),clip-path 440ms cubic-bezier(.35,.08,.3,1),opacity 440ms cubic-bezier(.55,.02,.68,.95),visibility 0ms 440ms;
        }
        @media (prefers-reduced-motion:reduce) {
            .sc-live-lyrics,.sc-live-lyrics.sc-paused {transition:none!important;}
        }
        .sc-live-lyrics::before {
            content:""; position:absolute; inset:3px 5px; z-index:0;
            background:rgba(48,48,52,.68); border-radius:8px;
            pointer-events:none;
        }
        .sc-live-lyrics,.sc-live-lyrics .sc-line {
            color:#fff!important; -webkit-text-fill-color:#fff!important; -webkit-text-stroke:0!important;
            mask-image:none!important;
            text-shadow:none!important; box-shadow:none!important;
        }
        .sc-live-lyrics[hidden] {display:none!important}
        .sc-live-lyrics .sc-line {
            position:absolute; z-index:1; left:8px; right:8px; top:50%; display:-webkit-box;
            transform:translateY(-50%); color:white!important; background:transparent!important;
            opacity:1; filter:none;
            -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; overflow-wrap:anywhere;
            font:inherit; font-size:var(--sc-current-size,16px);
            letter-spacing:.5px; word-spacing:1px; word-break:keep-all; text-wrap:pretty;
            pointer-events:none!important; transform-origin:center;
        }
        .sc-live-lyrics .sc-line[data-slot="-1"],.sc-live-lyrics .sc-line[data-slot="1"] {
            font-size:13px; font-weight:500; -webkit-line-clamp:1;
            opacity:.62; filter:blur(.28px);
        }
        .sc-live-lyrics .sc-line[data-slot="-1"] {transform:translateY(calc(-50% - 32px))}
        .sc-live-lyrics .sc-line[data-slot="1"] {transform:translateY(calc(-50% + 32px))}
        .sc-live-lyrics .sc-line[data-slot="0"]:not([aria-hidden]) {z-index:2}
        .sc-live-lyrics.sc-plain:focus-visible {outline:1px solid #fff6;outline-offset:-2px}
        .soundcloud-controls .sc-cover-button {
            cursor: pointer;
            flex-shrink: 0;
            width: 32px;
            height: auto;
            min-height: 0;
            aspect-ratio: 1;
            transition: none;
        }
        .soundcloud-controls${BDFDB.dotCN._spotifycontrolscontainermaximized} .sc-cover-button {
            width: calc(100% + 16px);
            height: auto;
            border-radius: var(--radius-sm, 4px);
        }
        .soundcloud-controls .sc-cover-button ${BDFDB.dotCN._spotifycontrolscover} {
            position: absolute;
            inset: 0;
        }
        .sc-cover-motion {
            position: fixed;
            inset: 0 auto auto 0;
            z-index: 1001;
            overflow: clip;
            contain: strict; transform-origin: 0 0; will-change: transform, clip-path;
            pointer-events: none;
        }
        .sc-cover-motion > :is(img, svg) { display: block; width: 100%; height: 100%; object-fit: cover; }
        .soundcloud-controls[data-sc-panel-moving] {
            position: relative;
            flex-shrink: 0;
            justify-content: flex-end;
        }
        .soundcloud-controls[data-sc-panel-moving] > ${BDFDB.dotCN._spotifycontrolscontainerinner} {
            flex-shrink: 0;
        }
        .soundcloud-controls .sc-lower-snapshot {
            position: absolute;
            inset: 0;
            z-index: 1;
            pointer-events: none;
        }
        .soundcloud-controls .sc-transport {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            flex: 0 0 auto;
            width: min(100%, calc(3 * var(--sc-control-size)));
            align-items: center;
        }
        .soundcloud-controls${BDFDB.dotCN._spotifycontrolscontainermaximized} .sc-transport {
            grid-template-columns: repeat(7, minmax(0, 1fr));
            width: min(100%, calc(7 * var(--sc-control-size)));
        }
        .soundcloud-controls .sc-action {
            box-sizing: border-box;
            width: 100%;
            min-width: 0;
            block-size: var(--sc-control-size);
            min-block-size: 0;
            transform: none;
            translate: none;
            scale: none;
            transition: background-color 130ms ease, color 130ms ease;
        }
        .soundcloud-controls .sc-glyph {
            display: inline-grid;
            place-items: center;
            width: 1.25em;
            line-height: 1;
            font-family: glue1-spoticon !important;
        }
        .soundcloud-controls .sc-cover-button { margin: 0 12px 0 0 !important; }
        .soundcloud-controls .sc-cover-button[aria-expanded=true] { margin: 0 0 14px !important; }
        .soundcloud-controls .sc-track-details { flex: 1 1 0; min-inline-size: 0; }
        .soundcloud-controls${BDFDB.dotCN._spotifycontrolscontainermaximized} .sc-track-details { flex: 0 0 auto; }
        .soundcloud-controls .sc-track-title,
        .soundcloud-controls .sc-track-artist {
            line-height: 1.4;
            min-block-size: calc(1.4em + 2px);
            max-block-size: none;
        }
        .soundcloud-controls .sc-track-line {
            display: block;
            overflow: hidden;
            white-space: nowrap;
            padding-block: 1px;
            line-height: inherit;
        }
        .soundcloud-controls .sc-track-line > span {
            display: block;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .soundcloud-controls .sc-track-line[data-sc-scrolling] > span { width: max-content; }
        .soundcloud-controls .sc-track-link { display:block; color:inherit; text-decoration:none; }
        .soundcloud-controls .sc-track-link:hover,
        .soundcloud-controls .sc-track-link:focus-visible { text-decoration:underline; }
        .soundcloud-controls ${BDFDB.dotCN._spotifycontrolsbartext} { position: relative; font-variant-numeric: tabular-nums; }
        .soundcloud-controls .sc-catalog-anchor {
            position: absolute;
            left: calc(50% - 13px);
            top: calc(50% - 8px);
        }
        .soundcloud-controls .sc-catalog-trigger {
            display: grid;
            place-items: center;
            width: 26px;
            height: 16px;
            padding: 0;
            border: 0;
            border-radius: var(--radius-sm, 4px);
            color: var(--interactive-normal, var(--icon-default));
            background: transparent;
            cursor: pointer;
        }
        .soundcloud-controls .sc-catalog-trigger:hover,
        .soundcloud-controls .sc-catalog-trigger[aria-expanded="true"] {
            color: var(--interactive-hover, var(--text-strong));
            background: var(--background-modifier-hover, var(--background-mod-muted));
        }
        .soundcloud-controls .sc-timeline { flex-shrink: 0; container-type: inline-size; }
        .soundcloud-controls .sc-progress-fill {
            width: 100%;
            min-width: 0;
            transform: scaleX(0); will-change: transform;
            transform-origin: left center;
        }
        .soundcloud-controls .sc-playback-track {
            position:relative; isolation:isolate; border-radius:999px;
            height:4px; margin-bottom:5px; background:color-mix(in srgb,currentColor 16%,transparent);
        }
        .soundcloud-controls .sc-playback-track > .sc-progress-fill {
            height:100%; width:100%; border-radius:999px; pointer-events:none;
            background: var(--text-subtle,var(--interactive-normal,currentColor)); transition: background-color 140ms ease;
        }
        .soundcloud-controls .sc-playback-track[role="slider"]::after {
            content:"";position:absolute;inset:-4px 0;background:transparent;
        }
        .soundcloud-controls .sc-playback-track[role="slider"] { touch-action:none; user-select:none; }
        .soundcloud-controls .sc-playback-track[data-dragging] { cursor:grabbing; }
        .soundcloud-controls .sc-progress-thumb {
            position:absolute; inset:0; transform:translateX(-100%);
            pointer-events:none; will-change:transform; z-index:1;
        }
        .soundcloud-controls .sc-progress-thumb::after {
            content:""; position:absolute; right:0; top:50%; width:9px; height:9px;
            border-radius:50%; background:#fff; transform:translate(50%,-50%);
            transition:scale 120ms ease;
        }
        .soundcloud-controls .sc-playback-track[data-dragging] .sc-progress-thumb::after { scale:1.18; }
        .soundcloud-controls .sc-playback-track[role="slider"]:is(:hover,:focus-visible,[data-dragging]) > .sc-progress-fill {
            background:var(--SC-spotify-green);
        }
        .soundcloud-controls [role="slider"] { cursor: pointer; }
        .soundcloud-controls :is([role="slider"], button):focus-visible {
            outline: 2px solid var(--focus-primary, var(--SC-spotify-green));
            outline-offset: 2px;
        }

        @keyframes sc-player-in {
            from { opacity: 0; }
            to { opacity: 1; }
        }
        .sc-control-tooltip { animation: sc-popup-in 170ms cubic-bezier(.2, .7, .3, 1) backwards; }
        .soundcloud-controls .sc-volume { position: relative; min-width: 0; z-index: 2; }
        .soundcloud-controls .sc-volume-compact { position: absolute; right: 0; top: calc(50% - 10px); width: 24px; }
        .soundcloud-controls .sc-volume-compact .sc-action { block-size: 20px; font-size: 13px; }
        .soundcloud-controls .sc-volume-slider {
            position: absolute; top: 50%; right: 100%; transform: translateY(-50%);
            box-sizing: border-box; width: 600%; height: var(--sc-control-size);
            visibility: hidden; overflow: clip; transition: visibility 0s 190ms;
            pointer-events: none;
        }
        .soundcloud-controls .sc-volume-compact .sc-volume-slider {
            width: calc(100cqw - 24px); height: 20px;
        }
        .soundcloud-controls .sc-volume-strip {
            box-sizing: border-box; width: 100%; height: 100%;
            display: flex; align-items: center; gap: 8px; padding: 0 8px;
            color: var(--interactive-normal, var(--icon-default, currentColor));
            font: 12px var(--font-primary, sans-serif); font-variant-numeric: tabular-nums;
            opacity: 0; transform: translate3d(100%,0,0);
            transition: transform 165ms var(--sc-motion), opacity 110ms ease;
        }
        .soundcloud-controls .sc-volume-compact .sc-volume-strip {
            font-size: 11px; gap: 7px; padding: 0 7px 0 4px;
        }
        .soundcloud-controls .sc-volume:is(:hover:not([data-dismissed]), :has(:focus-visible), [data-dragging]) .sc-volume-slider {
            visibility: visible; pointer-events: auto; transition-delay: 0s;
        }
        .soundcloud-controls .sc-volume:is(:hover:not([data-dismissed]), :has(:focus-visible), [data-dragging]) .sc-volume-strip {
            opacity: 1; transform: translate3d(0,0,0);
            transition: transform 175ms var(--sc-motion) 30ms, opacity 105ms ease 40ms;
        }
        .soundcloud-controls .sc-time-row:has(> .sc-volume-compact) {
            min-height:20px; box-sizing:border-box; padding-right:29px;
        }
        .soundcloud-controls .sc-time-row:has(> .sc-volume-compact) > .sc-catalog-anchor { left:calc(50% - 26px); }
        .soundcloud-controls .sc-volume-slider { z-index:5; }
        .soundcloud-controls .sc-volume-strip {
            border-radius:6px;
            background:color-mix(in srgb,var(--background-mod-subtle,transparent) 64%,transparent);
        }
        .soundcloud-controls :is(.sc-transport,.sc-time-row):has(> .sc-volume) > :not(.sc-volume) {
            transition: opacity 110ms ease 155ms, visibility 0s 145ms, background-color 130ms ease, color 130ms ease;
        }
        .soundcloud-controls :is(.sc-transport,.sc-time-row):has(> .sc-volume:is(:hover:not([data-dismissed]), :has(:focus-visible), [data-dragging])) > :not(.sc-volume) {
            opacity:0!important; visibility:hidden!important; pointer-events:none!important;
            transition:opacity 40ms ease,visibility 0s 40ms!important;
        }
        .soundcloud-controls .sc-volume-slider input {
            appearance: none; min-width: 0; width: 0; flex: 1 1 0; height: 100%;
            margin: 0; padding: 0; border: 0; background: transparent; cursor: pointer;
            color: var(--text-subtle, var(--interactive-normal, currentColor));
            border-radius: var(--radius-sm, 4px);
        }
        .soundcloud-controls .sc-volume-slider input:is(:hover, :focus-visible, :active) { color: var(--SC-spotify-green); }
        .soundcloud-controls .sc-volume-slider input::-webkit-slider-runnable-track {
            height: 4px; border-radius: 2px;
            background: linear-gradient(to right, currentColor var(--sc-level), var(--background-mod-strong, #8885) var(--sc-level));
        }
        .soundcloud-controls .sc-volume-slider input::-webkit-slider-thumb {
            appearance: none; width: 10px; height: 10px; margin-top: -3px;
            border-radius: 50%; border: none; background: var(--text-strong, #fff);
            transition: transform 110ms ease;
        }
        .soundcloud-controls .sc-volume-slider input:active::-webkit-slider-thumb { transform: scale(1.15); }
        .soundcloud-controls .sc-volume-slider output { min-width: 3.4em; text-align: right; color: inherit; font: inherit; }
        .soundcloud-controls .sc-drawer {
            display:none; flex:none; overflow:clip;
        }
        .soundcloud-controls .sc-drawer.is-open { display:block; }
        .soundcloud-controls .sc-drawer[aria-hidden=true] { pointer-events:none; }
        .sc-drawer > div { min-height: 0; overflow: hidden; }
        .soundcloud-controls .sc-action:active { background: var(--background-modifier-active, #8884); }
        .soundcloud-controls .sc-repeat-unavailable { display:grid; place-items:center; min-width:0; }
        @keyframes sc-popup-in {
            from { opacity: 0; translate: 0 4px; }
            to { opacity: 1; translate: 0 0; }
        }
        .sc-catalog-popout {
            box-sizing: border-box;
            width: 100%;
            grid-template-columns: minmax(0, 1fr);
            display: grid;
            gap: 8px;
            padding: 7px 0;
            border-top: 1px solid var(--border-subtle, var(--background-modifier-accent));
            color: var(--text-normal, var(--text-default, CanvasText));
        }
        .sc-catalog-popout button {
            font: inherit;
            text-align: left;
            color: inherit;
            border: 0;
            background: transparent;
            border-radius: var(--radius-sm, 4px);
            cursor: pointer;
        }
        .sc-catalog-popout button:disabled { cursor: default; opacity: .6; }
        .sc-catalog-popout button:hover:not(:disabled) {
            background: var(--background-modifier-hover, var(--background-mod-muted));
        }
        .sc-catalog-popout :is(button, input):focus-visible {
            outline: 2px solid var(--focus-primary, var(--text-brand, #5865f2));
            outline-offset: 1px;
        }
        .sc-source-head {display:flex;align-items:center;justify-content:space-between;font-size:13px;font-weight:600;min-height:26px;padding:0 3px;container-type:inline-size}
        .sc-source-head button,.sc-source-back {padding:6px 8px;font-size:12px!important;}
        .soundcloud-controls .sc-source-head button { padding-inline:5px; white-space:nowrap; }
        .sc-source-head .sc-brand-toggle { display:flex; align-items:center; gap:5px; min-width:0; }
        .sc-brand-toggle span { overflow:hidden; text-overflow:ellipsis; }
        .sc-brand-toggle .sc-brand-mark {width:12px; height:12px; transform:rotate(90deg)}
        @container (max-width:267px) {
            .soundcloud-controls .sc-source-head button {padding-inline:2px}
            .sc-source-head .sc-brand-toggle {gap:3px}
            .sc-brand-toggle .sc-brand-mark {display:none}
        }
        @container (max-width:228px) {
            .sc-brand-toggle span {display:none}
            .sc-brand-toggle .sc-brand-mark {display:block}
        }
        .soundcloud-controls .sc-listening { display:flex; align-items:center; gap:6px; }
        .sc-listening > span {
            width:24px; height:14px; border-radius:10px; position:relative;
            background:color-mix(in srgb,currentColor 35%,transparent); transition:background-color 150ms ease;
        }
        .sc-listening > span::before {
            content:""; position:absolute; left:2px; top:2px; width:10px; height:10px; border-radius:50%;
            background:white; transition:transform 170ms var(--sc-motion);
        }
        .sc-listening[aria-checked=true] > span { background:var(--control-brand-foreground,var(--brand-500,#5865f2)); }
        .sc-listening[aria-checked=true] > span::before { transform:translateX(10px); }
        .soundcloud-controls .sc-only-row {
            display:grid; grid-template-columns:70px max-content minmax(0,1fr);
            align-items:center; gap:4px; min-width:0; padding-inline:3px;
            container-type:inline-size;
        }
        .sc-only-row > button {box-sizing:border-box; padding:5px 3px;font-size:12px!important;font-weight:600!important;white-space:nowrap;}
        .sc-only-row > button:first-child {width:100%; min-width:0; height:28px; text-align:left; letter-spacing:-.2px;}
        .sc-only-row > details:not([open]) {justify-self:end; min-width:0; padding:3px 2px; white-space:nowrap; background:none;color:var(--text-muted,var(--text-subtle));font-size:11px;}
        .sc-only-row > :is(details[open],div) {grid-column:1 / -1;}
        .sc-only-row .sc-help-short {display:none}
        @container (max-width:298px) {
            .sc-only-row details:not([open]) .sc-help-long {display:none}
            .sc-only-row details:not([open]) .sc-help-short {display:inline}
        }
        @container (max-width:240px) {
            .sc-only-row > details:not([open]) {grid-column:1 / -1;justify-self:start}
        }
        .soundcloud-controls .sc-activity-help {
            padding:8px 10px; border-radius:var(--radius-sm,6px);
            background:var(--background-mod-subtle,#8882); color:var(--text-normal,var(--text-default));
            font:12px/1.5 var(--font-primary,sans-serif); word-break:keep-all;
            animation:sc-arrive 150ms var(--sc-motion);
        }
        .sc-activity-help > div {display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:3px}
        .sc-activity-help button {padding:3px 6px;background:var(--background-mod-strong,#8884);font-weight:600;}
        .sc-activity-help summary {cursor:pointer;font-weight:600}
        .sc-activity-help[open] summary {margin-bottom:4px}
        .soundcloud-controls .sc-transport .sc-action[aria-pressed=true] { color:var(--SC-spotify-green) !important; }
        .soundcloud-controls .sc-service {
            display:flex; align-items:center; gap:11px; padding:9px 10px; min-height:40px;
            font-size:14px!important; font-weight:600!important; border-radius:var(--radius-sm,7px);
        }
        .sc-brand-icon,.sc-brand-mark {display:block;flex:none;pointer-events:none}
        .sc-brand-mark {margin-left:auto;color:var(--text-muted,var(--text-subtle,currentColor))}
        .sc-service[aria-pressed="true"] {
            background-color:var(--background-mod-selected,var(--background-modifier-selected,#8883));
            color:var(--text-strong,inherit);
        }
        .sc-service[aria-pressed="true"] .sc-brand-mark {color:currentColor}
        @media (prefers-reduced-motion:no-preference) {
            .soundcloud-controls .sc-services {animation:sc-select-in 205ms var(--sc-motion)}
            .soundcloud-controls .sc-platform-view {animation:sc-platform-in 230ms var(--sc-motion)}
            .sc-service {animation:sc-row-in 245ms var(--sc-motion) var(--sc-delay) backwards}
            .sc-brand-icon,.sc-brand-mark {transition:transform 190ms var(--sc-motion)}
            .sc-service:is(:hover,:focus-visible) .sc-brand-icon {transform:scale(1.12)}
            .sc-service:active .sc-brand-icon {transform:scale(.89)}
            .sc-service[aria-pressed="false"]:is(:hover,:focus-visible) .sc-brand-mark {transform:translateX(2px)}
            .sc-service[aria-pressed="true"] .sc-brand-mark path {
                stroke-dasharray:1;
                animation:sc-check-in 245ms var(--sc-motion) var(--sc-delay) backwards;
            }
            .sc-brand-toggle .sc-brand-icon {animation:sc-brand-land 310ms var(--sc-motion)}
            .sc-services[aria-busy="true"] .sc-service[aria-pressed="false"] {opacity:.52}
            .sc-service[aria-busy="true"] .sc-brand-icon {animation:sc-brand-land 280ms var(--sc-motion)}
        }
        @keyframes sc-select-in {from {opacity:0;transform:translateX(10px)}}
        @keyframes sc-platform-in {from {opacity:0;transform:translateX(-12px)}}
        @keyframes sc-row-in {from {opacity:0;transform:translateX(9px)}}
        @keyframes sc-check-in {from {stroke-dashoffset:1} to {stroke-dashoffset:0}}
        @keyframes sc-brand-land {
            0% {transform:scale(.66) rotate(-12deg)}
            62% {transform:scale(1.09) rotate(2deg)}
            100% {transform:scale(1) rotate(0)}
        }
        .sc-catalog-tabs { display: grid; grid-template-columns: 1fr 1.6fr .86fr; gap: 2px; }
        .sc-catalog-tabs button {
            padding: 8px 2px;
            text-align: center;
            white-space: nowrap;
            font-size: 12px;
            font-weight: 600;
        }
        .sc-catalog-tabs [aria-selected="true"] {
            color: var(--interactive-active, var(--text-strong));
            background: var(--background-modifier-selected, var(--background-mod-strong));
        }
        .soundcloud-controls .sc-catalog-search {
            appearance: none;
            box-sizing: border-box;
            width: 100%;
            min-width: 0;
            height: 34px;
            padding: 0 9px;
            border: 1px solid var(--input-border, var(--border-subtle, transparent));
            border-radius: var(--radius-sm, 4px);
            background: var(--background-mod-subtle, rgba(120,120,130,.22)) !important;
            color: var(--text-normal, var(--text-default, inherit)) !important;
            font: inherit;
            font-size: 13px;
        }
        .sc-catalog-search::placeholder { color: var(--text-muted, var(--text-subtle, inherit)); }
        .sc-catalog-searchbar { display: flex; align-items: center; gap: 5px; min-width: 0; }
        .sc-catalog-searchbar button { flex: none; width: 30px; height: 34px; text-align: center; }
        .sc-catalog-rows { height: clamp(70px, 100vh - 700px, 190px); overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; }
        .soundcloud-controls .sc-catalog-rows {
            scrollbar-gutter:stable; scrollbar-width:auto!important; scrollbar-color:auto!important;
            --sc-scroll-ink:var(--interactive-normal,var(--text-normal,var(--text-default,currentColor)));
        }
        .soundcloud-controls .sc-catalog-rows::-webkit-scrollbar {
            width:7px!important; height:0!important; background:transparent!important;
        }
        .soundcloud-controls .sc-catalog-rows::-webkit-scrollbar-button {
            display:none!important; width:0!important; height:0!important;
        }
        .soundcloud-controls .sc-catalog-rows::-webkit-scrollbar-track,
        .soundcloud-controls .sc-catalog-rows::-webkit-scrollbar-track-piece,
        .soundcloud-controls .sc-catalog-rows::-webkit-scrollbar-corner {
            background:transparent!important; border:none!important; box-shadow:none!important;
        }
        .soundcloud-controls .sc-catalog-rows::-webkit-scrollbar-thumb {
            border:1px solid transparent!important; border-radius:999px!important; min-height:22px;
            background:color-mix(in srgb,var(--sc-scroll-ink) 34%,transparent) padding-box!important;
            box-shadow:none!important;
        }
        .soundcloud-controls .sc-catalog-rows::-webkit-scrollbar-thumb:hover {
            background:color-mix(in srgb,var(--sc-scroll-ink) 60%,transparent) padding-box!important;
        }
        .sc-catalog-rows button { box-sizing: border-box; }
        .soundcloud-controls .sc-cover-button[aria-expanded="true"] { max-width: max(80px, 100vh - 525px); }
        .sc-catalog-rows button { display: block; width: 100%; padding: 6px 8px; }
        .sc-catalog-rows button.sc-entry {
            display: grid; grid-template-columns: 36px minmax(0, 1fr);
            align-items: center; gap: 10px; padding: 5px 6px; content-visibility:auto; contain-intrinsic-block-size:auto 36px;
        }
        .sc-entry-art {
            width: 36px; height: 36px; position: relative; display: grid; place-items: center;
            border-radius: var(--radius-sm, 5px); overflow: hidden;
            color: var(--text-subtle, currentColor); background: var(--background-mod-subtle, #8883);
        }
        .sc-entry-art img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
        .sc-entry-art img[hidden] { display:none!important; } .sc-entry-art img:not([hidden]) { animation: sc-player-in 135ms ease-out; }
        .sc-catalog-rows :is(.sc-catalog-title, .sc-catalog-artist) {
            display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        }
        .sc-catalog-title { color: var(--text-strong, inherit); font-size: 13px; font-weight: 600; line-height: 1.35; }
        .sc-catalog-artist, .sc-catalog-status { color: var(--text-muted, var(--text-subtle)); font-size: 12px; line-height: 1.35; }
        .sc-catalog-status { min-height: 17px; margin: 0 3px; }
        .sc-catalog-popout > .sc-catalog-status {
            height: 17px;
            overflow: hidden;
            white-space: nowrap;
            text-overflow: ellipsis;
            line-height: 17px;
        }
        .sc-catalog-empty { padding: 16px 8px; }
        .sc-catalog-more { margin-top: 4px; color: var(--text-link, inherit); font-size: 12px; }
        @keyframes sc-arrive {
            from { opacity: 0; transform: translateY(5px); }
            to { opacity: 1; transform: none; }
        }
        @keyframes sc-icon-in {
            from { opacity: .4; transform: scale(.78); }
            to { opacity: 1; transform: none; }
        }
        .soundcloud-controls .sc-track-details,
        .soundcloud-controls .sc-catalog-popout:not(.sc-services,.sc-platform-view),
        .soundcloud-controls .sc-catalog-status:not(:empty) {
            animation: sc-arrive 170ms var(--sc-motion);
        }
        .soundcloud-controls .sc-catalog-rows,
        .soundcloud-controls .sc-progress-fill {
            animation: sc-player-in 150ms ease-out;
        }
        .soundcloud-controls .sc-glyph {
            animation: sc-icon-in 145ms var(--sc-motion);
            transition: scale 115ms var(--sc-motion);
        }
        .soundcloud-controls .sc-action:active:not(:disabled) .sc-glyph { scale: .84; }
        .soundcloud-controls .sc-lower-snapshot * { animation: none !important; }
        .soundcloud-controls :is(.sc-catalog-trigger,.sc-catalog-popout button,.sc-catalog-search) {
            transition: background-color 140ms ease, color 140ms ease, opacity 130ms ease, border-color 140ms ease;
        }
        .soundcloud-controls .sc-catalog-trigger svg {
            transition: transform 180ms var(--sc-motion);
        }
        .soundcloud-controls .sc-catalog-trigger[aria-expanded=true] svg { transform: scale(1.12); }
        .soundcloud-controls .sc-cover-button ${BDFDB.dotCN._spotifycontrolscovermaximizer} {
            opacity: 0; transition: opacity 130ms ease, visibility 0s 130ms;
        }
        .soundcloud-controls .sc-cover-button:hover ${BDFDB.dotCN._spotifycontrolscovermaximizer} {
            opacity: 1; transition-delay: 0s;
        }
        @media (prefers-reduced-motion: reduce) {
            .soundcloud-controls, .soundcloud-controls *, .soundcloud-controls *::before, .sc-control-tooltip {
                animation: none !important; transition: none !important;
            }
        }
    `;
}

function formatTime(seconds) {
    const whole = Math.max(0, Math.floor(seconds));
    const hour = Math.floor(whole / 3600);
    const minute = Math.floor(whole / 60) % 60;
    const second = String(whole % 60).padStart(2, "0");
    return hour ? hour + ":" + String(minute).padStart(2, "0") + ":" + second : minute + ":" + second;
}

function positionAt(clock, now) {
    return Math.min(clock.duration, clock.position + (clock.playing ? Math.max(0, now - clock.at) / 1000 * clock.rate : 0));
}

function updateClock(previous, state, now, wallTime) {
    if (!state) return null;
    const {track, receivedAt, session} = state;
    const identity = session + "\n" + (track.url || track.title + "\n" + track.artist);
    const duration = Math.max(0, Number(track.duration) || 0);
    const playing = Boolean(track.playing);
    const sameTrack = previous?.identity === identity && previous.duration === duration;
    if (sameTrack && previous.receivedAt === receivedAt) {
        if (previous.playing === playing) return previous;
        // A local play/pause click reuses the old sample until the service replies.
        return {...previous, playing, position:positionAt(previous, now), at:now, rate:1};
    }

    const age = playing ? Math.max(0, wallTime - receivedAt) / 1000 : 0;
    const sample = Math.max(0, Number(track.position) || 0);
    const sameSample = sameTrack && previous.sample === sample && previous.playing === playing;
    const sampleSince = sameSample ? previous.sampleSince : now;
    const reported = Math.min(duration, sample + age);
    const precise = track.positionPrecise === true || track.service === "YouTube Music";
    let position = reported;
    let rate = 1;
    if (sameTrack && precise && playing) {
        const expected = positionAt(previous, now);
        // A lyric mutation can arrive before the progress input updates.
        // Keep interpolation through repeated samples during that short interval.
        if (sameSample && now-sampleSince<1250 || Math.abs(reported-expected)<.12)position=expected;
    } else if (sameTrack && !precise && (playing || Number.isInteger(sample))) {
        const expected = positionAt(previous, now);
        const difference = reported - expected;
        if (Math.abs(difference) < 1.6) {
            // The web player exposes whole seconds. Correct small differences without rewinding the bar.
            // Catch up after buffering or resume instead of spending many
            // seconds compensating for a late whole-second sample at +8%.
            position = playing ? (difference>.65 ? reported : expected) : Math.max(sample, Math.min(sample + .99, expected));
            if (playing) rate += Math.max(-.08, Math.min(.08, (reported-position) * .15));
        }
    }
    return {identity, duration, receivedAt, playing, position, rate, at: now, sample, sampleSince};
}

function idleState() {
    return {session:"idle",receivedAt:Date.now(),library:false,track:{service:"Musicord",title:"재생 대기 중",artist:"",idle:true,playing:false,volume:0,repeat:"off",duration:0,position:0,controls:{toggle:true}}};
}

function visiblePlayerState(state) {
    if (!state) return "";
    const {title, artist, art, url, duration, playing, repeat, shuffle, controls} = state.track;
    return JSON.stringify([state.track.account,state.track.idle,state.track.advert,state.track.volumeLabel, state.track.service, title, artist, art, url, duration, playing, repeat, shuffle, controls, state.library, state.session]);
}

function trustedUrl(value, validHost) {
    try {
        const url = new URL(value);
        if (url.protocol === "https:" && validHost(url.hostname)) return url.href;
    } catch {}
    return "";
}

function songPage(track) {
    if(!track||track.idle||track.advert)return "";
    try{
        const url=new URL(track.url);
        if(url.protocol!=="https:"||url.username||url.password||url.port)return "";
        if(track.service==="Spotify"&&url.hostname==="open.spotify.com"){
            const id=/^\/(?:intl-[a-z-]+\/)?track\/([A-Za-z0-9]{22})\/?$/i.exec(url.pathname)?.[1];
            return id?url.origin+"/track/"+id:"";
        }
        if(track.service==="YouTube Music"&&url.hostname==="music.youtube.com"&&url.pathname==="/watch"){
            const id=url.searchParams.get("v");
            return /^[\w-]{11}$/.test(id||"")?url.origin+"/watch?v="+id:"";
        }
        if(track.service==="SoundCloud"&&url.hostname==="soundcloud.com"&&/^\/[^/]+\/[^/]+\/?$/.test(url.pathname)&&![...url.searchParams.keys()].some(key=>key.toLowerCase()==="secret_token")){
            const link=url.origin+url.pathname;
            return link.length<=256?link:"";
        }
    }catch{}
    return "";
}

function artworkVariants(source) {
    if (!source) return [];
    if(source.startsWith("data:"))return [source];
    const url = new URL(source);
    if (url.hostname === "i.scdn.co" && !url.search) {
        const album = /^\/image\/ab67616d0000(11eb|4851|1e02|b273)([a-f0-9]{24})$/i.exec(url.pathname);
        if (album && album[1] !== "b273") {
            const sizes = album[1] === "1e02" ? ["b273"] : ["b273","1e02"];
            return [...sizes.map(size => url.origin+"/image/ab67616d0000"+size+album[2]),source];
        }
    }
    const match = /-(?:t(\d+)x(\d+)|tiny|mini|small|badge|crop|large)(\.(?:jpe?g|png|webp))$/i.exec(url.pathname);
    if (!match) return [source];
    const base = url.pathname.slice(0, match.index);
    const currentSize = match[1] ? Math.min(Number(match[1]), Number(match[2])) : 0;
    const variants = [500, 300].filter(size => size > currentSize).map(size => {
        url.pathname = base + "-t" + size + "x" + size + match[3];
        return url.href;
    });
    return [...new Set([...variants, source])];
}

function coverKeyframe(element) {
    const {width,height,left,top} = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const radius = parseFloat(style.borderTopLeftRadius) || 0;
    const clip = /round ([\d.]+)px/.exec(style.clipPath);
    return {width,height,left,top,radius: clip ? Number(clip[1])*width/parseFloat(style.width) : radius};
}

// Keep the source texture fixed throughout the tween.
function animateCover(overlay, start, end, timing) {
    const w = Math.max(start.width,end.width), h = Math.max(start.height,end.height);
    Object.assign(overlay.style, {width:w+"px",height:h+"px",borderRadius:Math.min(start.radius,end.radius)+"px"});
    const offsets = [0,.025,.065,.13,.24,.4,.6,.76,.87,.935,.975,1];
    return overlay.animate(offsets.map(offset => {
        const mix = key => start[key]+(end[key]-start[key])*offset;
        const sx = mix("width")/w, sy = mix("height")/h;
        return {offset, transform:"translate3d("+mix("left")+"px,"+mix("top")+"px,0) scale("+sx+","+sy+")",
            clipPath:"inset(0px round "+mix("radius")/sx+"px)"};
    }), timing);
}

function revealPanel(element, from, to, timing) {
    // Discord paints and measures its own account section. Shrink the actual
    // occupied space so released rows become visible and clickable on each frame.
    return element.animate([{height:from+"px"},{height:to+"px"}],timing);
}

function currentSize(motion, fallback) {
    if (!motion) return fallback;
    const progress = motion.heightAnimation.effect.getComputedTiming().progress ?? 0;
    return motion.fromHeight+(motion.toHeight-motion.fromHeight)*progress;
}

function snapshotLowerControls(panel) {
    const bounds = panel.getBoundingClientRect();
    const panelStyle = getComputedStyle(panel);
    const borderLeft = Number.parseFloat(panelStyle.borderLeftWidth) || 0;
    const borderBottom = Number.parseFloat(panelStyle.borderBottomWidth) || 0;
    const oldLayer = panel.querySelector(":scope > .sc-lower-snapshot");
    const oldOpacity = oldLayer ? Number(getComputedStyle(oldLayer).opacity) : 0;
    const controls = [...panel.firstElementChild.querySelectorAll(".sc-track-details, .sc-transport")];
    const snapshots = [...controls, ...Array.from(oldLayer?.children || [])].map(node => {
        const style = getComputedStyle(node);
        return {node, style, opacity: Number(style.opacity) * (controls.includes(node) ? 1 : oldOpacity)};
    }).filter(item => item.opacity > .02);
    const layer = document.createElement("div");
    layer.className = "sc-lower-snapshot";
    layer.inert = true;
    layer.setAttribute("aria-hidden", "true");
    for (const {node, style, opacity} of snapshots.sort((a, b) => b.opacity - a.opacity).slice(0, 4).reverse()) {
        const box = node.getBoundingClientRect();
        const copy = node.cloneNode(true);
        Object.assign(copy.style, {
            position: "absolute", boxSizing: "border-box", margin: "0",
            left: box.left - bounds.left - borderLeft + "px", bottom: bounds.bottom - box.bottom - borderBottom + "px",
            width: box.width + "px", height: box.height + "px", opacity: String(opacity),
            gridTemplateColumns: style.gridTemplateColumns, textAlign: style.textAlign,
            fontFamily: style.fontFamily, fontSize: style.fontSize, lineHeight: style.lineHeight
        });
        layer.append(copy);
    }
    return layer;
}

function trackDetails(BDFDB) {
    const create = BdApi.React.createElement;
    const {TextElement} = BDFDB.LibraryComponents;
    const classes = BDFDB.disCN;
    function TrackLine({label}) {
        const motion = BdApi.React.useRef(null);
        return create("span", {
            className: "sc-track-line",
            onMouseEnter: ({currentTarget: line}) => {
                const text = line.firstElementChild;
                const distance = text.scrollWidth - line.clientWidth;
                if (distance <= 1 || !text.animate || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
                if (motion.current) {
                    motion.current.onfinish = null;
                    motion.current.updatePlaybackRate(1);
                    motion.current.play();
                    return;
                }
                line.setAttribute("data-sc-scrolling", "");
                motion.current = text.animate([{transform: "none"}, {transform: `translateX(-${distance}px)`}], {
                    duration: Math.max(750, distance * 28), easing: "ease-in-out", fill: "both"
                });
            },
            onMouseLeave: ({currentTarget: line}) => {
                const animation = motion.current;
                if (!animation) return;
                animation.reverse();
                animation.onfinish = () => {
                    if (motion.current !== animation) return;
                    animation.cancel();
                    motion.current = null;
                    line.removeAttribute("data-sc-scrolling");
                };
            }
        }, create("span", null, label));
    }
    return BdApi.React.memo(function SoundCloudTrackDetails({title, artist, expanded, service, idle, link}) {
        const layout = expanded ? "expanded" : "compact";
        const titleLine=create(TrackLine,{key:layout+title,label:title});
        return create("div", {className: classes._spotifycontrolsdetails + " sc-track-details"},
            create(TextElement, {
                className: classes._spotifycontrolssong + " sc-track-title",
                color: TextElement.Colors.PRIMARY
            }, link?create("a",{className:"sc-track-link",href:link,target:"_blank",rel:"noopener noreferrer",title:"곡 페이지 열기",onClick:event=>{event.preventDefault();openTrackPage(link);}},titleLine):titleLine),
            create(TextElement, {
                className: BDFDB.disCNS.subtext + classes._spotifycontrolsinterpret + " sc-track-artist",
                color: TextElement.Colors.CUSTOM,
                size: TextElement.Sizes.SIZE_12
            }, create(TrackLine, {key: layout + artist, label: idle ? (service&&service!=="Musicord"?service:"플랫폼을 선택하세요") : artist ? "by " + artist : service || "SoundCloud"}))
        );
    });
}

function VolumeControl({player, button, level:initial, compact}) {
    const {createElement: h, useState, useRef, useEffect} = BdApi.React;
    const [level, report] = useState(initial);
    BdApi.React.useLayoutEffect(() => {
        player.reportVolume = report;
        report(initial);
        return () => { if (player.reportVolume === report) player.reportVolume = null; };
    }, [player, initial]);
    const [value, setValue] = useState(level);
    const dragging = useRef(false);
    const target = useRef(null);
    useEffect(() => {
        const pending = target.current;
        if (pending && Math.abs(level-pending.value)<=1) target.current = null;
        if (dragging.current) return;
        const wait = (target.current?.until || 0)-performance.now();
        if (wait<=0) { setValue(level); return; }
        const timer = setTimeout(() => {
            if (!dragging.current && pending===target.current) setValue(level);
        },wait);
        return () => clearTimeout(timer);
    }, [level]);
    const glyph = buttonIcons.volume[Math.ceil(value/34)];
    const endHover = node => {
        if (!dragging.current && node.contains(document.activeElement)) document.activeElement?.blur();
    };
    return h("div", {
        className: compact ? "sc-volume sc-volume-compact" : "sc-volume",
        onPointerLeave: event => endHover(event.currentTarget),
        onPointerEnter: event => event.currentTarget.removeAttribute("data-dismissed")
    },
        BdApi.React.cloneElement(button, null, h("span", {key:glyph,className:"sc-glyph","aria-hidden":true},glyph)),
        h("div", {className: "sc-volume-slider"}, h("div", {className: "sc-volume-strip"},
            h("input", {
                type: "range", min: 0, max: 100, step: 1, value,
                style: {"--sc-level": value + "%"},
                "aria-label": player.current?.track.volumeLabel || (player.current?.track.service || "SoundCloud")+" 볼륨", "aria-valuetext": value + "%",
                onPointerDown: event => {
                    dragging.current = true;
                    event.currentTarget.closest(".sc-volume").setAttribute("data-dragging", "");
                    event.currentTarget.setPointerCapture(event.pointerId);
                },
                onLostPointerCapture: event => {
                    dragging.current = false;
                    player.flushVolume();
                    const node = event.currentTarget.closest(".sc-volume");
                    node.removeAttribute("data-dragging");
                    if (!node.matches(":hover")) endHover(node);
                },
                onChange: event => {
                    const next = Number(event.target.value);
                    setValue(next);
                    target.current = {value:next,until:performance.now()+150};
                    player.queueVolume(next / 100);
                },
                onKeyDown: event => {
                    event.stopPropagation();
                    if (event.key === "Escape") {
                        event.currentTarget.closest(".sc-volume").setAttribute("data-dismissed", "");
                        event.currentTarget.blur();
                    }
                }
            }), h("output", null, value + "%"))));
}

// Shared thumbnail loader
const coverJobs = [], coverMemory = new Map();
let coverRunning = 0;
function safeCover(src) {
    if(typeof src==="string" && src.length<450000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(src)) return src;
    if (typeof src !== "string" || !src.startsWith("https://")) return "";
    try {
        const url = new URL(src);
        if (!url.port && !url.username && !url.password && [".sndcdn.com",".scdn.co",".spotifycdn.com",".ytimg.com",".googleusercontent.com",".ggpht.com"].some(s=>url.hostname.endsWith(s))) return url.href;
    } catch {}
    return "";
}
function fetchCover(path) {
    if (typeof path !== "string" || !/^\/[^/?#\\]+\/(?:sets\/)?[^/?#\\]+\/?$/.test(path)) return Promise.resolve("");
    if (!coverMemory.has(path)) {
        const job = new Promise(done => coverJobs.push({path, done}));
        if (coverMemory.size >= 400) coverMemory.delete(coverMemory.keys().next().value);
        coverMemory.set(path,job);
        pumpCovers();
    }
    return coverMemory.get(path);
}
function pumpCovers() {
    while (coverRunning < 4 && coverJobs.length) {
        const {path, done} = coverJobs.shift();
        coverRunning++;
        (async () => {
            let image = "";
            const url = "https://soundcloud.com/oembed?format=json&url=" + encodeURIComponent("https://soundcloud.com" + path);
            try {
                const res = typeof BdApi !== "undefined" && BdApi.Net?.fetch ?
                    await BdApi.Net.fetch(url, {timeout:6000}) :
                    await fetch(url, {credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(6000)});
                if (res.ok) {
                    image = safeCover((await res.json()).thumbnail_url);
                    if (!image && path.includes("/sets/")) {
                        if (typeof miniPlaylistArt === "function") image = safeCover(await miniPlaylistArt(path));
                        else if (typeof BdApi !== "undefined" && BdApi.Net?.fetch) {
                            const page = await BdApi.Net.fetch("https://soundcloud.com" + path, {timeout:6000});
                            if (page.ok) image = safeCover((await page.text()).match(/<meta\s+property="og:image"\s+content="([^"]+)"/i)?.[1]);
                        }
                    }
                }
            } catch {}
            done(image);
            if (!image) setTimeout(() => coverMemory.delete(path),30000);
            coverRunning--;
            pumpCovers();
        })();
    }
}
function watchCover(img, row) {
    const observer = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        let tried = false;
        const fallback = async () => {
            img.hidden = true;
            if (tried) return;
            tried = true;
            const art = await fetchCover(row.path);
            if (art && img.isConnected && img.src !== art) img.src = art;
        };
        img.onload = () => {img.hidden = false;};
        img.onerror = fallback;
        const src = safeCover(row.art);
        if (src) img.src = src;
        else void fallback();
    }, {rootMargin: "50px 0px"});
    observer.observe(img.parentElement);
    return () => observer.disconnect();
}
// End shared thumbnail loader

function activityCovers(track) {
    if(track.advert===true)return [MUSICORD_ACTIVITY_AD_ART];
    const candidates = [];
    const input = track.art;
    const safe = safeCover(input);
    if (safe.startsWith("https://")) {
        const url = new URL(safe);
        // Only forward public artwork paths, without query strings or credentials.
        if (/\.(sndcdn\.com|scdn\.co|spotifycdn\.com|ytimg\.com)$/.test(url.hostname) ||
            /^(?:lh[3-6]\.googleusercontent\.com|yt3\.googleusercontent\.com|yt3(?:-legacy)?\.ggpht\.com)$/.test(url.hostname)) {
            const source = url.origin + url.pathname;
            candidates.push(...artworkVariants(source));
        }
    }
    if (track.service === "YouTube Music") {
        const link = trustedUrl(track.url, host => host === "music.youtube.com");
        if (link) {
            const video = new URL(link);
            const id = video.searchParams.get("v");
            if (video.pathname === "/watch" && /^[\w-]{11}$/.test(id || "")) {
                candidates.push("https://i.ytimg.com/vi/" + id + "/hqdefault.jpg");
            }
        }
    }
    return [...new Set([...candidates,MUSICORD_ACTIVITY_AD_ART])];
}

async function resolveActivityArtwork(candidates) {
    for (const url of candidates) {
        let timeout;
        try {
            const id = await Promise.race([
                activityPrefs.asset(url),
                new Promise(resolve => { timeout = setTimeout(() => resolve(null), 3000); })
            ]);
            if (typeof id === "string" && /^mp:external\//.test(id)) return id;
        } catch {} finally {
            clearTimeout(timeout);
        }
    }
    return null;
}

function lyricData(source) {
    const rows=[];
    if (Array.isArray(source?.rows)) {
        for (const cue of source.rows.slice(0,800)) {
            if (!Array.isArray(cue)) continue;
            const [at,text,end]=cue;
            if (Number.isFinite(at) && typeof text==="string") rows.push({at,text:text.slice(0,280),end:Number.isFinite(end)&&end>at?end:undefined});
        }
    } else if (typeof source?.lrc==="string") {
        const lrc=source.lrc.slice(0,45000);
        const shift=Number(lrc.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1]||0)/1000;
        for(const line of lrc.split(/\r?\n/)) {
            const stamps=/\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
            const text=line.replace(stamps,"").replace(/<\d{1,3}:\d{1,2}[.]\d+>/g,"").trim().slice(0,280);
            for(const m of line.matchAll(stamps)){
                if (rows.length<1000) rows.push({at:60*Number(m[1])+Number(m[2])+Number("0."+(m[3]||0))-shift,text});
            }
        }
    }
    if(rows.some(r=>r.text))return {rows:rows.sort((a,b)=>a.at-b.at)};
    if(typeof source?.line==="string" && source.line.trim())return {
        line:source.line.trim().slice(0,280),index:source.index,
        before:String(source.before||"").slice(0,280),after:String(source.after||"").slice(0,280)
    };
    if(typeof source?.plain==="string" && source.plain.trim())return {plain:source.plain.trim().slice(0,24000)};
    return null;
}

function normalizeLyricText(value) {
    return String(value||"").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
}
function lyricTitle(value) {
    return String(value||"").normalize("NFKC")
        .replace(/\s*[\[(](?:official\b|lyrics?\b|audio\b|music video\b|m\/?v\b|가사|feat\.? |ft\.? |featuring |뮤직비디오|official visualizer)[^\])]*[\])]/gi,"")
        .replace(/\s+(?:[-–—]\s*)?(?:official (?:music )?video|official audio|lyric video|official lyrics|뮤직비디오|가사 영상)$/i,"")
        .replace(/\s+(?:feat\.?|ft\.?|featuring)\s+.+$/i,"").trim();
}
function lyricArtist(value) {
    return String(value||"").normalize("NFKC").replace(/\s+-\s+Topic$/i,"").replace(/VEVO$/i,"").trim();
}
function lyricQuery(t) {
    let song=lyricTitle(t.title),artist=lyricArtist(t.artist), alternate;
    const split=/^(.{1,85}?)\s+[-–—]\s+(.+)$/.exec(song);
    if(split && artistMatch(split[1],artist))song=split[2].trim();
    else if(split && ["SoundCloud","YouTube Music"].includes(t.service) && !/^(?:live|remaster|remix|acoustic|sped\s+up|slowed|instrumental|version|edit|ver\.?)(?:\b|$)/i.test(split[2])){
        // The uploader's name may differ from the artist included in a video title.
        alternate={song:split[2].trim().slice(0,180),artist:split[1].trim().slice(0,140)};
    }
    if(!artist && alternate)return alternate;
    return {song:song.slice(0,180),artist:artist.slice(0,140),...(alternate?{alternate}:{})};
}

// A localized release and its international listing may have different names.
// Limit aliases to verified catalog names. Do not match unrelated covers by title alone.
const lyricArtists=new Map([
    ["뽀로로","Pororo the little penguin"],["아이유","IU"],["방탄소년단","BTS"],
    ["블랙핑크","BLACKPINK"],["뉴진스","NewJeans"],["트와이스","TWICE"],
    ["에스파","aespa"],["태연","TAEYEON"],["레드벨벳","Red Velvet"]
]);
function artistKeys(value) {
    const name=lyricArtist(value);
    const keys=new Set([name,...name.split(/\s+(?:feat\.?|ft\.?|featuring|with|x|&|\+)\s+|[,;]\s*/i)].map(normalizeLyricText).filter(Boolean));
    for(const [local,international] of lyricArtists){
        const a=normalizeLyricText(local),b=normalizeLyricText(international);
        if(keys.has(a)||keys.has(b)){keys.add(a);keys.add(b);}
    }
    return keys;
}
function artistMatch(actual,expected) {
    const names=artistKeys(actual);
    return [...artistKeys(expected)].some(name=>names.has(name));
}
function lyricBaseTitle(value) {
    return lyricTitle(value).replace(/\s*(?:[-–—]\s*|[\[(])(?:\d{4}\s+)?remaster(?:ed)?(?:\s+\d{4})?[\])]?\s*$/i,"").trim();
}
function lyricRecordingTitle(value) {
    return normalizeLyricText(lyricBaseTitle(value));
}
function lyricAlternates(q) {
    const artist=lyricArtists.get(q.artist) || q.artist;
    const queries=[];
    if (q.artist==="뽀로로" && /^바나나\s*차차$/.test(q.song))
        queries.push({song:"Banana Chacha",artist,korean:true});
    if(q.alternate)queries.push(q.alternate);
    const localized=q.song.match(/^(.+?)\s*[\[(]([A-Za-z][^()\[\]]*)[\])]\s*$/);
    if(localized && /[가-힣]/.test(localized[1]) && !/\b(?:live|remix|version|ver\.?|remaster|acoustic|sped|slowed|edit|instrumental|cover)\b/i.test(localized[2])){
        queries.push({song:localized[2].trim(),artist});
    }
    const base=lyricBaseTitle(q.song);
    if(base!==q.song)queries.push({song:base,artist});
    if(artist!==q.artist)queries.push({song:q.song,artist});
    const first=q.artist.split(/\s+(?:feat\.?|ft\.?|featuring|with|x|&|\+)\s+|,\s+/i)[0].trim();
    if(first!==q.artist && first)queries.push({song:q.song,artist:first});
    const unique=new Set([JSON.stringify([q.song,q.artist])]);
    return queries.filter(query=>{
        const key=JSON.stringify([query.song,query.artist]);
        if(!query.song||!query.artist||unique.has(key))return false;
        unique.add(key);return true;
    });
}
async function findLyrics(q,duration,active,onPlain=()=>{}) {
    let plain=null,limited=false;
    const lookup=async(query,mode)=>{
        if(!active()||limited)return null;
        try{return matchLyrics(await lyricPrefs.search(query.song,query.artist,mode,duration),query,duration);}
        catch(error){if(String(error).includes("rate limit"))limited=true;return null;}
    };
    const primary=lookup(q,"structured");
    const timeout={};
    let timer;
    const first=await Promise.race([primary,new Promise(resolve=>{timer=setTimeout(()=>resolve(timeout),400);})]);
    clearTimeout(timer);
    if(first?.rows)return first;
    if(first?.plain){plain=first;if(active())onPlain(plain);}
    if(!active()||limited)return plain;
    const alternatives=lyricAlternates(q);
    const alternate=alternatives[0]||q;
    const attempts=[...alternatives.slice(0,3).map(query=>[query,"structured"]),[alternate,"signature"],[alternate,"keywords"]];
    const pending=new Map();
    if(first===timeout)pending.set(-1,primary.then(data=>({id:-1,data})));
    for(const [index,[query,mode]] of attempts.entries())pending.set(index,lookup(query,mode).then(data=>({id:index,data})));
    while(pending.size && active()){
        const {id,data}=await Promise.race(pending.values());
        pending.delete(id);
        if(data?.rows)return data;
        if(data?.plain&&!plain){plain=data;if(active())onPlain(data);}
    }
    return plain;
}
function matchLyrics(hits,query,duration) {
    if(!Array.isArray(hits))return null;
    const title=lyricRecordingTitle(query.song),artist=normalizeLyricText(query.artist);
    let best=null,score=Infinity;
    const variants=[];
    for(const row of hits.slice(0,20)){
        if(!row || row.instrumental || !title || !artist)continue;
        const delta=Math.abs(Number(row.duration)-duration);
        if (!artistMatch(row.artistName,query.artist))continue;
        const exact=lyricRecordingTitle(row.trackName)===title;
        const version=lyricRecordingTitle(String(row.trackName).replace(/\s*[\[(][^\])]*(?:ver\.?|version)[^\])]*[\])]/gi,""));
        if(!exact && (!query.korean || version!==title))continue;
        let data=lyricData({lrc:row.syncedLyrics,plain:row.plainLyrics});
        if(!data)continue;
        if(!Number.isFinite(delta)||delta>7){
            if(!exact || Number.isFinite(delta)&&delta>Math.min(22,Math.max(10,duration*.10)))continue;
            const text=row.plainLyrics||data.rows?.map(cue=>cue.text).filter(Boolean).join("\n");
            data=lyricData({plain:text});
            if(!data)continue;
        }
        const body=data.plain||data.rows.map(r=>r.text).join(" ");
        if(query.korean && !/[가-힣]/.test(body))continue;
        if(!exact) {variants.push({row,data,delta});continue;}
        const cost=(Number.isFinite(delta)?delta:24)+(data.rows?0:30);
        if(cost<score){best=data;score=cost;}
    }
    if(best || !query.korean)return best;
    // A language label can be wrong. Only borrow timing for an identical
    // transcript on the same artist's release, with a duration-matched text.
    const text=variants.find(x=>x.delta<=2 && x.data.plain);
    if(!text)return null;
    const timed=variants.find(x=>x.data.rows && x.row.plainLyrics===text.row.plainLyrics);
    if(!timed)return text.data;
    // A track's runtime includes its outro. Stretching all the way to the
    // last second drifts past the vocal on the 127 s Korean release.
    const measuredEdit=query.artist==="Pororo the little penguin" && query.song==="Banana Chacha" &&
        Math.round(duration)===127 && Number(timed.row.duration)===120;
    const scale=(measuredEdit ? 126 : duration)/Number(timed.row.duration);
    return {approx:true,rows:timed.data.rows.map(r=>({at:r.at*scale,text:r.text}))};
}

class PlayerLyrics {
    constructor(player) {
        this.player=player;
        this.cache=new Map();
        this.mode=0;
        this.attach=node=>{
            this.resize?.disconnect();
            clearTimeout(this.hideTimer);
            this.node=node;this.shown=null;this.window=null;
            if(node){
                if(window.ResizeObserver){
                    this.resize=new ResizeObserver(()=>this.fitLines());
                    this.resize.observe(node);
                }
                node.onkeydown=e=>{
                    if(this.data?.plain && ["ArrowUp","ArrowDown"].includes(e.key)){
                        e.preventDefault();e.stopPropagation();this.manual(e.key==="ArrowDown"?1:-1);
                    }
                };
            }
            this.draw();
        };
        Promise.resolve(lyricPrefs.mode()).then(mode=>{
            if(!this.player)return;
            this.mode=[0,1,2].includes(mode)?mode:2;
            this.sync();
            if(player.catalogOpen)player.render();
        }).catch(()=>{});
    }
    async cycle(){
        const next=(this.mode+2)%3;
        try { await lyricPrefs.mode(next); }
        catch { BdApi.UI.showToast("가사 설정을 저장하지 못했어요.",{type:"error"});return; }
        if(!this.player)return;
        this.mode=next;this.reset();this.sync();this.player.render();
    }
    stop(){
        this.player=null;this.reset();this.node=null;this.cache.clear();
    }
    reset(){
        clearTimeout(this.lookup);clearTimeout(this.tick);
        this.key=null;this.local="";this.data=null;this.pending=null;this.plainSource=null;this.lines=null;this.lineSeenAt=null;this.nativePlain=null;this.nativePlainSource="";
        this.draw();
    }
    sync(){
        const state=this.player?.current,t=state?.track;
        if(!this.mode||!state?.library||!t?.title||t.advert||t.idle||!["Spotify","YouTube Music","SoundCloud"].includes(t.service)){
            if(this.key)this.reset();
            return;
        }
        const key=JSON.stringify([state.session,t.service,t.url,t.title,t.artist]);
        if(this.key!==key){this.reset();this.key=key;}
        const local=t.lyrics && JSON.stringify(t.lyrics);
        if(local && this.local!==local && this.nativePlainSource!==local){
            const parsed=lyricData(t.lyrics);
            if(parsed?.plain){
                this.nativePlain=parsed;this.nativePlainSource=local;
                if(this.data?.plain||this.mode===1&&!this.data)this.data=parsed;
            }else if(parsed){
                clearTimeout(this.lookup);this.pending=null;
                this.local=local;this.data=parsed;
            }
        }
        // A missing active line during a DOM replacement is transient. If the
        // service stops reporting it, clear only live text, never the timed sheet.
        if(this.data?.line){
            if(local===this.local)this.lineSeenAt=state.receivedAt;
            else if(state.receivedAt-this.lineSeenAt>=1200){
                this.local="";this.data=this.mode===1?this.nativePlain:null;this.lineSeenAt=null;
            }
        }
        if(!this.local && this.mode>=2 && (t.playing || t.position>0) && !this.pending && !this.data && t.duration>0 && t.duration<=3600){
            const q=lyricQuery(t);
            if(q.song && q.artist){
                const id=JSON.stringify([q.song,q.artist,Math.round(t.duration)]);
                const hit=this.cache.get(id);
                if(hit && hit.until>Date.now()){
                    this.data=hit.data?.rows?hit.data:this.nativePlain||hit.data;
                }
                else {
                    const job=this.pending={};
                    this.lookup=setTimeout(async()=>{
                        if(this.pending!==job)return;
                        const data=await findLyrics(q,t.duration,()=>this.pending===job,plain=>{
                            if(this.pending!==job)return;
                            this.data=this.nativePlain||plain;this.draw();
                        }).catch(()=>null);
                        if(this.pending!==job)return;
                        this.pending=null;
                        if(this.cache.size>=80)this.cache.delete(this.cache.keys().next().value);
                        this.cache.set(id,{data,until:Date.now()+(data?7200000:120000)});
                        this.data=data?.rows?data:this.nativePlain||data;
                        this.draw();
                    },150);
                }
            }else if(this.nativePlain)this.data=this.nativePlain;
        }
        this.draw();
    }
    manual(step){
        if(!this.data?.plain)return;
        this.index=Math.max(0,Math.min(this.lines.length-1,(this.index||0)+step));
        this.draw();
    }
    fitLines(){
        const el=this.node;
        if(!el || el.hidden || !el.isConnected)return;
        const width=el.clientWidth-16;
        if(width<=0)return;
        const ctx=this.measure ||= document.createElement("canvas").getContext("2d");
        if(!ctx)return;
        const css=getComputedStyle(el);
        const size=parseFloat(css.fontSize);
        ctx.font=css.fontWeight+" "+css.fontSize+" "+css.fontFamily;
        ctx.letterSpacing=".5px";
        ctx.wordSpacing="1px";
        for(const line of el.children){
            if(line.hasAttribute("aria-hidden"))continue;
            const natural=ctx.measureText(line.textContent).width;
            // Keep the spacing when changing the font size. Let long lines wrap.
            const spacing=Array.from(line.textContent).length*.5+(line.textContent.match(/ /g)||[]).length;
            const fitted=natural>width ? Math.floor(size*10*(width-spacing)/(natural-spacing))/10 : size;
            const fit=fitted>=13 && fitted<=size ? fitted : size;
            line.style.setProperty("--sc-current-size",fit+"px");
        }
    }
    draw(){
        clearTimeout(this.tick);
        const el=this.node,c=this.player?.clock,d=this.data;
        if(!el)return;
        let values=[],idx=0;
        if(c && d?.rows){
            // Compensate for whole-second samples and the line's entrance.
            // Use the same offset when paused so the active line stays put.
            const track=this.player.current?.track;
            const lead=d.approx ? .80 : track?.positionPrecise||track?.service==="YouTube Music" ? .08 : track?.service==="SoundCloud" ? .25 : .65;
            const pos=positionAt(c,performance.now())+lead;
            let lo=0,hi=d.rows.length;
            while(lo<hi){const mid=(lo+hi)>>1;if(d.rows[mid].at<=pos)lo=mid+1;else hi=mid;}
            const current=d.rows[lo-1];
            const edge=Math.min(current?.end??Infinity,d.rows[lo]?.at??Infinity);
            const next=pos<edge ? edge : d.rows[lo]?.at;
            if(c.playing && next>pos && next<=c.duration)this.tick=setTimeout(()=>this.draw(),(next-pos)*1000/c.rate+4);
            idx=lo-1;
            const blank=!current?.text || pos>=edge;
            let left=blank && current?.text ? idx : idx-1,right=idx+1;
            while(left>=0&&!d.rows[left].text)left--;
            while(right<d.rows.length&&!d.rows[right].text)right++;
            if(right<d.rows.length || !blank)values=[d.rows[left]?.text,blank?"♪":current.text,d.rows[right]?.text];
        }else if(d?.line){
            values=[d.before,d.line,d.after];
            idx=d.index;
        }else if(d?.plain){
            if(this.plainSource!==d){
                this.plainSource=d;this.index=0;
                this.lines=d.plain.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
            }
            idx=this.index;values=[this.lines[idx-1],this.lines[idx],this.lines[idx+1]];
        }
        const plain=!!d?.plain;
        el.classList.toggle("sc-paused",!c?.playing||!values.length);
        const key=JSON.stringify([values,idx,plain]);
        if(this.shown===key)return;
        this.shown=key;
        const prior=this.window;
        this.window=values.length?{values,idx,source:d}:null;
        el.classList.toggle("sc-plain",plain);
        clearTimeout(this.hideTimer);
        if(!values.length){
            el.removeAttribute("tabindex");
            const clear=()=>{
                if(this.node!==el||this.window)return;
                el.hidden=true;el.replaceChildren();el.removeAttribute("title");
            };
            if(!prior||el.hidden||!this.player||window.matchMedia("(prefers-reduced-motion: reduce)").matches)clear();
            else this.hideTimer=setTimeout(clear,460);
            return;
        }
        el.hidden=false;
        if(plain)el.tabIndex=0;else el.removeAttribute("tabindex");
        el.title=plain?"시간 정보가 없어요. 방향키로 가사를 넘기세요.":d.approx?"같은 가사의 다른 버전을 참고한 예상 타이밍입니다.":"";
        const delta=prior ? idx-prior.idx : 0;
        const step=prior && (prior.source===d && Math.abs(delta)===1 ? delta :
            values[1] && values[1]===prior.values[2] ? 1 :
            values[1] && values[1]===prior.values[0] ? -1 : 0);
        const moving=!!c?.playing && !!step && !window.matchMedia("(prefers-reduced-motion: reduce)").matches && !!el.animate;
        const previous=new Map();
        if(moving){
            const bounds=el.getBoundingClientRect();
            const center=bounds.top+bounds.height/2;
            for(const line of el.querySelectorAll(".sc-line:not([aria-hidden])")){
                const rect=line.getBoundingClientRect(),style=getComputedStyle(line);
                previous.set(Number(line.dataset.slot),{
                    line,text:line.textContent,height:line.offsetHeight,font:parseFloat(style.fontSize),
                    y:rect.top+rect.height/2-center,scale:line.offsetHeight?rect.height/line.offsetHeight:1,
                    opacity:Number(style.opacity),filter:style.filter
                });
            }
        }
        const frag=document.createDocumentFragment();
        for(let slot=-1;slot<=1;slot++){
            if(!values[slot+1])continue;
            const line=document.createElement("span");
            line.className="sc-line";line.dataset.slot=String(slot);
            line.textContent=values[slot+1];frag.append(line);
        }
        el.replaceChildren(frag);
        this.fitLines();
        if(!moving)return;
        const transform=(y,scale=1)=>`translateY(calc(-50% + ${y}px)) scale(${scale})`;
        const timing={duration:260,easing:"cubic-bezier(.25,.55,.32,1)"};
        for(const line of Array.from(el.children)){
            const slot=Number(line.dataset.slot),old=previous.get(slot+step);
            const matched=old?.text===line.textContent;
            // Keep the new line wrapped at its final size throughout the motion.
            // When the line gains or loses a row, crossfade its old layout as it moves.
            const sameHeight=matched && old.height===line.offsetHeight;
            const font=parseFloat(getComputedStyle(line).fontSize);
            const scale=sameHeight ? old.scale*old.font/font : 1;
            line.animate([
                {transform:transform(matched?old.y:(slot+step)*32,scale),opacity:sameHeight?old.opacity:0,filter:sameHeight?old.filter:"blur(.28px)"},
                {transform:transform(slot*32),opacity:slot===0?1:.62,filter:slot===0?"blur(0px)":"blur(.28px)"}
            ],timing);
            if(sameHeight)previous.delete(slot+step);
        }
        for(const [slot,old] of previous){
            const out=old.line.cloneNode(true);
            out.setAttribute("aria-hidden","true");
            el.append(out);
            const animation=out.animate([
                {transform:transform(old.y,old.scale),opacity:old.opacity,filter:old.filter},
                {transform:transform((slot-step)*32),opacity:0,filter:"blur(.28px)"}
            ],{...timing,fill:"forwards"});
            animation.onfinish=()=>out.remove();
        }
    }
}

class ListeningActivity {
    constructor(redraw) {
        this.enabled = false;
        this.redraw = redraw;
        this.last = null;
        this.only = false;
        this.undo = [];
        this.published = null;
        this.images = new Map();
        this.revision = 0;
        this.ready = false;
        this.load();
    }
    async load() {
        try {
            const saved = activityPrefs.only();
            const only = saved?.then ? await saved : saved;
            if (!this.redraw) return;
            if (only === true) this.filter(true);
        } catch {
            this.filterIssue = "음악만 공유를 적용하지 못했어요. Discord의 활동 공유 설정을 확인하세요.";
            BdApi.UI.showToast(this.filterIssue, {type:"error"});
        }
        await Promise.resolve();
        try { this.enabled = (await activityPrefs.read()) === true; }
        catch { this.enabled = false; }
        this.ready = true;
        this.redraw?.();
    }
    filter(on) {
        this.filterIssue = "";
        if (on === this.only) return;
        if (on) {
            const local = activityPrefs.store();
            if (typeof local?.getActivities !== "function") throw Error("LocalActivityStore unavailable");
            // Filter only the activities produced by this desktop client. Do not
            // mutate Discord's detected games, account settings or other users.
            const allowed = item => this.published && item?.type === 2 &&
                item.name === this.published.name && item.details === this.published.details;
            // Store selectors rely on reference equality between updates.
            const empty = [];
            let single = empty;
            const select = list => {
                const song = this.published && Array.isArray(list) && list.find(allowed);
                if (!song) return empty;
                if (single[0] !== song) single = [song];
                return single;
            };
            this.local = local;
            try {
                this.undo.push(activityPrefs.after(local,"getActivities",select));
                if (typeof local.getPrimaryActivity === "function") {
                    this.undo.push(activityPrefs.after(local,"getPrimaryActivity",()=>local.getActivities()[0] ?? null));
                }
                if (!this.undo.every(fn=>typeof fn==="function")) throw Error("Missing activity hook");
            } catch (err) {
                for (const undo of this.undo.splice(0).reverse()) undo?.();
                throw err;
            }
        } else {
            for (const undo of this.undo.splice(0).reverse()) undo();
        }
        this.only = on;
        this.invalidate();
    }
    invalidate() {
        try {
            this.local?.emitChange?.();
            this.getDispatcher()?.dispatch({type:"LOCAL_ACTIVITY_UPDATE",socketId:"MusicordPrivacy",activity:null})?.catch?.(()=>{});
        } catch {}
    }
    async toggleOnly() {
        if (!this.ready || !this.redraw) return;
        const next = !this.only;
        this.ready = false;
        try {
            // Protect the current session first when enabling. On disable, save
            // the explicit choice before removing the filter.
            if (next) this.filter(true);
            await activityPrefs.only(next);
            if (!next && this.redraw) this.filter(false);
        } catch {
            this.filterIssue = this.only ? "현재 필터는 켜져 있지만 설정을 저장하지 못했어요." :
                "다른 활동을 숨기지 못했어요. Discord를 새로고침하고 다시 시도하세요.";
        }
        this.ready = true;
        this.redraw?.();
    }
    fail(kind) {
        if (!this.redraw || this.problem === kind) return;
        this.problem = kind;
        this.dispatcher = null;
        this.redraw();
        BdApi.UI.showToast(kind === "save"
            ? "설정을 저장하지 못했어요. 재생 목록에서 다시 시도해 주세요."
            : "Discord 활동 연결 실패 · 재생 목록에서 해결 방법을 확인하세요.", {type:"error"});
    }
    retry() {
        if (!this.ready || !this.redraw) return;
        if (this.problem === "save") return this.toggle(this.requested);
        if (!this.enabled && !this.last) return this.toggle(true);
        this.problem = null;
        this.redraw();
    }
    async toggle(on = !this.enabled) {
        if (!this.ready || !this.redraw) return;
        this.requested = on;
        this.problem = null;
        if (on && !this.getDispatcher()) {
            this.fail("connect");
            return;
        }
        this.ready = false;
        if (!on) { this.enabled = false; this.sync(null); }
        this.redraw();
        try { await activityPrefs.write(on); this.enabled = on; }
        catch { this.fail("save"); }
        this.ready = true;
        this.redraw?.();
    }
    getDispatcher() {
        try { return this.dispatcher ||= activityPrefs.dispatcher(); } catch { return null; }
    }
    imageFor(covers) {
        const key=covers.join("\n");
        if (!this.images.has(key)) {
            if (this.images.size >= 48) this.images.delete(this.images.keys().next().value);
            const image=resolveActivityArtwork(covers);
            this.images.set(key,image);
            image.then(id=>{if(!id&&this.images.get(key)===image)this.images.delete(key);});
        }
        return this.images.get(key);
    }
    sync(state) {
        let sharing;
        if (this.enabled) {
            try { sharing = activityPrefs.sharing(); } catch {}
        }
        this.blocked = (typeof sharing === "boolean" ? sharing : sharing?.value) === false;
        if (this.problem) return;
        const t = state?.track;
        const now = Date.now();
        if (!this.enabled || this.blocked || !state?.library || !t || t.idle ||
            !["SoundCloud","Spotify","YouTube Music"].includes(t.service) || (!t.advert&&!t.title) || typeof t.playing!=="boolean" ||
            !Number.isFinite(state.receivedAt) || Math.abs(now-state.receivedAt) >= STALE_AFTER) {
            if (this.last) this.publish(null, null);
            return;
        }
        // The profile only needs display text and Discord's resolved artwork ID.
        const clean = v => Array.from(String(v || "").replace(/[\u0000-\u001f]/g," ").trim()).slice(0,120).join("");
        const advert=t.advert===true;
        const title=advert?t.service+" 광고":clean(t.title),artist=advert?"":clean(t.artist);
        const link=songPage(t);
        const identity=JSON.stringify([state.session,t.service,t.url,title,artist,advert]);
        const duration = Number(t.duration);
        const knownDuration=Number.isFinite(duration)&&duration>0;
        const position=Math.max(0,Math.min(knownDuration?duration:Infinity,Number(t.position)||0));
        const start = Math.round(state.receivedAt - position*1000);
        const pausedTime=t.playing?"":"일시 정지"+(knownDuration?" · "+formatTime(position)+" / "+formatTime(duration):"");
        const pausedSegments=pausedTime&&knownDuration?Math.round(10*position/duration):null;
        const pausedBar=pausedSegments===null?"":"━".repeat(pausedSegments)+"●"+"─".repeat(10-pausedSegments);
        let stateText=artist?"by "+artist:advert?"":t.service;
        if(pausedTime){
            if(stateText)stateText=Array.from(stateText).slice(0,128-pausedTime.length-3).join("")+" · "+pausedTime;
            else stateText=pausedTime;
        }
        const covers = activityCovers(t);
        const art = covers.join("\n");
        const key = JSON.stringify([t.service,title,artist,duration,art,link,t.playing,pausedTime,advert]);
        if (this.last?.identity===identity && this.last.key === key &&
            (!this.last.retryAt || now < this.last.retryAt) && (!t.playing || !knownDuration || Math.abs(this.last.start-start) < 3000)) return;
        const activity = {type:2, name:t.service, details:title,
            application_id:"0", flags:1, status_display_type:2,buttons:["Musicord"],metadata:{button_urls:[MUSICORD_DOWNLOAD_URL]}};
        if(stateText)activity.state=stateText;
        if(link)activity.details_url=link;
        // Discord advances presence timestamps continuously. A paused activity
        // uses fixed elapsed/total text until the player resumes.
        if (t.playing&&knownDuration) activity.timestamps = {start,end:start+Math.round(duration*1000)};
        const last = {key,start,identity};
        const image=this.imageFor(covers);
        const logo=this.imageFor([MUSICORD_ACTIVITY_AD_ART]);
        // Publish text promptly on a slow connection. Ignore late covers after pause or skip.
        this.last = last;
        const timer = setTimeout(() => {
            if (this.last === last) this.publish(activity,last);
        }, 650);
        Promise.all([image,logo]).then(([id,badge]) => {
            if (this.last !== last) return;
            clearTimeout(timer);
            if (typeof id === "string" && /^mp:external\//.test(id)) {
                const assets={large_image:id};
                if(pausedBar)assets.large_text=pausedBar;
                if(!advert&&badge&&id!==badge)Object.assign(assets,{small_image:badge,small_text:"Musicord",small_url:MUSICORD_DOWNLOAD_URL});
                this.publish({...activity,assets},last);
            } else {
                this.images.delete(art);
                last.retryAt = Date.now() + 10000;
                if (!last.sent) this.publish(activity,last);
            }
        });
    }
    publish(activity,last) {
        const dispatcher = this.getDispatcher();
        if (!dispatcher) return this.fail("connect");
        const rev = ++this.revision;
        const previous = this.last === last ? null : this.last;
        this.published = activity;
        try {
            const sent = dispatcher.dispatch({type:"LOCAL_ACTIVITY_UPDATE",socketId:"Musicord",activity});
            if (last) last.sent = true;
            this.last = last;
            sent?.catch?.(() => {
                if (this.revision !== rev) return;
                this.last = previous;
                this.fail("publish");
            });
        } catch { this.fail("publish"); }
    }
    stop() {
        this.redraw = null;
        this.problem = null;
        this.sync(null);
        if (this.only) this.filter(false);
    }
}

function CatalogCover({row}) {
    const {createElement:h, useRef, useEffect} = BdApi.React;
    const img = useRef(null);
    useEffect(() => watchCover(img.current,row), [row.art,row.path]);
    return h("span", {className:"sc-entry-art","aria-hidden":true}, "♫",
        h("img", {key:(row.art || "") + row.path, ref:img, alt:"", hidden:true, decoding:"async", referrerPolicy:"no-referrer"}));
}

// Keep the drawer anchored while switching between views of different heights.
function CatalogBody({children,player}) {
    const ref = BdApi.React.useRef(null);
    BdApi.React.useLayoutEffect(() => {
        const body = ref.current;
        if (!body || !window.ResizeObserver) return;
        let last;
        const observer = new ResizeObserver(([entry]) => {
            const height = entry.contentRect.height;
            const from = last;
            last = height;
            if (from && height && Math.abs(from-height)>=1 && player.catalogOpen)
                player.slideDrawer(currentSize(player.drawerMotion,from),height);
        });
        observer.observe(body);
        return () => observer.disconnect();
    }, [player]);
    return BdApi.React.createElement("div", {ref}, children);
}

// Brand paths from Simple Icons 13.21.0 (CC0), https://simpleicons.org/
const musicServices = [
    {code:"soundcloud",name:"SoundCloud",color:"#ff651a",path:"M23.999 14.165c-.052 1.796-1.612 3.169-3.4 3.169h-8.18a.68.68 0 0 1-.675-.683V7.862a.747.747 0 0 1 .452-.724s.75-.513 2.333-.513a5.364 5.364 0 0 1 2.763.755 5.433 5.433 0 0 1 2.57 3.54c.282-.08.574-.121.868-.12.884 0 1.73.358 2.347.992s.948 1.49.922 2.373ZM10.721 8.421c.247 2.98.427 5.697 0 8.672a.264.264 0 0 1-.53 0c-.395-2.946-.22-5.718 0-8.672a.264.264 0 0 1 .53 0ZM9.072 9.448c.285 2.659.37 4.986-.006 7.655a.277.277 0 0 1-.55 0c-.331-2.63-.256-5.02 0-7.655a.277.277 0 0 1 .556 0Zm-1.663-.257c.27 2.726.39 5.171 0 7.904a.266.266 0 0 1-.532 0c-.38-2.69-.257-5.21 0-7.904a.266.266 0 0 1 .532 0Zm-1.647.77a26.108 26.108 0 0 1-.008 7.147.272.272 0 0 1-.542 0 27.955 27.955 0 0 1 0-7.147.275.275 0 0 1 .55 0Zm-1.67 1.769c.421 1.865.228 3.5-.029 5.388a.257.257 0 0 1-.514 0c-.21-1.858-.398-3.549 0-5.389a.272.272 0 0 1 .543 0Zm-1.655-.273c.388 1.897.26 3.508-.01 5.412-.026.28-.514.283-.54 0-.244-1.878-.347-3.54-.01-5.412a.283.283 0 0 1 .56 0Zm-1.668.911c.4 1.268.257 2.292-.026 3.572a.257.257 0 0 1-.514 0c-.241-1.262-.354-2.312-.023-3.572a.283.283 0 0 1 .563 0Z"},
    {code:"spotify",name:"Spotify",color:"#1ed760",disc:"#121212",path:"M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"},
    {code:"youtube",name:"YouTube Music",color:"#ff0033",disc:"#fff",path:"M12 0C5.376 0 0 5.376 0 12s5.376 12 12 12 12-5.376 12-12S18.624 0 12 0zm0 19.104c-3.924 0-7.104-3.18-7.104-7.104S8.076 4.896 12 4.896s7.104 3.18 7.104 7.104-3.18 7.104-7.104 7.104zm0-13.332c-3.432 0-6.228 2.796-6.228 6.228S8.568 18.228 12 18.228s6.228-2.796 6.228-6.228S15.432 5.772 12 5.772zM9.684 15.54V8.46L15.816 12l-6.132 3.54z"}
];

function serviceLogo(service, size=20) {
    if (!service) return null;
    const h=BdApi.React.createElement;
    return h("svg",{className:"sc-brand-icon",width:size,height:size,viewBox:"0 0 24 24","aria-hidden":true,focusable:false},
        service.disc && h("circle",{cx:12,cy:12,r:11.6,fill:service.disc}),
        h("path",{d:service.path,fill:service.color,fillRule:"evenodd"}));
}

function serviceMark(selected) {
    const h=BdApi.React.createElement;
    return h("svg",{className:"sc-brand-mark",width:18,height:18,viewBox:"0 0 24 24",fill:"none",
        stroke:"currentColor",strokeWidth:selected?2.6:2.1,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true,focusable:false},
        h("path",{key:String(selected),pathLength:1,d:selected?"M4.75 12.5 9.5 17.2 19.5 6.9":"M9.5 6.75 14.75 12 9.5 17.25"}));
}

function SoundCloudCatalogMenu({player, available, session}) {
    const {createElement: h, useEffect, useRef, useState} = BdApi.React;
    const service=player.current?.track?.service || "SoundCloud";
    const account=player.current?.track.account===true;
    const [choosing,setChoosing]=useState(false);
    const [switching,setSwitching]=useState(null);
    const selected=musicServices.find(s=>s.name===service);
    useEffect(()=>{
        if(!switching)return;
        const timeout=setTimeout(()=>{
            setSwitching(null);
            setNotice("플랫폼 연결이 지연되고 있어요. 다시 선택해 주세요.");
        },6000);
        return ()=>clearTimeout(timeout);
    },[switching]);
    const youtube=service==="YouTube Music";
    const searchable=youtube||service==="Spotify";
    const [tab, setTab] = useState(youtube?"search":account?"playlists":"queue");
    const [playlist, setPlaylist] = useState(null);
    const pending=youtube && player.videoSearch?.expires>Date.now() ? player.videoSearch : null;
    const [query, setQuery] = useState(pending?.query||"");
    const [retryVideo,setRetryVideo]=useState("");
    const [fromSpotify]=useState(!!pending);
    const [result, setResult] = useState(null);
    const [loading, setLoading] = useState(true);
    const [playing, setPlaying] = useState(false);
    const [notice, setNotice] = useState("");
    const serial = useRef(0);
    const active = useRef(true);
    const input = useRef(null);
    const searchTimer = useRef(null);
    const searchRun = useRef(null);
    const kind = tab === "playlists" && playlist ? "playlist" : tab;
    const collection = playlist?.id;
    const searching = searchable && kind === "search";
    const queueTrack = kind === "queue" ? (player.current?.track.url || player.current?.track.title) : undefined;


    async function load(more, refresh=false) {
        const searchValue=query.trim();
        if(searching && !more && searchRun.current?.request===serial.current && searchRun.current.query===searchValue)return;
        const request = ++serial.current;
        if(searching&&!searchValue){setResult(null);setLoading(false);return;}
        if(searching&&!more)searchRun.current={request,query:searchValue};
        if(account&&kind==="queue"&&player.current.track.idle){setResult({status:"error",message:"곡을 선택하면 다음 재생 목록이 표시돼요."});setLoading(false);return;}
        setLoading(true);
        setNotice("");
        if (!more) {
            setResult(null);
        }
        const response = await player.requestCatalog("catalog", {kind, collection, more, refresh,...(searching?{query:searchValue}:{})});
        if(searchRun.current?.request===request)searchRun.current=null;
        if (!active.current || serial.current !== request) return;
        if (more && response.status === "ready") {
            const combined = {...response, rows: [...(result?.rows || []), ...(response.rows || [])]};

            setResult(combined);
        } else if (more && response.status === "error") {
            setNotice(response.message);
        } else {
            setResult(response);
        }
        setLoading(false);
    }

    useEffect(() => {
        active.current = true;
        input.current?.focus({preventScroll: true});
        return () => { active.current = false; clearTimeout(searchTimer.current); };
    }, []);

    useEffect(() => {
        if (available) {if(searching){
            if(pending && query===pending.query){
                player.videoSearch=null;
                void load(false);
            }else{setLoading(false);setResult(null);}
        }else void load(false);}
        return () => { serial.current++; };
    }, [kind, collection, available, session, queueTrack]);

    function searchNow(){
        clearTimeout(searchTimer.current);
        searchTimer.current=null;
        void load(false);
    }
    useEffect(()=>{
        if(!searching||!available||!query.trim()||pending&&query===pending.query)return;
        searchTimer.current=setTimeout(searchNow,280);
        return ()=>clearTimeout(searchTimer.current);
    },[searching,available,session,query]);

    function selectTab(next) {
        if (next === tab && !playlist) return;
        setRetryVideo("");
        setTab(next);
        setPlaylist(null);
        setQuery("");
        setNotice("");
        setResult(null);
    }

    async function selectRow(row) {
        if (kind === "playlists") {
            setPlaylist(row);
            setQuery("");
            setResult(null);
            return;
        }
        setRetryVideo("");
        setPlaying(true);
        setNotice(service + "에서 곡을 여는 중…");
        const response = await player.requestCatalog("playItem", {kind, collection, item: row.id});
        if (!active.current) return;
        setPlaying(false);
        setNotice(response.status === "played" ? "" : response.message);
        if(service==="Spotify"&&response.status==="error"&&row.title){
            setRetryVideo([row.title,row.artist].filter(Boolean).join(" ").slice(0,120));
        }
    }

    const tokens = (searching?"":query).normalize("NFKC").toLowerCase().trim().split(/\s+/).filter(Boolean);
    const rows = (result?.rows || []).filter(row => {
        const label = (row.title + " " + (row.artist || "")).normalize("NFKC").toLowerCase();
        return tokens.every(token => label.includes(token));
    });
    function searchVideo(){
        if(!retryVideo||!player.current?.session)return;
        player.videoSearch={query:retryVideo,expires:Date.now()+20000};
        if(!player.writeCommand({action:"platform",platform:"youtube",temporary:true})){
            player.videoSearch=null;setNotice("연결을 확인하고 다시 눌러 주세요.");
        }
    }
    function choose(code){
        if(switching)return;
        if(code===selected?.code && account && available){setChoosing(false);return;}
        player.flushVolume();
        player.videoSearch=null;
        if(!/^[a-f0-9]{32}$/.test(player.current.session)||!player.writeCommand({action:"platform",platform:code})){
            setNotice("음악 연결을 준비하고 있어요. 잠시 후 다시 눌러 주세요.");return;
        }

        setNotice("");
        // Keep the outgoing list in place until the bridge publishes the new
        // service. This avoids a flash of the previous account's library.
        if(code!=="login" && code!==selected?.code)setSwitching(code);
        else setChoosing(false);
    }
    const activity = player.activity;
    const help = activity.problem ? h("div",{className:"sc-activity-help",role:"alert"},
        h("div",null,h("strong",null,activity.problem==="save"?"활동 설정 저장 실패":"Discord 활동 연결 실패"),
            h("button",{type:"button",disabled:!activity.ready,onClick:()=>void activity.retry()},"다시 시도")),
        activity.problem==="save"?"Discord를 완전히 종료한 뒤 다시 열고 활동 표시 설정을 확인해 주세요.":
            "Discord 로딩이 끝나면 다시 시도하세요. 계속 안 되면 Ctrl+R로 Discord를 새로고침한 뒤 활동 표시를 다시 켜세요.")
        : activity.enabled && activity.blocked ? h("div",{className:"sc-activity-help",role:"status"},
            h("div",null,h("strong",null,"Discord 활동 공유가 꺼져 있어요")),
            "사용자 설정 → 활동 개인정보 → ‘내 활동 공유하기’를 켜면 재생 중인 곡이 표시돼요. 게임 등 다른 활동도 공유될 수 있어요.")
        : activity.enabled ? h("details",{className:"sc-activity-help"},
            h("summary",{"aria-label":"활동이 보이지 않나요?"},
                h("span",{className:"sc-help-long"},"활동이 보이지 않나요?"),
                h("span",{className:"sc-help-short"},"도움말")),
            "일시정지하면 3초 후 활동이 사라져요. Discord 사용자 설정에서 활동 개인정보 → 활동 공유와 해당 서버의 공유 설정을 확인하세요.") : null;
    const privacy=h("div",{className:"sc-only-row"},
        h("button",{type:"button",title:"가사 자동은 서비스 가사와 LRCLIB를 사용합니다.",
            onClick:()=>void player.lyrics.cycle()},["가사 끔","제공 가사만","가사 자동"][player.lyrics.mode]),
        h("button",{type:"button",className:"sc-listening",role:"switch","aria-label":"음악만 공유",
            "aria-checked":activity.only,disabled:!activity.ready,
            title:"이 PC에서 Musicord가 실행 중일 때만 적용돼요. 음악을 멈춰도 게임과 다른 활동은 계속 숨겨요.",
            onClick:()=>void activity.toggleOnly()},"음악만 공유",h("span",{"aria-hidden":true})),
        activity.filterIssue ? h("div",{className:"sc-activity-help",role:"alert"},activity.filterIssue) : help);
    const header=h("div",{className:"sc-source-head"},
        h("button",{type:"button",className:"sc-brand-toggle",onClick:()=>setChoosing(true),"aria-label":"플랫폼 변경",title:service},
            serviceLogo(selected,15),h("span",null,service),serviceMark(false)),
        h("button",{type:"button",className:"sc-listening",role:"switch","aria-label":"Discord 활동 표시",
            "aria-checked":player.activity.enabled,disabled:!player.activity.ready,
            title:"재생 중인 곡명과 아티스트를 Discord 프로필에 표시합니다. 다른 사람에게 보일 수 있어요.",
            onClick:()=>void player.activity.toggle()},"활동 표시",h("span",{"aria-hidden":true})),
        account && h("button",{type:"button",onClick:()=>choose("login")},available?"계정":"로그인"));
    if (choosing || !available && !account) return h("div",{key:"services",className:"sc-catalog-popout sc-services",role:"region",id:"soundcloud-catalog-panel","aria-label":"음악 서비스 선택","aria-busy":!!switching},
        h("div",{className:"sc-source-head"},h("strong",null,"음악 서비스 선택"),(available||account)&&h("button",{type:"button",disabled:!!switching,onClick:()=>setChoosing(false)},"돌아가기")),
        ...musicServices.map((item,i)=>{
            const checked=switching ? switching===item.code : account && selected===item;
            return h("button",{className:"sc-service",type:"button",key:item.code,onClick:()=>choose(item.code),"aria-disabled":!!switching,
                "aria-pressed":checked,"aria-busy":switching===item.code,style:{"--sc-delay":switching?"0ms":i*32+"ms"}},
                serviceLogo(item),item.name,serviceMark(checked));
        }),
        h("div",{className:"sc-catalog-status",style:{whiteSpace:"normal",height:"auto",lineHeight:"17px"}},notice||"로그인하면 플레이리스트와 좋아요를 불러옵니다."));
    if(!available) return h("div",{key:"connect",className:"sc-catalog-popout sc-platform-view",role:"region",id:"soundcloud-catalog-panel","aria-label":"음악 계정 연결"},
        header,privacy,h("div",{className:"sc-catalog-status",style:{whiteSpace:"normal",height:"auto",lineHeight:"18px"}},notice||player.current.track.title),
        h("button",{className:"sc-source-back",type:"button",onClick:()=>setChoosing(true)},"다른 플랫폼 선택"));


    const empty = searching&&!result&&!loading?"곡명이나 아티스트를 입력하세요.":loading ? service+" 목록을 불러오는 중…"
            : result?.status === "error" ? result.message
                : searching || tokens.length ? "검색 결과가 없어요." : "이 목록에 표시할 곡이 없어요.";

    return h("div", {key:"catalog",className: "sc-catalog-popout sc-platform-view", role: "region", id: "soundcloud-catalog-panel", "aria-label": service+" 재생 목록"},
        header,privacy,
        h("div", {className: "sc-catalog-tabs", style:searchable?{gridTemplateColumns:".68fr 1.1fr 1.31fr .8fr"}:undefined, role: "tablist", "aria-label": "목록 종류"},
            ...(searchable?[["search","검색"],["queue","다음 재생"],["playlists","재생목록"],["likes","좋아요"]]:CATALOG_TABS).map(([key, title]) => h("button", {
                key, type: "button", role: "tab", "aria-selected": key === tab, onClick: () => selectTab(key)
            }, title))),
        h("div", {className: "sc-catalog-searchbar"},
            playlist && h("button", {type: "button", "aria-label": "플레이리스트로 돌아가기", title: playlist.title, onClick: () => {
                setPlaylist(null);
                setQuery("");
                setResult(null);
            }}, "←"),
            h("input", {
                className: "sc-catalog-search", type: "search", ref: input, value: query, maxLength:searching?120:undefined,
                "aria-label": searching ? service+" 검색" : kind === "playlists" ? "플레이리스트 검색" : "곡 제목 또는 아티스트 검색",
                placeholder: searching ? service+" 검색" : kind === "playlists" ? "플레이리스트 검색" : "곡 제목 또는 아티스트 검색",
                onChange: event => {setQuery(event.target.value);if(searching){serial.current++;setResult(null);setNotice("");setLoading(!!event.target.value.trim());}},
                onKeyDown: event => {
                    if(event.nativeEvent.isComposing || event.keyCode===229)return;
                    if(searching&&event.key==="Enter"){event.preventDefault();if(!playing&&query.trim())searchNow();return;}
                    if (event.key === "Enter" && !event.nativeEvent.isComposing && rows.length && !playing) {
                        event.preventDefault();
                        void selectRow(rows[0]);
                    }
                }
            }),h("button",{type:"button","aria-label":searching?service+" 검색 실행":"목록 새로고침",title:searching?"검색":"목록 새로고침",disabled:playing||(!searching&&loading)||(searching&&!query.trim()),onClick:()=>searching?searchNow():void load(false,true)},
                h("svg",{width:16,height:16,viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:2,strokeLinecap:"round",strokeLinejoin:"round","aria-hidden":true},h("path",{d:searching?"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6":"M20 4v6h-6m6 0a8.5 8.5 0 1 0 0 5"})))),
        h("div", {key: kind + ":" + (collection || ""), className: "sc-catalog-rows", role: "tabpanel", "aria-busy": loading && available},
            rows.length ? rows.map(row => h("button", {
                key: row.id, className: "sc-entry", type: "button", disabled: playing, onClick: () => void selectRow(row),
                "aria-label": (row.restricted?"연령 제한 · ":"")+(row.artist ? row.title + " · " + row.artist : row.title)
            }, h(CatalogCover, {row}), h("span", null, h("span", {className: "sc-catalog-title", title: row.title}, row.restricted?"[19] "+row.title:row.title),
                row.artist && h("span", {className: "sc-catalog-artist"}, row.artist)))) :
                h("div", {className: "sc-catalog-status sc-catalog-empty"}, empty),
            result?.more && h("button", {className: "sc-catalog-more", type: "button", disabled: loading, onClick: () => void load(true)},
                loading ? "불러오는 중…" : "더 불러오기")),
        service==="Spotify" && retryVideo && notice && !playing && !loading &&
            h("button",{type:"button",className:"sc-source-back",title:retryVideo,onClick:searchVideo},"YouTube Music에서 검색"),
        youtube && fromSpotify && h("button",{type:"button",className:"sc-source-back",onClick:()=>choose("spotify")},"← Spotify로 돌아가기"),
        h("div", {key:notice, className: "sc-catalog-status", role: "status",title:notice||undefined,
            style:notice?{height:"auto",whiteSpace:"normal",lineHeight:"17px"}:undefined},
            notice || (result?.more ? "불러온 항목에서 검색 중" : playlist?.title || ""))
    );
}

module.exports = class SoundCloudControls {
    start() {
        this.folder = path.join(BdApi.Plugins.folder, "..", "SoundCloudControls", "bridge");
        fs.mkdirSync(this.folder, {recursive: true});
        this.expanded = BdApi.Data.load(NAME, "expanded") === true;
        this.sequence = 0;
        this.lyrics = new PlayerLyrics(this);
        this.activity = new ListeningActivity(() => {
            this.activity.sync(this.current);
            if (this.catalogOpen) this.render();
        });
        this.catalogOpen = false;
        this.drawerMounted = false;
        this.catalogRequests = new Map();

        this.viewState = undefined;
        this.saveExpansion = null;
        this.progressFrame = null;
        this.captureProgress = node => {
            if (this.seekDrag && this.progressBar !== node) this.cancelSeekDrag();
            this.progressBar = node;
            this.updateProgress();
        };
        this.captureElapsed = node => {
            this.elapsedText = node;
            this.updateProgress();
        };
        this.captureFill = node => {
            this.progressAnimation?.cancel();
            this.progressAnimation = null;
            this.progressFill = node;
            this.updateProgress();
        };
        this.captureThumb = node => {
            this.thumbAnimation?.cancel();
            this.thumbAnimation = null;
            this.progressThumb = node;
            this.updateProgress();
        };
        this.reportedFont = false;
        this.capturePanel = node => {
            if (!node) return;
            console.info("[SoundCloudControls] " + VERSION + " mounted the SpotifyControls player");
            if (this.reportedFont) return;
            this.reportedFont = true;
            document.fonts.load('16px "glue1-spoticon"', buttonIcons.toggle[0]).then(fonts => {
                if (fonts.length) console.info("[SoundCloudControls] SpotifyControls icon font loaded");
                else console.warn("[SoundCloudControls] SpotifyControls icon font was unavailable");
            }, () => {
                console.warn("[SoundCloudControls] SpotifyControls icon font failed to load");
            });
        };
        this.refresh();
        this.timer = setInterval(() => this.refresh(), 1150);
        try {
            this.watcher = fs.watch(this.folder, (_, file) => {
                if (!file || !/^(state|catalog)-.+\.json$/.test(String(file)) || this.refreshTimer) return;
                this.refreshTimer = setTimeout(() => {
                    this.refreshTimer = null;
                    this.refresh();
                }, 8);
            });
            this.watcher.on("error", () => this.watcher?.close());
        } catch {
            // The interval also covers filesystems without change notifications.
        }
    }

    stop() {
        clearInterval(this.timer);
        try{fs.unlinkSync(path.join(this.folder,"panel.ready"));}catch{}
        this.watcher?.close();
        clearTimeout(this.refreshTimer);
        this.refreshTimer = null;
        clearTimeout(this.drawerTimer);
        this.cancelDrawer();
        this.activity?.stop();
        this.lyrics?.stop();
        clearTimeout(this.volumeTimer);
        this.volumeTimer = this.volumeTarget = null;
        this.pendingToggle = null;
        if (this.saveExpansion !== null) {
            clearTimeout(this.saveExpansion);
            this.saveExpansion = null;
            BdApi.Data.save(NAME, "expanded", this.expanded);
        }
        if (this.catalogOpen && this.current?.library) this.writeCommand({action: "catalogClose"});
        this.catalogOpen = false;
        for (const {finish} of this.catalogRequests.values()) finish({status: "error", message: "플레이어 연결이 닫혔어요."});
        this.catalogRequests.clear();
        clearTimeout(this.progressFrame);
        this.progressAnimation?.cancel();
        this.thumbAnimation?.cancel();
        this.cancelSeekDrag();
        this.pendingSeek = null;
        this.progressFrame = null;
        this.clock = null;
        this.coverSource = null;
        this.clearCoverMotion();
        this.hideTooltip();
        this.root?.unmount();
        this.host?.remove();
        this.root = this.host = this.library = this.current = this.TrackDetails = null;
        BdApi.DOM.removeStyle(NAME);
    }

    getSettingsPanel() {
        const panel = document.createElement("div");
        panel.textContent = "Discord 왼쪽 아래에서 목록 버튼을 누르고 플랫폼을 선택하세요. 로그인 후 플레이리스트와 좋아요에서 바로 재생할 수 있습니다.";
        return panel;
    }

    refresh() {
        const library = window.BDFDB_Global;
        if (!this.library) {
            if (!library?.loaded) return;
            this.library = library.PluginUtils.buildPlugin({})[1];
            this.TrackDetails = trackDetails(this.library);
            BdApi.DOM.addStyle(NAME, playerStyle(this.library));
        }

        this.readCatalogResponses();
        this.current = this.readPlayer() || idleState();
        if (this.pendingToggle) {
            const pending = this.pendingToggle;
            const sameTrack = this.current?.session === pending.session && this.current.track.url === pending.url && this.current.track.title === pending.title;
            const now = Date.now();
            const request=this.current?.track.playbackRequest;
            const confirmed=request?.id===pending.id && request.pending===false;
            const legacyConfirmed=!request && now>=pending.confirmAfter && this.current.track.playing===pending.playing;
            if (sameTrack && now < pending.expires && !confirmed && !legacyConfirmed) {
                this.current = {...this.current, track: {...this.current.track, playing: pending.playing}};
            } else {
                this.pendingToggle = null;
                if (sameTrack && this.current.track.playing !== pending.playing)
                    BdApi.UI.showToast(pending.playing?"서비스에서 재생을 시작하지 못했어요. 연결 상태와 곡의 재생 가능 여부를 확인해 주세요.":"서비스에서 일시 정지 요청을 처리하지 못했어요. 다시 시도해 주세요.", {type:"error"});
            }
        }
        this.clock = updateClock(this.clock, this.current, performance.now(), Date.now());
        if (this.pendingSeek) {
            const pending = this.pendingSeek;
            if (this.clock?.identity !== pending.identity || this.clock.duration !== pending.duration || Date.now() >= pending.expires) {
                this.pendingSeek = null;
            } else {
                const now = performance.now();
                const expected = positionAt(pending, now);
                const reported = Math.max(0, Number(this.current.track.position) || 0);
                if (this.current.receivedAt > pending.receivedAt && Math.abs(reported - expected) < 1.6) this.pendingSeek = null;
                else this.clock = {...this.clock, position:expected, at:now, rate:1};
            }
        }
        this.lyrics.sync();
        if (!this.pendingToggle?.playing) this.activity.sync(this.current);
        if (!this.current && !this.root) return;
        if (!this.host?.isConnected) {
            const panels = document.querySelector("section[class*='panels_'], section[class*='panels-']");
            if (!panels) return;
            this.clearCoverMotion();
            this.cancelDrawer();
            this.drawerMounted=this.catalogOpen;
            this.root?.unmount();
            this.host = document.createElement("div");
            this.host.className="sc-player-host";
            this.host.style.display = "contents";
            panels.prepend(this.host);
            this.root = this.library.ReactUtils.createRoot(this.host);
            this.viewState = undefined;
        }
        const viewState = visiblePlayerState(this.current) + this.activity.blocked;
        const {muted,volume} = this.current.track;
        this.reportVolume?.(Math.round((muted ? 0 : volume || 0)*100));
        if (viewState !== this.viewState) {
            this.viewState = viewState;
            this.render();
        }
        this.updateProgress();
        if (this.host?.querySelector(".soundcloud-controls") && !(Date.now()-this.lastReady < 15000)) {
            try{fs.writeFileSync(path.join(this.folder,"panel.ready"),VERSION,"utf8");this.lastReady=Date.now();}catch{}
        }
    }

    updateProgress(now = performance.now()) {
        const bar = this.progressBar;
        const clock = this.clock;
        if (!bar || !clock) return;
        if (this.seekDrag && (this.seekDrag.identity !== clock.identity || this.seekDrag.duration !== clock.duration || !this.current?.track.controls?.seek)) this.cancelSeekDrag();
        const position = this.seekDrag ? this.seekDrag.fraction * clock.duration : positionAt(clock, now);
        const fill = this.progressFill;
        const thumb = this.progressThumb;
        const moving = !this.seekDrag && clock.playing && position < clock.duration;
        clearTimeout(this.progressFrame);
        const fraction = clock.duration ? position/clock.duration : 0;
        const updateLayer = (node, animation, transform, start, end) => {
            if (!node) return null;
            if (moving && node.animate) {
                if (!animation || this.progressDuration !== clock.duration) {
                    animation?.cancel();
                    animation = node.animate([{transform:start},{transform:end}],
                        {duration:clock.duration*1000,easing:"linear",fill:"both"});
                    animation.currentTime = position*1000;
                }
                if (Math.abs(animation.currentTime-position*1000)>85 || animation.playState==="finished") {
                    animation.currentTime = position*1000;
                    if (animation.playState!=="running") animation.play();
                }
                if (Math.abs(animation.playbackRate-clock.rate)>.002) animation.updatePlaybackRate(clock.rate);
                return animation;
            }
            animation?.cancel();
            node.style.transform = transform;
            return null;
        };
        this.progressAnimation = updateLayer(fill,this.progressAnimation,`scaleX(${fraction})`,"scaleX(0)","scaleX(1)");
        this.thumbAnimation = updateLayer(thumb,this.thumbAnimation,`translateX(${(fraction-1)*100}%)`,"translateX(-100%)","translateX(0%)");
        this.progressDuration = clock.duration;
        const shownTime = formatTime(position);
        if (this.elapsedText && this.elapsedText.textContent !== shownTime) this.elapsedText.textContent = shownTime;
        if (bar.getAttribute("role") === "slider") {
            const seconds = String(Math.floor(position));
            if (bar.getAttribute("aria-valuenow") !== seconds) {
                bar.setAttribute("aria-valuenow", seconds);
                bar.setAttribute("aria-valuetext", shownTime + " / " + formatTime(clock.duration));
            }
        }
        if (moving) {
            const next = Math.min(Math.floor(position)+1, clock.duration);
            this.progressFrame = setTimeout(() => this.updateProgress(), (next-position)*1000/clock.rate+5);
        }
    }

    cancelSeekDrag() {
        const drag = this.seekDrag;
        this.seekDrag = null;
        drag?.node.removeAttribute("data-dragging");
    }

    moveSeekDrag(event) {
        const drag = this.seekDrag;
        if (!drag || drag.pointerId !== event.pointerId) return false;
        const bounds = drag.node.getBoundingClientRect();
        if (!bounds.width) return false;
        drag.fraction = Math.max(0, Math.min(1, (event.clientX-bounds.left)/bounds.width));
        this.updateProgress();
        return true;
    }

    render() {
        if (!this.root) return;
        if (!this.current) {
            this.drawerMounted = false;
            this.catalogOpen = false;
            this.clearCoverMotion();
            this.hideTooltip();
            this.root.render(null);
            return;
        }
        const BDFDB = this.library;
        const classes = BDFDB.disCN;
        const {Clickable, SvgIcon} = BDFDB.LibraryComponents;
        const create = BdApi.React.createElement;
        const {track} = this.current;
        const advert = track.advert === true;
        const original = advert ? MUSICORD_AD_COVER : safeCover(track.art);
        if (original !== this.coverSource) {
            this.clearCoverMotion();
            this.coverSource = original;
            this.coverVariants = artworkVariants(original);
            this.failedCovers = new Set();
            this.preparedCover = null;
            this.preparingCover = false;
        }
        if (this.expanded || original?.startsWith("https://i.scdn.co/image/")) void this.prepareCover();
        const artwork = this.coverMotion ? this.coverMotion.source :
            this.preparedCover || (original && !this.failedCovers.has(original) ? original : null);
        const art = artwork
            ? create("img", {
                className: classes._spotifycontrolscover,
                src: artwork,
                alt: "",
                onLoad: ({currentTarget: img}) => {
                    if (img.dataset.cover === original || this.coverMotion) return;
                    img.dataset.cover = original;
                    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
                        img.animate([{opacity:.45},{opacity:1}], {duration:185,easing:"ease-out"});
                },
                referrerPolicy: "no-referrer",
                onError: () => {
                    if (this.coverSource !== original || this.failedCovers.has(artwork)) return;
                    this.failedCovers.add(artwork);
                    if (this.preparedCover === artwork) {
                        this.preparedCover = null;
                        this.preparingCover = false;
                    }
                    this.render();
                }
            })
            : advert ? create("svg",{className:classes._spotifycontrolscover,viewBox:"0 0 1254 1254",width:"100%",height:"100%","aria-hidden":true},create("path",{fill:"#000",d:"M0 0h1254v1254H0z"}),create("path",{fill:"#fff",d:MUSICORD_AD_MARK}))
            : create("svg",{className:classes._spotifycontrolscover,viewBox:"0 0 40 40",width:"100%",height:"100%","aria-hidden":true},create("rect",{width:40,height:40,rx:5,fill:"currentColor",opacity:.09}),create("path",{fill:"currentColor",opacity:.8,d:"M16 11 30 8v17a5 4 0 1 1-3-3.7v-8.2l-8 1.7V28a5 4 0 1 1-3-3.7Z"}));
        const coverLabel = this.expanded ? "플레이어 접기" : "플레이어 펼치기";
        const player = create("div", {
            className: BDFDB.DOMUtils.formatClassName(
                "soundcloud-controls",
                classes._spotifycontrolscontainer,
                !track.playing && classes._spotifycontrolscontainerpaused,
                this.expanded && classes._spotifycontrolscontainermaximized,
                classes._spotifycontrolscontainerwithtimeline
            ),
            role: "group",
            "aria-label": (track.service || "SoundCloud") + " 재생 컨트롤",
            ref: this.capturePanel
        }, create("div", {className: classes._spotifycontrolscontainerinner},
            create(Clickable, {
                className: classes._spotifycontrolscoverwrapper + " sc-cover-button",
                "aria-label": coverLabel,
                "aria-expanded": this.expanded,
                ...this.tooltipEvents("cover", coverLabel),
                onClick: () => this.toggleCover()
            }, art, create(SvgIcon, {
                className: classes._spotifycontrolscovermaximizer,
                name: SvgIcon.Names.LEFT_CARET
            })),
            create(this.TrackDetails, {key:this.clock?.identity, title: advert ? track.service+" 광고" : track.title, artist: advert ? "" : track.artist, service: track.service, idle: track.idle, expanded: this.expanded,link:songPage(track)}),
            create("div", {className: "sc-transport"},
                this.expanded && this.control("copy", "곡 링크 복사"),
                this.expanded && this.control("shuffle", "셔플", 0, track.shuffle),
                this.control("previous", "이전 곡"),
                this.control("toggle", track.idle ? (track.account?"보관함 열기":"음악 서비스 선택") : track.playing ? "일시 정지" : "재생", track.playing ? 1 : 0),
                this.control("next", "다음 곡"),
                this.expanded && this.control("repeat", !track.idle&&!track.controls?.repeat
                    ? "현재 "+track.service+" 재생에서 반복을 사용할 수 없어요"
                    : {one: "한 곡 반복", all: "전체 반복", off: "반복 꺼짐"}[track.repeat] ?? "반복",
                    track.repeat === "one" ? 1 : 0, track.repeat !== "off"),
                this.expanded && this.control("volume", track.volumeLabel || "볼륨", Math.ceil((track.muted ? 0 : track.volume) * 100 / 34))
            )
        ), this.timeline(), create("div", {
            className: this.drawerMounted ? "sc-drawer is-open" : "sc-drawer",
            "aria-hidden": !this.catalogOpen,
            onKeyDown: event => {
                event.stopPropagation();
                if (event.key === "Escape" && !event.nativeEvent.isComposing && this.catalogOpen) {
                    event.preventDefault();
                    this.toggleCatalog();
                }
            }
        }, create("div", {ref: node => { if (node) node.inert = !this.catalogOpen; }},
            this.drawerMounted && create(CatalogBody, {player:this}, create(SoundCloudCatalogMenu, {
                key: this.current.session + (track.service || "") + !!track.account, player: this, available: this.current.library === true, session: this.current.session + (track.service || "")
            })))));
        this.root.render(create(BdApi.React.Fragment,null,
            create("div",{className:"sc-live-lyrics",ref:this.lyrics.attach,"aria-label":"가사"}),player));
    }

    toggleCover() {
        this.finishDrawer();
        const source = this.coverMotion?.overlay || this.host?.querySelector(".sc-cover-button");
        const canAnimate = source?.animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
            typeof this.library.ReactUtils.flushSync === "function";
        const start = canAnimate ? coverKeyframe(source) : null;
        const artwork = canAnimate ? source.querySelector("img, svg")?.cloneNode(true) : null;
        const panelBefore = canAnimate ? this.host?.querySelector(".soundcloud-controls") : null;
        const heightBefore = currentSize(this.coverMotion, panelBefore?.getBoundingClientRect().height);
        const outgoing = heightBefore ? snapshotLowerControls(panelBefore) : null;
        this.clearCoverMotion();
        this.hideTooltip();
        this.expanded = !this.expanded;
        clearTimeout(this.saveExpansion);
        this.saveExpansion = setTimeout(() => {
            this.saveExpansion = null;
            BdApi.Data.save(NAME, "expanded", this.expanded);
        }, 320);
        if (!artwork || !parseFloat(start?.width) || !parseFloat(start?.height)) {
            this.render();
            return;
        }

        this.library.ReactUtils.flushSync(() => this.render());
        const cover = this.host?.querySelector(".sc-cover-button");
        const panel = this.host?.querySelector(".soundcloud-controls");
        if (!cover || !panel) return;
        const end = coverKeyframe(cover);
        const endHeight = panel.getBoundingClientRect().height;

        const overlay = document.createElement("div");
        overlay.className = "sc-cover-motion";
        overlay.setAttribute("aria-hidden", "true");
        overlay.append(artwork);
        document.body.append(overlay);
        cover.style.opacity = "0";
        const timing = {duration: 260, easing: "cubic-bezier(.27, .65, .31, 1)", fill: "both"};
        const animation = animateCover(overlay,start,end,timing);
        panel.setAttribute("data-sc-panel-moving", "");
        const heightAnimation = revealPanel(panel,heightBefore,endHeight,timing);
        const details = [];
        if (outgoing?.childElementCount) {
            for (const element of panel.firstElementChild.querySelectorAll(".sc-track-details, .sc-transport")) {
                details.push(element.animate([
                    {opacity: 0}, {opacity: 0, offset: .2}, {opacity: getComputedStyle(element).opacity}
                ], timing));
            }
            panel.append(outgoing);
            details.push(outgoing.animate([{opacity: 1}, {opacity: 0}], timing));
        }
        const motion = {
            overlay, cover, panel, outgoing, heightAnimation, animation, details, fromHeight:heightBefore, toHeight:endHeight,
            source: cover.querySelector("img")?.getAttribute("src") || null
        };
        this.coverMotion = motion;
        animation.addEventListener("finish", () => {
            if (this.coverMotion !== motion) return;
            const refreshedArt = this.preparedCover && this.preparedCover !== motion.source;
            this.clearCoverMotion();
            if (cover.isConnected && refreshedArt) {
                this.render();
            }
        }, {once: true});
    }

    clearCoverMotion() {
        if (!this.coverMotion) return;
        const {overlay, cover, panel, outgoing, heightAnimation, animation, details} = this.coverMotion;
        this.coverMotion = null;
        for (const detail of details) detail.cancel();
        outgoing?.remove();
        heightAnimation.cancel();
        panel.removeAttribute("data-sc-panel-moving");
        animation.cancel();
        overlay.remove();
        cover.style.removeProperty("opacity");
    }

    async prepareCover() {
        const original = this.coverSource;
        if (!original || this.preparedCover || this.preparingCover) return;
        this.preparingCover = true;
        for (const candidate of this.coverVariants) {
            if (candidate === original || this.failedCovers.has(candidate)) continue;
            const image = new Image();
            image.referrerPolicy = "no-referrer";
            image.src = candidate;
            try {
                await image.decode();
            } catch {
                if (this.coverSource !== original) return;
                this.failedCovers.add(candidate);
                continue;
            }
            if (this.coverSource !== original) return;
            // Keep the thumbnail visible until the larger image is ready to paint.
            this.preparedCover = candidate;
            if (!this.coverMotion && (this.expanded || original.startsWith("https://i.scdn.co/image/"))) this.render();
            break;
        }
        if (this.coverSource === original) this.preparingCover = false;
    }

    control(action, label, iconIndex = 0, active = false) {
        const BDFDB = this.library;
        const {Button} = BDFDB.LibraryComponents;
        const create = BdApi.React.createElement;
        const {track} = this.current;
        const classes = BDFDB.disCN;
        const disabled = action === "copy"
            ? !songPage(track)
            : !track.controls?.[action];
        const glyph = buttonIcons[action][iconIndex] ?? buttonIcons[action][0];
        // BDFDB.Button copies disabled into state on mount. Recreate it only
        // when the service changes availability, never on a progress tick.
        const button = create(Button, {
            key: action + ":" + disabled,
            className: BDFDB.DOMUtils.formatClassName("sc-action", classes.accountinfobutton,
                disabled ? classes.accountinfobuttondisabled : classes.accountinfobuttonenabled,
                active && classes._spotifycontrolsbuttonactive),
            look: Button.Looks.BLANK,
            size: Button.Sizes.NONE,
            disabled,
            "aria-label": label,
            ...(disabled && action === "repeat" ? {title: label} : {}),
            ...(action === "volume" ? {title:track.volumeLabel || undefined} : this.tooltipEvents(action, label)),
            ...(action === "shuffle" || action === "repeat" ? {"aria-pressed": active} : {}),
            onClick: disabled ? undefined : track.idle && action === "toggle" ? () => this.toggleCatalog()
                : action === "copy" ? () => this.copyTrackLink() : () => this.send(action === "volume" ? "mute" : action),
            onContextMenu: action === "volume" && !disabled ? event => {
                event.preventDefault();
                this.send("mute");
            } : undefined
        }, create("span", {key: glyph + active, className: "sc-glyph", "aria-hidden": true}, glyph));

        if (action === "repeat" && disabled) return create("span", {
            className:"sc-repeat-unavailable",title:label,
            ...this.tooltipEvents(action,label)
        },button);
        if (action !== "volume") return button;
        if (disabled) return create("div", {className: this.expanded ? "sc-volume-muted" : "sc-volume-muted sc-volume-compact"}, button);
        return create(VolumeControl, {key:this.current.session+track.service, player: this, button, compact: !this.expanded,
            level: Math.round((track.muted ? 0 : track.volume) * 100)});
    }

    tooltipEvents(action, label) {
        const current = this.hoverTooltip;
        if (current?.action === action && current.label !== label) {
            current.label = label;
            current.tooltip?.update(label);
        }
        const show = event => this.showTooltip(event.currentTarget, action, label);
        const hide = event => this.hideTooltip(event.currentTarget);
        return {
            onMouseEnter: show,
            onMouseLeave: hide,
            onFocus: event => {
                if (event.currentTarget.matches(":focus-visible")) show(event);
            },
            onBlur: hide
        };
    }

    showTooltip(anchor, action, label) {
        if (!anchor?.isConnected || this.hoverTooltip?.anchor === anchor ||
            (action === "catalog" && this.catalogOpen)) return;
        if (action === "cover") void this.prepareCover();
        this.hideTooltip();
        const pending = {anchor, action, label};
        this.hoverTooltip = pending;
        pending.timer = setTimeout(() => {
            if (this.hoverTooltip !== pending || !anchor.isConnected) return;
            pending.tooltip = this.library.TooltipUtils.create(anchor, pending.label, {
                type: "top",
                className: "sc-control-tooltip",
                onHide: () => {
                    if (this.hoverTooltip === pending) this.hoverTooltip = null;
                }
            });
            if (!pending.tooltip) {
                this.hoverTooltip = null;
            }
        }, 150);
    }

    hideTooltip(anchor) {
        if (!this.hoverTooltip || (anchor && this.hoverTooltip.anchor !== anchor)) return;
        const {timer, tooltip} = this.hoverTooltip;
        this.hoverTooltip = null;
        clearTimeout(timer);
        tooltip?.removeTooltip();
    }

    timeline() {
        const BDFDB = this.library;
        const {TextElement} = BDFDB.LibraryComponents;
        const classes = BDFDB.disCN;
        const create = BdApi.React.createElement;
        const {track} = this.current;
        const duration = Math.max(0, Number(track.duration) || 0);
        const canSeek = duration > 0 && track.controls?.seek;
        const seek = value => this.send("seek", Math.max(0, Math.min(1, value)));

        return create("div", {className: classes._spotifycontrolstimeline + " sc-timeline"},
            create("div", {
                className: classes._spotifycontrolsbar + " sc-playback-track",
                ref: this.captureProgress,
                ...(canSeek ? {
                    role: "slider",
                    tabIndex: 0,
                    "aria-label": "재생 위치",
                    "aria-valuemin": 0,
                    "aria-valuemax": Math.floor(duration),
                    onPointerDown: event => {
                        if (event.button !== 0 || !event.isPrimary || !this.clock) return;
                        event.preventDefault();
                        const node = event.currentTarget;
                        node.focus({preventScroll:true});
                        node.setPointerCapture(event.pointerId);
                        node.setAttribute("data-dragging", "");
                        this.seekDrag = {node, pointerId:event.pointerId, identity:this.clock.identity,
                            duration:this.clock.duration, fraction:positionAt(this.clock,performance.now()) / this.clock.duration};
                        this.moveSeekDrag(event);
                    },
                    onPointerMove: event => this.moveSeekDrag(event),
                    onPointerUp: event => {
                        if (!this.moveSeekDrag(event) || !this.seekDrag) return;
                        const fraction = this.seekDrag.fraction;
                        this.cancelSeekDrag();
                        seek(fraction);
                        this.updateProgress();
                    },
                    onLostPointerCapture: event => {
                        if (this.seekDrag?.pointerId !== event.pointerId) return;
                        this.cancelSeekDrag();
                        this.updateProgress();
                    },
                    onKeyDown: event => {
                        const adjustment = {ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, Home: -duration, End: duration}[event.key];
                        if (!Number.isFinite(adjustment)) return;
                        event.preventDefault();
                        event.stopPropagation();
                        const position = this.clock ? positionAt(this.clock, performance.now()) : Number(track.position) || 0;
                        seek((position + adjustment) / duration);
                    }
                } : {})
            }, create("div", {key:"fill:"+this.clock?.identity, ref:this.captureFill, className: classes._spotifycontrolsbarfill + " sc-progress-fill", "aria-hidden":true}),
                canSeek && create("div", {key:"thumb:"+this.clock?.identity, ref:this.captureThumb, className:"sc-progress-thumb", "aria-hidden":true})),
            create("div", {className: classes._spotifycontrolsbartext + " sc-time-row"},
                create(TextElement, {size: TextElement.Sizes.SIZE_10}, create("span", {ref: this.captureElapsed})),
                create(TextElement, {size: TextElement.Sizes.SIZE_10}, formatTime(duration)),
                !this.expanded && this.control("volume", track.volumeLabel || "볼륨", Math.ceil((track.muted ? 0 : track.volume) * 100 / 34)),
                this.catalogButton()
            )
        );
    }

    catalogButton() {
        const create = BdApi.React.createElement;
        const button = create("button", {
            type: "button", className: "sc-catalog-trigger",
            onClick: () => this.toggleCatalog(),
            "aria-label": "재생 목록", "aria-expanded": this.catalogOpen, "aria-controls": "soundcloud-catalog-panel",
            ...this.tooltipEvents("catalog", "재생 목록")
        }, create("svg", {
            "aria-hidden": true, width: 15, height: 15, viewBox: "0 0 20 20", fill: "none",
            stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round"
        }, create("path", {d: "M3 5h14M3 9.5h14M3 14h7m3-2.5 4 2.5-4 2.5z"})));
        return create("div", {className: "sc-catalog-anchor"}, button);
    }

    cancelDrawer() {
        const motion = this.drawerMotion;
        if (!motion) return;
        this.drawerMotion = null;
        motion.heightAnimation.cancel();
    }

    finishDrawer() {
        this.cancelDrawer();
        if (this.catalogOpen || !this.drawerMounted) return;
        this.drawerMounted = false;
        if (this.current?.library) this.writeCommand({action:"catalogClose"});
        this.renderNow();
    }

    renderNow() {
        if (this.library.ReactUtils.flushSync) this.library.ReactUtils.flushSync(() => this.render());
        else this.render();
    }

    slideDrawer(fromHeight, toHeight) {
        this.cancelDrawer();
        const drawer = this.host?.querySelector(".sc-drawer");
        const panel = drawer?.parentElement;
        if (!panel?.animate || !this.library.ReactUtils.flushSync || Math.abs(fromHeight-toHeight)<1 ||
            window.matchMedia("(prefers-reduced-motion: reduce)").matches) return this.finishDrawer();
        this.clearCoverMotion();
        const timing = {duration:toHeight ? 230 : 195,easing:"cubic-bezier(.22,.72,.3,1)",fill:"both"};
        const heightAnimation = revealPanel(drawer,fromHeight,toHeight,timing);
        const motion = this.drawerMotion = {fromHeight,toHeight,heightAnimation};
        heightAnimation.onfinish = () => { if (this.drawerMotion===motion) this.finishDrawer(); };
    }

    toggleCatalog() {
        this.hideTooltip();
        this.clearCoverMotion();
        const height = () => this.host.querySelector(".sc-drawer")?.getBoundingClientRect().height || 0;
        const from = currentSize(this.drawerMotion,height());
        this.cancelDrawer();
        this.catalogOpen = !this.catalogOpen;
        if (this.catalogOpen) this.drawerMounted = true;
        else this.host.querySelector(".sc-catalog-trigger")?.focus({preventScroll:true});
        this.renderNow();
        this.slideDrawer(from,this.catalogOpen ? height() : 0);
    }

    queueVolume(value) {
        this.volumeTarget = {value, session:this.current.session, service:this.current.track.service};
        if (this.volumeTimer) return;
        const remaining = (this.lastVolumeAt ?? -Infinity)+16-performance.now();
        if (remaining<=0) this.flushVolume();
        else this.volumeTimer = setTimeout(() => this.flushVolume(),remaining);
    }

    flushVolume() {
        clearTimeout(this.volumeTimer);
        const target = this.volumeTarget;
        this.volumeTimer = this.volumeTarget = null;
        if (!target || target.session!==this.current?.session || target.service!==this.current.track.service) return;
        this.lastVolumeAt = performance.now();
        this.send("volume",target.value);
    }

    requestCatalog(action, fields) {
        if (!this.current?.library) {
            return Promise.resolve({status: "error", message: "플랫폼을 선택하고 로그인해 주세요."});
        }
        const session = this.current.session;
        const request = Date.now() + "-" + this.sequence++;
        return new Promise(finish => {
            const file = path.join(this.folder, "catalog-" + session + "-" + request + ".json");
            this.catalogRequests.set(request, {file, session, action, finish, deadline: Date.now() + 36000});
            if (!this.writeCommand({action, request, ...fields})) {
                this.catalogRequests.delete(request);
                finish({status: "error", message: "Musicord에 명령을 전달하지 못했어요."});
            }
        });
    }

    readCatalogResponses() {
        const now = Date.now();
        for (const [request, pending] of this.catalogRequests) {
            try {
                if (fs.existsSync(pending.file) && fs.statSync(pending.file).size <= 512 * 1024) {
                    const reply = JSON.parse(fs.readFileSync(pending.file, "utf8"));
                    if (reply.request === request && reply.session === pending.session) {
                        this.catalogRequests.delete(request);
                        pending.finish(reply);
                        try { fs.unlinkSync(pending.file); } catch {}
                        continue;
                    }
                }
            } catch {
                // The native host may still be replacing the response file.
            }
            if (pending.deadline > now) continue;
            this.catalogRequests.delete(request);
            pending.finish({status: "error", message: "플레이어 응답을 기다리는 시간이 초과됐어요."});
        }
    }

    readPlayer() {
        const now = Date.now();
        const sessions = [];
        let currentSessionPending = false;
        for (const file of fs.readdirSync(this.folder)) {
            const session = SESSION_FILE.exec(file)?.[1];
            if (!session) continue;
            try {
                const filename = path.join(this.folder, file);
                if (fs.statSync(filename).size > 524288) continue;
                const state = JSON.parse(fs.readFileSync(filename, "utf8"));
                if (state.session !== session || !Number.isFinite(state.receivedAt) ||
                    now - state.receivedAt >= STALE_AFTER) continue;
                if (state.track?.title) sessions.push(state);
                else if (session === this.current?.session) currentSessionPending = true;
            } catch {
                // The native host can replace or remove a snapshot between reads.
                if (session === this.current?.session) currentSessionPending = true;
            }
        }
        return sessions.find(state => state.library && state.track.playing) ??
            sessions.find(state => state.track.playing && state.session === this.current?.session) ??
            sessions.find(state => state.track.playing) ??
            sessions.find(state => state.library) ??
            sessions.find(state => state.session === this.current?.session) ??
            (this.current && (currentSessionPending && now - this.current.receivedAt < STALE_AFTER ||
                [...this.catalogRequests.values()].some(request => request.action === "playItem" && request.session === this.current.session))
                ? this.current : sessions[0]);
    }

    send(action, value) {
        if (action==="mute") this.flushVolume();
        if (!this.current?.track.controls?.[action] || Date.now() - this.current.receivedAt >= STALE_AFTER) return;
        const {track,session}=this.current;
        const pending=this.pendingToggle;
        const displayed=pending?.session===session && pending.url===track.url && pending.title===track.title ? pending.playing:track.playing;
        const playing = action === "toggle" ? !displayed : undefined;
        const toggleId=action==="toggle"?Date.now()+"-"+(this.toggleSerial=(this.toggleSerial||0)+1):undefined;
        if (!this.writeCommand({action, value, playing, toggleId})) {
            BdApi.UI.showToast("Musicord에 명령을 전달하지 못했어요.", {type: "error"});
        } else if (action === "toggle") {
            const now = Date.now();
            this.pendingToggle = {session, url: track.url, title:track.title, playing, id:toggleId, confirmAfter:now+1200, expires: now+6500};
            this.refresh();
        } else if (action === "seek" && this.clock) {
            this.clock = {...this.clock, position: value * this.clock.duration, at: performance.now()};
            this.pendingSeek = {...this.clock, rate:1, expires:Date.now()+1600};
            this.lyrics.draw();
            this.updateProgress();
        }
    }

    writeCommand(command) {
        if (!this.current) return false;
        const serial = String(this.sequence++).padStart(6, "0");
        const file = path.join(this.folder, "command-" + this.current.session + "-" + Date.now() + "-" + serial + ".json");
        const temporary = file + ".tmp";
        try {
            fs.writeFileSync(temporary, JSON.stringify(command), "utf8");
            fs.renameSync(temporary, file);
            return true;
        } catch {
            return false;
        }
    }

    async copyTrackLink() {
        const url = songPage(this.current?.track);
        if (!url) return;
        try {
            const clipboard = this.library.LibraryModules.WindowUtils;
            if (typeof clipboard?.copy === "function") clipboard.copy(url);
            else await navigator.clipboard.writeText(url);
            BdApi.UI.showToast("곡 링크를 복사했어요.", {type: "success"});
        } catch {
            BdApi.UI.showToast("곡 링크를 복사하지 못했어요.", {type: "error"});
        }
    }
};

