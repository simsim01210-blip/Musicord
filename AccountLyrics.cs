using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;

sealed partial class AccountPlayer
{
    AiLyrics aiLyrics;
    string aiLeaseKey="",aiFailureKey="",aiStatus="",aiLine="",aiPrevious="",aiAfter="";
    DateTime aiLeaseUntil;
    int aiLineIndex;
    Dictionary<string,object> aiTrack;
    long aiSampleAt;
    string aiHintKey="",aiLanguage="";
    AiReference aiReference;
    readonly List<AiLyrics.Cue> aiTimeline=new List<AiLyrics.Cue>();

    static string AiValue(Dictionary<string,object> track,string key){
        object value;return track!=null&&track.TryGetValue(key,out value)?Convert.ToString(value):"";
    }
    static bool AiFlag(Dictionary<string,object> track,string key){
        object value;return track!=null&&track.TryGetValue(key,out value)&&Equals(value,true);
    }
    internal static bool AiInstrumental(string title){
        return System.Text.RegularExpressions.Regex.IsMatch(title??"",@"(?:\binstrumental\b|\boff[ -]?vocal\b|\bkaraoke\b|\bbeat only\b|인스트루멘탈|연주곡|[\[(]\s*(?:MR|inst\.?|반주)\s*[\])])",System.Text.RegularExpressions.RegexOptions.IgnoreCase);
    }
    static string AiTrackKey(Dictionary<string,object> track){
        string url=AiValue(track,"url");return url.Length>0?url:AiValue(track,"title");
    }
    static double AiNumber(Dictionary<string,object> track,string key){
        object value;double number;
        return track!=null&&track.TryGetValue(key,out value)&&Double.TryParse(Convert.ToString(value,CultureInfo.InvariantCulture),NumberStyles.Float,CultureInfo.InvariantCulture,out number)&&!Double.IsNaN(number)?number:0;
    }
    double AiPosition(long ticks){
        double pos=AiNumber(aiTrack,"position");
        if(AiFlag(aiTrack,"playing"))pos+=(ticks-aiSampleAt)/(double)Stopwatch.Frequency;
        return Math.Max(0,Math.Min(AiNumber(aiTrack,"duration"),pos));
    }
    void RecordAiTrack(Dictionary<string,object> track){
        long now=Stopwatch.GetTimestamp();
        bool sameSample=AiTrackKey(track)==AiTrackKey(aiTrack)&&AiFlag(track,"playing")==AiFlag(aiTrack,"playing")&&AiNumber(track,"position")==AiNumber(aiTrack,"position")&&now-aiSampleAt<Stopwatch.Frequency*1.25;
        if(AiTrackKey(track)!=AiTrackKey(aiTrack)){
            StopAi();aiTimeline.Clear();aiHintKey="";aiLanguage="";aiReference=null;
        }else if(aiLyrics!=null&&AiFlag(track,"playing")&&AiFlag(aiTrack,"playing")&&Math.Abs(AiNumber(track,"position")-AiPosition(now))>2.2)StopAi();
        aiTrack=track;if(!sameSample)aiSampleAt=now;
    }
    bool IsAiMode(){
        try {return File.ReadAllText(Path.Combine(Bridge.Folder,"lyrics.json")).Trim()=="3";}
        catch(IOException){return false;}catch(UnauthorizedAccessException){return false;}
    }
    void AiRequest(Dictionary<string,object> command){
        if(test)return;
        string key=AiValue(command,"key");
        if(!AiFlag(command,"enabled")){
            if(key==aiLeaseKey){aiLeaseKey="";StopAi();PublishAiTrack();}
            return;
        }
        if(key!=AiTrackKey(aiTrack)||!IsAiMode())return;
        if(aiLeaseKey!=key)aiFailureKey="";
        aiLeaseKey=key;aiLeaseUntil=DateTime.UtcNow.AddSeconds(5);
        UpdateAi();PublishAiTrack();
    }
    void StopAi(){
        if(aiLyrics!=null){aiLyrics.Dispose();aiLyrics=null;}
        if(aiReference!=null)aiReference.Reset();
        aiStatus="";aiLine="";aiPrevious="";aiAfter="";aiLineIndex=0;
    }
    void AiHint(Dictionary<string,object> message){
        if(AiValue(message,"key")!=aiHintKey||aiHintKey!=AiTrackKey(aiTrack))return;
        if(AiValue(message,"language")=="ko")aiLanguage="ko";
        if(aiLyrics!=null)aiLyrics.SetLanguageHint(aiLanguage);
        object value;
        if(message.TryGetValue("reference",out value)&&value is System.Collections.IEnumerable){
            var lines=new List<string>();
            foreach(object entry in (System.Collections.IEnumerable)value){
                string text=entry as string;if(text!=null&&text.Length>0&&text.Length<=280&&lines.Count<180)lines.Add(text);
            }
            if(lines.Count>=3)aiReference=new AiReference(lines.ToArray());
        }
        UpdateAi();PublishAiTrack();
    }
    int CachedCue(double position){
        int i=aiTimeline.FindIndex(c=>c.End>position);
        return i>=0&&aiTimeline[i].Start<=position+1.0?i:-1;
    }
    bool CachedAhead(double position){
        int i=CachedCue(position);if(i<0)return false;
        double end=aiTimeline[i].End;
        for(int next=i+1;next<aiTimeline.Count&&aiTimeline[next].Start<end+1.5;next++){
            end=Math.Max(end,aiTimeline[next].End);if(end-position>=5)return true;
        }
        return end-position>=5;
    }
    void StoreCue(AiLyrics.Cue cue){
        if(cue.End<=cue.Start+.05)return;
        var same=aiTimeline.Find(c=>c.Text==cue.Text&&Math.Abs(c.Start-cue.Start)<1.0);
        if(same!=null){same.Start=Math.Min(same.Start,cue.Start);same.End=Math.Max(same.End,cue.End);aiTimeline.Sort((a,b)=>a.Start.CompareTo(b.Start));return;}
        // Overlapping capture windows are intentional. Preserve a preceding
        // line instead of displaying two competing cues at the same moment.
        var previous=aiTimeline.LastOrDefault(c=>c.Start<=cue.Start&&c.End>cue.Start);
        if(previous!=null){
            if(previous.Text==cue.Text){previous.End=Math.Max(previous.End,cue.End);return;}
            if(previous.End-cue.Start<=.85)cue.Start=previous.End;
            else return;
        }
        var next=aiTimeline.FirstOrDefault(c=>c.Start>cue.Start&&c.Start<cue.End);
        if(next!=null)cue.End=next.Start;
        if(cue.End<=cue.Start+.05)return;
        aiTimeline.Add(cue);aiTimeline.Sort((a,b)=>a.Start.CompareTo(b.Start));
        if(aiTimeline.Count>480)aiTimeline.RemoveAt(0);
    }
    void AiResult(AiLyrics.Batch batch,string line){
        if(batch==null||batch.Cues.Length==0){
            if(line!=null){aiPrevious=aiLine;aiLine=line;aiAfter="";aiLineIndex++;}
            return;
        }
        double start=AiPosition(batch.CapturedAt)-batch.Duration;
        AiReference.Match matched=null;
        string latest="";
        foreach(var speech in batch.Cues){
            matched=aiReference==null?null:aiReference.Find(speech.Text);
            latest=matched==null?speech.Text:matched.Text;
            StoreCue(new AiLyrics.Cue{Start=Math.Max(0,start+speech.Start),End=Math.Min(AiNumber(aiTrack,"duration"),start+speech.End),Text=latest});
        }
        if(latest!=aiLine){aiPrevious=matched==null?aiLine:matched.Before;aiLine=latest;aiLineIndex++;}
        aiAfter=matched==null?"":matched.After;
    }
    void UpdateAi(){
        object native;
        bool eligibility=!test&&aiTrack!=null&&!AiInstrumental(AiValue(aiTrack,"title"))&&AiTrackKey(aiTrack)==aiLeaseKey&&aiLeaseKey.Length>0&&
            DateTime.UtcNow<aiLeaseUntil&&AiFlag(aiTrack,"playing")&&!AiFlag(aiTrack,"advert")&&!AiFlag(aiTrack,"idle")&&
            !AiFlag(aiTrack,"muted")&&(!aiTrack.TryGetValue("lyrics",out native)||native==null)&&IsAiMode()&&!Visible;
        if(!eligibility){StopAi();return;}
        if(!ProcessAudioCapture.Supported){StopAi();aiStatus="unsupported";return;}
        if(CachedAhead(AiPosition(Stopwatch.GetTimestamp()))){StopAi();aiStatus="cached";return;}
        if(aiFailureKey==aiLeaseKey){aiStatus="unavailable";return;}
        if(aiLyrics!=null||main.CoreWebView2==null)return;
        if(index==0&&aiHintKey!=aiLeaseKey){
            aiHintKey=aiLeaseKey;
            aiLanguage=System.Text.RegularExpressions.Regex.IsMatch(AiValue(aiTrack,"title")+AiValue(aiTrack,"artist"),"[가-힣]{2}")?"ko":"";
            aiStatus="starting";Send(main,json.Serialize(new{type="ai-hint",key=aiLeaseKey}));
        }
        aiStatus="starting";
        try {
            string language=aiLanguage.Length>0?aiLanguage:System.Text.RegularExpressions.Regex.IsMatch(AiValue(aiTrack,"title")+AiValue(aiTrack,"artist"),"[가-힣]{2}")?"ko":"";
            aiLyrics=new AiLyrics(aiLeaseKey,main.CoreWebView2.BrowserProcessId,(worker,status,line)=>{
                var batch=worker.LastBatch;
                Post(()=>{
                if(!Live||worker!=aiLyrics)return;
                aiStatus=status;
                if(status=="unavailable"||status=="unsupported"){
                    aiFailureKey=aiLeaseKey;worker.Dispose();aiLyrics=null;
                }
                if(line!=null)AiResult(batch,line);
                PublishAiTrack();
                });
            },language:language);
        } catch {aiFailureKey=aiLeaseKey;aiStatus="unavailable";}
    }
    void AddAiState(Dictionary<string,object> track){
        if(track==null)return;
        track.Remove("aiLyrics");track.Remove("aiTimedLyrics");track.Remove("aiStatus");
        if(aiStatus.Length>0)track["aiStatus"]=aiStatus;
        if(aiLine.Length>0)track["aiLyrics"]=new{line=aiLine,before=aiPrevious,after=aiAfter,index=aiLineIndex,generated=true};
        int cached=CachedCue(AiPosition(Stopwatch.GetTimestamp()));
        if(cached>=0&&aiLeaseKey==AiTrackKey(track)&&AiFlag(track,"playing")&&IsAiMode()){
            var rows=aiTimeline.Skip(Math.Max(0,cached-1)).Take(6).Select(c=>new object[]{c.Start,c.Text,c.End}).ToArray();
            track["aiTimedLyrics"]=new{rows};
        }
    }
    void PublishAiTrack(){
        if(!Live||aiTrack==null)return;
        AddAiState(aiTrack);
        state=json.Serialize(new{type="state",library=true,track=aiTrack});Bridge.Publish(state);
    }
}

// Creator-supplied lyric sheets can provide the real next line even on the
// first listen. Correct only a sufficiently distinctive ASR match.
internal sealed class AiReference
{
    internal sealed class Match {internal string Text,Before,After;}
    readonly string[] lines,normalized;
    readonly string reference;
    readonly int[] referenceLine;
    readonly Queue<string> recent=new Queue<string>();
    int last=-1;
    internal AiReference(string[] source){
        lines=source;normalized=source.Select(Normalize).ToArray();
        reference=String.Concat(normalized);
        referenceLine=normalized.SelectMany((text,index)=>Enumerable.Repeat(index,text.Length)).ToArray();
    }
    internal void Reset(){recent.Clear();last=-1;}
    static string Normalize(string value){
        var b=new StringBuilder();foreach(char c in value.Normalize(NormalizationForm.FormKC).ToLowerInvariant())if(Char.IsLetterOrDigit(c))b.Append(c);return b.ToString();
    }
    static double Similarity(string heard,string candidate){
        string shorter=heard.Length<candidate.Length?heard:candidate,longer=heard.Length<candidate.Length?candidate:heard;
        if(shorter.Length<6)return 0;
        var d=new int[shorter.Length+1];for(int i=0;i<d.Length;i++)d[i]=i;
        int best=shorter.Length;
        foreach(char c in longer){
            int previous=d[0];d[0]=0;
            for(int i=1;i<d.Length;i++){int saved=d[i];d[i]=Math.Min(Math.Min(d[i]+1,d[i-1]+1),previous+(shorter[i-1]==c?0:1));previous=saved;}
            best=Math.Min(best,d[shorter.Length]);
        }
        return (1-best/(double)shorter.Length)*(.68+.32*shorter.Length/longer.Length);
    }
    internal Match Find(string text){
        string heard=Normalize(text);if(heard.Length<6)return null;
        recent.Enqueue(heard);if(recent.Count>3)recent.Dequeue();
        int index=-1;double best=0,other=0;
        for(int i=0;i<normalized.Length;i++){
            double score=Similarity(heard,normalized[i]);
            if(last>=0&&i>=last-1&&i<=last+3)score+=.07;
            if(score>best){other=best;best=score;index=i;}else other=Math.Max(other,score);
        }
        bool nearby=last>=0&&index>=last-1&&index<=last+3;
        if(index<0||best<(nearby ? .62 : .73)||best-other<(nearby ? .035 : .055))index=ContextMatch(heard);
        if(index<0)return null;
        last=index;
        return new Match{Text=lines[index],Before=index>0?lines[index-1]:"",After=index+1<lines.Length?lines[index+1]:""};
    }
    int ContextMatch(string latest){
        // The preceding few overlapping recognition windows provide much more
        // evidence than an isolated short phrase. Align their text to the
        // creator sheet, and only accept a distinctive, plausible end line.
        string context=String.Concat(recent);if(context.Length<30||reference.Length==0)return -1;
        if(context.Length>180)context=context.Substring(context.Length-180);
        var d=new int[context.Length+1];for(int i=0;i<d.Length;i++)d[i]=i;
        var scores=new double[lines.Length];
        for(int j=0;j<reference.Length;j++){
            int previous=d[0];d[0]=0;
            for(int i=1;i<d.Length;i++){int saved=d[i];d[i]=Math.Min(Math.Min(d[i]+1,d[i-1]+1),previous+(context[i-1]==reference[j]?0:1));previous=saved;}
            int candidate=referenceLine[j];double score=1-d[context.Length]/(double)context.Length;
            if(last>=0&&candidate>=last-1&&candidate<=last+5)score+=.06;
            scores[candidate]=Math.Max(scores[candidate],score);
        }
        int best=0;for(int i=1;i<scores.Length;i++)if(scores[i]>scores[best])best=i;
        double other=0;for(int i=0;i<scores.Length;i++)if(Math.Abs(i-best)>1)other=Math.Max(other,scores[i]);
        double recentScore=Similarity(latest,normalized[best]);
        if(best>0)recentScore=Math.Max(recentScore,Similarity(latest,normalized[best-1]));
        return scores[best]>=.58&&scores[best]-other>=.055&&recentScore>=.38?best:-1;
    }
}
