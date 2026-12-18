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
/* LIB */
function local(msg){
    return new Promise(resolve=>{
        for(const fn of listeners)fn(msg,{id:"local"},resolve);
    });
}
const send=(tab,msg,timeout)=>tab===1?local(msg):query("lookup",{msg},timeout);
let soundCloudLyricsEnabled=true;
const catalog=isMain?createSoundCloudCatalog(send,()=>1):null;
function emit(){post({type:"state",track:snapshot(),library:true})}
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
    const msg=event.data;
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
    if(msg.type==="ai-hint"){
        const key=msg.key;
        let language="",reference=[];
        try{
            const url=new URL(key,location.origin);
            if(url.origin!==location.origin||url.protocol!=="https:"||!/^\/[^/]+\/[^/]+\/?$/.test(url.pathname)||snapshot()?.url!==key)throw Error("unavailable");
            const response=await fetch(url.href,{credentials:"omit",redirect:"error",signal:AbortSignal.timeout(2200)});
            if(!response.ok)throw Error("unavailable");
            const html=await response.text();if(html.length>1000000)throw Error("unavailable");
            const doc=new DOMParser().parseFromString(html,"text/html");
            let description=doc.querySelector('meta[property="og:description"]')?.content||"";
            // Only extract the selected track's public creator description.
            for(const script of doc.querySelectorAll("script")){
                const raw=script.textContent.match(/window\.__sc_hydration\s*=\s*(\[[\s\S]*\])\s*;?\s*$/)?.[1];
                if(!raw)continue;
                try{const sound=JSON.parse(raw).find(entry=>entry.hydratable==="sound"&&sameSoundCloudPage(entry.data?.permalink_url,key));
                    if(typeof sound?.data?.description==="string")description=sound.data.description.slice(0,24000);
                }catch{}
                break;
            }
            let parts=description.match(/(?:^|\n)\s*(?:lyrics?|가사)\s*[:：]\s*([\s\S]*)/i)?.[1];
            if(!parts){
                const lines=description.split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
                const distinct=new Set(lines.map(line=>line.normalize("NFKC").toLowerCase()));
                // Some creators paste lyrics without a heading. Require a
                // substantial, short-line, repeating verse structure.
                if(lines.length>=12&&distinct.size<=lines.length-2&&lines.filter(line=>line.length>=4&&line.length<=100).length>=lines.length*.85&&!/https?:\/\/|www\.|(?:^|\n)\s*(?:credits?|produced by|mixed by|tracklist)\b/i.test(description))parts=description;
            }
            if(parts){
                reference=parts.split(/\r?\n/).map(line=>line.trim()).filter(line=>line&&line.length<=280&&!/^https?:|^#|^\[(?:verse|chorus|bridge|intro|outro).*\]$/i.test(line)).slice(0,180);
                if(reference.length<3)reference=[];
            }
            const sample=(reference.length?reference.join(" "):description).slice(0,10000);
            const ko=(sample.match(/[가-힣]/g)||[]).length,latin=(sample.match(/[A-Za-z]/g)||[]).length;
            if(ko>=18&&ko>latin*.6)language="ko";
            // A Latin-script description is not necessarily English lyrics.
        }catch{}
        post({type:"ai-hint",key,language,reference});return;
    }
    if(msg.type==="sc-open"){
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
    if(msg.type==="control" && !catalog.handle(msg,post)){
        if (musicFade(msg,()=>{control("toggle");emit();clearTimeout(settle);settle=setTimeout(emit,80)})) return;
        const skip = msg.action === "next" || msg.action === "previous";
        const before = skip && snapshot();
        if (skip || msg.action === "toggle") skipEpoch++;
        const sent = control(msg.action,msg.value);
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
