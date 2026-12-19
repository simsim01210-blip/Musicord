// Only the main Musicord player runs this. Leave the library and login windows untouched.
function createPlaybackFade(port, initialLimit=null) {
    const proto = HTMLMediaElement.prototype;
    const volume = Object.getOwnPropertyDescriptor(proto, "volume");
    const nativePlay = proto.play;
    let active, clockMedia, ramp, seq = 0;
    const tracked = new WeakSet();
    const seen = new WeakSet();
    const valid=v=>Number.isFinite(v)&&v>=0&&v<=1;
    let ceiling=valid(initialLimit)?initialLimit:null;
    // Some players apply a separate gain while leaving the media element at
    // unity. Only limit direct volume once it follows the slider, to avoid
    // multiplying two independent gains. Never increase a quieter volume.
    let direct=location.hostname==="music.youtube.com";
    // Playback can start before the host's first poll. Retain the volume
    // mapping for this service so the next session can cap the first play.
    const storageKey="musicord.volume.v1";
    try{
        direct=direct||localStorage.getItem("musicord.direct.v1")==="1";
        const saved=JSON.parse(sessionStorage.getItem(storageKey));
        if(valid(saved?.level)){
            ceiling=saved.level;
            direct=direct||saved.direct===true;
        }
    }catch{}
    function remember(){
        try{sessionStorage.setItem(storageKey,JSON.stringify({level:ceiling,direct}));}catch{}
    }
    function bound(value) {
        if(ceiling===null||!valid(value))return value;
        if(!direct&&ceiling>0&&ceiling<1&&Math.abs(value-ceiling)<.005){
            direct=true;remember();
            try{localStorage.setItem("musicord.direct.v1","1");}catch{}
        }
        return direct?Math.min(value,ceiling):value;
    }
    // Clamp provider writes synchronously. A volumechange listener by itself
    // runs after the new gain has already reached the playback engine.
    if(volume.configurable)Object.defineProperty(proto,"volume",{...volume,set(v){
        const value=Number(v);
        volume.set.call(this,tracked.has(this)?bound(value):value);
    }});
    function limitVolume(media) {
        if(ceiling===null||!media)return;
        const value=media.volume;
        const safe=bound(value);
        if(value>safe)media.volume=safe;
    }
    port.addEventListener("message",({data:m})=>{
        if(m.type==="control"&&m.action==="mute"&&ceiling===0){ceiling=null;remember();}
        if(m.type!=="volume-limit" && !(m.type==="control"&&m.action==="volume"))return;
        if(!valid(m.value))return;
        ceiling=m.value;
        limitVolume(active);
        remember();
    });

    // Use short host wakeups: Chromium throttles background document timers.
    function tick(job) {
        if (ramp !== job) return;
        if (job.media.paused || job.media.ended) return reset();
        const t = Math.min(1, (performance.now() - job.start) / job.duration);
        const eased = t*t*(3-2*t);
        job.gain = job.from + (job.to-job.from)*eased;
        job.level=bound(job.level);
        volume.set.call(job.media, job.level*job.gain);
        if (t < 1) {
            job.id = --seq;
            port.postMessage({type:"wait",ms:13,id:job.id});
            return;
        }
        if (job.pause) {
            job.pause();
            // Give the embedded site a moment to process the pause before restoring volume.
            if (ramp === job && !job.media.paused) {
                job.finishing = true;
                job.id = --seq;
                port.postMessage({type:"wait",ms:120,id:job.id});
                return;
            }
        }
        if (ramp === job) reset();
    }
    port.addEventListener("message", ({data:m}) => {
        const job = ramp;
        if (!job || m.type !== "reply" || job.id !== m.id) return;
        if (job.finishing) reset(); else tick(job);
    });
    function reset() {
        const job = ramp;
        if (!job) return;
        ramp = null;
        clearTimeout(job.safety);
        if (Object.getOwnPropertyDescriptor(job.media,"volume")?.get === job.read)
            delete job.media.volume;
        volume.set.call(job.media,bound(job.level));
    }
    function begin(media, to, pause) {
        if (ramp && ramp.media !== media) reset();
        const prev = ramp;
        const job = {media,level:media.volume,from:prev?.gain ?? (to ? 0 : 1),to,pause,
            duration:to ? 320 : 225,start:performance.now()};
        if (prev) clearTimeout(prev.safety);
        job.read = () => job.level;
        // Keep the user's slider at its chosen level, even if it changes during a fade.
        Object.defineProperty(media,"volume",{configurable:true,get:job.read,set(v) {
            const value=Number(v);
            if (!Number.isFinite(value)||value<0||value>1) return volume.set.call(media,v);
            job.level=bound(value);
            volume.set.call(media,job.level*job.gain);
        }});
        ramp=job;
        job.safety=setTimeout(()=>{if(ramp===job)reset()},1000);
        tick(job);
    }
    function onPlay(media) {
        if (seen.has(media) || media.paused) return;
        seen.add(media);
        active = media;
        clockMedia = media;
        limitVolume(media);
        if (!media.muted && media.volume>0 && !Object.hasOwn(media,"volume")) {
            try { begin(media,1); } catch { reset(); }
        }
    }
    function track(media) {
        if (tracked.has(media)) return;
        tracked.add(media);
        media.addEventListener("playing",()=>onPlay(media));
        media.addEventListener("volumechange",()=>{if(active===media)limitVolume(media);});
        const stopped=()=>{
            seen.delete(media);
            if (ramp?.media===media && media.paused) reset();
            if (active===media) active=null;
        };
        for (const event of ["pause","ended","emptied"]) media.addEventListener(event,stopped);
        for (const event of ["ended","emptied"]) media.addEventListener(event,()=>{if(clockMedia===media)clockMedia=null;});
    }
    // SoundCloud can use detached Audio objects; YouTube also starts videos via autoplay.
    proto.play=function(...args) {
        if (this instanceof HTMLMediaElement) {track(this);limitVolume(this);}
        return Reflect.apply(nativePlay,this,args);
    };
    document.addEventListener("playing",e=>{
        if (e.target instanceof HTMLMediaElement) {track(e.target);onPlay(e.target);}
    },true);
    window.addEventListener("pagehide",reset);
    function handle(msg, pause) {
        if (msg.type==="reply" && msg.id<0) return true;
        if (msg.type!=="control") return false;
        if (["next","previous","playItem","platform"].includes(msg.action)) reset();
        if (msg.action!=="toggle") return false;
        if (msg.playing === true) {
            // A new play request must cancel any delayed pause, even if the
            // provider still reports that playback is in progress.
            if (ramp?.pause || ramp?.finishing) reset();
            return false;
        }
        const media=active;
        if (!media||media.paused||media.ended||media.muted||media.volume<=0) return false;
        if (!ramp && Object.hasOwn(media,"volume")) return false;
        try {
            if (msg.playing === false && ramp?.pause) return true;
            if (ramp?.finishing) { reset();return false; }
            if (ramp?.pause) begin(media,1);
            else begin(media,0,()=>{ if (!media.paused && active===media) pause(); });
            return true;
        } catch {reset();return false;}
    }
    // SoundCloud may play through a detached Audio element. Read its actual
    // media clock without creating an additional decoder or changing audio.
    handle.mediaClock=()=>clockMedia;
    return handle;
}
