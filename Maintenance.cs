using System;
using System.IO;
using System.Linq;
using System.Text.RegularExpressions;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

partial class Setup {
    const string Entry=@"Software\Microsoft\Windows\CurrentVersion\Uninstall\Musicord";
    const string RemovalName="Musicord-Uninstall.exe";
    static string Remover { get { return Path.Combine(Base,RemovalName); } }
    static bool Same(string a,string b){return string.Equals(a,b,StringComparison.OrdinalIgnoreCase);}
    static void CheckPath(string file) {
        for(string p=Path.GetFullPath(file);p!=null;p=Path.GetDirectoryName(p)){
            if((Directory.Exists(p)||File.Exists(p))&&(File.GetAttributes(p)&FileAttributes.ReparsePoint)!=0)
                throw new IOException("연결된 경로는 변경할 수 없습니다.\n"+p);
        }
    }
    static void CheckTree(string path){
        CheckPath(path);
        if(!Directory.Exists(path))return;
        foreach(var child in Directory.EnumerateFileSystemEntries(path)){
            var attr=File.GetAttributes(child);
            if((attr&FileAttributes.ReparsePoint)!=0)throw new IOException("연결된 파일을 보존했습니다.\n"+child);
            if((attr&FileAttributes.Directory)!=0)CheckTree(child);
        }
    }
    static void EmptyFolder(string path){
        CheckPath(path);
        if(Directory.Exists(path)&&!Directory.EnumerateFileSystemEntries(path).Any())Directory.Delete(path);
    }
    static void DeleteTree(string file){
        if(!Directory.Exists(file))return;
        CheckTree(file);
        for(int i=0;;i++){
            try{Directory.Delete(file,true);return;}
            catch(IOException){if(i>=12)throw;}
            catch(UnauthorizedAccessException){if(i>=12)throw;}
            Thread.Sleep(250);
        }
    }
    static string[] Packages(string root){
        CheckPath(root);
        if(!Directory.Exists(root))return new string[0];
        return Directory.GetDirectories(root,"app-*").Where(dir=>{
            if(!Regex.IsMatch(Path.GetFileName(dir),@"^app-\d+\.\d+\.\d+-[a-f0-9]{10}$"))return false;
            CheckPath(dir);
            string exe=Path.Combine(dir,"Musicord.exe");
            return File.Exists(exe)&&File.Exists(Path.Combine(dir,"WebView2Loader.dll"))&&
                FileVersionInfo.GetVersionInfo(exe).ProductName=="Musicord";
        }).ToArray();
    }
    static void StopPackage(string dir){
        string flag=Path.Combine(dir,"active");
        CheckPath(flag);
        if(File.Exists(flag)){
            if(File.ReadAllText(flag)!="Musicord")throw new IOException("설치 폴더를 확인해 주세요.\n"+dir);
            File.Delete(flag);
        }
        foreach(var p in DiscordRestart.Running(Path.Combine(dir,"Musicord.exe")))
            using(p)if(!p.WaitForExit(8000))throw new IOException("Musicord 종료 후 다시 시도해 주세요.");
    }
    static void Prune(string root,string keep,string[] previous){
        if(keep!=null&&(!File.Exists(Path.Combine(keep,"active"))||!Packages(root).Contains(keep)))throw new IOException("새 버전을 확인할 수 없습니다.");
        var valid=Packages(root);
        foreach(string dir in previous){
            if(Same(dir,keep)||!valid.Contains(dir))continue;
            CheckTree(dir);
            StopPackage(dir);
            DeleteTree(dir);
        }
    }
    static void RegisterRemoval(){
        CheckPath(Remover);
        using(var existing=Registry.CurrentUser.OpenSubKey(Entry)){
            if(existing!=null&&!Same(existing.GetValue("InstallLocation") as string,Base))throw new IOException("기존 삭제 항목을 보존했습니다.");
        }
        string tmp=Remover+"."+Guid.NewGuid().ToString("N")+".tmp";
        File.Copy(Application.ExecutablePath,tmp);
        try{
            if(File.Exists(Remover))File.Replace(tmp,Remover,null);else File.Move(tmp,Remover);
        }finally{if(File.Exists(tmp))File.Delete(tmp);}
        using(var key=Registry.CurrentUser.CreateSubKey(Entry)){
            key.SetValue("DisplayName","Musicord");
            key.SetValue("Publisher","Musicord");
            key.SetValue("DisplayVersion","2.7.1");
            key.SetValue("DisplayIcon",Remover+",0");
            key.SetValue("InstallLocation",Base);
            key.SetValue("UninstallString","\""+Remover+"\" --uninstall");
            key.SetValue("NoModify",1);key.SetValue("NoRepair",1);
        }
    }
    // Windows locks the running executable. Run a temporary copy so the installed
    // copy can be removed. Only the randomly named temporary file is cleaned up.
    static int LaunchRemoval(){
        string temp=Path.Combine(Path.GetTempPath(),"Musicord-Removal-"+Guid.NewGuid().ToString("N")+".exe");
        File.Copy(Remover,temp);
        var start=new ProcessStartInfo(temp,"--uninstall"){UseShellExecute=false,WorkingDirectory=Path.GetTempPath()};
        using(var child=Process.Start(start)){
            var clean=new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,@"WindowsPowerShell\v1.0\powershell.exe")){
                UseShellExecute=false,CreateNoWindow=true,WindowStyle=ProcessWindowStyle.Hidden,
                WorkingDirectory=Path.GetTempPath(),
                Arguments="-NoProfile -NonInteractive -Command \"Wait-Process -Id ([int]$env:MusicordRemovalPid) -ErrorAction SilentlyContinue; if ($env:MusicordTempName -match '^Musicord-Removal-[0-9a-f]{32}\\.exe$') { Remove-Item -LiteralPath (Join-Path ([IO.Path]::GetTempPath()) $env:MusicordTempName) -Force }\""
            };
            clean.EnvironmentVariables["MusicordRemovalPid"]=child.Id.ToString();
            clean.EnvironmentVariables["MusicordTempName"]=Path.GetFileName(temp);
            try{Process.Start(clean).Dispose();}catch(System.ComponentModel.Win32Exception){}
        }
        return 0;
    }
    static bool HasHook(string file,string[] packages){
        if(!File.Exists(file)||new FileInfo(file).Length>65536)return false;
        string text=File.ReadAllText(file);
        return text.Contains("patcher.js")&&packages.Any(p=>text.Contains(Path.GetFileName(p)));
    }
    static string[] Hooks(string local,string[] packages){
        string root=Path.Combine(local,"Discord");
        if(!Directory.Exists(root))return new string[0];
        var hooks=Directory.GetDirectories(root,"app-*").Select(dir=>Path.Combine(dir,"resources","app.asar"))
            .Where(file=>HasHook(file,packages)).ToArray();
        foreach(string hook in hooks){
            var original=Path.Combine(Path.GetDirectoryName(hook),"_app.asar");
            CheckPath(hook);CheckPath(original);
            if(!File.Exists(original)||new FileInfo(original).Length==0)
                throw new IOException("원본 Discord 파일을 찾지 못해 재생 바를 보존했습니다.");
        }
        return hooks;
    }
    static void RestoreHooks(string[] hooks){
        foreach(var hook in hooks)File.Replace(Path.Combine(Path.GetDirectoryName(hook),"_app.asar"),hook,null);
    }
    static void RemoveBD(string root){
        var plugin=Path.Combine(root,"plugins","SoundCloudControls.plugin.js");
        var prefs=Path.Combine(root,"plugins","Musicord.config.json");
        CheckPath(plugin);CheckPath(prefs);CheckPath(config(root));
        if(File.Exists(plugin)){
            if(!File.ReadAllText(plugin).Contains("@name Musicord"))throw new IOException("다른 플러그인 파일을 보존했습니다.\n"+plugin);
            File.Delete(plugin);
        }
        if(File.Exists(prefs))File.Delete(prefs);
        if(!File.Exists(config(root)))return;
        var data=Settings(root);
        if(data.Remove("Musicord")|data.Remove("SoundCloudControls")){
            var tmp=config(root)+"."+Guid.NewGuid().ToString("N")+".tmp";
            try{File.WriteAllText(tmp,Json.Serialize(data),Utf8);File.Replace(tmp,config(root),null);}
            finally{if(File.Exists(tmp))File.Delete(tmp);}
        }
    }
    static void RemoveData(string local,string roam,bool bd,bool vc){
        var root=Path.Combine(local,"SoundCloudControls");
        DeleteTree(Path.Combine(root,"AiLyrics"));
        foreach(string folder in new[]{"MusicProfile","Profile"}){
            var dir=Path.Combine(root,folder);
            DeleteTree(Path.Combine(dir,"EBWebView"));
            EmptyFolder(dir);
        }
        if(bd){
            string state=Path.Combine(roam,"BetterDiscord","SoundCloudControls");
            DeleteTree(Path.Combine(state,"bridge"));
            DeleteTree(Path.Combine(state,"Backups"));
            if(File.Exists(Path.Combine(state,"platform.txt")))File.Delete(Path.Combine(state,"platform.txt"));
            EmptyFolder(state);
        }
        if(vc){
            string state=Path.Combine(roam,"MusicControls");
            DeleteTree(Path.Combine(state,"bridge"));
            foreach(var file in new[]{"expanded.json","platform.txt","listening.json","music-only.json","lyrics.json"})
                if(File.Exists(Path.Combine(state,file)))File.Delete(Path.Combine(state,file));
            EmptyFolder(state);
        }
    }
    static void RemoveStartup(string[] packages){
        var link=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Startup),"Musicord.lnk");
        if(!File.Exists(link))return;
        dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
        string target=shell.CreateShortcut(link).TargetPath;
        if(packages.Any(p=>Same(target,Path.Combine(p,"Musicord.exe"))))File.Delete(link);
    }
    static async Task RemoveInstalled(InstallView view){
        view.Phase(8,"설치 확인");
        string[] packages=Packages(Base);
        if(packages.Length==0)throw new IOException("삭제할 Musicord 설치를 찾지 못했습니다.");
        string[] hooks=Hooks(Local,packages);
        bool vc=packages.Any(p=>File.Exists(Path.Combine(p,"vencord-mode")));
        bool bd=packages.Any(p=>File.Exists(Path.Combine(p,"SoundCloudControls.plugin.js")));
        CheckPath(Root);CheckPath(Path.Combine(Roam,"MusicControls"));CheckPath(Remover);
        if(bd){Settings(Root);CheckPath(Path.Combine(Root,"plugins"));}
        foreach(string p in packages)CheckTree(p);
        var app=FindDiscord(Local);
        var exe=app==null?null:Path.Combine(app,"Discord.exe");
        var running=exe==null?null:DiscordRestart.Running(exe).FirstOrDefault();
        await view.Minimum(.5);view.Phase(24,"재생 종료");
        await Task.Run(()=>{foreach(var p in packages)StopPackage(p);});
        RemoveStartup(packages);
        await view.Minimum(1.0);view.Phase(46,"Discord 복원");
        // Electron keeps the archive open until the last Discord process exits.
        bool stopped=false;
        try{
            if(running!=null && hooks.Length!=0){
                stopped=await Task.Run(()=>DiscordRestart.Stop(running,exe));
                if(!stopped)throw new IOException("Discord를 종료하고 다시 삭제해 주세요.");
                for(int n=0;n<50&&DiscordRestart.Running(exe).Length>0;n++)await Task.Delay(100);
                if(DiscordRestart.Running(exe).Length>0)throw new IOException("Discord가 아직 종료되지 않았습니다.");
            }
            RestoreHooks(hooks);
            if(bd)RemoveBD(Root);
        }finally{
            if(stopped)DiscordRestart.Restart(exe,0);
        }
        if(running!=null&&!stopped){
            bool ok=await Task.Run(()=>DiscordRestart.Restart(exe,running.Id));
            if(!ok)throw new IOException("Discord를 종료하고 다시 삭제해 주세요.");
        }
        await view.Minimum(1.6);view.Phase(72,"설정 정리");
        await Task.Run(()=>{
            if(bd)RemoveBD(Root);
            RemoveData(Local,Roam,bd,vc);
            Prune(Base,null,packages);
        });
        await view.Minimum(2.18);view.Phase(90,"정리 확인");
        if(Packages(Base).Length>0||Hooks(Local,packages).Length>0)throw new IOException("삭제하지 못한 설치가 있습니다.");
        bool ours;
        using(var key=Registry.CurrentUser.OpenSubKey(Entry))ours=key!=null&&Same(key.GetValue("InstallLocation") as string,Base);
        if(ours){File.Delete(Remover);Registry.CurrentUser.DeleteSubKey(Entry,false);}
        EmptyFolder(Base);
        await view.Minimum(2.78);view.Phase(100,"삭제 완료");
        await Task.Delay(1450);
    }
    static void CheckMaintenance(string temp){
        string root=Path.Combine(temp,"SoundCloudControls");
        var older=Unpack(root,false);
        var keep=Unpack(root,false);
        var extra=Path.Combine(root,"app-2.7.0-1234567890");
        Directory.CreateDirectory(extra);
        var data=Path.Combine(root,"MusicProfile","EBWebView");
        Directory.CreateDirectory(data);
        File.WriteAllText(Path.Combine(data,"fixture"),"keep");
        var other=Path.Combine(temp,"MusicControls");
        Directory.CreateDirectory(Path.Combine(other,"bridge"));
        foreach(var f in new[]{"expanded.json","platform.txt","listening.json","music-only.json"})File.WriteAllText(Path.Combine(other,f),"fixture");
        var state=Path.Combine(temp,"BetterDiscord","SoundCloudControls");
        Directory.CreateDirectory(Path.Combine(state,"bridge"));
        File.WriteAllText(Path.Combine(state,"platform.txt"),"soundcloud");
        Assert(Packages(root).Length==2);
        bool blocked=false;
        try{Prune(root,keep,new[]{older});}catch(IOException){blocked=true;}
        Assert(blocked&&Directory.Exists(older));
        File.WriteAllText(Path.Combine(keep,"active"),"Musicord");
        Prune(root,keep,Packages(root));
        Assert(!Directory.Exists(older)&&Directory.Exists(keep)&&Directory.Exists(extra));
        Assert(File.ReadAllText(Path.Combine(data,"fixture"))=="keep"&&File.ReadAllText(Path.Combine(state,"platform.txt"))=="soundcloud");
        RemoveData(temp,temp,true,true);Prune(root,null,Packages(root));
        Assert(!Directory.Exists(state)&&!Directory.Exists(data)&&!Directory.Exists(other)&&!Directory.Exists(keep)&&Directory.Exists(extra));
    }
    static int RemoveUI(){
        var form=new InstallView(true);
        int result=1;
        form.Shown+=async(s,e)=>{
            try{if(await form.ConfirmRemoval())await RemoveInstalled(form);result=0;}
            catch(Exception x){MessageBox.Show(form,x.Message,"Musicord",MessageBoxButtons.OK,MessageBoxIcon.Error);}
            finally{form.Finish();}
        };
        Application.Run(form);return result;
    }
}
