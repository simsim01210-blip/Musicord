// Private Music Controls platform adapter
import ErrorBoundary from "@components/ErrorBoundary";
import { findStore } from "@webpack";
import { createRoot, React, ReactDOM, FluxDispatcher, UserSettingsProtoStore, ApplicationAssetUtils } from "@webpack/common";
import { HeartConnectionControl } from "./hearts";

const api = () => VencordNative.pluginHelpers.Musicord;
function schedulePanelRefresh(panel) {
    // Only live service lines need low latency. Timed lyrics schedule themselves.
    const delay=panel.lyrics.mode && panel.clock?.playing && panel.lyrics.data?.line ? 100 :
        panel.clock?.playing || panel.catalogOpen || panel.pendingToggle || panel.pendingSeek ? 500 : 1000;
    if(panel.refreshDelay===delay)return;
    clearInterval(panel.timer);
    panel.refreshDelay=delay;
    panel.timer=setInterval(()=>panel.refresh(),delay);
}
async function panelReady(panel) {
    if(await api().ready()!==true || !panel.lyrics?.node)return;
    const el=panel.lyrics.node;
    const bar=panel.host?.querySelector(".soundcloud-controls");
    if(!bar)return;
    const box=el.getBoundingClientRect();
    const slots=[-1,0,1].map(slot=>el.querySelector('[data-slot="'+slot+'"]:not([aria-hidden])'));
    const current=slots[1];
    const section=el.closest("section");
    const style=section&&getComputedStyle(section);
    const through=x=>{
        const target=document.elementFromPoint(x,box.top+box.height/2);
        return box.height && target && !section?.contains(target) ? 1 : 0;
    };
    const values=[panel.lyrics.mode,box.width,box.height,bar.getBoundingClientRect().top-box.bottom,
        ...slots.map(line=>line ? Number(getComputedStyle(line).opacity) : -1),
        current&&getComputedStyle(current).filter==="none" ? 1 : 0,panel.lyrics.data?.approx?1:0,
        getComputedStyle(el).pointerEvents==="none"&&style?.overflow==="visible"?1:0,parseFloat(style?.paddingTop)||0,
        current?.getBoundingClientRect().width||0,through(box.left+26),through(box.left+box.width*.6)];
    await api().checkLyrics(values);
}
const lyricPrefs = {
    mode: value => api().lyricMode?.(value) ?? 2,
    search: (song,artist,mode,duration) => api().lyricSearch?.(song,artist,mode,duration) ?? []
};
const activityPrefs = {
    heartControl: () => React.createElement(HeartConnectionControl),
    only: value => api().musicOnly(value),
    store: () => findStore("LocalActivityStore"),
    after(store,key,select) {
        const original = store[key];
        const descriptor = Object.getOwnPropertyDescriptor(store,key);
        let active = true;
        function wrapper(...args) {
            const result = original.apply(this,args);
            return active ? select(result) : result;
        }
        store[key] = wrapper;
        if (store[key] !== wrapper) throw Error("Cannot filter local activities");
        return () => {
            active = false;
            if (store[key] !== wrapper) return;
            if (descriptor) Object.defineProperty(store,key,descriptor);
            else delete store[key];
        };
    },
    read: () => api().listening(),
    write: value => api().listening(value),
    sharing: () => UserSettingsProtoStore?.settings?.status?.showCurrentGame,
    asset: async url => (await ApplicationAssetUtils.fetchAssetIds("0", [url]))[0],
    dispatcher: () => FluxDispatcher
};
function hint(anchor, label, opts={}) {
    const el=document.createElement("div");
    el.className="music-tip "+(opts.className||"");
    el.textContent=label;
    document.body.append(el);
    const pos=anchor?.getBoundingClientRect();
    el.style.left=Math.max(8,(pos?pos.left+pos.width/2:innerWidth/2)-el.offsetWidth/2)+"px";
    el.style.top=Math.max(8,(pos?pos.top:innerHeight-30)-el.offsetHeight-8)+"px";
    return {update:text=>{el.textContent=text},removeTooltip:()=>{el.remove();opts.onHide?.()}};
}
function toast(text) {
    const tip=hint(null,text);
    setTimeout(()=>tip.removeTooltip(),2100);
}
function makeUI(){
    const Button=({look,size,...props})=>React.createElement("button",{type:"button",...props});
    Button.Sizes={};Button.Looks={};
    const TextElement=({className,children})=>React.createElement("span",{className},children);
    TextElement.Colors={};TextElement.Sizes={};
    const SvgIcon=({name,...props})=>React.createElement("svg",{...props,viewBox:"0 0 24 24","aria-hidden":true},React.createElement("path",{fill:"currentColor",d:name==="caret"?"M14 5l-7 7 7 7 2-2-5-5 5-5z":"M10 5v11a3 3 0 1 0 2 3V9l6-2V3z"}));
    SvgIcon.Names={LEFT_CARET:"caret"};
    const tokens=(prefix="",suffix="")=>new Proxy({}, {get:(_,key)=>prefix+"mc-"+key+suffix});
    return {
        dotCN:tokens("."),dotCNS:tokens("."," "),disCN:tokens(),disCNS:tokens(""," "),
        DiscordConstants:{Colors:{SPOTIFY:"#1db954"}},
        LibraryComponents:{Button,Clickable:Button,TextElement,SvgIcon},
        DOMUtils:{formatClassName:(...classes)=>classes.filter(Boolean).join(" ")},
        LibraryModules:{},TooltipUtils:{create:hint},
        ReactUtils:{
            flushSync:typeof ReactDOM.flushSync==="function"?cb=>ReactDOM.flushSync(cb):null,
            createRoot:el=>{
                const root=createRoot(el);
                return {render:child=>root.render(React.createElement(ErrorBoundary,{noop:true},child)),unmount:()=>root.unmount()};
            }
        }
    };
}
const platformCss = `
section[class*="panels_"]:has(.soundcloud-controls),section[class*="panels-"]:has(.soundcloud-controls){display:flex;flex-direction:column}
.soundcloud-controls {color:var(--text-normal,var(--text-default));}
.soundcloud-controls .sc-cover-button,.soundcloud-controls .sc-action{background:none;border:0;padding:0;margin:0;color:var(--interactive-normal,var(--icon-default));cursor:pointer;display:grid;place-items:center}
.soundcloud-controls .sc-action{border-radius:var(--radius-sm,6px);font-size:16px}
.soundcloud-controls .sc-action:hover:not(:disabled){color:var(--interactive-hover,var(--text-strong));background:var(--background-modifier-hover,var(--background-mod-subtle))}
.soundcloud-controls .sc-action:disabled{opacity:.5;cursor:default}
.soundcloud-controls .sc-action[aria-pressed=true]{color:var(--SC-spotify-green)}
.soundcloud-controls .sc-track-artist{font-size:12px;display:block}
.soundcloud-controls .sc-track-title{font-size:14px;display:block}
.soundcloud-controls .sc-timeline{font-size:12px;line-height:16px;color:var(--text-subtle)}
.soundcloud-controls .sc-cover-button svg{box-sizing:content-box}
.music-tip{position:fixed;z-index:10050;padding:8px 11px;background:var(--background-floating,var(--background-surface-highest,#17171d));color:var(--text-strong,#fff);font-size:13px;font-weight:600;line-height:16px;box-shadow:var(--elevation-high);border-radius:7px;pointer-events:none}
.music-tip:after{content:"";position:absolute;top:100%;left:50%;margin-left:-5px;border:5px solid transparent;border-top-color:var(--background-floating,var(--background-surface-highest,#17171d))}
`;
