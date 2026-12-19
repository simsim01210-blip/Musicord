/* Musicord heart activity UI. SPDX-License-Identifier: GPL-3.0-or-later */
import { showNotification } from "@api/Notifications";
import { React, UserStore, useEffect, useState } from "@webpack/common";
import type { ReactNode } from "react";

const api=()=>VencordNative.pluginHelpers.Musicord;
const account=()=>UserStore.getCurrentUser()?.id??"";
const validId=/^\d{15,22}$/;
const likedKeys=new Set<string>();
let timer:ReturnType<typeof setInterval>|undefined,style:HTMLStyleElement|undefined,disposeNotices:(()=>void)|undefined;
const HEART_NOTICE_LOGO="data:image/png;base64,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";
const noticeDuration=5000;
type HeartEvent={id:string;sender:string;created_at:number};

const css=`.musicord-profile-title{display:flex;align-items:center;gap:5px;min-width:0}.musicord-profile-title>:first-child{min-width:0;flex:0 1 auto}.musicord-heart{position:relative;display:grid;place-items:center;width:22px;height:22px;flex:0 0 22px;border:0;border-radius:6px;padding:3px;color:var(--text-muted,#949ba4);background:transparent;cursor:pointer;line-height:1}.musicord-heart svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;transition:transform .18s,color .15s,fill .15s}.musicord-heart:hover,.musicord-heart:active{background:transparent!important;box-shadow:none!important}.musicord-heart:hover:not(:disabled) svg{transform:scale(1.14);color:var(--interactive-active,#ddd)}.musicord-heart[data-liked=true]{color:#e36688}.musicord-heart[data-liked=true] svg{fill:currentColor}.musicord-heart:disabled{cursor:default}.musicord-heart[data-burst=true] svg{animation:musicord-heart-pop .46s cubic-bezier(.23,.92,.26,1.22) both}.musicord-heart-sparks{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:10}.musicord-heart-sparks i{position:absolute;top:-2px;left:-2px;width:4px;height:4px;border-radius:50%;background:var(--spark);animation:musicord-heart-spark .62s cubic-bezier(.14,.69,.18,1) both;animation-delay:var(--delay);opacity:0}@keyframes musicord-heart-pop{0%{transform:scale(1)}20%{transform:scale(.72)}55%{transform:scale(1.36)}100%{transform:scale(1)}}@keyframes musicord-heart-spark{0%{opacity:0;transform:translate(0,0) scale(.2)}16%{opacity:1;transform:translate(calc(var(--dx)*.25),calc(var(--dy)*.25)) scale(1)}70%{opacity:.8}100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.45)}}.musicord-cover-unmasked,.musicord-cover-unmasked img,div:has(> .musicord-square-badge) > :first-child,div:has(> .musicord-square-badge) > :first-child :is(img,svg,[mask],[clip-path]),div:has(> img.musicord-overlay-badge) > img:not(.musicord-overlay-badge),div:has(> img[alt="Musicord"]) > img:not([alt="Musicord"]){mask:none!important;-webkit-mask:none!important;clip-path:none!important}.musicord-square-badge,.musicord-overlay-badge{border-radius:7px!important;border:0!important;outline:0!important;box-shadow:none!important;background:transparent!important;mask:none!important;-webkit-mask:none!important;clip-path:none!important;z-index:1}.musicord-square-badge{overflow:visible!important;padding:0!important}.musicord-square-badge-image,.musicord-square-badge-image img{display:block;border-radius:7px!important;border:0!important;box-shadow:none!important;overflow:hidden!important}.musicord-overlay-badge{object-fit:cover}.musicord-cover-unmasked{overflow:hidden}.sc-hearts-connect{font:inherit!important;font-weight:650!important;padding:3px 6px!important;border-radius:5px!important;cursor:pointer}.sc-hearts-connect:disabled{opacity:.6;cursor:default}@media(prefers-reduced-motion:reduce){.musicord-heart[data-burst=true] svg,.musicord-heart-sparks i{animation:none!important}}`;

const noticeCss=`
.musicord-like-notice{position:fixed;top:calc(var(--custom-app-top-bar-height,36px) + 12px);right:16px;z-index:2147483647;width:min(344px,calc(100vw - 32px));box-sizing:border-box;overflow:hidden;border-radius:12px;background:var(--background-surface-high,var(--background-base-low,#25262b));color:var(--text-default,#e4e4e7);border:1px solid var(--border-subtle,rgba(128,128,128,.18));box-shadow:0 8px 24px rgba(0,0,0,.18);animation:musicord-notice-in .28s cubic-bezier(.2,.8,.2,1) both;transform-origin:top right;font-family:var(--font-primary,system-ui)}
.musicord-like-notice[data-closing=true]{animation:musicord-notice-out .17s ease-in both;pointer-events:none}
.musicord-like-notice-content{display:flex;align-items:center;gap:12px;padding:14px 12px 14px 14px;min-width:0}
.musicord-like-notice-logo{display:block;width:42px;height:42px;flex:0 0 42px;object-fit:cover;border-radius:9px;background:#000}
.musicord-like-notice-copy{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}
.musicord-like-notice-title{display:flex;align-items:center;gap:7px;color:var(--text-strong,#f6f6f8);font-size:14px;line-height:18px;font-weight:700;letter-spacing:-.2px}
.musicord-like-notice-heart{color:#f06586;font-size:15px;line-height:1;animation:musicord-heart-pop .46s cubic-bezier(.23,.92,.26,1.22) .12s both}
.musicord-like-notice-body{font-size:13px;line-height:19px;color:var(--text-default,#dedee1);overflow-wrap:anywhere;margin:0}
.musicord-like-notice-body strong{font-weight:700;color:var(--text-strong,#f6f6f8)}
.musicord-like-notice-close{display:grid;place-items:center;margin-left:2px;flex:0 0 24px;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--interactive-icon-default,#a1a1aa);font:21px/1 system-ui;cursor:pointer;align-self:flex-start;transition:background .15s,color .15s}
.musicord-like-notice-close:hover,.musicord-like-notice-close:focus-visible{background:var(--background-mod-subtle,rgba(128,128,128,.14));color:var(--interactive-icon-hover,#fff)}
.musicord-like-notice-progress{height:2px;background:#f06586;transform-origin:left center;animation:musicord-notice-progress ${noticeDuration}ms linear both}
@keyframes musicord-notice-in{from{opacity:0;transform:translate3d(12px,-9px,0) scale(.97)}to{opacity:1;transform:translate3d(0,0,0) scale(1)}}
@keyframes musicord-notice-out{to{opacity:0;transform:translate3d(12px,-5px,0) scale(.98)}}
@keyframes musicord-notice-progress{from{transform:scaleX(1)}to{transform:scaleX(0)}}
@media(prefers-reduced-motion:reduce){.musicord-like-notice,.musicord-like-notice[data-closing=true],.musicord-like-notice-heart{animation:none}.musicord-like-notice-progress{animation:none}}
`;

function makeHeartNotice(event:HeartEvent,dismiss:()=>void){
    const card=document.createElement("div");card.className="musicord-like-notice";card.setAttribute("role","status");card.setAttribute("aria-live","polite");
    const content=document.createElement("div");content.className="musicord-like-notice-content";
    const logo=document.createElement("img");logo.className="musicord-like-notice-logo";logo.src=HEART_NOTICE_LOGO;logo.alt="";
    const copy=document.createElement("div");copy.className="musicord-like-notice-copy";
    const title=document.createElement("div");title.className="musicord-like-notice-title";title.textContent="Musicord";
    const heart=document.createElement("span");heart.className="musicord-like-notice-heart";heart.textContent="♥";heart.setAttribute("aria-hidden","true");title.append(heart);
    const body=document.createElement("p");body.className="musicord-like-notice-body";
    const name=document.createElement("strong");name.textContent=event.sender;body.append(name,"님이 좋아요를 눌렀어요.");copy.append(title,body);
    const close=document.createElement("button");close.type="button";close.className="musicord-like-notice-close";close.textContent="×";close.setAttribute("aria-label","알림 닫기");close.addEventListener("click",dismiss);
    const progress=document.createElement("div");progress.className="musicord-like-notice-progress";progress.setAttribute("aria-hidden","true");content.append(logo,copy,close);card.append(content,progress);
    return card;
}

function notice(body:string){showNotification({title:"Musicord",body});}
function connectionChanged(){window.dispatchEvent(new Event("musicord-hearts-connection"));}
const connectionMessage=(error?:string)=>error==="wrong_account"?"현재 Discord와 같은 계정으로 인증해 주세요.":error==="secure_storage"?"이 PC에서 안전한 계정 저장소를 사용할 수 없어요.":"좋아요 계정 연결에 실패했어요. 다시 시도해 주세요.";

export function HeartConnectionControl(){
    const [linked,setLinked]=useState(false),[busy,setBusy]=useState(false);
    useEffect(()=>{let alive=true;const refresh=()=>void api().heartStatus(account()).then(s=>{if(alive)setLinked(!!s.user);}).catch(()=>{});refresh();window.addEventListener("musicord-hearts-connection",refresh);return()=>{alive=false;window.removeEventListener("musicord-hearts-connection",refresh);};},[]);
    const click=async()=>{
        setBusy(true);
        try{
            if(linked){await api().heartDisconnect();setLinked(false);connectionChanged();notice("좋아요 계정 연결을 해제했어요.");}
            else{const result=await api().heartConnect(account());if(result.user){setLinked(true);connectionChanged();notice("좋아요 계정이 연결되었어요.");}else notice(connectionMessage(result.error));}
        }catch{notice("좋아요 서비스를 사용할 수 없어요.");}finally{setBusy(false);}
    };
    return <button type="button" className="sc-hearts-connect" title="Discord 계정 연결 후 좋아요를 보내고 받을 수 있어요." onClick={()=>void click()} disabled={busy}>{busy?"계정 연결 중…":linked?"하트 연결 해제":"하트 계정 연결"}</button>;
}

function HeartIcon(){return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21S3 15.4 3 8.8C3 3.7 9.3 2.5 12 7c2.7-4.5 9-3.3 9 1.8C21 15.4 12 21 12 21Z"/></svg>;}
function Sparks(){
    const colors=["#ef6a8f","#fdad75","#d95c78","#f9cf7f","#ff95b7"];
    return <span className="musicord-heart-sparks" aria-hidden="true">{Array.from({length:9},(_,i)=>{const angle=i/9*Math.PI*2-.14,distance=i%2?23:30;return <i key={i} style={{"--dx":`${Math.round(Math.cos(angle)*distance)}px`,"--dy":`${Math.round(Math.sin(angle)*distance)}px`,"--spark":colors[i%colors.length],"--delay":`${i%3*22}ms`} as React.CSSProperties}/>;})}</span>;
}
function ProfileHeart({recipient,song}:{recipient:string;song:string}){
    const viewer=account(),key=[viewer,recipient,song].join("\n"),own=viewer===recipient;
    const [linked,setLinked]=useState(false),[available,setAvailable]=useState(false),[liked,setLiked]=useState(likedKeys.has(key)),[busy,setBusy]=useState(false),[burst,setBurst]=useState(false);
    useEffect(()=>{
        let alive=true;
        setLiked(likedKeys.has(key));setAvailable(false);setBusy(false);setBurst(false);
        const read=async()=>{try{
            if(own){const status=await api().heartStatus(viewer);if(alive)setLinked(!!status.user);return;}
            const status=await api().heartTrackStatus(viewer,recipient,song);if(!alive)return;
            setLinked(status.connected);setAvailable(status.available);if(status.liked){likedKeys.add(key);setLiked(true);}
        }catch{}};
        void read();window.addEventListener("musicord-hearts-connection",read);return()=>{alive=false;window.removeEventListener("musicord-hearts-connection",read);};
    },[key,own]);
    useEffect(()=>{if(!burst)return;const stop=setTimeout(()=>setBurst(false),750);return()=>clearTimeout(stop);},[burst]);
    const send=async(event:React.MouseEvent)=>{
        event.preventDefault();event.stopPropagation();if(busy||liked||!validId.test(viewer))return;setBusy(true);
        try{
            if(!linked){const connected=await api().heartConnect(viewer);if(!connected.user){notice(connectionMessage(connected.error));return;}setLinked(true);connectionChanged();if(own){notice("좋아요 계정이 연결되었어요.");return;}}
            if(own)return;
            const result=await api().heartSend(viewer,recipient,song);
            if(result.liked){likedKeys.add(key);if(likedKeys.size>512)likedKeys.delete(likedKeys.values().next().value!);setLiked(true);if(!result.duplicate)setBurst(true);}
            else notice(result.error==="unavailable"?"이 곡은 지금 좋아요를 받을 수 없어요.":"좋아요를 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
        }catch{notice("좋아요 서비스를 사용할 수 없어요.");}finally{setBusy(false);}
    };
    if(own&&linked)return null;
    const label=own?"좋아요 계정 연결":liked?"이미 좋아요를 누른 곡":!linked?"Discord 계정을 연결하고 좋아요 보내기":available?"좋아요 보내기":"좋아요 보내기 (상대방 연결 확인)";
    return <button type="button" className="musicord-heart" title="" aria-label={label} aria-pressed={liked} data-liked={liked} data-burst={burst} disabled={liked||busy} onClick={event=>void send(event)}><HeartIcon/>{burst&&<Sparks/>}</button>;
}

export function heartTitle(content:ReactNode,recipient:string,song:string){
    if(!validId.test(recipient)||!song)return content;
    return <span className="musicord-profile-title">{content}<ProfileHeart key={recipient+song} recipient={recipient} song={song}/></span>;
}

export function startHearts(panel:any){
    if(timer)return;style=document.createElement("style");style.textContent=css+noticeCss;document.head.append(style);
    let running=true,syncing=false,firstRunChecked=false,acking=false,owner="";
    let pending:HeartEvent[]=[];
    const completed=new Set<string>(),awaitingAck=new Set<string>();
    let active:{event:HeartEvent;node:HTMLElement;timeout:ReturnType<typeof setTimeout>}|undefined;
    const focused=()=>document.visibilityState==="visible"&&document.hasFocus();
    const removeNotice=()=>{if(active){clearTimeout(active.timeout);active.node.remove();active=undefined;}};
    const reset=(viewer:string)=>{removeNotice();owner=viewer;pending=[];completed.clear();awaitingAck.clear();};
    const flushAcks=async()=>{
        if(acking||!running||!awaitingAck.size||account()!==owner)return;
        acking=true;const viewer=owner,ids=[...awaitingAck].slice(0,30);
        try{
            if(await api().heartAcknowledge(viewer,ids)&&owner===viewer){
                for(const id of ids)awaitingAck.delete(id);
                if(completed.size>512){for(const id of completed){if(!awaitingAck.has(id)&&!pending.some(event=>event.id===id))completed.delete(id);if(completed.size<=512)break;}}
            }
        }catch{}finally{acking=false;}
    };
    const showNext=()=>{
        if(!running||active||!focused()||account()!==owner)return;
        const event=pending.find(item=>!completed.has(item.id));if(!event)return;
        const dismiss=()=>{
            if(active?.event.id!==event.id||active.node.dataset.closing==="true")return;
            if(!focused()){removeNotice();return;}
            completed.add(event.id);awaitingAck.add(event.id);clearTimeout(active.timeout);active.node.dataset.closing="true";
            active.timeout=setTimeout(()=>{removeNotice();showNext();},180);void flushAcks();
        };
        const node=makeHeartNotice(event,dismiss);document.body.append(node);
        active={event,node,timeout:setTimeout(dismiss,noticeDuration)};
    };
    const tick=async()=>{
        if(!running||syncing)return;syncing=true;
        try{
            const viewer=account();if(!validId.test(viewer)){reset("");return;}
            if(viewer!==owner)reset(viewer);
            if(!firstRunChecked){
                firstRunChecked=true;
                void api().heartFirstRun(viewer).then(result=>{if(result?.user){connectionChanged();notice("좋아요 계정이 연결되었어요.");}else if(result?.error)notice(connectionMessage(result.error));}).catch(()=>{});
            }
            const events=await api().heartEvents(viewer);
            if(!running||account()!==viewer)return;
            pending=events;
            if(active&&!completed.has(active.event.id)&&!pending.some(event=>event.id===active?.event.id))removeNotice();
            showNext();void flushAcks();
            const activity=panel.activity,published=activity?.published;
            const track=activity?.enabled&&!activity.blocked&&published?.details_url&&!panel.current?.track?.advert?{song:published.details_url}:null;
            await api().heartSync(viewer,track);
        }catch{}finally{syncing=false;}
    };
    const onWindowChange=()=>{if(focused()){showNext();void tick();}else removeNotice();};
    window.addEventListener("focus",onWindowChange);window.addEventListener("blur",onWindowChange);document.addEventListener("visibilitychange",onWindowChange);
    disposeNotices=()=>{running=false;removeNotice();window.removeEventListener("focus",onWindowChange);window.removeEventListener("blur",onWindowChange);document.removeEventListener("visibilitychange",onWindowChange);};
    timer=setInterval(()=>void tick(),1000);void tick();
}
export function stopHearts(){
    clearInterval(timer);timer=undefined;disposeNotices?.();disposeNotices=undefined;style?.remove();style=undefined;
    const viewer=account();if(validId.test(viewer))void api().heartSync(viewer,null).catch(()=>{});
}
