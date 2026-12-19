"use strict";

function createSoundCloudCatalog(send, playerTab) {
    const likesUrl = "https://soundcloud.com/you/likes";
    const playlistsUrl = "https://soundcloud.com/you/sets";
    const groups = new Map();
    let scratchTab = null;
    let scratchUrl = "";
    let catalogTail = Promise.resolve();
    let playingTab = null;
    let nextId = 0;
    let epoch = 0;

    const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
    const groupKey = ({kind, collection}) => kind === "playlist" ? kind + ":" + collection : kind;

    function sameTrack(first, second) {
        try {
            return new URL(first).pathname.replace(/\/$/, "") === new URL(second).pathname.replace(/\/$/, "");
        } catch {
            return false;
        }
    }

    async function waitFor(tab, message, accept, timeout, canceled=()=>false) {
        const until = Date.now() + timeout;
        do {
            if(canceled())return false;
            const response = await send(tab, message, 850);
            if(canceled())return false;
            if (accept(response)) return true;
            await sleep(100);
        } while (Date.now() < until);
        return false;
    }

    async function releaseScratch() {
        const id = scratchTab;
        scratchTab = null;
        scratchUrl = "";
        if (id === null) return;
        const tab = await chrome.tabs.get(id).catch(() => null);
        if (tab && !tab.active) await chrome.tabs.remove(id).catch(() => {});
    }

    async function libraryTab(url) {
        const tab = scratchTab === null ? null : await chrome.tabs.get(scratchTab).catch(() => null);
        if (!tab || tab.active) {
            const next = await chrome.tabs.create({url: "about:blank", active: false});
            scratchTab = next.id;
            await chrome.tabs.update(scratchTab, {url});
        } else if (scratchUrl !== url) {
            await chrome.tabs.update(scratchTab, {url});
        }
        scratchUrl = url;
        return scratchTab;
    }

    function records(message, input) {
        const key = groupKey(message);
        const previous = groups.get(key)?.entries ?? [];
        const entries = message.more ? [...previous] : [];
        const identity = row => message.kind === "queue" ? row.offset + ":" + row.url : row.url;
        const oldIds = new Map(previous.map(row => [identity(row), row.id]));
        const seen = new Set(entries.map(identity));
        const added = [];
        for (const row of input.rows) {
            if (!row.url?.startsWith("https://soundcloud.com/") || !row.title || seen.has(identity(row))) continue;
            seen.add(identity(row));
            const entry = {...row, id: oldIds.get(identity(row)) ?? "i" + nextId++};
            entries.push(entry);
            added.push(entry);
        }
        const group = {entries, next: input.next ?? 0};
        groups.set(key, group);
        return added.map(({id, title, artist, art, url}) => {
            const path = new URL(url).pathname;
            const publicPath = /^\/[^/]+\/(?:sets\/)?[^/]+\/?$/.test(path) && !/\/s-[a-z0-9]+\/?$/i.test(path);
            return {id, title, artist, art, path: publicPath && path.length < 320 ? path : ""};
        });
    }

    async function load(message, emit, currentEpoch) {
        const {kind, request} = message;
        const reply = data => {
            if (epoch === currentEpoch) emit({type: "catalog", request, ...data});
        };
        try {
            let input;
            if (kind === "queue") {
                const tab = playerTab();
                if (tab === undefined) throw Error("SoundCloud에서 곡을 먼저 재생해 주세요.");
                input = await send(tab, {
                    type: "sc-queue-rows", more: message.more, offset: groups.get(groupKey(message))?.next
                }, 15000);
            } else {
                const playlist = kind === "playlist" ? groups.get("playlists")?.entries.find(row => row.id === message.collection) : null;
                if (kind === "playlist" && !playlist) throw Error("플레이리스트 목록을 새로고침해 주세요.");
                const url = playlist?.url ?? (kind === "likes" ? likesUrl : playlistsUrl);
                const tab = await libraryTab(url);
                const reached = await waitFor(tab, {type: "sc-at-page", url}, answer => answer?.at, 6500);
                if (!reached) throw Error("Chrome의 SoundCloud 로그인 상태와 보관함 페이지를 확인해 주세요.");
                input = await send(tab, {type: "sc-library-rows", playlists: kind === "playlists", more: message.more}, 12500);
            }
            if (input?.signIn) throw Error("Chrome의 SoundCloud에 로그인한 뒤 다시 열어 주세요.");
            if (!Array.isArray(input?.rows)) throw Error("SoundCloud 목록을 불러오지 못했어요. 다시 시도해 주세요.");
            if (epoch === currentEpoch) reply({status: "ready", rows: records(message, input), more: input.more === true});
        } catch (error) {
            reply({status: "error", message: error.message});
        }
    }

    async function play(message, emit) {
        const request = message.request;
        if (playingTab !== null) {
            emit({type: "catalog", request, status: "error", message: "이전 곡을 여는 중이에요."});
            return;
        }
        const tab = playerTab();
        const item = groups.get(groupKey(message))?.entries.find(row => row.id === message.item);
        if (tab === undefined || !item) {
            emit({type: "catalog", request, status: "error", message: "곡을 다시 선택해 주세요."});
            return;
        }
        playingTab = tab;
        const playEpoch=soundCloudPlayEpoch;
        const canceled=()=>playEpoch!==soundCloudPlayEpoch;
        try {
            const playing = () => waitFor(tab, {type: "snapshot"},
                track => track?.playing && sameTrack(track.url, item.url), 4200,canceled);
            const attempt = (direct = false) => send(tab, {type: "sc-play-library", item, direct}, 1600);
            let started;
            if (message.kind === "queue") {
                started = await send(tab, {type: "sc-play-queue", item}, 5000) && await playing();
            } else {
                const context=message.kind==="playlist" ? groups.get("playlists")?.entries.find(row=>row.id===message.collection)?.url :
                    message.kind==="likes" ? likesUrl : null;
                started = (!context||sameSoundCloudPage(location.href,context)) &&
                    await attempt(true) && await playing();
                if (!started) {
                    if(canceled())throw Error("재생 요청이 취소됐어요.");
                    // WebView navigation replaces the JS context. Carry the in-memory row IDs across it.
                    const keep=[];
                    let size=0;
                    for(const key of new Set([groupKey(message),"playlists","likes",...groups.keys()])){
                        const group=groups.get(key);
                        if(!group||key==="queue")continue;
                        const rows=group.entries.map(({id,title,url,offset})=>({id,title,url,offset}));
                        const entry=[key,{entries:rows,next:group.next}];
                        const bytes=new TextEncoder().encode(JSON.stringify(entry)).length;
                        if(size+bytes>400000)continue;
                        size+=bytes;keep.push(entry);
                    }
                    const page=context&&!sameSoundCloudPage(location.href,context)?context:item.url;
                    emit({type:"sc-open",request,url:page,track:item.url,title:item.title,offset:item.offset,keep,nextId});
                    return;
                }
            }
            if (!started) throw Error("SoundCloud에서 이 곡을 재생하지 못했어요. 목록을 새로고침하거나 SoundCloud에서 곡을 확인해 주세요.");
            emit({type: "catalog", request, status: "played"});
        } catch (error) {
            emit({type: "catalog", request, status: "error", message: error.message});
        } finally {
            playingTab = null;
        }
    }

    return {
        async resume(message,emit) {
            const {request,url,title,keep}=message;
            const playEpoch=soundCloudPlayEpoch;
            const canceled=()=>playEpoch!==soundCloudPlayEpoch;
            let started=false;
            try{
                for(const [key,value] of keep)groups.set(key,value);
                nextId=message.nextId;
                const direct=sameSoundCloudPage(url,message.track);
                const item={url:message.track,title,offset:message.offset,loadContext:!direct};
                if(sameSoundCloudPage(location.href,url)){
                    const until=Date.now()+(direct?5400:2600);
                    let ok=false;
                    do{
                        if(canceled()||!sameSoundCloudPage(location.href,url))break;
                        const frame=direct&&document.querySelector("iframe.webiIframe")?.contentDocument;
                        if(frame&&frame.location.origin===location.origin){
                            const play=frame.querySelector('button[aria-label="Play" i],button[aria-label="재생"]');
                            if(available(play)&&play.getClientRects().length&&frame.querySelector("h1")){
                                play.click();ok=true;break;
                            }
                        }
                        if(await playLibraryEntry(item,direct)){ok=true;break;}
                        await delay(95);
                    }while(Date.now()<until);
                    started=ok&&await waitFor(1,{type:"snapshot"},track=>track?.playing&&sameTrack(track.url,item.url),direct?5500:3100,canceled);
                    if(!started&&!direct&&!canceled()){
                        emit({...message,url:item.url});return;
                    }
                }
            }catch{}
            emit({type:"catalog",request,status:started?"played":"error",message:started?"":"SoundCloud가 선택한 곡을 재생하지 못했어요."});
        },
        isScratch: id => id === scratchTab,
        isNavigating: id => id === playingTab,
        closed: id => {
            if (id === scratchTab) {
                scratchTab = null;
                scratchUrl = "";
            }
        },
        handle(message, emit) {
            if (message.action === "catalog") {
                const currentEpoch = epoch;
                if (message.kind === "queue") void load(message, emit, currentEpoch);
                else catalogTail = catalogTail.then(() => epoch === currentEpoch && load(message, emit, currentEpoch));
            } else if (message.action === "playItem") {
                void play(message, emit);
            } else if (message.action === "catalogClose") {
                this.close();
            } else {
                return false;
            }
            return true;
        },
        close() {
            epoch++;
            const closing = epoch;
            catalogTail = catalogTail.then(() => epoch === closing && releaseScratch()).catch(() => {});
        }
    };
}
