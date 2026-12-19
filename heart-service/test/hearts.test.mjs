import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Miniflare } from "miniflare";
import { createHash, randomBytes } from "node:crypto";

const hash=value=>createHash("sha256").update(value).digest("hex");
const sender="123456789012345678",recipient="223456789012345678",third="323456789012345678";
const tokens=[randomBytes(32).toString("hex"),randomBytes(32).toString("hex"),randomBytes(32).toString("hex")];
const track="https://open.spotify.com/track/4cpVTktQTFEgrjKcLGFDX8";
const next="https://music.youtube.com/watch?v=demoAB12345";

test("authenticated likes are unique for each recipient and song, with private notifications",async()=>{
    const mf=new Miniflare({workers:[{config:{
        name:"musicord-test",compatibilityDate:"2026-12-19",
        manifest:{mainModule:"index.js",modules:{"index.js":{type:"esm",contents:await readFile(new URL("../src/index.js",import.meta.url),"utf8")}}},
        env:{DB:{type:"d1",id:"musicord-test-d1"},NOTIFY:{type:"durable-object",worker:"musicord-test",exportName:"Notifications"},PUBLIC_ORIGIN:{type:"text",value:"https://musicord-api.lil0ri.com"},DISCORD_CLIENT_ID:{type:"text",value:sender},AUTH_THROTTLE_KEY:{type:"text",value:randomBytes(32).toString("hex")}},
        exports:{Notifications:{type:"durable-object",storage:"sqlite"}}
    }}]});
    try{
        const db=await mf.getD1Database("DB");
        const schema=await readFile(new URL("../migrations/0001_hearts.sql",import.meta.url),"utf8");
        await db.batch(schema.split(";").map(s=>s.trim()).filter(Boolean).map(sql=>db.prepare(sql)));
        await db.exec((await readFile(new URL("../migrations/0002_pkce.sql",import.meta.url),"utf8")).trim());
        await db.exec((await readFile(new URL("../migrations/0003_auth_diagnostics.sql",import.meta.url),"utf8")).trim());
        for(const [i,id] of [sender,recipient,third].entries()){
            await db.prepare("INSERT INTO users(id,display_name) VALUES(?,?)").bind(id,["Verified Friend","Listener","Other Listener"][i]).run();
            await db.prepare("INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)").bind(hash(tokens[i]),id,Date.now()+600000).run();
        }
        const request=(path,method="GET",token=tokens[0],data)=>mf.dispatchFetch("http://localhost"+path,{method,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},...(data===undefined?{}:{body:JSON.stringify(data)})});
        assert.equal((await request("/v1/presence","POST","invalid",{active:true,song:track,title:"Song"})).status,401);
        assert.equal((await request("/v1/presence","POST",tokens[1],{active:true,song:track,title:"Song"})).status,200);
        assert.equal((await request("/v1/presence","POST",tokens[2],{active:true,song:track,title:"Song"})).status,200);
        const socketResponse=await mf.dispatchFetch("http://localhost/v1/stream",{headers:{Upgrade:"websocket","Sec-WebSocket-Protocol":"musicord, auth."+tokens[1]}});
        assert.equal(socketResponse.status,101);const socket=socketResponse.webSocket;socket.accept();
        const ping=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error("no websocket event")),5000);socket.addEventListener("message",event=>{clearTimeout(timer);resolve(event.data);});});
        const requests=await Promise.all(Array.from({length:8},()=>request("/v1/like","POST",tokens[0],{recipient,song:track,sender:"Forged Name"})));
        const results=await Promise.all(requests.map(response=>response.json()));
        assert.equal(results.filter(result=>result.liked&&!result.duplicate).length,1);
        assert.equal(results.filter(result=>result.duplicate).length,7);
        assert.equal(await ping,"inbox");
        const box=await (await request("/v1/inbox","GET",tokens[1])).json();
        assert.equal(box.events.length,1);assert.equal(box.events[0].sender,"Verified Friend");
        assert.equal((await (await request("/v1/inbox","GET",tokens[0])).json()).events.length,0);
        await request("/v1/ack","POST",tokens[0],{ids:[box.events[0].id]});
        assert.equal((await (await request("/v1/inbox","GET",tokens[1])).json()).events.length,1);
        await request("/v1/ack","POST",tokens[1],{ids:[box.events[0].id]});
        assert.equal((await (await request("/v1/inbox","GET",tokens[1])).json()).events.length,0);
        assert.equal((await request("/v1/like","POST",tokens[0],{recipient,song:track})).status,200);
        assert.equal((await request("/v1/like","POST",tokens[0],{recipient:third,song:track})).status,201);
        assert.equal((await request("/v1/like","POST",tokens[0],{recipient,song:next})).status,409);
        await request("/v1/presence","POST",tokens[1],{active:true,song:next,title:"Next song"});
        assert.equal((await request("/v1/like","POST",tokens[0],{recipient,song:next})).status,201);
        assert.equal((await request("/v1/like","POST",tokens[0],{recipient:sender,song:next})).status,400);
        const status=await(await request("/v1/track?recipient="+recipient+"&song="+encodeURIComponent(next))).json();assert.deepEqual(status,{available:true,liked:true});
        await request("/v1/presence","POST",tokens[1],{active:false});
        assert.equal((await(await request("/v1/track?recipient="+recipient+"&song="+encodeURIComponent(next))).json()).available,false);
        assert.equal((await request("/v1/track?recipient="+recipient+"&song="+encodeURIComponent("https://soundcloud.com/private/track?secret_token=x"))).status,400);
        const verifier=randomBytes(32).toString("hex"),start=await request("/auth/start","POST","",{challenge:hash(verifier)});
        assert.equal(start.status,200);const flow=await start.json();assert.equal(new URL(flow.authorizeUrl).hostname,"discord.com");
        const authorization=new URL(flow.authorizeUrl),storedVerifier=await db.prepare("SELECT oauth_verifier FROM auth_flows WHERE id=?").bind(flow.flow).first();
        assert.equal(authorization.searchParams.get("code_challenge_method"),"S256");assert.equal(authorization.searchParams.get("code_challenge"),createHash("sha256").update(storedVerifier.oauth_verifier).digest("base64url"));
        assert.equal((await request("/auth/poll","POST","",{flow:flow.flow,verifier})).status,202);
        assert.equal((await request("/auth/poll","POST","",{flow:flow.flow,verifier:randomBytes(32).toString("hex")})).status,410);
        await db.prepare("UPDATE auth_flows SET user_id=? WHERE id=?").bind(sender,flow.flow).run();
        const redemptions=await Promise.all(Array.from({length:5},()=>request("/auth/poll","POST","",{flow:flow.flow,verifier})));
        assert.equal(redemptions.filter(response=>response.status===200).length,1);
        const complete=redemptions.find(response=>response.status===200);
        const login=await complete.json();assert.equal(login.user.id,sender);assert.match(login.token,/^[a-f0-9]{64}$/);
        assert.equal((await request("/auth/poll","POST","",{flow:flow.flow,verifier})).status,410);
        assert.equal((await request("/v1/session","GET",login.token)).status,200);
        await request("/v1/logout","POST",login.token,{});assert.equal((await request("/v1/session","GET",login.token)).status,401);
        socket.close(1000,"done");
    }finally{await mf.dispose();}
});
