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
