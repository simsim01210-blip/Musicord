(()=>{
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
const enabled=n=>!!n&&!n.matches("[disabled],[aria-disabled=true]")&&n.getClientRects().length>0;
const bar=()=>q("ytmusic-player-bar");
const button=action=>q(({previous:".previous-button,#previous-button",next:".next-button,#next-button",toggle:"#play-pause-button",shuffle:".shuffle,#shuffle, #shuffle-button"})[action],bar());
function snapshot(){
 const v=video(),b=bar(),id=idOf(location.href);
 if(!v||!id||!b||location.pathname!=="/watch")return null;
 const advert=ad(),meta=navigator.mediaSession?.metadata;
 const title=text(q(".content-info-wrapper .title,.title",b))||meta?.title||document.title.replace(/ - YouTube Music$/,"");
 const artist=text(q(".byline a,.subtitle a",b))||meta?.artist||text(q(".byline",b)).split(" • ")[0];
 const image=q("img.image,yt-img-shadow img,.thumbnail-image-wrapper img",b);
 const art=meta?.artwork?.filter(a=>a.src?.startsWith("https://")).sort((a,b)=>parseInt(b.sizes)-parseInt(a.sizes))[0]?.src||image?.currentSrc||image?.src;
 const duration=Number.isFinite(v.duration)?v.duration:0;
 return {advert,title:advert?"YouTube Music 광고":title||"YouTube Music",artist:advert?"YouTube Music":artist,
   art:advert?"":art?.startsWith("https://")?art:cover(id),url:location.origin+"/watch?v="+id,lyrics:!advert&&typeof serviceLyrics==="function"?serviceLyrics(v):null,
   playing:!v.paused&&!v.ended,position:v.currentTime||0,duration,volume:v.volume,muted:v.muted||v.volume===0,
   shuffle:button("shuffle")?.getAttribute("aria-pressed")==="true"||!!button("shuffle")?.hasAttribute("active"),repeat:v.loop?"one":"off",
   controls:{toggle:true,previous:!advert&&enabled(button("previous")),next:!advert&&enabled(button("next")),
    shuffle:!advert&&enabled(button("shuffle")),repeat:!advert&&duration>0,volume:true,mute:true,seek:!advert&&duration>0}};
}

function state(){post({type:"state",track:snapshot(),library:true})}
function control({action,value}){
 const v=video();if(!v)return;
 if(action==="toggle"){
    if(enabled(button("toggle")))button("toggle").click();
    else if(v.paused)v.play().catch(()=>{});else v.pause();
 }else if(action==="mute")v.muted=!v.muted;
 else if(action==="volume"&&Number.isFinite(value)&&value>=0&&value<=1){v.volume=value;v.muted=!value}
 else if(!ad()){
   if(action==="seek"&&Number.isFinite(value)&&value>=0&&value<=1&&Number.isFinite(v.duration))v.currentTime=v.duration*value;
   else if(action==="repeat")v.loop=!v.loop;
   else if(["next","previous","shuffle"].includes(action)&&enabled(button(action)))button(action).click();
 }
}
function itemId(node,list){
 const link=q(list?'a[href*="playlist?list="]':'a[href*="/watch?"]',node);
 const linked=link&&idOf(link.href,list);
 if(linked)return linked;
 // Queue rows sometimes have a play button in place of a link.
 const data=node.data;
 const id=list?data?.navigationEndpoint?.watchPlaylistEndpoint?.playlistId:
   node.getAttribute("video-id")||data?.videoId||data?.playlistItemData?.videoId||data?.navigationEndpoint?.watchEndpoint?.videoId;
 return typeof id==="string"&&(list?/^[\w-]{2,140}$/:/^[\w-]{11}$/).test(id)?id:"";
}
function collect(kind){
 const list=kind==="playlists",queue=kind==="queue";
 const scope=queue?q("ytmusic-player-queue"):q("ytmusic-search-page,ytmusic-browse-response")||document;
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
   if(!queue&&node.closest('ytmusic-player-bar,ytmusic-player-page,ytmusic-player-queue,[hidden]'))continue;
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
    if(m.more&&scrolled!==m.request){scrolled=m.request;window.scrollTo(0,document.documentElement.scrollHeight);await wait(790)}
    let rows=collect(m.kind);
    if(!m.more&&rows.length>0&&!m.final){
        await wait(m.kind==="search"?580:240);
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
async function start(m){
 let tried=false,ok=false;
 for(let i=0;i<90;i++){
   if(idOf(location.href)!==m.id)break;
   const v=video();
   if(v&&!v.paused&&v.readyState>=2){ok=true;break}
   if(!tried&&i>=5&&v&&v.paused&&v.readyState>=1){
       tried=true;
       if(enabled(button("toggle")))button("toggle").click();else v.play().catch(()=>{});
   }
   if(q(".ytp-error,ytmusic-player-error-message-renderer")&&i>15)break;
   await wait(135);
 }
 post({type:"catalog",request:m.request,status:ok?"played":"error",message:ok?"":"YouTube Music에서 곡을 재생할 수 없어요. 계정 이용권과 곡의 재생 제한을 확인해 주세요."});
 state();
}
port.addEventListener("message",({data:m})=>{
 if(musicFade(m,()=>{control({action:"toggle"});state();clearTimeout(settle);settle=setTimeout(state,100)}))return;
 if(m.type==="yt-read"){void read(m);return}
 if(m.type==="yt-start"){void start(m);return}
 if(m.type==="control"){
   if(m.action==="catalog"&&m.kind==="queue"){post({type:"yt-rows",request:m.request,status:"ready",rows:collect("queue"),more:false,final:true});return}
   control(m);clearTimeout(settle);settle=setTimeout(state,100);
   if(m.action==="seek"||m.action==="volume")return;
 }
 state();
});
})();
