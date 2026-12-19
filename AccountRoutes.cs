using System;
using System.Text;
using System.Diagnostics;
using System.Windows.Forms;
using System.Threading;
using System.Threading.Tasks;
using System.IO;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Drawing;
using System.Reflection;

sealed partial class AccountPlayer {
    // Spotify replaces the document on navigation. Keep catalog references in this
    // player instance so rows still resolve after moving between playlists.
    readonly Dictionary<string,Dictionary<string,object>> spotifyRows=new Dictionary<string,Dictionary<string,object>>();
    int spotifySerial;
    void IndexSpotifyRows(Dictionary<string,object> msg){
        if(running==null||!Equals(msg["request"],running["request"])||!Equals(running["action"],"catalog")||!Equals(msg["status"],"ready"))return;
        foreach(Dictionary<string,object> row in (System.Collections.IList)msg["rows"]){
            object source;
            if(!row.TryGetValue("sourceKey",out source))continue;
            row.Remove("sourceKey");
            string key=source as string;
            if(key==null||!System.Text.RegularExpressions.Regex.IsMatch(key,@"\A[A-Za-z0-9]{1,64}\z"))continue;
            string id="s"+(++spotifySerial);
            row["id"]=id;
            if(spotifySerial>8000)spotifyRows.Remove("s"+(spotifySerial-8000));
            var entry=new Dictionary<string,object>{{"kind",running["kind"]},{"key",key},{"title",row["title"]}};
            if(row.ContainsKey("artist"))entry["artist"]=row["artist"];
            if(row.ContainsKey("restricted"))entry["restricted"]=row["restricted"];
            if(Equals(running["kind"],"search")&&running.ContainsKey("query"))entry["query"]=running["query"];
            if(running.ContainsKey("collection"))entry["collection"]=running["collection"];
            spotifyRows[id]=entry;
        }
    }
    void SpotifyRequest(Dictionary<string,object> cmd){
        var data=new Dictionary<string,object>(cmd);
        string kind=(string)cmd["kind"];
        Dictionary<string,object> list,entry;
        if(kind=="playlist"){
            if(!spotifyRows.TryGetValue((string)cmd["collection"],out list)||!Equals(list["kind"],"playlists")){
                CatalogError(cmd["request"],"플레이리스트를 다시 열어 주세요.");return;
            }
            data["playlistKey"]=list["key"];
        }
        if(Equals(cmd["action"],"playItem")&&((string)cmd["item"]).StartsWith("s")){
            if(!spotifyRows.TryGetValue((string)cmd["item"],out entry)||!Equals(entry["kind"],kind)||
              (kind=="playlist"&&!Equals(cmd["collection"],entry["collection"]))){
                CatalogError(cmd["request"],"목록을 새로고침해 주세요.");return;
            }
            data["selected"]=entry;
            string path=kind=="playlist"?"/playlist/"+data["playlistKey"]:kind=="likes"?"/collection/tracks":null;
            if(kind=="search"&&entry.ContainsKey("query"))path="/search/"+Uri.EscapeDataString((string)entry["query"])+"/tracks";
            if(path!=null&&!Uri.UnescapeDataString(new Uri(main.CoreWebView2.Source).AbsolutePath.TrimEnd('/')).EndsWith(Uri.UnescapeDataString(path),StringComparison.Ordinal)){
                var start=new Dictionary<string,object>(entry){{"type","music-start"},{"request",cmd["request"]}};
                pendingStart=json.Serialize(start);
                main.CoreWebView2.Navigate(Origin+path);return;
            }
        }
        Send(main,json.Serialize(data));
    }
    readonly HashSet<string> ytKeys=new HashSet<string>(StringComparer.Ordinal);
    readonly Dictionary<string,HashSet<string>> ytSent=new Dictionary<string,HashSet<string>>();
    string ytPage="";
    string ytRequest="";
    void CatalogError(object request,string message){
        Receive("catalog",new Dictionary<string,object>{{"type","catalog"},{"request",request},{"status","error"},{"message",message}});
    }
    async void YouTubeRequest(Dictionary<string,object> cmd){
        string kind=(string)cmd["kind"],rid=(string)cmd["request"];
        try{
            string list=kind=="likes"?"LM":"";
            if(kind=="playlist"){
                var key=(string)cmd["collection"];
                if(!key.StartsWith("p:")||!ytKeys.Contains(key)){CatalogError(rid,"플레이리스트를 다시 열어 주세요.");return;}
                list=key.Substring(2);
            }
            if(Equals(cmd["action"],"playItem")){
                var key=(string)cmd["item"];
                if(!key.StartsWith("v:")||!ytKeys.Contains(key)){CatalogError(rid,"곡을 다시 선택해 주세요.");return;}
                if(kind=="queue"){
                    Send(main,json.Serialize(new{type="control",action="playItem",kind="queue",item=key,request=rid}));
                    return;
                }
                string id=key.Substring(2);
                string page=Origin+"/watch?v="+id+(list.Length==0?"":"&list="+list);
                string start=json.Serialize(new{type="yt-start",request=rid,id=id});
                var current=main.CoreWebView2.Source;
                if(current==page)Send(main,start);
                else {pendingStart=start;main.CoreWebView2.Navigate(page);}
                return;
            }
            if(kind=="queue"){Send(main,json.Serialize(cmd));return;}
            string path=kind=="search"?"/search?q="+Uri.EscapeDataString((string)cmd["query"]):
                kind=="playlists"?"/library/playlists":"/playlist?list="+list;
            var view=await EnsureLibrary();
            if(!Live||running!=cmd)return;
            var lib=view.CoreWebView2;
            bool more=Equals(cmd["more"],true)&&ytPage==path;
            if(!more||!ytSent.ContainsKey(path))ytSent[path]=new HashSet<string>();
            if(ytSent.Count>30){var activeSet=ytSent[path];ytSent.Clear();ytSent[path]=activeSet;}
            ytRequest=rid;
            if(ytPage!=path||cmd.ContainsKey("refresh")||!lib.Source.StartsWith(Origin+"/")){
                ytPage=path;lib.Navigate(Origin+path);
            }
            for(int i=0;i<36&&Live&&running==cmd;i++){
                await Task.Delay(i<10?220:385);
                if(!Live||running!=cmd)return;
                if(!lib.Source.StartsWith(Origin+"/"))continue;
                Send(view,json.Serialize(new{type="yt-read",kind=kind,request=rid,path=path,more=more,final=i==35}));
            }
            await Task.Delay(550);
            if(Live&&running==cmd)CatalogError(rid,"YouTube Music 계정과 보관함을 확인해 주세요.");
        }catch(Exception){if(Live&&running==cmd)CatalogError(rid,"YouTube Music에 연결할 수 없어요. 다시 시도해 주세요.");}
    }
    void YouTubeRows(Dictionary<string,object> m,bool primary){
        if(running==null||!Equals(running["action"],"catalog")||!Equals(m["request"],running["request"]))return;
        bool queue=Equals(running["kind"],"queue");
        if(primary!=queue||!primary&&!Equals(m["request"],ytRequest))return;
        var result=new List<object>();
        var seen=queue?new HashSet<string>():ytSent[ytPage];
        foreach(Dictionary<string,object> row in (System.Collections.IList)m["rows"]){
            string key=row["id"] as string;
            if(key==null||!System.Text.RegularExpressions.Regex.IsMatch(key,@"\A(?:v:[a-zA-Z0-9_-]{11}|p:[a-zA-Z0-9_-]{2,140})\z"))continue;
            if(!seen.Add(key))continue;
            ytKeys.Add(key);result.Add(row);
        }
        if(result.Count==0&&Equals(m["more"],true)&&!Equals(m["final"],true))return;
        m["type"]="catalog";m["rows"]=result;
        Receive("catalog",m);
    }
    int spotifyReadId=-1;
    async Task MusicLibrary(string origin,Dictionary<string,object> msg){
        string path=msg["path"] as string;
        if(origin!=Origins[1]||running==null||!Equals(running["action"],"catalog")||!Equals(running["kind"],msg["kind"])||!Equals(running["request"],msg["request"]))return;
        if(Equals(running["kind"],"search")){
            string query=((string)running["query"]).Trim();
            if(query=="."||query==".."){CatalogError(running["request"],"검색어를 확인해 주세요.");return;}
            path="/search/"+Uri.EscapeDataString(query)+"/tracks";
        }else if(path==null||!System.Text.RegularExpressions.Regex.IsMatch(path,@"^/(collection/(tracks|playlists)|playlist/[a-zA-Z0-9]+)$"))return;
        int ticket=++lookupGeneration;
        var request=running;
        int id=(int)msg["id"];
        spotifyReadId=id;
        bool refresh=running.ContainsKey("refresh");
        PlayerView view;
        try{view=await EnsureLibrary();}
        catch(Exception){if(Live&&running==request&&ticket==lookupGeneration)CatalogError(request["request"],"Spotify 목록을 다시 열어 주세요.");return;}
        if(!Live||running!=request||ticket!=lookupGeneration)return;
        var lib=view.CoreWebView2;
        if(origin+path!=musicPage||refresh||!Allowed(lib.Source)){
            musicPage=origin+path;lib.Navigate(musicPage);
        }
        for(int n=0;n<30&&!IsDisposed&&ticket==lookupGeneration;n++){
            await Task.Delay(n<12?150:390);
            if(!Live||ticket!=lookupGeneration)return;
            if(lib.Source.StartsWith(origin+"/"))
                Send(view,json.Serialize(new{type="music-read",id=id,path=path,kind=msg["kind"],more=Equals(msg["more"],true),final=n>=24}));
        }
        if(Live&&ticket==lookupGeneration){
            spotifyReadId=-1;musicPage="";
            Send(main,json.Serialize(new{type="music-result",id=id,result=new{error="Spotify 목록을 불러오지 못했어요. 새로고침해 주세요."}}));
        }
    }
    async Task Init(PlayerView w,CoreWebView2Environment env,bool primary){
        await w.EnsureCoreWebView2Async(env);
        var c=w.CoreWebView2;
        c.Settings.AreHostObjectsAllowed=false;
        if(index==2)c.NavigationStarting+=(s,e)=>{
            if(!Live||!MembershipPage(e.Uri))return;
            e.Cancel=true;musicRestricted=true;
            if(running!=null)CatalogError((string)running["request"],MusicAccess);
            state=Placeholder(index,MusicAccess,false);Bridge.Publish(state);
        };
        if(primary){
            await c.Profile.SetPermissionStateAsync(CoreWebView2PermissionKind.Autoplay,Origin,CoreWebView2PermissionState.Allow);
            c.NavigationStarting+=(s,e)=>{if(!e.Cancel&&!Allowed(e.Uri)&&e.Uri!="about:blank"){e.Cancel=true;if(Live)state=Placeholder(index,"로그인 필요",false);}};
            c.NewWindowRequested+=(s,e)=>e.Handled=true;
        }
        if(!primary){
            c.IsMuted=true;
            c.NavigationStarting+=(s,e)=>{if(!Allowed(e.Uri)&&e.Uri!="about:blank")e.Cancel=true;};
            c.NewWindowRequested+=(s,e)=>e.Handled=true;
        }
#if TEST
        if(test){
            c.IsMuted=true;
            c.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
            c.WebResourceRequested+=(s,e)=>{
                string html=@"<!doctype html><main><div class=""audibleTile""><a class=""audibleTile__audibleHeading"" href=""/unit/song"">Demo</a></div><div class=""soundBadge""><a class=""soundBadge__title"" href=""/unit/sets/blue"">Demo List</a></div></main>";
                if(testSource==1)html=@"<!doctype html><main><li><a href=""/playlist/abc"">Demo List</a></li><div data-testid=""tracklist-row""><a href=""/track/demo"">Demo</a></div></main>";
                if(testSource==2)html=@"<!doctype html><body><ytmusic-two-row-item-renderer><a class=""title"" href=""/playlist?list=PLabc"">Demo List</a></ytmusic-two-row-item-renderer><ytmusic-responsive-list-item-renderer><a class=""title"" href=""/watch?v=DemoVideo01"">Demo</a></ytmusic-responsive-list-item-renderer>";
                if(primary){
                    if(index==0)html=html.Replace(@"</a></div><div class=""",@"</a><button class='playButton' onclick='activateDemo()'>Play</button></div><div class=""")+
                        @"<template><div class='playControls'><button class='playControls__play playing'>Pause</button><div class='playControls__soundBadge'><a class='playbackSoundBadge__titleLink' href='/unit/song'>Demo</a></div></div></template>";
                    else if(index==1)html=html.Replace(@"data-testid=""tracklist-row"">",@"data-testid=""tracklist-row""><button data-testid='play-button' onclick='activateDemo()'>Play</button>")+
                        @"<template><footer data-testid='now-playing-bar'><a href='/track/demo' data-testid='context-item-link'>Demo</a><button data-testid='control-button-playpause' aria-label='Pause'></button></footer></template>";
                    else html+=@"<template><ytmusic-player-bar><span class=""title"">Demo</span><button id=""play-pause-button"">Pause</button><button class=""repeat"" data-repeat-mode=""off"">Repeat</button><button class=""shuffle"" aria-pressed=""false"">Shuffle</button></ytmusic-player-bar></template>";
                    html+=@"<script>
                    let audioTest='waiting';
                    function activateDemo(){
                        const wave=new Uint8Array(8044),v=new DataView(wave.buffer);
                        for(const [i,s] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])for(let k=0;k<s.length;k++)wave[i+k]=s.charCodeAt(k);
                        for(const [i,x] of [[4,8036],[16,16],[20,65537],[24,8000],[28,8000],[32,524289],[40,8000]])v.setUint32(i,x,true);
                        for(let i=44;i<wave.length;i++)wave[i]=128+Math.round(4*Math.sin(i*.34));
                        window.demoAudio=new Audio(URL.createObjectURL(new Blob([wave],{type:'audio/wav'})));
                        demoAudio.loop=true;
                        demoAudio.play().then(()=>audioTest='started').catch(e=>audioTest=e.name);
                        document.body.append(document.querySelector('template').content.cloneNode(true));
                        const toggle=document.querySelector('.playControls__play,[data-testid=control-button-playpause],#play-pause-button');
                        toggle.onclick=async()=>{
                            if(demoAudio.paused)await demoAudio.play();else demoAudio.pause();
                            toggle.classList.toggle('playing',!demoAudio.paused);
                            toggle.setAttribute('aria-label',demoAudio.paused?'Play':'Pause');
                            navigator.mediaSession.playbackState=demoAudio.paused?'paused':'playing';
                        };
                        const ytRepeat=document.querySelector('ytmusic-player-bar .repeat');
                        if(ytRepeat)ytRepeat.onclick=()=>{ytRepeat.dataset.repeatMode={off:'all',all:'one',one:'off'}[ytRepeat.dataset.repeatMode];};
                        const ytShuffle=document.querySelector('ytmusic-player-bar .shuffle');
                        if(ytShuffle)ytShuffle.onclick=()=>ytShuffle.setAttribute('aria-pressed',String(ytShuffle.getAttribute('aria-pressed')!=='true'));
                        const sc=document.querySelector('.playControls');
                        if(sc){
                            const slider=document.createElement('div');
                            slider.className='volume__sliderWrapper';
                            slider.innerHTML='<div class=volume__sliderBackground style=height:100px;width:12px></div>';
                            sc.append(slider);
                            slider.onmousedown=e=>{
                                const rect=slider.firstChild.getBoundingClientRect();
                                demoAudio.volume=Math.max(0,Math.min(1,(rect.bottom+4-e.clientY)/rect.height));
                                slider.setAttribute('aria-valuenow',demoAudio.volume);
                            };
                        }else{
                            const bar=document.querySelector('footer');if(!bar)return;
                            const div=document.createElement('div');div.dataset.testid='volume-bar';bar.append(div);
                            const slider=document.createElement('input');slider.type='range';slider.id='volume-slider';
                            slider.max='100';slider.value='100';div.append(slider);
                            slider.oninput=()=>demoAudio.volume=slider.value/100;
                        }
                    }</script>";
                    if(index==2)html=html.Replace("window.demoAudio=new Audio(URL.createObjectURL(new Blob([wave],{type:'audio/wav'})));","window.demoAudio=document.createElement('video');demoAudio.className='html5-main-video';demoAudio.src=URL.createObjectURL(new Blob([wave],{type:'audio/wav'}));document.body.append(demoAudio);")+"<script>if(location.pathname==='/watch')activateDemo()</script>";
                }


                e.Response=env.CreateWebResourceResponse(new MemoryStream(Encoding.UTF8.GetBytes(html)),200,"OK","Content-Type: text/html");
            };
        }
#endif
        using(var reader=new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream(primary?"main.js":"library.js"))){
            string script=reader.ReadToEnd();
            if(primary&&volumeLimits[index].HasValue)
                script=script.Replace("createPlaybackFade(window.chrome.webview)","createPlaybackFade(window.chrome.webview,"+json.Serialize(volumeLimits[index].Value)+")");
            await c.AddScriptToExecuteOnDocumentCreatedAsync(script);
        }
        if(primary)c.ContentLoading+=(s,e)=>{if(index==0){cache.Clear();ages.Clear();}};
        if(primary)c.DOMContentLoaded+=(s,e)=>{
            if(volumeLimits[index].HasValue)Send(main,json.Serialize(new{type="volume-limit",value=volumeLimits[index]}));
            if(pendingStart!=null&&Allowed(c.Source)){
                string start=pendingStart;pendingStart=null;Send(main,start);
            }
        };
        c.WebMessageReceived+=async(s,e)=>{
            try{
                if(!Live||musicRestricted||!Allowed(e.Source)||!Allowed(c.Source))return;
                string origin=new Uri(e.Source).GetLeftPart(UriPartial.Authority);
                if(!main.CoreWebView2.Source.StartsWith(origin+"/"))return;
                string data=e.WebMessageAsJson;
                if(data.Length>524288)return;
                var m=json.Deserialize<Dictionary<string,object>>(data);
                string type=m["type"] as string;
                if(index==2&&type=="yt-rows"){YouTubeRows(m,primary);return;}
                if(type=="wait" && m["ms"] is int && (int)m["ms"]>0 && (int)m["ms"]<=500){
                    await Task.Delay((int)m["ms"]);
                    Send(w,json.Serialize(new{type="reply",id=(int)m["id"],value=true}));return;
                }
                if(!primary){
                    if(type=="reply")Send(main,data);
                    if(type=="music-result"&&Equals(m["id"],spotifyReadId)&&m["result"] is Dictionary<string,object>){
                        var r=(Dictionary<string,object>)m["result"];
                        var rows=r["rows"] as System.Collections.ICollection;
                        if(rows!=null){spotifyReadId=-1;lookupGeneration++;Send(main,data);}
                    }
                    return;
                }
                if(type=="music-library"){await MusicLibrary(origin,m);return;}
                if(index==1&&type=="catalog")IndexSpotifyRows(m);
                if(type=="sc-open"&&origin==Origins[0]&&running!=null&&Equals(running["action"],"playItem")&&Equals(running["request"],m["request"])){
                    Uri target;
                    if(!Uri.TryCreate(m["url"] as string,UriKind.Absolute,out target)||!Allowed(target.AbsoluteUri)||
                        target.UserInfo.Length!=0||!System.Text.RegularExpressions.Regex.IsMatch(target.AbsolutePath,@"^/[^/]+/(sets/)?[^/]+(/s-[a-zA-Z0-9]+)?/?$"))return;
                    pendingStart=data;
                    c.Navigate(target.AbsoluteUri);return;
                }
                if(type=="catalog"&&Equals(m["status"],"navigate")&&origin!=Origins[0]&&running!=null&&Equals(running["action"],"playItem")&&Equals(running["request"],m["request"])){
                    string key=m["key"] as string;
                    if(!System.Text.RegularExpressions.Regex.IsMatch(key,@"^[\w-]{1,140}$"))return;
                    pendingStart=json.Serialize(new{type="music-start",key=key,title=m["title"],request=m["request"]});
                    c.Navigate(origin+(origin==Origins[1]?"/track/":"/watch?v=")+key);return;
                }
                if(type=="navigate"&&Allowed(m["url"] as string)&&((string)m["url"]).StartsWith(origin+"/")){
                    var view=await EnsureLibrary();if(Live&&library==view)view.CoreWebView2.Navigate((string)m["url"]);
                }
                else if(type=="release")ReleaseLibrary();
                else if(type=="lookup"){
                    var view=await EnsureLibrary();if(Live&&library==view)Send(view,data);
                }
                else if(type=="catalog"||type=="state")Receive(type,m);
            }catch(Exception err){if(test)Error(err);}
        };
    }
}




