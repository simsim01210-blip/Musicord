(() => {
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
