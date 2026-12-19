using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

sealed partial class AccountPlayer : LoginFrame {
    static readonly string[] Origins={"https://soundcloud.com","https://open.spotify.com","https://music.youtube.com"};
    static readonly string[] Names={"SoundCloud","Spotify","YouTube Music"};
    static readonly string[] Codes={"soundcloud","spotify","youtube"};
    static readonly string[] Landing={"/you/sets","/collection/tracks","/"};
    static readonly string[] Signed={
        ".header__userNavButton,.header__userNavUsernameButton,.userNav__avatar,.header__userNav a[href^='/you/']",
        "[data-testid=user-widget-link],[data-testid=user-widget-avatar],[data-testid=user-widget-dropdown],[data-testid=your-library-search-button],button[data-testid=user-widget-button]",
        "ytmusic-nav-bar ytmusic-settings-button img, ytmusic-nav-bar #avatar-btn img, ytmusic-nav-bar button#avatar-btn, ytmusic-nav-bar #avatar img"
    };
    static string Preference {get{return Path.Combine(Path.GetDirectoryName(Bridge.Folder),"platform.txt");}}
    static readonly string profile=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SoundCloudControls","MusicProfile");
    static volatile AccountPlayer window;
    static volatile Thread playerThread;
    static volatile string state;
    static volatile int choice=-1;
    static int generation;
    static bool resumed;
    static readonly object gate=new object();
    CoreWebView2Environment environment;
#if TEST
    static readonly ManualResetEvent testDone=new ManualResetEvent(false);
    static bool testPassed;
    static string testFolder;
    static bool test;
    int testSource;
#else
    static readonly bool test=false;
    static readonly string testFolder=null;
#endif
    readonly int index,token;
    readonly JavaScriptSerializer json=new JavaScriptSerializer{MaxJsonLength=524288,RecursionLimit=16};
    readonly PlayerView main=new PlayerView();
    PlayerView library;
    Task libraryInit;
    // Keep media controllers independent of the login form's visibility and lifetime.
    sealed class PlayerView : NativeWindow,IDisposable {
        CoreWebView2Controller controller;
        bool closed,suspending;
        int visibilityRevision;
        public CoreWebView2 CoreWebView2 {get{return controller==null?null:controller.CoreWebView2;}}
        public bool Sleeping {get{return suspending||(controller!=null&&controller.CoreWebView2.IsSuspended);}}
        public async Task EnsureCoreWebView2Async(CoreWebView2Environment env){
            CreateHandle(new CreateParams{Caption="Musicord",Width=1100,Height=760});
            var view=await env.CreateCoreWebView2ControllerAsync(Handle);
            if(closed){view.Close();throw new ObjectDisposedException("PlayerView");}
            controller=view;
            view.Bounds=new Rectangle(0,0,1100,760);
            view.IsVisible=true;
        }
        public void Wake(){
            var view=controller;
            if(view==null)return;
            visibilityRevision++;
            if(view.CoreWebView2.IsSuspended)view.CoreWebView2.Resume();
            if(!view.IsVisible)view.IsVisible=true;
        }
        void RestoreVisibility(CoreWebView2Controller view){
            if(controller!=view)return;
            try{Wake();}catch(InvalidOperationException){}catch(System.Runtime.InteropServices.COMException){}
        }
        public async void Sleep(){
            var view=controller;
            if(view==null||Sleeping)return;
            int revision=++visibilityRevision;
            suspending=true;
            try{
                view.IsVisible=false;
                bool suspended=await view.CoreWebView2.TrySuspendAsync();
                if(!suspended||revision!=visibilityRevision)RestoreVisibility(view);
            }catch(InvalidOperationException){RestoreVisibility(view);}
            catch(System.Runtime.InteropServices.COMException){RestoreVisibility(view);}
            finally{suspending=false;}
        }
        public void Dispose(){
            closed=true;
            if(controller!=null){controller.Close();controller=null;}
            if(Handle!=IntPtr.Zero)DestroyHandle();
        }
    }
    bool checking,completing;
    string musicPage="",pendingStart;
    int lookupGeneration;
    bool started,ready,disposed,requested;
    volatile bool quiet;
    bool catalogOpen,idleMaintenance;
    DateTime lastUse=DateTime.UtcNow,lastCatalogUse=DateTime.UtcNow,nextTrim=DateTime.MinValue,nextSleep=DateTime.MinValue;
    internal static int PollInterval {
        get { var w=window;return w!=null&&w.Live&&w.quiet?1900:800; }
    }
    readonly string awaitingTrack;
    string Origin{get{return Origins[index];}}
    bool Live{get{return token==generation&&!disposed&&!IsDisposed;}}
    static string Placeholder(int i,string text,bool connected){
        return new JavaScriptSerializer().Serialize(new{type="state",library=connected,track=new{
            title=text,artist="",account=true,idle=true,playing=false,position=0,duration=0,volume=0,repeat="off",service=Names[i],controls=new{toggle=true}
        }});
    }
    static void Quit(){
        Interlocked.Increment(ref generation);
        var old=window;window=null;state=null;choice=-1;
        if(old!=null)old.Post(()=>old.Finish());
    }
    internal static void Suspend(){if(resumed){Quit();resumed=false;}}
    internal static void Shutdown(){
        Suspend();
        // Let the STA dispose every WebView controller before the helper exits.
        var thread=playerThread;
        if(thread!=null&&thread!=Thread.CurrentThread)thread.Join(6000);
    }
    static void Save(string name){
#if TEST
        if(test&&!endToEnd)return;
#endif
        try{File.WriteAllText(Preference,name);}catch(IOException){}
    }
    bool temporaryPlatform,recoveringProfile,spotifyNavigationFailed;
    static void Start(int i,bool interactive,bool temporary=false,bool recovering=false){
        Quit();choice=i;
        if(i<0)return;
        int g=generation;
        state=Placeholder(i,"연결 중…",false);
        var thread=new Thread(()=>{
            lock(gate){
                if(g!=generation)return;
                try{
                    Application.EnableVisualStyles();
                    using(var page=new AccountPlayer(i,g,interactive)){
                        page.temporaryPlatform=temporary;
                        page.recoveringProfile=recovering;
                        var handle=page.Handle;
                        window=page;
                        if(!page.Live)return;
                        page.Post(page.Initialize);
                        Application.Run();
                    }
                }catch(Exception ex){
                    if(test)Console.Error.WriteLine(ex.ToString());
                    if(g==generation)state=Placeholder(i,"연결할 수 없어요",false);
                }
            }
        }){IsBackground=true};
        thread.SetApartmentState(ApartmentState.STA);playerThread=thread;thread.Start();
    }
    internal static bool Route(string data,Dictionary<string,object> cmd){
        if(!resumed){
            resumed=true;
            // A fresh install opens Spotify. Keep subsequent explicit platform selections.
            int initial=1;
            try{
                if(File.Exists(Preference)){
                    int saved=Array.IndexOf(Codes,File.ReadAllText(Preference).Trim().Replace("chrome-",""));
                    if(saved>=0)initial=saved;
                }
            }catch(IOException){}
            catch(UnauthorizedAccessException){}
            if(cmd==null||!Equals(cmd["action"],"platform")||Equals(cmd["platform"],"login"))Start(initial,false);
        }
        if(cmd!=null&&(string)cmd["action"]=="platform"){
            string name=(string)cmd["platform"];
            var selected=window;
            if(name=="login"&&choice>=0&&selected!=null&&selected.Live)selected.Post(selected.OpenLogin);
            else{
                int i=Array.IndexOf(Codes,name);
                if(i<0&&name=="login")i=choice;
                if(i>=0)Start(i,true,i==2&&choice==1&&cmd.ContainsKey("temporary")&&Equals(cmd["temporary"],true));
            }
        }
        if(choice<0)return false;
        var current=window;
        if(current!=null&&current.Live)current.Post(()=>current.Forward(data,cmd));
        string value=state;
        if(value!=null && (cmd==null || !Equals(cmd["action"],"volume")))Bridge.Publish(value);
        return true;
    }
    void Post(Action fn){
        try{BeginInvoke((Action)(()=>{try{fn();}catch(Exception ex){Error(ex);}}));}catch(InvalidOperationException){}
    }
    void Error(Exception ex){
#if TEST
        if(test){Console.Error.WriteLine(ex.ToString());testDone.Set();}
#endif
        if(Live)state=Placeholder(index,"연결을 다시 시도하세요",false);
    }
    AccountPlayer(int i,int g,bool interactive):base(Names[i]){
        index=i;
        LoadVolumeLimit();
        awaitingTrack=Placeholder(i,i==2?"곡을 검색하세요":"곡을 선택하세요",true);
#if TEST
        testSource=i;
#endif
       token=g;requested=interactive;
        done.Click+=async(s,e)=>await CheckSignedIn(true);
        FormClosing+=(s,e)=>{
            if(e.CloseReason==CloseReason.UserClosing&&!disposed){
                e.Cancel=true;Hide();requested=false;
                if(!started&&Live)state=Placeholder(index,LoginHint,false);
            }
        };
    }
    async void Finish(){
        if(disposed)return;
        SaveVolumeLimit();
        uint browserPid=0;
        try{
            var core=auth.CoreWebView2??main.CoreWebView2;
            if(core!=null)browserPid=core.BrowserProcessId;
        }catch(InvalidOperationException){}catch(System.Runtime.InteropServices.COMException){}
        disposed=true;Hide();
        try{await ReleaseLogin();}
        finally{
            try{main.Dispose();}
            finally{
                try{ReleaseLibrary();}
                finally{
                    try{auth.Dispose();}
                    finally{
                        environment=null;
                        if(browserPid!=0){
                            try{using(var browser=Process.GetProcessById((int)browserPid))browser.WaitForExit(1600);}
                            catch(ArgumentException){}catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){}
                        }
                        Application.ExitThread();
                    }
                }
            }
        }
    }
    async void Initialize(){
        try{
            var env=await CoreWebView2Environment.CreateAsync(null,test?testFolder:profile);
            if(!Live){Finish();return;}
            environment=env;
            await auth.EnsureCoreWebView2Async(env);
            if(!Live)return;
            var core=auth.CoreWebView2;
#if TEST
            if(test){
                core.AddWebResourceRequestedFilter("*",CoreWebView2WebResourceContext.All);
                core.WebResourceRequested+=(s,e)=>{
                    string html=index==0?"<button class=header__userNavButton>Demo</button>":index==1?"<button data-testid=user-widget-link>Demo</button>":"<ytmusic-nav-bar><button id=avatar-btn><img></button></ytmusic-nav-bar>";
                    e.Response=env.CreateWebResourceResponse(new MemoryStream(Encoding.UTF8.GetBytes("<!doctype html>"+html)),200,"OK","Content-Type: text/html");
                };
            }
#endif
            core.Settings.IsWebMessageEnabled=false;
            core.Settings.AreHostObjectsAllowed=false;
            core.Settings.IsPasswordAutosaveEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;
            try{core.Profile.PreferredColorScheme=CoreWebView2PreferredColorScheme.Dark;}catch(NotImplementedException){}
            BindLocation(core);
            core.NavigationStarting+=(s,e)=>{
                Uri uri;
                if(e.Uri!="about:blank"&&(!Uri.TryCreate(e.Uri,UriKind.Absolute,out uri)||uri.Scheme!="https"))e.Cancel=true;
            };
            if(index==1)core.NavigationCompleted+=(s,e)=>{
                if(!Live||started||test||e.WebErrorStatus==CoreWebView2WebErrorStatus.OperationCanceled)return;
                spotifyNavigationFailed=!e.IsSuccess&&e.HttpStatusCode==0;
                if(!spotifyNavigationFailed||recoveringProfile||!Allowed(core.Source))return;
                // A stale WebView browser can fail every navigation until its
                // controllers close. Recreate the session once, preserving the profile.
                recoveringProfile=true;
                Start(index,requested||Visible,temporaryPlatform,true);
            };
            core.Navigate(Origin+(index==1?"/":Landing[index]));
            for(int count=0;Live;count++){
                await Task.Delay(count<9||Visible?650:1600);
                if(!Live)return;
                if(started)return;
                if(count>8&&!requested&&!Visible)continue;
                await CheckSignedIn(false);
                if(!Live||started)return;
                if(count>=4&&!started&&!completing){
                    state=Placeholder(index,LoginHint,false);
                    if(requested&&!Visible)OpenLogin();
                }
            }
        }catch(Exception ex){if(Live)Error(ex);}
    }
    const string MusicAccess="한국에서는 YouTube Music 이용권이 필요해요. 로그인에서 이용권이 있는 계정을 선택하세요.";
    const string MusicSignIn="https://music.youtube.com/signin?next=%2F";
    const string SpotifySignIn="https://accounts.spotify.com/login?continue=https%3A%2F%2Fopen.spotify.com%2F";
    static bool MembershipPage(string url){
        Uri page;
        return Uri.TryCreate(url,UriKind.Absolute,out page) && page.Scheme=="https" &&
            (page.Host=="www.youtube.com"||page.Host=="music.youtube.com") &&
            (page.AbsolutePath=="/musicpremium"||page.AbsolutePath=="/premium");
    }
    bool musicRestricted,returnedToMusic;
    static bool YouTubeHome(string url){
        Uri page;
        return Uri.TryCreate(url,UriKind.Absolute,out page) && page.Scheme=="https" && page.IsDefaultPort &&
            (page.Host=="www.youtube.com"||page.Host=="youtube.com"||page.Host=="m.youtube.com") &&
            page.AbsolutePath=="/";
    }
    string LoginHint {get{return index==1&&spotifyNavigationFailed?"로그인 페이지 연결 실패":index==2 && (musicRestricted||MembershipPage(auth.CoreWebView2.Source))?MusicAccess:"로그인 필요";}}
    async Task CheckSignedIn(bool manual){
        if(checking||completing||!Live||auth.CoreWebView2==null)return;
        checking=true;
        try{
            var core=auth.CoreWebView2;
            // Google may land on the main YouTube home after account selection.
            // Retry Music once, never count the YouTube avatar as Music access.
            if(index==2 && YouTubeHome(core.Source)){
                if(manual || !returnedToMusic){
                    bool homeSigned=manual || await core.ExecuteScriptAsync(
                        "!!document.querySelector('ytd-masthead #avatar-btn img,button#avatar-btn img')")=="true";
                    if(!Live || !YouTubeHome(core.Source))return;
                    if(homeSigned){
                        returnedToMusic=true;
                        if(Visible)Notice("Music 이용 가능 여부 확인 중");
                        core.Navigate(Origin+"/");
                    }
                }else if(Visible)Notice("Music 이용권을 확인해 주세요.");
                return;
            }
            bool signed=false;
            if(Allowed(core.Source)&&!core.Source.Contains("/login")&&!core.Source.Contains("/signin")&&!MembershipPage(core.Source)){
                string check="location.origin==="+json.Serialize(Origin)+" && !!document.querySelector("+json.Serialize(Signed[index])+")";
                signed=await core.ExecuteScriptAsync(check)=="true";
            }
            if(!Live)return;
            if(!signed){
                if(index==2&&MembershipPage(core.Source)){
                    musicRestricted=true;
                    if(manual){returnedToMusic=false;core.Navigate(MusicSignIn);}
                    if(Visible)Notice("Music 이용권이 필요해요.");
                }else if(manual)Notice("먼저 로그인해 주세요.");
                return;
            }
            musicRestricted=false;
            completing=true;
            if(Visible&&!test){Connected();await Task.Delay(FinishDelay);}
            if(!Live)return;
            Hide();requested=false;
            if(started){Start(index,false,temporaryPlatform);return;}
            Launch();
        }catch(InvalidOperationException){if(manual&&Live)Notice("잠시 후 다시 확인해 주세요.");}
        catch(Exception ex){if(Live)Error(ex);}
        finally{checking=false;completing=false;}
    }
    bool waitingForSetup;
    static bool InstallerVisible(){
        Mutex guard;
        if(!Mutex.TryOpenExisting(@"Local\MusicControls.Install."+Environment.UserName,out guard))return false;
        guard.Dispose();return true;
    }
    async void OpenLogin(){
        if(completing)return;
        requested=true;
        if(auth.CoreWebView2==null||!Live)return;
        if(waitingForSetup)return;
        waitingForSetup=true;
        try{
            while(Live&&requested&&InstallerVisible())await Task.Delay(180);
        }finally{waitingForSetup=false;}
        if(!requested||!Live||completing)return;
        if(FocusPopup())return;
        if(auth.CoreWebView2.IsSuspended)auth.CoreWebView2.Resume();
        if(Visible){ShowInWorkArea();if(index==2&&MembershipPage(auth.CoreWebView2.Source))auth.CoreWebView2.Navigate(MusicSignIn);return;}
        ChangeMode(started);
        returnedToMusic=false;
        ShowInWorkArea();
        if(index==1&&!started&&(Allowed(auth.CoreWebView2.Source)||auth.CoreWebView2.Source=="about:blank"))auth.CoreWebView2.Navigate(SpotifySignIn);
        else if(index==2 && (musicRestricted||MembershipPage(auth.CoreWebView2.Source)))auth.CoreWebView2.Navigate(MusicSignIn);
        else if(started)auth.CoreWebView2.Navigate(Origin+Landing[index]);
    }
    async void Launch(){
        if(started||!Live)return;
        started=true;
        if(!temporaryPlatform)Save(Codes[index]);
        state=Placeholder(index,"보관함 연결 중…",false);
        try{
            await ReleaseLogin();
            if(!Live)return;
            if(!Visible)auth.Hide();
            if(auth.CoreWebView2!=null&&!Visible){
                try{await auth.CoreWebView2.TrySuspendAsync();}catch(InvalidOperationException){}catch(System.Runtime.InteropServices.COMException){}
                if(Visible&&auth.CoreWebView2.IsSuspended)auth.CoreWebView2.Resume();
            }
            await Init(main,environment,true);
            if(!Live)return;
            main.CoreWebView2.Navigate(Origin+Landing[index]);
            WatchStartup();
        }catch(Exception ex){if(Live)Error(ex);}
    }
    async void WatchStartup(){
        await Task.Delay(16000);
        if(Live&&!ready&&!musicRestricted){state=Placeholder(index,"연결을 다시 시도하세요",false);
#if TEST
            if(test)testDone.Set();
#endif
        }
    }
    bool Allowed(string url){return url!=null&&url.StartsWith(Origin+"/",StringComparison.Ordinal);}
    async Task<PlayerView> EnsureLibrary(){
        lastCatalogUse=DateTime.UtcNow;
        if(libraryInit!=null){var pending=library;await libraryInit;if(library!=pending)throw new ObjectDisposedException("Library");pending.Wake();return pending;}
        if(library!=null){library.Wake();return library;}
        var view=new PlayerView();library=view;
        var init=Init(view,environment,false);libraryInit=init;
        try{await init;if(!Live||library!=view)throw new ObjectDisposedException("Library");return view;}
        catch{if(library==view){library=null;view.Dispose();}throw;}
        finally{if(libraryInit==init)libraryInit=null;}
    }
    void ReleaseLibrary(){
        var view=library;library=null;libraryInit=null;
        lookupGeneration++;spotifyReadId=-1;musicPage="";ytPage="";ytRequest="";ytSent.Clear();
        if(view!=null)view.Dispose();
    }
    // A paused song still has a live playback session. Suspending its player
    // can invalidate that session and cause the next play request to fail.
    bool resumableTrack;
    bool CanSleep(){return Live&&started&&ready&&quiet&&!resumableTrack&&running==null&&requests.Count==0&&(DateTime.UtcNow-lastUse).TotalSeconds>=20;}
    static long CacheBytes(string root){
        long bytes=0;
        foreach(string relative in new[]{@"EBWebView\Default\Cache",@"EBWebView\Default\Code Cache",@"EBWebView\Default\Service Worker\CacheStorage"}){
            string dir=Path.Combine(root,relative);
            if(!Directory.Exists(dir))continue;
            try{foreach(string file in Directory.EnumerateFiles(dir,"*",SearchOption.AllDirectories))try{bytes+=new FileInfo(file).Length;}catch(IOException){}}
            catch(IOException){}catch(UnauthorizedAccessException){}
        }
        return bytes;
    }
    async void OptimizeIdle(){
        if(idleMaintenance||!CanSleep()||main.Sleeping||DateTime.UtcNow<nextSleep)return;
        idleMaintenance=true;
        nextSleep=DateTime.UtcNow.AddSeconds(10);
        try{
            if(!test&&!catalogOpen&&DateTime.UtcNow>=nextTrim){
                nextTrim=DateTime.UtcNow.AddMinutes(30);
                long bytes=await Task.Run(()=>CacheBytes(profile));
                if(bytes>=128L*1024*1024&&CanSleep()&&!catalogOpen&&main.CoreWebView2!=null)
                    await main.CoreWebView2.Profile.ClearBrowsingDataAsync(CoreWebView2BrowsingDataKinds.DiskCache|CoreWebView2BrowsingDataKinds.CacheStorage);
            }
            if(CanSleep())main.Sleep();
        }catch(InvalidOperationException){}catch(System.Runtime.InteropServices.COMException){}
        finally{idleMaintenance=false;}
    }
    void Send(PlayerView view,string data){
        if(Live&&view!=null&&view.CoreWebView2!=null&&Allowed(view.CoreWebView2.Source))view.CoreWebView2.PostWebMessageAsJson(data);
    }
    // Remember only explicit slider changes. A background player refresh is
    // never a request to turn up the volume, including after a track change.
    static readonly double?[] volumeLimits=new double?[Codes.Length];
    static readonly double?[] beforeSilence=new double?[Codes.Length];
    string VolumeFile{get{return Path.Combine(Bridge.Folder,"volume-limit-"+Codes[index]);}}
    bool volumeDirty;
    int volumeRevision;
    void LoadVolumeLimit(){
        if(volumeLimits[index].HasValue)return;
        try{
            if(File.Exists(InitialVolumeFile)||!File.Exists(VolumeFile))return;
            string[] fields=File.ReadAllText(VolumeFile).Split(',');
            int level,previous;
            if(fields.Length==2&&int.TryParse(fields[0],out level)&&level>=0&&level<=100&&
                int.TryParse(fields[1],out previous)&&previous>0&&previous<=100){
                volumeLimits[index]=level/100.0;beforeSilence[index]=previous/100.0;
                initialVolumeChecked=true;
            }
        }catch(IOException){}catch(UnauthorizedAccessException){}
    }
    void SaveVolumeLimit(){
        if(!volumeDirty||!volumeLimits[index].HasValue)return;
        try{
            int level=(int)Math.Round(volumeLimits[index].Value*100);
            int previous=(int)Math.Round((beforeSilence[index]??.5)*100);
            File.WriteAllText(VolumeFile,level+","+previous);
            volumeDirty=false;
        }catch(IOException){}catch(UnauthorizedAccessException){}
    }
    async void RememberVolume(){
        volumeDirty=true;
        int rev=++volumeRevision;
        await Task.Delay(200);
        if(Live&&rev==volumeRevision)SaveVolumeLimit();
    }
    int corrections;
    DateTime correctionAt;
    bool volumeCheckPending,initialVolumeChecked;
    int volumeAttempts;
    DateTime volumeSent;
    string InitialVolumeFile {get{return Path.Combine(Bridge.Folder,"first-volume-"+Codes[index]);}}
    void FinishInitialVolume(){
        if(initialVolumeChecked)return;
        initialVolumeChecked=true;
        try{File.Delete(InitialVolumeFile);}catch(IOException){}catch(UnauthorizedAccessException){}
    }
    void ReconcileVolume(Dictionary<string,object> track){
        double? limit=volumeLimits[index];
        if(initialVolumeChecked&&!limit.HasValue)return;
        if(!initialVolumeChecked)try{
            if(!File.Exists(InitialVolumeFile)||File.ReadAllText(InitialVolumeFile)!="50"){
                initialVolumeChecked=true;
                if(!limit.HasValue)return;
            }
        }catch(IOException){return;}catch(UnauthorizedAccessException){return;}
        object raw,advert,volume;
        if((track.TryGetValue("advert",out advert)&&Equals(advert,true))||
            !track.TryGetValue("controls",out raw)||!track.TryGetValue("volume",out volume))return;
        var controls=raw as Dictionary<string,object>;
        if(controls==null||!controls.TryGetValue("volume",out raw)||!Equals(raw,true))return;
        double level;
        if(!Double.TryParse(Convert.ToString(volume,System.Globalization.CultureInfo.InvariantCulture),
                System.Globalization.NumberStyles.Float,System.Globalization.CultureInfo.InvariantCulture,out level))return;
        if(limit.HasValue){
            // Respect mute and quieter levels. Retry a delayed site reset via
            // its own controls without chasing unsupported slider steps.
            object muted;
            if(level<=limit.Value+.0049||(track.TryGetValue("muted",out muted)&&Equals(muted,true))){
                corrections=0;return;
            }
            var now=DateTime.UtcNow;
            if((now-correctionAt).TotalMilliseconds>=(corrections<3?300:2000)){
                corrections=Math.Min(3,corrections+1);correctionAt=now;
                Send(main,json.Serialize(new{type="control",action="volume",value=limit.Value}));
                CheckVolume();
            }
            // Do not flicker to a stale sample while a correction is in
            // flight. If the site rejects it, expose the real readback.
            if((now-correctionAt).TotalMilliseconds<300)track["volume"]=limit.Value;
            return;
        }
        if(Math.Abs(level-.5)<.012){
            FinishInitialVolume();
            volumeLimits[index]=beforeSilence[index]=.5;
            Send(main,json.Serialize(new{type="volume-limit",value=.5}));
            RememberVolume();return;
        }
        if((DateTime.UtcNow-volumeSent).TotalMilliseconds<350)return;
        if(volumeAttempts>=3){initialVolumeChecked=true;return;}
        volumeSent=DateTime.UtcNow;
        volumeAttempts++;
        Send(main,"{\"type\":\"control\",\"action\":\"volume\",\"value\":0.5,\"initial\":true}");
        CheckVolume();
    }
    async void CheckVolume(){
        if(volumeCheckPending)return;
        volumeCheckPending=true;
        // The hidden site's settle timer may be throttled. Read back once per
        // burst on the WebView thread, without delaying any volume commands.
        await Task.Delay(12);
        volumeCheckPending=false;
        if(Live && started){
            try{Send(main,"{\"type\":\"poll\"}");}
            catch(InvalidOperationException){}
        }
    }
    void Forward(string data,Dictionary<string,object> cmd){
        if(!Live||!started)return;
        if(cmd==null){
            if(library!=null&&libraryInit==null&&running==null&&requests.Count==0&&(DateTime.UtcNow-lastCatalogUse).TotalSeconds>=20){
                if(!catalogOpen)ReleaseLibrary();
                else if(!library.Sleeping){lastCatalogUse=DateTime.UtcNow;library.Sleep();}
            }
            if(main.Sleeping)return;
            if(CanSleep()&&DateTime.UtcNow>=nextSleep){OptimizeIdle();return;}
        }
        if(cmd==null && (index==0||index==1) && !test){
            var mode=Path.Combine(Bridge.Folder,"lyrics.json");
            try{
                bool enabled=!File.Exists(mode)||File.ReadAllText(mode).Trim()!="0";
                data=enabled?"{\"type\":\"poll\",\"lyricView\":true}":"{\"type\":\"poll\",\"lyricView\":false}";
            }catch(IOException){}
        }
        if(cmd!=null){
            string action=(string)cmd["action"];
            if(action=="toggle"||action=="next"||action=="previous"){
                if(running!=null&&Equals(running["action"],"playItem")){
                    var canceled=running;running=null;pendingStart=null;
                    if(!BackgroundRequest(canceled))Bridge.Receive(json.Serialize(new{type="catalog",request=canceled["request"],status="error",message="재생 요청이 변경됐어요."}));
                }
            }
            if(action=="platform")return;
            if(action=="catalogClose"){
                catalogOpen=false;
                if(running==null&&requests.Count==0)ReleaseLibrary();
                return;
            }
            lastUse=DateTime.UtcNow;
            main.Wake();
            if(action=="volume"||action=="mute")FinishInitialVolume();
            if(action=="volume"){
                volumeLimits[index]=Convert.ToDouble(cmd["value"],System.Globalization.CultureInfo.InvariantCulture);
                if(volumeLimits[index]>0)beforeSilence[index]=volumeLimits[index];
                RememberVolume();
                corrections=0;correctionAt=DateTime.UtcNow;
            }else if(action=="mute"&&volumeLimits[index]==0){
                volumeLimits[index]=beforeSilence[index]??.5;
                RememberVolume();
                corrections=0;correctionAt=DateTime.UtcNow;
                Send(main,json.Serialize(new{type="control",action="volume",value=volumeLimits[index]}));
                CheckVolume();return;
            }
            if(action=="catalog"||action=="playItem"){
                catalogOpen=true;
                lastCatalogUse=DateTime.UtcNow;
                if(action=="playItem")quiet=false;
                Enqueue(cmd);return;
            }
            quiet=false;
        }
        Send(main,data);
        if(cmd!=null&&running==null&&requests.Count>0)Pump();
        if(cmd!=null && Equals(cmd["action"],"volume"))CheckVolume();
    }
    readonly Queue<Dictionary<string,object>> requests=new Queue<Dictionary<string,object>>();
    readonly Dictionary<string,Dictionary<string,object>> cache=new Dictionary<string,Dictionary<string,object>>();
    readonly Dictionary<string,DateTime> ages=new Dictionary<string,DateTime>();
    Dictionary<string,object> running;
    int warmId;
    static bool BackgroundRequest(Dictionary<string,object> c){return ((string)c["request"]).StartsWith("0-");}
    static bool IsSearch(Dictionary<string,object> c){return Equals(c["action"],"catalog")&&Equals(c["kind"],"search");}
    static string CacheKey(Dictionary<string,object> c){
        if(!Equals(c["action"],"catalog"))return null;
        string kind=(string)c["kind"];
        if(kind=="search")return "search:"+((string)c["query"]).Trim();
        return kind=="likes"||kind=="playlists"?kind:null;
    }
    void Supersede(Dictionary<string,object> c){
        if(!BackgroundRequest(c))Bridge.Receive(json.Serialize(new{type="catalog",request=c["request"],status="error",message="새 검색으로 변경했어요."}));
    }
    bool ReplyCached(Dictionary<string,object> c){
        if(!Equals(c["action"],"catalog")||c.ContainsKey("refresh")||Equals(c["more"],true))return false;
        string key=CacheKey(c);
        Dictionary<string,object> saved;
        if(key==null||!cache.TryGetValue(key,out saved)||DateTime.UtcNow-ages[key]>=TimeSpan.FromSeconds(45))return false;
        if(running!=null&&Equals(running["kind"],c["kind"]))return false;
        if(requests.Any(x=>CacheKey(x)==key&&(x.ContainsKey("refresh")||Equals(x["more"],true))))return false;
        if(index!=0&&library==null&&saved.ContainsKey("more")&&Equals(saved["more"],true))return false;
        if(IsSearch(c)&&saved.ContainsKey("more")&&Equals(saved["more"],true)){
            string query=Uri.EscapeDataString((string)c["query"]);
            if(index==1&&musicPage!=Origin+"/search/"+query+"/tracks"||index==2&&ytPage!="/search?q="+query)return false;
        }
        var hit=new Dictionary<string,object>(saved);hit["request"]=c["request"];
        Bridge.Receive(json.Serialize(hit));return true;
    }
    void Enqueue(Dictionary<string,object> cmd){
        if(ReplyCached(cmd))return;
        bool user=!BackgroundRequest(cmd),search=IsSearch(cmd);
        if(user&&index!=0&&running!=null&&Equals(running["action"],"catalog")&&
            (search&&IsSearch(running)||BackgroundRequest(running)&&!Equals(running["kind"],cmd["kind"]))){
            Supersede(running);running=null;lookupGeneration++;spotifyReadId=-1;
        }
        if(search&&user){
            var older=requests.ToArray();requests.Clear();
            foreach(var entry in older){if(IsSearch(entry))Supersede(entry);else requests.Enqueue(entry);}
        }
        if(requests.Count>30)return;
        if(Equals(cmd["action"],"playItem")){
            var older=requests.ToArray();requests.Clear();
            requests.Enqueue(cmd);
            foreach(var entry in older)requests.Enqueue(entry);
        }else if(user){
            var older=requests.ToArray();requests.Clear();
            foreach(var entry in older.Where(x=>!BackgroundRequest(x)))requests.Enqueue(entry);
            requests.Enqueue(cmd);
            foreach(var entry in older.Where(BackgroundRequest))requests.Enqueue(entry);
        }else requests.Enqueue(cmd);
        Pump();
        if(!catalogOpen&&running==null&&requests.Count==0)ReleaseLibrary();
    }
    void Pump(){
        if(!Live||running!=null||!ready||requests.Count==0)return;
        var c=requests.Dequeue();
        if(ReplyCached(c)){Pump();return;}
        running=c;
        if(index==1)SpotifyRequest(c);
        else if(index==2)YouTubeRequest(c);
        else Send(main,json.Serialize(c));
        Expire(c);
    }
    async void Expire(Dictionary<string,object> c){
        await Task.Delay(21000);
        if(!Live||running!=c)return;
        running=null;
        if(!((string)c["request"]).StartsWith("0-"))Bridge.Receive(json.Serialize(new{type="catalog",request=c["request"],status="error",message="응답이 늦어요. 목록을 다시 선택해 주세요."}));
        Pump();
        if(!catalogOpen&&running==null&&requests.Count==0)ReleaseLibrary();
    }
    void Warm(){
        if(index==2&&!test)return;
        foreach(string kind in new[]{"playlists","likes"})requests.Enqueue(new Dictionary<string,object>{{"type","control"},{"action","catalog"},{"kind",kind},{"more",false},{"request","0-"+(++warmId)}});
        Pump();
    }
    void Receive(string type,Dictionary<string,object> msg){
        if(!Live)return;
        if(type=="state"){
            var track=msg["track"] as Dictionary<string,object>;
            resumableTrack=track!=null;
            object advert;
            quiet=track==null||(!Equals(track["playing"],true)&&(!track.TryGetValue("advert",out advert)||!Equals(advert,true)));
            if(!quiet)lastUse=DateTime.UtcNow;
            if(track==null){state=awaitingTrack;}
            else{
                ReconcileVolume(track);
                track["service"]=Names[index];track["account"]=true;
                state=json.Serialize(new{type="state",library=true,track=track});
            }
            Bridge.Publish(state);
            if(!ready){
                ready=true;
#if TEST
                if(test&&!endToEnd)Warm();else
#endif
                Pump();
            }
            return;
        }
        if(type!="catalog"||running==null||!Equals(running["request"],msg["request"]))return;
        var request=running;running=null;
        string key=CacheKey(request);
        if(key!=null&&Equals(msg["status"],"ready")){
            if(!Equals(request["more"],true)){
                cache[key]=msg;ages[key]=DateTime.UtcNow;
                if(cache.Count>14){
                    string oldest=ages.Where(x=>x.Key.StartsWith("search:")).OrderBy(x=>x.Value).Select(x=>x.Key).FirstOrDefault();
                    if(oldest!=null){cache.Remove(oldest);ages.Remove(oldest);}
                }
            }else{cache.Remove(key);ages.Remove(key);}
        }
        if(!((string)request["request"]).StartsWith("0-"))Bridge.Receive(json.Serialize(msg));
#if TEST
        if(test&&!endToEnd){
            if(Equals(request["action"],"playItem")){
                testPassed=Equals(msg["status"],"played");
                if(!testPassed)Console.Error.WriteLine(json.Serialize(msg));
                VerifyAudio();return;
            }
            if(!Equals(msg["status"],"ready")||!json.Serialize(msg).Contains("Demo")){Error(new Exception("catalog "+json.Serialize(msg)));return;}
            if(cache.Count==2){
                if(state==null||!state.Contains("선택하세요")&&!state.Contains("검색하세요")){Error(new Exception("unexpected playback"));return;}
                var row=(Dictionary<string,object>)((System.Collections.IList)cache["likes"]["rows"])[0];
                requests.Enqueue(new Dictionary<string,object>{{"type","control"},{"action","playItem"},{"item",row["id"]},{"kind","likes"},{"request","0-3"}});
            }
        }
#endif
#if TEST
        if(test&&endToEnd&&Equals(request["action"],"playItem")){
            testPassed=Equals(msg["status"],"played");VerifyAudio();
        }
#endif
        Pump();
        if(!catalogOpen&&running==null&&requests.Count==0)ReleaseLibrary();
    }
#if TEST
    static bool endToEnd;
    internal static void Fixture(string dir){
        test=true;endToEnd=true;testFolder=Path.Combine(dir,"profile");
        Bridge.Folder=Path.Combine(dir,"bridge");
    }
    async void VerifyAudio(){
        try{
            await Task.Delay(360);
            string result=await main.CoreWebView2.ExecuteScriptAsync("audioTest==='started' && !demoAudio.paused && demoAudio.currentTime>0 ? 'passed' : audioTest");
            testPassed=testPassed&&result=="\"passed\"";
            if(!testPassed)Console.Error.WriteLine("Audio clock: "+result);
        }catch(Exception ex){Console.Error.WriteLine(ex.Message);testPassed=false;}
        if(endToEnd)File.WriteAllText(Path.Combine(testFolder,"clock.txt"),testPassed?"ok":"failed");
        testDone.Set();
    }
    internal static int Test(int i){
        test=true;testFolder=Path.Combine(Path.GetTempPath(),"MusicCheck-"+Guid.NewGuid().ToString("N"));
        Bridge.Folder=Path.Combine(testFolder,"bridge");Directory.CreateDirectory(Bridge.Folder);
        Start(i,false);
        for(int n=0;n<110&&!testDone.WaitOne(240);n++){
            var page=window;if(page!=null)page.Post(()=>page.Forward("{\"type\":\"poll\"}",null));
        }
        Quit();
        lock(gate){}
        for(int i2=0;i2<20;i2++){
            try{Directory.Delete(testFolder,true);break;}catch(IOException){Thread.Sleep(110);}catch(UnauthorizedAccessException){Thread.Sleep(110);}
        }
        return testPassed?0:1;
    }
#endif
}





