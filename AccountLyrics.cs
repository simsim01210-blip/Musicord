using System;
using System.Collections.Generic;
using System.IO;

sealed partial class AccountPlayer
{
    AiLyrics aiLyrics;
    string aiLeaseKey="",aiFailureKey="",aiStatus="",aiLine="",aiPrevious="";
    DateTime aiLeaseUntil;
    int aiLineIndex;
    Dictionary<string,object> aiTrack;

    static string AiValue(Dictionary<string,object> track,string key){
        object value;return track!=null&&track.TryGetValue(key,out value)?Convert.ToString(value):"";
    }
    static bool AiFlag(Dictionary<string,object> track,string key){
        object value;return track!=null&&track.TryGetValue(key,out value)&&Equals(value,true);
    }
    static string AiTrackKey(Dictionary<string,object> track){
        string url=AiValue(track,"url");return url.Length>0?url:AiValue(track,"title");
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
        aiStatus="";aiLine="";aiPrevious="";aiLineIndex=0;
    }
    void UpdateAi(){
        object native;
        bool eligibility=!test&&aiTrack!=null&&AiTrackKey(aiTrack)==aiLeaseKey&&aiLeaseKey.Length>0&&
            DateTime.UtcNow<aiLeaseUntil&&AiFlag(aiTrack,"playing")&&!AiFlag(aiTrack,"advert")&&!AiFlag(aiTrack,"idle")&&
            !AiFlag(aiTrack,"muted")&&(!aiTrack.TryGetValue("lyrics",out native)||native==null)&&IsAiMode()&&!Visible;
        if(!eligibility){StopAi();return;}
        if(aiFailureKey==aiLeaseKey){aiStatus="unavailable";return;}
        if(aiLyrics!=null||main.CoreWebView2==null)return;
        aiStatus="starting";
        try {
            aiLyrics=new AiLyrics(aiLeaseKey,main.CoreWebView2.BrowserProcessId,(worker,status,line)=>Post(()=>{
                if(!Live||worker!=aiLyrics)return;
                aiStatus=status;
                if(status=="unavailable"){
                    aiFailureKey=aiLeaseKey;worker.Dispose();aiLyrics=null;
                }
                if(line!=null&&line!=aiLine){aiPrevious=aiLine;aiLine=line;aiLineIndex++;}
                PublishAiTrack();
            }));
        } catch {aiFailureKey=aiLeaseKey;aiStatus="unavailable";}
    }
    void AddAiState(Dictionary<string,object> track){
        if(track==null)return;
        track.Remove("aiLyrics");track.Remove("aiStatus");
        if(aiStatus.Length>0)track["aiStatus"]=aiStatus;
        if(aiLine.Length>0)track["aiLyrics"]=new{line=aiLine,before=aiPrevious,index=aiLineIndex,generated=true};
    }
    void PublishAiTrack(){
        if(!Live||aiTrack==null)return;
        AddAiState(aiTrack);
        state=json.Serialize(new{type="state",library=true,track=aiTrack});Bridge.Publish(state);
    }
}
