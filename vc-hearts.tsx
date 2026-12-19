/* Musicord heart activity UI. SPDX-License-Identifier: GPL-3.0-or-later */
import { showNotification } from "@api/Notifications";
import { React, UserStore, useEffect, useState } from "@webpack/common";
import type { ReactNode } from "react";

const api=()=>VencordNative.pluginHelpers.Musicord;
const account=()=>UserStore.getCurrentUser()?.id??"";
const validId=/^\d{15,22}$/;
const likedKeys=new Set<string>();
const notified=new Set<string>();
let timer:ReturnType<typeof setInterval>|undefined,style:HTMLStyleElement|undefined,syncing=false;

const css=`.musicord-profile-title{display:flex;align-items:center;gap:5px;min-width:0}.musicord-profile-title>:first-child{min-width:0;flex:0 1 auto}.musicord-heart{position:relative;display:grid;place-items:center;width:22px;height:22px;flex:0 0 22px;border:0;border-radius:6px;padding:3px;color:var(--text-muted,#949ba4);background:transparent;cursor:pointer;line-height:1}.musicord-heart svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;transition:transform .18s,color .15s,fill .15s}.musicord-heart:hover:not(:disabled) svg{transform:scale(1.14);color:var(--interactive-active,#ddd)}.musicord-heart[data-liked=true]{color:#e36688}.musicord-heart[data-liked=true] svg{fill:currentColor}.musicord-heart:disabled{cursor:default}.musicord-heart[data-burst=true] svg{animation:musicord-heart-pop .46s cubic-bezier(.23,.92,.26,1.22) both}.musicord-heart-sparks{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;z-index:10}.musicord-heart-sparks i{position:absolute;top:-2px;left:-2px;width:4px;height:4px;border-radius:50%;background:var(--spark);animation:musicord-heart-spark .62s cubic-bezier(.14,.69,.18,1) both;animation-delay:var(--delay);opacity:0}@keyframes musicord-heart-pop{0%{transform:scale(1)}20%{transform:scale(.72)}55%{transform:scale(1.36)}100%{transform:scale(1)}}@keyframes musicord-heart-spark{0%{opacity:0;transform:translate(0,0) scale(.2)}16%{opacity:1;transform:translate(calc(var(--dx)*.25),calc(var(--dy)*.25)) scale(1)}70%{opacity:.8}100%{opacity:0;transform:translate(var(--dx),var(--dy)) scale(.45)}}.musicord-cover-unmasked,.musicord-cover-unmasked img,div:has(> .musicord-square-badge) > :first-child,div:has(> .musicord-square-badge) > :first-child :is(img,svg,[mask],[clip-path]),div:has(> img.musicord-overlay-badge) > img:not(.musicord-overlay-badge),div:has(> img[alt="Musicord"]) > img:not([alt="Musicord"]){mask:none!important;-webkit-mask:none!important;clip-path:none!important}.musicord-square-badge,.musicord-overlay-badge{border-radius:7px!important;border:0!important;outline:0!important;box-shadow:none!important;background:transparent!important;mask:none!important;-webkit-mask:none!important;clip-path:none!important;z-index:1}.musicord-square-badge{overflow:visible!important;padding:0!important}.musicord-square-badge-image,.musicord-square-badge-image img{display:block;border-radius:7px!important;border:0!important;box-shadow:none!important;overflow:hidden!important}.musicord-overlay-badge{object-fit:cover}.musicord-cover-unmasked{overflow:hidden}.sc-hearts-connect{font:inherit!important;font-weight:650!important;padding:3px 6px!important;border-radius:5px!important;cursor:pointer}.sc-hearts-connect:disabled{opacity:.6;cursor:default}@media(prefers-reduced-motion:reduce){.musicord-heart[data-burst=true] svg,.musicord-heart-sparks i{animation:none!important}}`;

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
    return <button type="button" className="musicord-heart" title={label} aria-label={label} aria-pressed={liked} data-liked={liked} data-burst={burst} disabled={liked||busy} onClick={event=>void send(event)}><HeartIcon/>{burst&&<Sparks/>}</button>;
}

export function heartTitle(content:ReactNode,recipient:string,song:string){
    if(!validId.test(recipient)||!song)return content;
    return <span className="musicord-profile-title">{content}<ProfileHeart key={recipient+song} recipient={recipient} song={song}/></span>;
}

export function startHearts(panel:any){
    if(timer)return;style=document.createElement("style");style.textContent=css;document.head.append(style);
    let firstRunChecked=false;
    const tick=async()=>{
        if(syncing)return;syncing=true;
        try{
            const viewer=account();if(!validId.test(viewer))return;
            if(!firstRunChecked){
                firstRunChecked=true;
                void api().heartFirstRun(viewer).then(result=>{if(result?.user){connectionChanged();notice("좋아요 계정이 연결되었어요.");}else if(result?.error)notice(connectionMessage(result.error));}).catch(()=>{});
            }
            const activity=panel.activity,published=activity?.published;
            const track=activity?.enabled&&!activity.blocked&&published?.details_url&&!panel.current?.track?.advert?{song:published.details_url}:null;
            await api().heartSync(viewer,track);
            const events=await api().heartEvents(viewer),ids:string[]=[];
            for(const event of events){
                if(!notified.has(event.id)){notified.add(event.id);notice(`${event.sender}님이 좋아요를 눌렀어요.`);}
                ids.push(event.id);
            }
            if(ids.length&&await api().heartAcknowledge(viewer,ids))for(const id of ids)notified.delete(id);
        }catch{}finally{syncing=false;}
    };
    timer=setInterval(()=>void tick(),1500);void tick();
}
export function stopHearts(){
    clearInterval(timer);timer=undefined;style?.remove();style=undefined;notified.clear();
    const viewer=account();if(validId.test(viewer))void api().heartSync(viewer,null).catch(()=>{});
}
