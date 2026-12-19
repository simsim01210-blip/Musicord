using System;
using System.IO;
using System.Threading;
using System.Collections.Generic;
using System.Web.Script.Serialization;
using System.Reflection;
using Microsoft.Web.WebView2.Core;
[assembly: AssemblyTitle("Musicord")]
[assembly: AssemblyProduct("Musicord")]
[assembly: AssemblyCompany("Musicord")]
[assembly: AssemblyFileVersion("2.7.1.0")]
[assembly: AssemblyVersion("2.7.1.0")]

static class Musicord {
    static readonly JavaScriptSerializer json=new JavaScriptSerializer();
    static readonly string home=AppDomain.CurrentDomain.BaseDirectory;
    static readonly string marker=Path.Combine(home,"active");
    static string pulse=Path.Combine(Bridge.Folder,"panel.ready");
    static readonly ManualResetEvent stop=new ManualResetEvent(false);
    static readonly string idle=json.Serialize(new{type="state",library=false,track=new{
        title="재생 대기 중",service="Musicord",artist="",idle=true,playing=false,duration=0,position=0,volume=0,repeat="off",controls=new{toggle=true}}});
    static bool active;
    static void Tick(string data){
        if(!File.Exists(marker)){stop.Set();return;}
        try{
            if((DateTime.UtcNow-File.GetLastWriteTimeUtc(pulse)).TotalSeconds>45||File.ReadAllText(pulse)!="2.7.1"){
                Bridge.PollMs=2200;
                if(active){
                    AccountPlayer.Suspend();active=false;
                    File.Delete(Bridge.StateFile);
                }
                return;
            }
            active=true;
            var cmd=data.Contains("\"action\"")?json.Deserialize<Dictionary<string,object>>(data):null;
            if(!AccountPlayer.Route(data,cmd)){
                Bridge.PollMs=1600;
                Bridge.Publish(idle);
            }else Bridge.PollMs=AccountPlayer.PollInterval;
        }catch(IOException){}
    }
    static int Main(string[] args){
        try{
#if TEST
            if(args.Length==2&&args[0]=="--fixture"){
                AccountPlayer.Fixture(args[1]);pulse=Path.Combine(Bridge.Folder,"panel.ready");
            }
            if(args.Length==2&&args[0]=="--account-test")return AccountPlayer.Test(int.Parse(args[1]));
#endif
            if(args.Length==1&&args[0]=="--self-test"){
                foreach(string name in new[]{"main.js","library.js"})
                    using(var r=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))if(r==null||r.Length<1000)return 2;
                return String.IsNullOrEmpty(CoreWebView2Environment.GetAvailableBrowserVersionString())?3:0;
            }
            if(!File.Exists(marker))return 0;
            bool created;
            using(var mutex=new Mutex(true,@"Local\Musicord.Session."+Environment.UserName+"."+Path.GetFileName(home.TrimEnd('\\')),out created)){
                if(!created)return 0;
                try{Bridge.Run(Tick,stop);}finally{AccountPlayer.Shutdown();}
            }
            return 0;
        }catch(Exception e){Console.Error.WriteLine(e.Message);return 1;}
    }
}
