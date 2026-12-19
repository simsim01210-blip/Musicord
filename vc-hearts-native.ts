/* Musicord authenticated heart notifications. SPDX-License-Identifier: GPL-3.0-or-later */
import { safeStorage, shell } from "electron";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const origin="https://musicord-api.lil0ri.com";
const directory=join(process.env.APPDATA!,"MusicControls","bridge");
const credential=join(directory,"hearts-session.bin");
const firstRun=join(directory,"hearts-onboarding-seen");
const validId=/^\d{15,22}$/;
type User={id:string;display_name:string};
type Session={token:string;user:User};
type HeartEvent={id:string;sender:string;created_at:number};
type Track={song:string};
let loaded:Promise<void>|undefined;
let session:Session|undefined;
let connecting:Promise<{user?:User;error?:string}>|undefined;
let socket:WebSocket|undefined,retrySocket=0;
let lastPresence:string|null=null,presenceAt=0,presenceRetryAt=0,lastInbox=0,inboxBusy=false;
const received=new Map<string,HeartEvent>();
const acknowledged=new Set<string>();

function load(){
    return loaded??=(async()=>{
        try{
            if(!safeStorage.isEncryptionAvailable())return;
            const saved=JSON.parse(safeStorage.decryptString(await readFile(credential))) as Session;
            if(/^[a-f0-9]{64}$/.test(saved.token)&&validId.test(saved.user.id)&&typeof saved.user.display_name==="string")session=saved;
        }catch{}
    })();
}
function closeSocket(){const previous=socket;socket=undefined;previous?.close();}
async function clearSession(){session=undefined;closeSocket();received.clear();acknowledged.clear();lastPresence=null;presenceAt=0;presenceRetryAt=0;await unlink(credential).catch(()=>{});}
async function request(path:string,method="GET",data?:unknown,token=session?.token){
    const response=await fetch(origin+path,{method,headers:{"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{})},...(data===undefined?{}:{body:JSON.stringify(data)}),credentials:"omit",redirect:"error",signal:AbortSignal.timeout(10000)});
    const result=await response.json() as any;
    if(response.status===401&&token&&token===session?.token)await clearSession();
    return {status:response.status,...result};
}
async function save(value:Session){
    if(!safeStorage.isEncryptionAvailable())throw Error("secure storage unavailable");
    await mkdir(directory,{recursive:true});
    await writeFile(credential+".tmp",safeStorage.encryptString(JSON.stringify(value)));
    await rename(credential+".tmp",credential);
    session=value;received.clear();acknowledged.clear();lastPresence=null;presenceAt=0;presenceRetryAt=0;
}
async function connect(expected:string){
    if(!validId.test(expected))return {error:"wrong_account"};
    await load();
    if(session?.user.id===expected)return {user:session.user};
    if(!safeStorage.isEncryptionAvailable())return {error:"secure_storage"};
    try{
        const verifier=randomBytes(32).toString("hex"),challenge=createHash("sha256").update(verifier).digest("hex");
        const start=await request("/auth/start","POST",{challenge},"");
        if(start.status!==200)return {error:"server"};
        const url=new URL(start.authorizeUrl);
        if(url.origin!=="https://discord.com"||url.pathname!=="/oauth2/authorize"||!/^[a-f0-9]{64}$/.test(start.flow))return {error:"server"};
        await shell.openExternal(url.href);
        const deadline=Date.now()+Math.min(300,Number(start.expiresIn)||300)*1000;
        while(Date.now()<deadline){
            await wait(2500);
            const result=await request("/auth/poll","POST",{flow:start.flow,verifier},"");
            if(result.pending)continue;
            if(result.status!==200||!result.token||!result.user)return {error:"authorization"};
            if(result.user.id!==expected){await request("/v1/logout","POST",{},result.token).catch(()=>{});return {error:"wrong_account"};}
            if(session){await request("/v1/logout","POST",{}).catch(()=>{});await clearSession();}
            await save({token:result.token,user:result.user});
            return {user:result.user as User};
        }
        return {error:"authorization"};
    }catch{return {error:"server"};}
}
async function collect(){
    if(!session||inboxBusy)return;
    inboxBusy=true;lastInbox=Date.now();const token=session.token;
    try{
        const result=await request("/v1/inbox","GET",undefined,token);
        if(session?.token!==token||result.status!==200||!Array.isArray(result.events))return;
        for(const event of result.events.slice(0,30))if(/^[a-f0-9]{64}$/.test(event.id)&&!acknowledged.has(event.id)&&typeof event.sender==="string"&&Number.isFinite(event.created_at))received.set(event.id,{id:event.id,sender:event.sender,created_at:event.created_at});
    }catch{}finally{inboxBusy=false;}
}
function openSocket(){
    if(!session||socket||Date.now()<retrySocket)return;
    const token=session.token;retrySocket=Date.now()+10000;
    try{
        const connected=new WebSocket(origin.replace("https:","wss:")+"/v1/stream",["musicord","auth."+token]);
        socket=connected;
        connected.addEventListener("open",()=>{if(socket===connected)void collect();});
        connected.addEventListener("message",event=>{if(socket===connected&&event.data==="inbox")void collect();});
        connected.addEventListener("close",()=>{if(socket===connected)socket=undefined;retrySocket=Date.now()+10000;});
        connected.addEventListener("error",()=>{if(socket===connected)closeSocket();});
    }catch{socket=undefined;}
}
function matching(account:string){return !!session&&session.user.id===account;}

export async function heartStatus(_event:unknown,account:string){await load();return matching(account)?{user:session!.user}:{user:null};}
export async function heartConnect(_event:unknown,account:string){
    if(connecting)return connecting;
    connecting=connect(account);try{return await connecting;}finally{connecting=undefined;}
}
// Once per installation, offer the official Discord consent page after Discord's
// current account is available. Declining or closing the page never blocks playback.
export async function heartFirstRun(event:unknown,account:string){
    if(!validId.test(account))return null;
    await load();
    try{
        await mkdir(directory,{recursive:true});
        await writeFile(firstRun,"1",{flag:"wx"});
    }catch{return null;}
    if(matching(account))return null;
    return heartConnect(event,account);
}
export async function heartDisconnect(){await load();if(session)await request("/v1/logout","POST",{}).catch(()=>{});await clearSession();return true;}
export async function heartSync(_event:unknown,account:string,track:Track|null){
    await load();
    if(!matching(account)){closeSocket();if(session&&lastPresence){await request("/v1/presence","POST",{active:false}).catch(()=>{});lastPresence="";}return false;}
    openSocket();
    if(Date.now()-lastInbox>(socket?.readyState===1?60000:10000))void collect();
    const key=typeof track?.song==="string"?track.song:"";
    if(key===lastPresence&&(!key||Date.now()-presenceAt<60000))return true;
    if(Date.now()<presenceRetryAt)return false;
    try{
        if(track&&(typeof track.song!=="string"||track.song.length>256))return false;
        const result=await request("/v1/presence","POST",key?{active:true,song:track!.song}:{active:false});
        if(result.status===200){lastPresence=key;presenceAt=Date.now();presenceRetryAt=0;return true;}
    }catch{}presenceRetryAt=Date.now()+10000;return false;
}
export async function heartEvents(_event:unknown,account:string){await load();return matching(account)?[...received.values()].slice(0,30):[];}
export async function heartAcknowledge(_event:unknown,account:string,ids:string[]){
    await load();if(!matching(account)||!Array.isArray(ids)||ids.length>30||!ids.every(id=>/^[a-f0-9]{64}$/.test(id)))return false;
    const token=session!.token;
    try{
        const result=await request("/v1/ack","POST",{ids},token);
        if(result.status===200&&session?.token===token){
            const refill=received.size>=30;
            for(const id of ids){received.delete(id);acknowledged.add(id);}
            while(acknowledged.size>512)acknowledged.delete(acknowledged.values().next().value!);
            if(refill)lastInbox=0;
            return true;
        }
    }catch{}return false;
}
export async function heartTrackStatus(_event:unknown,account:string,recipient:string,song:string){
    await load();if(!matching(account))return {connected:false,available:false,liked:false};
    if(!validId.test(recipient)||typeof song!=="string"||song.length>256)return {connected:true,available:false,liked:false};
    try{const result=await request("/v1/track?"+new URLSearchParams({recipient,song}));return {connected:matching(account),available:!!result.available,liked:!!result.liked};}catch{return {connected:true,available:false,liked:false};}
}
export async function heartSend(_event:unknown,account:string,recipient:string,song:string){
    await load();if(!matching(account))return {error:"connect"};
    if(!validId.test(recipient)||typeof song!=="string"||song.length>256)return {error:"unavailable"};
    try{const result=await request("/v1/like","POST",{recipient,song});return result.liked?{liked:true,duplicate:!!result.duplicate}:{error:"unavailable"};}catch{return {error:"server"};}
}
