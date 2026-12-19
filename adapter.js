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
