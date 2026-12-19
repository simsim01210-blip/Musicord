import { DurableObject } from "cloudflare:workers";

const DISCORD_API="https://discord.com/api/v10";
const discordHeaders={"User-Agent":"Musicord (https://musicord.lil0ri.com/, 2.7.1)",Accept:"application/json"};
const ID=/^\d{15,22}$/;
const HEX=/^[a-f0-9]{64}$/;
const authLife=300000, sessionLife=30*86400000, presenceLife=150000;
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
const failure=(error,status=400)=>json({error},status);
const clean=(value,limit)=>Array.from(String(value??"").replace(/[\x00-\x1f\x7f]/g," ").trim()).slice(0,limit).join("");
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,"0")).join("");
async function hash(value){return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value))),v=>v.toString(16).padStart(2,"0")).join("");}
async function pkceChallenge(value){
    const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)));
    return btoa(String.fromCharCode(...digest)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
async function oauthFailure(response,stage){
    let code="",description="";
    try{const data=await response.json();code=String(data.error??"");description=String(data.error_description??"");}catch{}
    const allowed=["invalid_grant","invalid_client","invalid_request","unauthorized_client","unsupported_grant_type","access_denied","invalid_scope"];
    const suffix=/code.verifier|code.challenge|pkce/i.test(description)?"_pkce":/redirect.uri/i.test(description)?"_redirect":/expir/i.test(description)?"_expired":"";
    return `${stage}_${response.status}${allowed.includes(code)?"_"+code+suffix:""}`;
}
function authConfigured(env){return ID.test(env.DISCORD_CLIENT_ID??"")&&HEX.test(env.AUTH_THROTTLE_KEY??"");}

export function canonicalSong(value){
    if(typeof value!=="string"||value.length>256)return "";
    try{
        const url=new URL(value);
        if(url.protocol!=="https:"||url.username||url.password||url.port||url.hash)return "";
        if(url.hostname==="open.spotify.com"&&!url.search&&/^\/track\/[A-Za-z0-9]{22}$/.test(url.pathname))return url.origin+url.pathname;
        if(url.hostname==="music.youtube.com"&&url.pathname==="/watch"&&/^\?v=[\w-]{11}$/.test(url.search))return url.origin+url.pathname+url.search;
        if(url.hostname==="soundcloud.com"&&!url.search&&/^\/[^/]+\/[^/]+\/?$/.test(url.pathname))return url.origin+url.pathname.replace(/\/$/,"");
    }catch{}
    return "";
}

async function body(request){
    if(Number(request.headers.get("content-length"))>4096)throw Error("body");
    const reader=request.body?.getReader();
    if(!reader)return {};
    let text="",bytes=0;const decoder=new TextDecoder();
    for(;;){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>4096){await reader.cancel();throw Error("body");}text+=decoder.decode(value,{stream:true});}
    text+=decoder.decode();const data=JSON.parse(text);
    if(!data||typeof data!=="object"||Array.isArray(data))throw Error("body");return data;
}
async function session(env,token){
    if(!HEX.test(token??""))return null;
    const tokenHash=await hash(token);
    return env.DB.prepare("SELECT sessions.token_hash, sessions.user_id, sessions.expires_at, users.display_name FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>?").bind(tokenHash,Date.now()).first();
}
const notifyStub=(env,id)=>env.NOTIFY.get(env.NOTIFY.idFromName(id));
function completion(ok,detail=""){
    const text=ok?"계정 연결이 완료되었습니다. Musicord로 돌아가세요.":"계정 연결을 완료하지 못했습니다. Musicord에서 다시 시도하세요.";
    const info=detail?`<p style="color:#aaa;font-size:12px">${detail}</p>`:"";
    return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Musicord</title><style>body{background:#0b0b0b;color:#fff;font:16px system-ui;display:grid;min-height:100vh;place-items:center;margin:0}main{text-align:center;padding:25px}h1{font-size:28px}</style><main><h1>Musicord</h1><p>${text}</p>${info}</main></html>`,{headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'","Referrer-Policy":"no-referrer"}});
}

async function startAuth(request,env){
    if(!authConfigured(env))return failure("not_configured",503);
    const {challenge}=await body(request);if(!HEX.test(challenge??""))return failure("invalid_challenge");
    const now=Date.now(),id=random(),state=random(),oauthVerifier=random();
    const ipHash=await hash(env.AUTH_THROTTLE_KEY+":"+(request.headers.get("CF-Connecting-IP")||"local"));
    await env.DB.prepare("DELETE FROM auth_flows WHERE expires_at<?").bind(now).run();
    const inserted=await env.DB.prepare("INSERT INTO auth_flows(id,state,challenge,ip_hash,created_at,expires_at,oauth_verifier) SELECT ?,?,?,?,?,?,? WHERE (SELECT count(*) FROM auth_flows WHERE ip_hash=? AND created_at>?)<10").bind(id,state,challenge,ipHash,now,now+authLife,oauthVerifier,ipHash,now-authLife).run();
    if(!inserted.meta.changes)return failure("rate_limited",429);
    const redirect=env.PUBLIC_ORIGIN+"/auth/callback";
    const params=new URLSearchParams({client_id:env.DISCORD_CLIENT_ID,response_type:"code",redirect_uri:redirect,scope:"identify",state,prompt:"consent",code_challenge:await pkceChallenge(oauthVerifier),code_challenge_method:"S256"});
    return json({flow:id,authorizeUrl:"https://discord.com/oauth2/authorize?"+params,expiresIn:authLife/1000});
}
async function authCallback(url,env,ctx){
    const state=url.searchParams.get("state"),code=url.searchParams.get("code");
    if(!HEX.test(state??""))return completion(false);
    const flow=await env.DB.prepare("UPDATE auth_flows SET claimed=1 WHERE state=? AND claimed=0 AND consumed=0 AND expires_at>? RETURNING id,oauth_verifier").bind(state,Date.now()).first();
    if(!flow)return completion(false);
    let stage="oauth_request";
    try{
        if(!code||code.length>2048||!HEX.test(flow.oauth_verifier??""))throw Error("oauth");
        stage="token_network";
        const response=await fetch(DISCORD_API+"/oauth2/token",{method:"POST",headers:{...discordHeaders,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.DISCORD_CLIENT_ID,grant_type:"authorization_code",code,code_verifier:flow.oauth_verifier,redirect_uri:env.PUBLIC_ORIGIN+"/auth/callback"}),signal:AbortSignal.timeout(12000)});
        if(!response.ok){stage=await oauthFailure(response,"token");throw Error("oauth");}
        stage="token_format";
        const token=(await response.json()).access_token;if(typeof token!=="string")throw Error("oauth");
        stage="identity_network";
        const info=await fetch(DISCORD_API+"/users/@me",{headers:{...discordHeaders,Authorization:"Bearer "+token},signal:AbortSignal.timeout(12000)});
        ctx.waitUntil(fetch(DISCORD_API+"/oauth2/token/revoke",{method:"POST",headers:{...discordHeaders,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({client_id:env.DISCORD_CLIENT_ID,token}),signal:AbortSignal.timeout(12000)}).catch(()=>{}));
        if(!info.ok){stage=await oauthFailure(info,"identity");throw Error("identity");}
        stage="identity_format";
        const user=await info.json();const name=clean(user.global_name||user.username,80);
        if(!ID.test(user.id)||!name)throw Error("identity");
        stage="identity_storage";
        await env.DB.batch([
            env.DB.prepare("INSERT INTO users(id,display_name) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET display_name=excluded.display_name").bind(user.id,name),
            env.DB.prepare("UPDATE auth_flows SET user_id=?,oauth_verifier=NULL WHERE id=? AND expires_at>?").bind(user.id,flow.id,Date.now())
        ]);
        return completion(true);
    }catch{await env.DB.prepare("UPDATE auth_flows SET failed=1,oauth_verifier=NULL,failure_code=? WHERE id=?").bind(stage,flow.id).run();return completion(false,stage);}
}
async function authPoll(request,env){
    const {flow,verifier}=await body(request);
    if(!HEX.test(flow??"")||!HEX.test(verifier??""))return failure("invalid_flow");
    const challenge=await hash(verifier),now=Date.now();
    const row=await env.DB.prepare("SELECT user_id,failed,consumed,failure_code FROM auth_flows WHERE id=? AND challenge=? AND expires_at>?").bind(flow,challenge,now).first();
    if(!row||row.consumed)return failure("expired",410);
    if(row.failed)return failure(row.failure_code||"authorization_failed",410);
    if(!row.user_id)return json({pending:true},202);
    const token=random(),tokenHash=await hash(token);
    const results=await env.DB.batch([
        env.DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) SELECT ?,user_id,? FROM auth_flows WHERE id=? AND challenge=? AND consumed=0 AND failed=0 AND expires_at>? AND user_id IS NOT NULL").bind(tokenHash,now+sessionLife,flow,challenge,now),
        env.DB.prepare("UPDATE auth_flows SET consumed=1 WHERE id=? AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=?)").bind(flow,tokenHash),
        env.DB.prepare("DELETE FROM sessions WHERE expires_at<?").bind(now)
    ]);
    if(!results[0].meta.changes)return failure("expired",410);
    const user=await env.DB.prepare("SELECT id,display_name FROM users WHERE id=?").bind(row.user_id).first();
    return json({token,user});
}

async function presence(request,env,who){
    const {active,song}=await body(request);
    if(active===false){await env.DB.prepare("DELETE FROM presence WHERE user_id=? AND session_hash=?").bind(who.user_id,who.token_hash).run();return json({ok:true});}
    const link=canonicalSong(song);
    if(active!==true||!link)return failure("invalid_song");
    const now=Date.now();
    const stored=await env.DB.prepare("INSERT INTO presence(user_id,session_hash,song_hash,expires_at) SELECT user_id,token_hash,?,? FROM sessions WHERE token_hash=? AND expires_at>? ON CONFLICT(user_id) DO UPDATE SET session_hash=excluded.session_hash,song_hash=excluded.song_hash,expires_at=excluded.expires_at").bind(await hash(link),now+presenceLife,who.token_hash,now).run();
    return stored.meta.changes?json({ok:true}):failure("unauthorized",401);
}
async function trackStatus(url,env,who){
    const recipient=url.searchParams.get("recipient"),song=canonicalSong(url.searchParams.get("song"));
    if(!ID.test(recipient??"")||!song)return failure("invalid_song");
    if(recipient===who.user_id)return json({available:false,liked:false});
    const songHash=await hash(song);
    const now=Date.now();
    const row=await env.DB.prepare("SELECT EXISTS(SELECT 1 FROM presence JOIN sessions ON sessions.token_hash=presence.session_hash WHERE presence.user_id=? AND song_hash=? AND presence.expires_at>? AND sessions.expires_at>?) AS available, EXISTS(SELECT 1 FROM likes WHERE sender_id=? AND recipient_id=? AND song_hash=?) AS liked").bind(recipient,songHash,now,now,who.user_id,recipient,songHash).first();
    return json({available:!!row.available,liked:!!row.liked});
}
async function sendLike(request,env,who,ctx){
    const {recipient,song}=await body(request),link=canonicalSong(song);
    if(!ID.test(recipient??"")||!link||recipient===who.user_id)return failure("invalid_song");
    const songHash=await hash(link),now=Date.now(),id=random();
    const prior=await env.DB.prepare("SELECT id FROM likes WHERE sender_id=? AND recipient_id=? AND song_hash=?").bind(who.user_id,recipient,songHash).first();
    if(prior)return json({liked:true,duplicate:true});
    const insert=await env.DB.prepare("INSERT INTO likes(id,sender_id,recipient_id,song_hash,created_at) SELECT ?,?,?,?,? FROM presence JOIN sessions AS receiver_session ON receiver_session.token_hash=presence.session_hash WHERE presence.user_id=? AND song_hash=? AND presence.expires_at>? AND receiver_session.expires_at>? AND EXISTS(SELECT 1 FROM sessions WHERE token_hash=? AND expires_at>?) AND (SELECT count(*) FROM likes WHERE sender_id=? AND created_at>?)<20 ON CONFLICT(sender_id,recipient_id,song_hash) DO NOTHING RETURNING id").bind(id,who.user_id,recipient,songHash,now,recipient,songHash,now,now,who.token_hash,now,who.user_id,now-60000).first();
    if(!insert){
        const duplicate=await env.DB.prepare("SELECT id FROM likes WHERE sender_id=? AND recipient_id=? AND song_hash=?").bind(who.user_id,recipient,songHash).first();
        if(duplicate)return json({liked:true,duplicate:true});
        return failure("unavailable_or_limited",409);
    }
    // Only the authenticated sender's display name is used. The receiver alone
    // can read their inbox; the unique SQL constraint prevents duplicate alerts.
    ctx.waitUntil(notifyStub(env,recipient).fetch("https://notify.internal/ping",{method:"POST"}).catch(()=>{}));
    return json({liked:true,duplicate:false},201);
}
async function inbox(env,who){
    const {results}=await env.DB.prepare("SELECT likes.id, users.display_name AS sender, likes.created_at FROM likes JOIN users ON users.id=likes.sender_id WHERE recipient_id=? AND acknowledged=0 ORDER BY likes.created_at,likes.id LIMIT 30").bind(who.user_id).all();
    return json({events:results});
}
async function acknowledge(request,env,who){
    const {ids}=await body(request);
    if(!Array.isArray(ids)||ids.length>30||!ids.every(id=>HEX.test(id)))return failure("invalid_ids");
    if(ids.length)await env.DB.batch(ids.map(id=>env.DB.prepare("UPDATE likes SET acknowledged=1 WHERE id=? AND recipient_id=?").bind(id,who.user_id)));
    return json({ok:true});
}
async function logout(env,who,ctx){
    await env.DB.batch([
        env.DB.prepare("DELETE FROM presence WHERE user_id=? AND session_hash=?").bind(who.user_id,who.token_hash),
        env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(who.token_hash)
    ]);
    ctx.waitUntil(notifyStub(env,who.user_id).fetch("https://notify.internal/revoke",{method:"POST",body:who.token_hash}).catch(()=>{}));
    return json({ok:true});
}

export class Notifications extends DurableObject {
    async fetch(request){
        const path=new URL(request.url).pathname;
        if(path==="/socket"){
            const pair=new WebSocketPair(),[client,server]=Object.values(pair);
            this.ctx.acceptWebSocket(server);
            server.serializeAttachment({session:request.headers.get("x-musicord-session"),expires:Number(request.headers.get("x-musicord-expires"))});
            this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping","pong"));
            return new Response(null,{status:101,webSocket:client,headers:{"Sec-WebSocket-Protocol":"musicord"}});
        }
        if(path==="/ping"&&request.method==="POST"){
            for(const socket of this.ctx.getWebSockets()){
                try{if(socket.deserializeAttachment()?.expires<=Date.now())socket.close(1000,"expired");else socket.send("inbox");}catch{}
            }
            return json({ok:true});
        }
        if(path==="/revoke"&&request.method==="POST"){
            const session=await request.text();
            for(const socket of this.ctx.getWebSockets())if(socket.deserializeAttachment()?.session===session)socket.close(1000,"signed out");
            return json({ok:true});
        }
        return failure("not_found",404);
    }
    webSocketMessage(socket){socket.close(1008,"Unsupported message");}
    webSocketClose(socket,code,reason){if(code!==1006)socket.close(code,reason);}
    webSocketError(socket){try{socket.close(1011,"Connection error");}catch{}}
}

export default {
    async fetch(request,env,ctx){
        const url=new URL(request.url),method=request.method,path=url.pathname;
        try{
            if(path==="/health"&&method==="GET")return json({ok:true,authConfigured:authConfigured(env)});
            if(path==="/auth/start"&&method==="POST")return await startAuth(request,env);
            if(path==="/auth/callback"&&method==="GET")return await authCallback(url,env,ctx);
            if(path==="/auth/poll"&&method==="POST")return await authPoll(request,env);
            if(!path.startsWith("/v1/"))return failure("not_found",404);
            const protocols=(request.headers.get("Sec-WebSocket-Protocol")||"").split(",").map(v=>v.trim());
            const token=path==="/v1/stream"?protocols.find(v=>v.startsWith("auth."))?.slice(5):request.headers.get("Authorization")?.replace(/^Bearer /,"");
            const who=await session(env,token);if(!who)return failure("unauthorized",401);
            if(path==="/v1/stream"&&method==="GET"&&request.headers.get("Upgrade")?.toLowerCase()==="websocket"&&protocols.includes("musicord")){
                return await notifyStub(env,who.user_id).fetch("https://notify.internal/socket",{headers:{Upgrade:"websocket","x-musicord-session":who.token_hash,"x-musicord-expires":String(who.expires_at)}});
            }
            if(path==="/v1/session"&&method==="GET")return json({user:{id:who.user_id,display_name:who.display_name}});
            if(path==="/v1/presence"&&method==="POST")return await presence(request,env,who);
            if(path==="/v1/track"&&method==="GET")return await trackStatus(url,env,who);
            if(path==="/v1/like"&&method==="POST")return await sendLike(request,env,who,ctx);
            if(path==="/v1/inbox"&&method==="GET")return await inbox(env,who);
            if(path==="/v1/ack"&&method==="POST")return await acknowledge(request,env,who);
            if(path==="/v1/logout"&&method==="POST")return await logout(env,who,ctx);
            return failure("not_found",404);
        }catch(error){return failure(error instanceof SyntaxError||error?.message==="body"?"invalid_body":"service_unavailable",error instanceof SyntaxError||error?.message==="body"?400:503);}
    }
};
