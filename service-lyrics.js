// Use only lyrics that the active service has already made available.
// Leave normal closed captions and their playback preferences alone.
let spotifyLyricIdentity="",spotifyLyricSheet="",spotifyOldSheet="";
let soundCloudCaptionTrack=null;
function restoreSoundCloudCaptions(){
    if(soundCloudCaptionTrack?.mode==="hidden")soundCloudCaptionTrack.mode="disabled";
    soundCloudCaptionTrack=null;
}
function serviceLyrics(media,spotifyTrack) {
    try {
        const tracks = (media || document.querySelector("audio, video"))?.textTracks;
        const candidates=Array.from(tracks||[]);
        const soundCloud=typeof location!=="undefined"&&location.origin==="https://soundcloud.com";
        if(soundCloud&&soundCloudCaptionTrack&&!candidates.includes(soundCloudCaptionTrack))restoreSoundCloudCaptions();
        for (const track of candidates) {
            const nativeSoundCloudCaption=soundCloud&&["captions","subtitles"].includes(track.kind);
            if(nativeSoundCloudCaption&&track.mode==="disabled"&&!soundCloudCaptionTrack){
                soundCloudCaptionTrack=track;track.mode="hidden";
            }
            if ((!/lyrics?|가사|歌詞/i.test(track.label || "")&&!nativeSoundCloudCaption) || !track.cues?.length) continue;
            const rows = [];
            let size = 0;
            for (const cue of Array.from(track.cues).slice(0,800)) {
                const text = String(cue.text || "").replace(/<[^>]+>/g,"").trim().slice(0,280);
                if ((size+=text.length)>20000) break;
                rows.push([cue.startTime,text,cue.endTime]);
            }
            if (rows.length) return {rows};
        }
        const synced = document.querySelector('[data-synced-lyrics],script[type="text/lrc"]');
        if (synced) {
            const lrc = synced.getAttribute("data-synced-lyrics") || synced.textContent;
            if (lrc?.includes("[")) return {lrc:lrc.slice(0,24000)};
        }
        const selector='[data-testid="lyrics-line"],[data-testid="fullscreen-lyric"],.lyrics-lyricsContent-lyric,[data-testid="lyrics-active-line"]';
        const root=document.querySelector('#main-view');
        const mainLines=Array.from(root?.querySelectorAll(selector)||[]);
        const lines=(mainLines.length?mainLines:Array.from(document.querySelectorAll(selector)))
            .filter(node=>!node.parentElement?.closest(selector)&&!node.closest('[hidden],[aria-hidden="true"]')&&node.getClientRects().length>0);
        if(spotifyTrack){
            // Never attribute the preceding song's still-mounted lyric sheet
            // to the new song while Spotify replaces the lyric view.
            const sheet=[lines.length,lines[0]?.textContent,lines[1]?.textContent,lines.at(-1)?.textContent].join("\n");
            if(spotifyLyricIdentity!==spotifyTrack){
                spotifyOldSheet=spotifyLyricSheet;spotifyLyricIdentity=spotifyTrack;
            }
            if(!lines.length){spotifyOldSheet="";spotifyLyricSheet="";return null;}
            if(sheet===spotifyOldSheet)return null;
            spotifyOldSheet="";spotifyLyricSheet=sheet;
        }
        const active='[aria-current="true"],[aria-selected="true"],[data-active="true"],[data-current="true"],.lyrics-lyricsContent-active,[data-testid="lyrics-active-line"]';
        const selected=lines.filter(node=>node.matches(active)||node.querySelector(active));
        let index=selected.length===1?lines.indexOf(selected[0]):-1;
        // Spotify can replace semantic active classes with generated classes.
        // Use the unique white highlighted line only when other rows clearly
        // have a different color. Ambiguous sheets remain eligible for fallback.
        if(!selected.length&&spotifyTrack&&lines.length>=3){
            const colors=new Map();
            const bright=[];
            for(const [i,node] of lines.entries()){
                const classes=node.className+"\n"+node.getAttribute("style");
                if(!colors.has(classes))colors.set(classes,getComputedStyle(node).color);
                if(colors.get(classes)==="rgb(255, 255, 255)")bright.push(i);
            }
            if(bright.length===1)index=bright[0];
        }
        if(index>=0){
            const read=i=>lines[i]?.textContent?.trim().slice(0,280)||"";
            if(read(index))return {line:read(index),before:read(index-1),after:read(index+1),index};
        }
        // The provider may have only untimed lyrics. Keep those as a manual
        // fallback, while the renderer can still look for verified timecodes.
        if(spotifyTrack&&lines.length>1){
            const plain=lines.map(node=>node.textContent.trim()).filter(Boolean).join("\n").slice(0,24000);
            if(plain)return {plain};
        }
    } catch {}
    return null;
}
