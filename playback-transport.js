// Provider buttons may acknowledge a click hundreds of milliseconds later.
// Keep one in-flight click and reconcile it with the most recent user intent.
function createPlaybackTransport(port, fade, readPlaying, applyPlaying, publish) {
    let intent, flight, fading, wake, result, sequence=1000000000;
    const now=()=>performance.now();
    function schedule(){
        if(wake!==undefined)return;
        wake=++sequence;
        port.postMessage({type:"wait",ms:80,id:wake});
    }
    function stopFade(){
        fading=null;
        fade({type:"control",action:"toggle",playing:true});
    }
    function click(playing){
        if(readPlaying()===playing)return;
        if(!intent || intent.target!==playing)return;
        flight={target:playing,until:now()+1800};
        if(applyPlaying(playing)===false)flight=null;
        else intent.attempts++;
    }
    function pause(){
        const job={until:now()+650};
        fading=job;
        if(!fade({type:"control",action:"toggle",playing:false},()=>{
            if(fading!==job)return;
            fading=null;
            click(false);
        })){
            fading=null;
            click(false);
        }
    }
    function finish(){
        if(!intent)return;
        result={id:intent.id,pending:false};
        intent=null;flight=null;
        if(fading)stopFade();
        publish();
    }
    function pump(){
        if(!intent)return;
        const time=now(), actual=readPlaying();
        const observedChanged=actual!==intent.observed;
        intent.observed=actual;
        if(flight){
            if(actual===flight.target)flight=null;
            else if(time>=flight.until){
                flight=null;
                // A late provider response can still arrive after a timeout.
                intent.settleAfter=time+1000;
            }
        }
        if(fading && (actual===false || time>=fading.until)){
            stopFade();
            if(actual!==false && intent.target===false)click(false);
        }
        if(time>=intent.until){finish();return;}
        if(!flight&&!fading && actual===intent.target){
            intent.stableAt??=time;
            if(time-intent.stableAt>=320 && time>=intent.settleAfter){finish();return;}
        }else{
            intent.stableAt=null;
            if(!flight&&!fading&&typeof actual==="boolean"&&intent.attempts<3){
                if(intent.target)click(true);else pause();
            }
        }
        if(observedChanged)publish();
        schedule();
    }
    port.addEventListener("message",({data:m})=>{
        if(m.type!=="reply"||m.id!==wake)return;
        wake=undefined;
        pump();
    });
    return {
        request(message){
            const actual=readPlaying();
            const target=typeof message.playing==="boolean"?message.playing:!(intent?.target??actual);
            if(target)stopFade();
            intent={id:message.toggleId||"",target,observed:actual,until:now()+5200,stableAt:null,settleAfter:0,attempts:0};
            result={id:intent.id,pending:true};
            pump();publish();
        },
        cancel(){
            intent=null;flight=null;result=null;
            if(fading)stopFade();
        },
        isReply(message){return message.type==="reply"&&message.id>1000000000;},
        state(track){return track&&result?{...track,playbackRequest:result}:track;}
    };
}
