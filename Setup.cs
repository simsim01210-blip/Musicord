using System;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Diagnostics;
using System.Drawing;
using System.Windows.Forms;
using System.Reflection;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using Microsoft.Win32;
[assembly: AssemblyTitle("Musicord")]
[assembly: AssemblyProduct("Musicord")]
[assembly: AssemblyCompany("Musicord")]
[assembly: AssemblyFileVersion("2.7.1.0")]
[assembly: AssemblyVersion("2.7.1.0")]

partial class Setup {
    const string Title="Musicord";
    static readonly string Local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
    static readonly string Roam=Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
    static readonly string Base=Path.Combine(Local,"SoundCloudControls");
    static readonly string Root=Path.Combine(Roam,"BetterDiscord");
    static readonly Encoding Utf8=new UTF8Encoding(false,true);
    static readonly JavaScriptSerializer Json=new JavaScriptSerializer();
    static string config(string root){return Path.Combine(root,"data","stable","plugins.json");}
    static string Unpack(string parent,bool vc){
        string target=Path.Combine(parent,"app-2.7.1-"+Guid.NewGuid().ToString("N").Substring(0,10));
        Directory.CreateDirectory(target);
        using(var zip=new ZipArchive(Assembly.GetExecutingAssembly().GetManifestResourceStream("Package"),ZipArchiveMode.Read)){
            foreach(var entry in zip.Entries){
                if(entry.Name!=entry.FullName||entry.Name.Contains(":")||entry.Length<1)throw new InvalidDataException();
                if(vc && (entry.Name.EndsWith(".plugin.js")||entry.Name=="LICENSE-BetterDiscordAddons.txt"))continue;
                if(!vc && (entry.Name=="LICENSE-Vencord.txt"||entry.Name=="LICENSE-VencordInstaller.txt"||entry.Name=="Vencord.zip"||entry.Name=="VencordInstallerCli.exe"))continue;
                entry.ExtractToFile(Path.Combine(target,entry.Name));
            }
        }
        if(vc){
            string zip=Path.Combine(target,"Vencord.zip");
            ZipFile.ExtractToDirectory(zip,Path.Combine(target,"dist"));
            File.Delete(zip);
            File.WriteAllText(Path.Combine(target,"vencord-mode"),"Musicord",Utf8);
        }
        return target;
    }
    static string FindDiscord(string local){
        string root=Path.Combine(local,"Discord");
        if(!Directory.Exists(root))return null;
        return Directory.GetDirectories(root,"app-*").Where(d=>File.Exists(Path.Combine(d,"Discord.exe"))&&Directory.Exists(Path.Combine(d,"resources")))
            .OrderByDescending(d=>{Version v;return Version.TryParse(Path.GetFileName(d).Substring(4),out v)?v:new Version();}).FirstOrDefault();
    }
    static bool Installed(string app,string bd){
        string hook=Path.Combine(app,"resources","app","index.js");
        return File.Exists(Path.Combine(bd,"data","betterdiscord.asar")) &&
            File.Exists(Path.Combine(app,"resources","betterdiscord.app.asar")) &&
            !File.Exists(Path.Combine(app,"resources","app.asar")) &&
            File.Exists(hook) && File.ReadAllText(hook).Contains("BetterDiscord");
    }
    static Dictionary<string,object> Settings(string root){
        string path=config(root);
        if(!File.Exists(path))return new Dictionary<string,object>();
        try{
            var map=Json.Deserialize<Dictionary<string,object>>(File.ReadAllText(path,Utf8));
            if(map==null)throw new InvalidDataException();
            return map;
        }catch{throw new InvalidDataException("기존 설정을 읽을 수 없어 그대로 두었습니다.\n"+path);}
    }
    static bool Enabled(Dictionary<string,object> d){
        return new[]{"BDFDB","Musicord"}.All(k=>d.ContainsKey(k)&&Object.Equals(d[k],true));
    }
    sealed class Changes {
        public readonly List<Action> Undo=new List<Action>();
        readonly string backup;
        public Changes(string root){backup=Path.Combine(root,"SoundCloudControls","Backups",DateTime.Now.ToString("yyyyMMdd-HHmmss-fff"));}
        public void Put(string path,byte[] data){
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            if(File.Exists(path)){
                byte[] previous=File.ReadAllBytes(path);
                if(data.SequenceEqual(previous))return;
                Directory.CreateDirectory(backup);
                string save=Path.Combine(backup,Path.GetFileName(path)+".bak");
                File.WriteAllBytes(save,previous);
                Undo.Add(()=>File.Copy(save,path,true));
            }else Undo.Add(()=>File.Delete(path));
            if(path.EndsWith(".plugin.js")) File.WriteAllBytes(path,data);
            else {
                string tmp=path+Guid.NewGuid().ToString("N")+".tmp";
                try{File.WriteAllBytes(tmp,data);if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);}
                finally{if(File.Exists(tmp))File.Delete(tmp);}
            }
        }
        public void Rollback(){Undo.Reverse();foreach(var action in Undo)try{action();}catch(IOException){}}
    }
    static void Stage(string app,string root,Changes changes){
        var data=Settings(root);
        string dest=Path.Combine(root,"plugins");
        if(!Enabled(data)||data.ContainsKey("SoundCloudControls")){
            data.Remove("SoundCloudControls");
            data["BDFDB"]=data["Musicord"]=true;
            changes.Put(config(root),Utf8.GetBytes(Json.Serialize(data)));
        }
        foreach(string file in new[]{"0BDFDB.plugin.js","SoundCloudControls.plugin.js"}){
            string path=Path.Combine(dest,file);
            if(file.StartsWith("0")&&File.Exists(path)&&new FileInfo(path).Length>0)continue;
            changes.Put(path,File.ReadAllBytes(Path.Combine(app,file)));
        }
    }
    static bool RuntimeExists(){
        const string key=@"\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
        return new[]{@"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node",@"HKEY_CURRENT_USER\SOFTWARE",@"HKEY_LOCAL_MACHINE\SOFTWARE"}
            .Any(s=>{Version v;return Version.TryParse(Registry.GetValue(s+key,"pv",null) as string,out v)&&v.Major>0;});
    }
    static void Run(string file,string args,string vc=null,string fixture=null){
        var info=new ProcessStartInfo(file,args){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=Path.GetDirectoryName(file),RedirectStandardError=true};
        if(vc!=null){
            info.EnvironmentVariables["VENCORD_USER_DATA_DIR"]=vc;
            info.EnvironmentVariables["VENCORD_DEV_INSTALL"]="1";
            if(fixture!=null){
                info.EnvironmentVariables["LOCALAPPDATA"]=fixture;
                info.EnvironmentVariables["APPDATA"]=fixture;
            }
        }
        using(var process=Process.Start(info)){
            string error=process.StandardError.ReadToEnd();
            process.WaitForExit();
            if(process.ExitCode!=0)throw new Exception(Path.GetFileName(file)+" 설치 실패 ("+process.ExitCode+")\n"+error.Substring(0,Math.Min(420,error.Length)));
        }
    }
    static void InitialVolume(string bridge,bool updating){
        if(updating)return;
        CheckPath(bridge);
        Directory.CreateDirectory(bridge);
        foreach(var service in new[]{"spotify","soundcloud","youtube"}){
            var marker=Path.Combine(bridge,"first-volume-"+service);
            CheckPath(marker);
            if(!File.Exists(marker))File.WriteAllText(marker,"50",Utf8);
        }
    }
    static void Connect(string pkg,string exe){
        // The only login item is a normal, per-user Startup shortcut. Media access is gated by the live panel.
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        var folder=Environment.GetFolderPath(Environment.SpecialFolder.Startup);
        Directory.CreateDirectory(folder);
        string oldLink=Path.Combine(folder,"Music Controls - Discord.lnk");
        string older=File.Exists(oldLink)?(string)shell.CreateShortcut(oldLink).TargetPath:null;
        string file=Path.Combine(folder,"Musicord.lnk");
        dynamic link=shell.CreateShortcut(file);
        string previous=link.TargetPath;
        if(File.Exists(file)&&!Owned(previous,"Musicord.exe"))throw new Exception("같은 이름의 다른 시작 프로그램을 보존했습니다.");
        string previousPackage=Owned(previous,"Musicord.exe")&&!Same(previous,exe)?Path.GetDirectoryName(previous):null;
        string priorMarker=previousPackage==null?null:Path.Combine(previousPackage,"active");
        bool restorePrevious=priorMarker!=null&&File.Exists(priorMarker)&&File.ReadAllText(priorMarker)=="Musicord";
        string marker=Path.Combine(pkg,"active");
        try{
            // Never let two versions attach to the same WebView2 profile.
            if(previousPackage!=null){
                StopPackage(previousPackage);
                // Older helpers may exit shortly before their WebView browser.
                if(restorePrevious)Thread.Sleep(900);
            }
            File.WriteAllText(marker,"Musicord",Utf8);
            var info=new ProcessStartInfo(exe){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=pkg};
            using(var helper=Process.Start(info)){
                if(helper.WaitForExit(320))throw new Exception("Musicord를 시작하지 못했습니다.");
            }
            link.TargetPath=exe;link.WorkingDirectory=pkg;link.Arguments="";
            link.Description="Musicord · Discord 재생 바";link.Save();
        }catch{
            if(File.Exists(marker))StopPackage(pkg);
            if(restorePrevious){
                File.WriteAllText(priorMarker,"Musicord",Utf8);
                if(!DiscordRestart.Running(previous).Any()){
                    var info=new ProcessStartInfo(previous){UseShellExecute=false,CreateNoWindow=true,WorkingDirectory=previousPackage};
                    using(var helper=Process.Start(info)){}
                }
            }
            throw;
        }
        if(Owned(older,"MusicSession.exe")){
            string prior=Path.Combine(Path.GetDirectoryName(older),"active");
            if(File.Exists(prior)&&File.ReadAllText(prior)=="Music Controls"){
                File.Delete(prior);
                File.Delete(oldLink);
            }
        }
        string legacy=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs),"Music Controls.lnk");
        if(File.Exists(legacy)&&Owned((string)shell.CreateShortcut(legacy).TargetPath,"SoundCloudPlayer.exe"))File.Delete(legacy);
    }
    static bool Owned(string file,string name){
        if(String.IsNullOrEmpty(file))return false;
        string parent=Path.GetDirectoryName(Path.GetFullPath(file));
        return string.Equals(Path.GetFileName(file),name,StringComparison.OrdinalIgnoreCase)
            &&String.Equals(Path.GetDirectoryName(parent),Base,StringComparison.OrdinalIgnoreCase)
            &&Path.GetFileName(parent).StartsWith("app-");
    }
    static bool Identical(string a,string b){
        if(!File.Exists(a)||!File.Exists(b)||new FileInfo(a).Length==0||new FileInfo(a).Length!=new FileInfo(b).Length)return false;
        using(var sha=System.Security.Cryptography.SHA256.Create())
        using(var left=File.OpenRead(a))
        using(var right=File.OpenRead(b))return sha.ComputeHash(left).SequenceEqual(sha.ComputeHash(right));
    }
    static void ValidateStable(string resources){
        string orig=Path.Combine(resources,"app.asar");
        string duplicate=Path.Combine(resources,"betterdiscord.app.asar");
        string loader=Path.Combine(resources,"app","index.js");
        string saved=Path.Combine(resources,"_app.asar");
        CheckPath(orig);CheckPath(duplicate);CheckPath(saved);CheckPath(loader);
        if(File.Exists(loader))throw new IOException("Discord에 다른 시작 파일이 남아 있습니다. 기존 수정 도구에서 제거를 완료한 뒤 다시 실행해 주세요.");
        if(!File.Exists(orig)||new FileInfo(orig).Length==0)
            throw new IOException("Discord 원본 app.asar가 없습니다. Discord Stable을 복구한 뒤 다시 실행해 주세요.");
        // A previous uninstall can leave an exact second copy of the stock archive.
        // Never overwrite a different copy or assume an unrelated modification is ours.
        if(File.Exists(duplicate)&&!Identical(File.Exists(saved)?saved:orig,duplicate))
            throw new IOException("Discord 원본과 BetterDiscord 백업 내용이 다릅니다. 두 파일은 보존했습니다. BetterDiscord 제거를 완료한 뒤 다시 실행해 주세요.");
    }
    static void InstallVC(string pkg,string discord,string fixture=null){
        string resources=Path.Combine(discord,"resources");
        string orig=Path.Combine(resources,"app.asar");
        ValidateStable(resources);
        string cli=SetupDependencies.GetInstaller(pkg);
        if(!File.Exists(Path.Combine(pkg,"dist","patcher.js"))||!File.ReadAllText(Path.Combine(pkg,"dist","renderer.js")).Contains("Musicord"))
            throw new Exception("플레이어 빌드를 확인하지 못했습니다.");
        string saved=Path.Combine(resources,"_app.asar");
        string extra=Path.Combine(resources,"betterdiscord.app.asar");
        bool upgrade=File.Exists(saved);
        byte[] oldHook=upgrade?File.ReadAllBytes(orig):null;
        try{
            if(File.Exists(extra))File.Delete(extra);
            Run(cli,"--install --branch stable",pkg,fixture);
            if(!File.Exists(saved)||!HasHook(orig,new[]{pkg}))throw new IOException("Musicord와 Discord 연결에 실패했습니다.");
        }catch{
            if(!File.Exists(orig)||HasHook(orig,new[]{pkg})){
                if(upgrade)File.WriteAllBytes(orig,oldHook);
                else if(File.Exists(saved)){
                    if(File.Exists(orig))File.Replace(saved,orig,null);
                    else File.Move(saved,orig);
                }
            }
            throw;
        }finally{if(File.Exists(cli))File.Delete(cli);}
    }
    static void Assert(bool ok){if(!ok)throw new InvalidDataException("self-test");}
    static int Check(){
        string temp=Path.Combine(Path.GetTempPath(),"SC-setup-test-"+Guid.NewGuid().ToString("N"));
        try{
            string pkg=Unpack(temp,false);
            string vc=Unpack(temp,true);
            foreach(var dir in new[]{pkg,vc}){
                Assert(!Directory.Exists(Path.Combine(dir,"Browser"))&&!File.Exists(Path.Combine(dir,"Browser.zip")));
                Assert(!File.Exists(Path.Combine(dir,"SoundCloudControlsHost.3.exe")));
                Assert(File.Exists(Path.Combine(dir,"Musicord.exe"))&&File.Exists(Path.Combine(dir,"WebView2Loader.dll")));
            }
            Assert(!File.Exists(Path.Combine(pkg,"VencordInstallerCli.exe")));
            Assert(!File.Exists(Path.Combine(vc,"bdcli.exe"))&&Directory.GetFiles(vc,"*.plugin.js").Length==0);
            string fixture=Path.Combine(temp,"fixture");
            var first=Path.Combine(temp,"initial-volume-test");
            InitialVolume(first,false);
            Assert(Directory.GetFiles(first).Length==3);
            var spotifyVolume=Path.Combine(first,"first-volume-spotify");
            Assert(File.ReadAllText(spotifyVolume)=="50");
            File.Delete(spotifyVolume);
            InitialVolume(first,true);
            Assert(!File.Exists(spotifyVolume));
            string vanilla=Path.Combine(fixture,"Discord","app-1.0.9999");
            string resources=Path.Combine(vanilla,"resources");
            Directory.CreateDirectory(resources);
            File.WriteAllText(Path.Combine(resources,"app.asar"),"original");
            Assert(!File.Exists(Path.Combine(pkg,"VencordInstallerCli.exe")));
            Assert(!File.Exists(Path.Combine(vc,"webbootstrap.exe")));
            Assert(Directory.GetFiles(Path.Combine(vc,"dist"),"*.map").Length==0);
            string testCli=Path.Combine(vc,"VencordInstallerCli.exe");
            Assert(SetupDependencies.Pinned(SetupDependencies.GetInstaller(vc)));
            InstallVC(vc,vanilla,fixture);
            Assert(!File.Exists(testCli));
            Assert(File.ReadAllText(Path.Combine(resources,"_app.asar"))=="original");
            Assert(!Directory.Exists(Path.Combine(fixture,"BetterDiscord")));
            Run(Path.Combine(vc,"Musicord.exe"),"--self-test");
            var vcNew=Unpack(temp,true);
            InstallVC(vcNew,vanilla,fixture);
            var ownedHooks=Hooks(fixture,new[]{vcNew});
            Assert(ownedHooks.Length==1);
            RestoreHooks(ownedHooks);
            Assert(File.ReadAllText(Path.Combine(resources,"app.asar"))=="original");
            var duplicate=Path.Combine(resources,"betterdiscord.app.asar");
            File.WriteAllText(duplicate,"mismatch");
            try{ValidateStable(resources);return 6;}catch(IOException){}
            Assert(File.ReadAllText(duplicate)=="mismatch");
            File.WriteAllText(duplicate,"original");
            var repaired=Unpack(temp,true);
            InstallVC(repaired,vanilla,fixture);
            Assert(!File.Exists(duplicate)&&HasHook(Path.Combine(resources,"app.asar"),new[]{repaired}));
            RestoreHooks(Hooks(fixture,new[]{repaired}));
            Assert(File.ReadAllText(Path.Combine(resources,"app.asar"))=="original");
            string bd=Path.Combine(temp,"BetterDiscord");
            string app=Path.Combine(temp,"Discord","app-1.0.9274");
            Directory.CreateDirectory(Path.Combine(app,"resources","app"));
            File.WriteAllText(Path.Combine(app,"Discord.exe"),"fixture");
            Assert(FindDiscord(temp)==app&&!Installed(app,bd));
            var tx=new Changes(bd);
            Stage(pkg,bd,tx);
            Assert(Enabled(Settings(bd)));
            Assert(File.ReadAllText(Path.Combine(bd,"plugins","SoundCloudControls.plugin.js")).Contains("sc-volume-slider"));
            Assert(new FileInfo(Path.Combine(bd,"plugins","0BDFDB.plugin.js")).Length>100000);
            File.WriteAllText(Path.Combine(app,"resources","app","index.js"),"BetterDiscord");
            File.WriteAllText(Path.Combine(app,"resources","betterdiscord.app.asar"),"preserved");
            File.WriteAllText(Path.Combine(bd,"data","betterdiscord.asar"),"fixture");
            Assert(Installed(app,bd));
            File.WriteAllText(Path.Combine(app,"resources","app.asar"),"new Discord");
            Assert(!Installed(app,bd));
            File.WriteAllText(config(bd),"{\"SoundCloudControls\":true,\"Other\":true,\"SpotifyControls\":false,\"BDFDB\":false}");
            var tx2=new Changes(bd);Stage(pkg,bd,tx2);
            var settings=Settings(bd);
            Assert(!settings.ContainsKey("SoundCloudControls")&&Enabled(settings)&&(bool)settings["Other"]&&!(bool)settings["SpotifyControls"]);
            tx2.Rollback();Assert(!Enabled(Settings(bd)));
            File.WriteAllText(config(bd),"{broken");
            try{Stage(pkg,bd,new Changes(bd));return 5;}catch(InvalidDataException){}
            Assert(File.ReadAllText(config(bd))=="{broken");
            Assert(!File.Exists(Path.Combine(pkg,"SoundCloudPlayer.exe")));
            Assert(!File.Exists(Path.Combine(vc,"SoundCloudPlayer.exe")));
            Assert(File.Exists(Path.Combine(pkg,"Musicord.exe")));
            Run(Path.Combine(pkg,"Musicord.exe"),"--self-test");
            File.WriteAllText(config(bd),"{\"Other\":true,\"BDFDB\":true,\"SpotifyControls\":false}");
            Stage(pkg,bd,new Changes(bd));
            File.WriteAllText(Path.Combine(bd,"plugins","Musicord.config.json"),"{}");
            RemoveBD(bd);
            var kept=Settings(bd);
            Assert(!kept.ContainsKey("Musicord")&&(bool)kept["Other"]&&(bool)kept["BDFDB"]&&!(bool)kept["SpotifyControls"]);
            Assert(!File.Exists(Path.Combine(bd,"plugins","SoundCloudControls.plugin.js"))&&File.Exists(Path.Combine(bd,"plugins","0BDFDB.plugin.js")));
            CheckMaintenance(temp);
            return 0;
        }catch(Exception e){Console.Error.WriteLine(e.ToString());return 1;}
        finally{try{Directory.Delete(temp,true);}catch(IOException){}}
    }
    static bool Ready(string path,DateTime after){
        try{return File.GetLastWriteTimeUtc(path)>=after && File.ReadAllText(path)=="2.7.1";}catch(IOException){return false;}
    }
    static void Report(InstallView form,int value,string text){if(form!=null)form.Phase(value,text);}
    static Task WaitPhase(InstallView form,double seconds){return form==null?Task.FromResult(0):form.Minimum(seconds);}
    static async Task<int> InstallPackage(InstallView form,string discord,string stable,string current,int oldPid,bool vc,bool updating,string[] previous){
        string pkg=null;
        bool stopped=false;
        try{
            if (form==null && !RuntimeExists()) throw new IOException("Microsoft Edge WebView2 Runtime is required for offline Store installation.");
            Report(form,8,"설치 파일 준비 중");
            pkg=await Task.Run(()=>Unpack(Base,vc));
            if(!RuntimeExists()){
                Report(form,16,"Microsoft WebView2 설치 중");
                await Task.Run(()=>{
                    string bootstrap=SetupDependencies.GetRuntime(pkg);
                    try{Run(bootstrap,"/silent /install");}finally{File.Delete(bootstrap);}
                });
                if(!RuntimeExists())throw new Exception("Microsoft WebView2 설치를 확인할 수 없습니다.");
            }
            string exe=Path.Combine(pkg,"Musicord.exe");
            await WaitPhase(form,.54);Report(form,24,"미디어 연결 확인 중");
            await Task.Run(()=>Run(exe,"--self-test"));
            await WaitPhase(form,1.04);Report(form,46,vc?"Vencord 및 재생 바 설치 중":"재생 바 설치 중");
            if(vc){
                await Task.Run(()=>{
                    SetupDependencies.GetInstaller(pkg);
                    // Release Windows' lock on the original archive before updating it.
                    var live=DiscordRestart.Running(stable);
                    if(live.Length!=0){
                        if(!DiscordRestart.Stop(live[0],stable))throw new IOException("Discord를 완전히 종료한 뒤 설치 파일을 다시 열어 주세요.");
                        stopped=true;
                        for(int n=0;n<50&&DiscordRestart.Running(stable).Length!=0;n++)Thread.Sleep(100);
                        if(DiscordRestart.Running(stable).Length!=0)throw new IOException("Discord가 아직 종료되지 않았습니다. 완전히 종료한 뒤 다시 설치해 주세요.");
                    }
                    InstallVC(pkg,discord);
                });
            }else{

                var tx=new Changes(Root);
                try{await Task.Run(()=>Stage(pkg,Root,tx));}catch{tx.Rollback();throw;}
            }
            var bridge=Path.Combine(vc?Path.Combine(Roam,"MusicControls"):Path.Combine(Root,"SoundCloudControls"),"bridge");
            InitialVolume(bridge,updating);
            await Task.Run(()=>Connect(pkg,exe));
            RegisterRemoval();
            await WaitPhase(form,1.66);Report(form,72,oldPid==0?"Discord 시작 중":"Discord 다시 시작 중");
            var restartAt=DateTime.UtcNow;
            bool restarted=await Task.Run(()=>DiscordRestart.Restart(stable,oldPid));
            if(!restarted)throw new Exception("설치 파일을 적용했지만 Discord가 종료 요청에 응답하지 않았습니다. Discord를 완전히 종료하고 다시 열어 주세요.");
            stopped=false;
            await WaitPhase(form,2.18);Report(form,90,"재생 바 연결 중");
            string pulse=Path.Combine(bridge,"panel.ready");
            for(int n=0;n<120 && !Ready(pulse,restartAt);n++)await Task.Delay(200);
            await WaitPhase(form,2.78);
            bool ready=Ready(pulse,restartAt);
            if(ready&&previous.Length>0){
                await Task.Run(()=>{
                    if(!DiscordRestart.Running(exe).Any())throw new IOException("새 Musicord 실행을 확인하지 못해 이전 버전을 보존했습니다.");
                    if(vc&&!HasHook(Path.Combine(current,"app.asar"),new[]{pkg}))throw new IOException("새 Discord 연결을 확인하지 못했습니다.");
                    RestoreHooks(Hooks(Local,previous));
                    Prune(Base,pkg,previous);
                });
            }
            if(ready){
                // Delete the obsolete, separately downloaded recognition cache.
                try{await Task.Run(()=>DeleteTree(Path.Combine(Base,"AiLyrics")));}
                catch(IOException){}catch(UnauthorizedAccessException){}
            }
            Report(form,100,(updating?"업데이트 완료":"설치 완료")+(ready?"":" · Discord에서 재생 바를 확인하세요"));
            if(form!=null)await Task.Delay(1200);
            if(!ready&&form!=null)MessageBox.Show("설치는 끝났지만 재생 바 연결을 확인하지 못했습니다. Discord를 완전히 종료하고 다시 열어 주세요.",Title,MessageBoxButtons.OK,MessageBoxIcon.Information);
            return ready||form!=null ? 0 : 1;
        }catch(Exception err){
            if(stopped&&File.Exists(Path.Combine(current,"app.asar"))){
                try{DiscordRestart.Restart(stable,0);}catch{}
            }
            if(pkg!=null&&vc&&!File.Exists(Path.Combine(pkg,"active"))){
                try{
                    if(!HasHook(Path.Combine(current,"app.asar"),new[]{pkg})&&Packages(Base).Contains(pkg))DeleteTree(pkg);
                }catch(IOException){}catch(UnauthorizedAccessException){}
            }
            if(form!=null)MessageBox.Show(form,err.Message,Title,MessageBoxButtons.OK,MessageBoxIcon.Error);
            else Console.Error.WriteLine(err.Message);
            return 1;
        }
    }
    [STAThread] static int Main(string[] args){
        if(args.Length==1&&args[0]=="--self-test")return Check();
        if(Same(Application.ExecutablePath,Remover))return LaunchRemoval();
        bool single;
        using(var guard=new Mutex(true,@"Local\MusicControls.Install."+Environment.UserName,out single)){
        if(!single)return 0;
        Application.EnableVisualStyles();
#if STORE_RELEASE
        bool silent=!args.Contains("--uninstall");
#else
        bool silent=args.Contains("--silent");
#endif
        try{
            if(args.Length==1&&args[0]=="--uninstall")return RemoveUI();
            var previous=Packages(Base);
            string discord=FindDiscord(Local);
            if(discord==null)throw new Exception("Discord Stable 데스크톱 앱을 설치하고 한 번 실행한 뒤 다시 시도하세요.");
            string stable=Path.Combine(discord,"Discord.exe");
            var before=DiscordRestart.Running(stable).FirstOrDefault();
            int oldPid=before==null?0:before.Id;
            bool vc=!Installed(discord,Root);
            string current=Path.Combine(discord,"resources");
            if(vc)ValidateStable(current);
            if(vc&&File.Exists(Path.Combine(current,"_app.asar"))){
                string existing=Path.Combine(current,"app.asar");
                if(!HasHook(existing,previous))
                    throw new Exception("다른 클라이언트 수정이 감지되어 기존 설치를 보존했습니다. 기존 수정 도구를 제거하고 다시 실행해 주세요.");
            }
            bool updating=previous.Any(dir=>File.Exists(Path.Combine(dir,"active")))||HasHook(Path.Combine(current,"app.asar"),previous);
            if(silent)return InstallPackage(null,discord,stable,current,oldPid,vc,updating,previous).GetAwaiter().GetResult();
            var form=new InstallView(false,updating);
            int result=1;
            form.Shown+=async(s,e)=>{
                try{result=await InstallPackage(form,discord,stable,current,oldPid,vc,updating,previous);}
                finally{form.Finish();}
            };
            Application.Run(form);
            return result;
        }catch(Exception err){if(silent)Console.Error.WriteLine(err.Message);else MessageBox.Show(err.Message,Title,MessageBoxButtons.OK,MessageBoxIcon.Error);return 1;}
        }
    }
}


