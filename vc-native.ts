/*
 * Musicord for Vencord
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { CspPolicies } from "@main/csp";
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
export { heartStatus, heartConnect, heartFirstRun, heartDisconnect, heartSync, heartEvents, heartAcknowledge, heartTrackStatus, heartSend } from "./heartsNative";

for (const domain of ["*.sndcdn.com", "*.scdn.co", "*.spotifycdn.com", "*.ytimg.com", "*.googleusercontent.com", "*.ggpht.com"]) {
    if (!CspPolicies[domain]) CspPolicies[domain] = ["img-src"];
}
CspPolicies["mwittrien.github.io"] = [...(CspPolicies["mwittrien.github.io"] || []), "font-src"];
const folder = join(process.env.APPDATA!, "MusicControls", "bridge");
const flags = join(process.env.APPDATA!, "MusicControls", "expanded.json");
const delay = 6500;
let serial = 0;
let commandTail = Promise.resolve();
const stateCache = new Map<string, { mtime: number; size: number; state: any }>();

export async function states() {
    try {
        const entries = (await readdir(folder)).filter(name => /^state-[0-9a-f]{32}\.json$/.test(name));
        const current = new Set(entries);
        for (const name of stateCache.keys()) if (!current.has(name)) stateCache.delete(name);
        return (await Promise.all(entries.slice(0, 40).map(async name => {
            try {
                const file = join(folder, name);
                const info = await stat(file);
                if (info.size > 524288 || Date.now() - info.mtimeMs > delay) { stateCache.delete(name); return; }
                const cached = stateCache.get(name);
                const s = cached?.mtime === info.mtimeMs && cached.size === info.size ? cached.state : JSON.parse(await readFile(file, "utf8"));
                if (cached?.state !== s) stateCache.set(name, { mtime: info.mtimeMs, size: info.size, state: s });
                if (name === "state-" + s.session + ".json" && s.track?.title && Date.now()-s.receivedAt < delay) return s;
            } catch {stateCache.delete(name);}
        }))).filter(Boolean);
    } catch { return []; }
}

export async function expansion(_event: unknown, value?: boolean) {
    if (typeof value === "boolean") {
        await mkdir(folder,{recursive:true});
        await writeFile(flags,JSON.stringify(value));
        return value;
    }
    return (await readFile(flags,"utf8").catch(()=>"false")) === "true";
}

export async function listening(_event: unknown, value?: boolean) {
    const file = join(folder, "listening.json");
    if (typeof value === "boolean") {
        await mkdir(folder, {recursive:true});
        await writeFile(file, JSON.stringify(value));
        return value;
    }
    return (await readFile(file, "utf8").catch(() => "false")) === "true";
}

export async function musicOnly(_event: unknown, value?: boolean) {
    const file = join(folder, "music-only.json");
    if (typeof value === "boolean") {
        await mkdir(folder, {recursive:true});
        await writeFile(file, JSON.stringify(value));
        return value;
    }
    return (await readFile(file,"utf8").catch(() => "false")) === "true";
}

export async function lyricMode(_event: unknown, value?: number) {
    const file = join(folder,"lyrics.json");
    if (value===0 || value===1 || value===2) {
        await mkdir(folder,{recursive:true});
        await writeFile(file,String(value));
        return value;
    }
    const stored = (await readFile(file,"utf8").catch(()=>"2")).trim();
    if(stored==="3")await writeFile(file,"2").catch(()=>{});
    return stored==="0"?0:stored==="1"?1:2;
}

export async function lyricSearch(_event: unknown, song: string, artist: string, mode="structured", duration=0) {
    if (!song || !artist || typeof song!=="string" || typeof artist!=="string" || song.length>180 || artist.length>140) return [];
    if (!["structured","signature","keywords"].includes(mode)) return [];
    const query = new URLSearchParams({track_name:song, artist_name:artist});
    if(mode==="signature"){
        if(!Number.isFinite(duration)||duration<=0||duration>3600)return [];
        query.set("duration",String(Math.round(duration)));
    }
    if(mode==="keywords")query.set("q",`${song} ${artist}`);
    const endpoint=mode==="signature"?"get":"search";
    const res = await fetch("https://lrclib.net/api/"+endpoint+"?"+query,{
        headers:{"User-Agent":"Musicord/2.7.1"}, credentials:"omit", redirect:"error", signal:AbortSignal.timeout(6500)
    });
    if(res.status===429)throw Error("LRCLIB rate limit");
    if (!res.ok || Number(res.headers.get("content-length"))>3000000) return [];
    const data = await res.json();
    const rows=Array.isArray(data)?data:mode==="signature"&&data?[data]:[];
    return rows.slice(0,20).map(({trackName,artistName,duration,plainLyrics,syncedLyrics,instrumental}) =>
        ({trackName,artistName,duration,plainLyrics,syncedLyrics,instrumental}));
}

export async function send(_event: unknown, session: string, command: Record<string, any>) {
    if (!/^[a-f0-9]{32}$/.test(session)) throw Error("Invalid session");
    if (!["toggle","previous","next","shuffle","repeat","mute","volume","seek","catalog","catalogClose","playItem","platform"].includes(command.action)) throw Error("Invalid command");
    const request = Date.now() + "-" + String(++serial).padStart(7,"0");
    const file = join(folder,"command-"+session+"-"+request+".json");
    const payload = JSON.stringify({...command,request});
    if (Buffer.byteLength(payload) > 1024) throw Error("Command too long");
    // Async writes can finish out of order during a drag. Serialize only the
    // handoff, leaving catalog replies independent of playback commands.
    const commit = commandTail.then(async()=>{
        await writeFile(file+".tmp",payload,{flag:"wx"});
        await rename(file+".tmp",file);
    });
    commandTail=commit.catch(()=>{});
    await commit;
    if (command.action !== "catalog" && command.action !== "playItem") return true;
    const result = join(folder,"catalog-"+session+"-"+request+".json");
    const start=Date.now();
    while (Date.now()-start<35000) {
        await wait(Date.now()-start<1000?32:100);
        try {
            if ((await stat(result)).size > 524288) break;
            const reply=JSON.parse(await readFile(result,"utf8"));
            if (reply.request!==request || reply.session!==session) break;
            await unlink(result).catch(()=>undefined);
            return reply;
        } catch {}
    }
    throw Error("Timeout");
}

export async function thumbnail(_event:unknown,path:string) {
    if(typeof path!=="string"||path.length>320||!/^\/[\w%-]+\/(?:sets\/)?[\w%-]+\/?$/.test(path))return "";
    const source="https://soundcloud.com"+path;
    const opts={redirect:"error" as const,signal:AbortSignal.timeout(6000)};
    try {
        const result=await fetch("https://soundcloud.com/oembed?format=json&url="+encodeURIComponent(source),opts);
        if(!result.ok)return "";
        const src=String((await result.json() as any).thumbnail_url||"");
        if(src&&new URL(src).hostname.endsWith(".sndcdn.com"))return src;
        if(path.includes("/sets/")){
            const page=await fetch(source,opts);
            if(page.ok)return (await page.text()).match(/<meta\s+property="og:image"\s+content="([^"]+)"/i)?.[1]||"";
        }
    }catch{}
    return "";
}

export async function ready() {
    await mkdir(folder,{recursive:true});
    await writeFile(join(folder, "panel.ready"),"2.7.1","utf8");
    return stat(join(folder,"check-lyrics")).then(()=>true,()=>false);
}

// Opt-in layout check for the local player. No titles, text or account data.
export async function checkLyrics(_event:unknown, numbers:number[]) {
    if(!Array.isArray(numbers)||numbers.length!==14||!numbers.every(Number.isFinite))return;
    if(!await stat(join(folder,"check-lyrics")).catch(()=>null))return;
    await writeFile(join(folder,"lyric-layout.json"),JSON.stringify(numbers),{flag:"wx"});
}
