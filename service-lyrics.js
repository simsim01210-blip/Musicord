// Use only lyrics that the active service has already made available.
// Leave normal closed captions and their playback preferences alone.
function serviceLyrics(media) {
    try {
        const tracks = (media || document.querySelector("audio, video"))?.textTracks;
        for (const track of Array.from(tracks || [])) {
            if (!/lyrics?|가사|歌詞/i.test(track.label || "") || !track.cues?.length) continue;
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
        const lines=Array.from(document.querySelectorAll('[data-testid="lyrics-line"],[data-testid="fullscreen-lyric"],.lyrics-lyricsContent-lyric,[data-testid="lyrics-active-line"]'));
        const index=lines.findIndex(node=>node.matches('[aria-current="true"],[data-active="true"],[data-current="true"],.lyrics-lyricsContent-active,[data-testid="lyrics-active-line"]'));
        if(index>=0){
            const read=i=>lines[i]?.textContent?.trim().slice(0,280)||"";
            if(read(index))return {line:read(index),before:read(index-1),after:read(index+1),index};
        }
    } catch {}
    return null;
}
