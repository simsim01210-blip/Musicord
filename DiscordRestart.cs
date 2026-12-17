using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class DiscordRestart {
    [StructLayout(LayoutKind.Sequential)]
    struct Identity {
        internal uint pid;
        internal System.Runtime.InteropServices.ComTypes.FILETIME created;
    }
    [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)] static extern int RmStartSession(out uint session,int flags,StringBuilder key);
    [DllImport("rstrtmgr.dll", CharSet=CharSet.Unicode)] static extern int RmRegisterResources(uint session,uint files,IntPtr names,uint processes,[In] Identity[] apps,uint services,IntPtr serviceNames);
    [DllImport("rstrtmgr.dll")] static extern int RmShutdown(uint session,uint flags,IntPtr callback);
    [DllImport("rstrtmgr.dll")] static extern int RmRestart(uint session,uint flags,IntPtr callback);
    [DllImport("rstrtmgr.dll")] static extern int RmEndSession(uint session);

    static bool Matches(Process p,string exe){
        try{return !p.HasExited && p.SessionId==Process.GetCurrentProcess().SessionId &&
            String.Equals(p.MainModule.FileName,exe,StringComparison.OrdinalIgnoreCase);}
        catch(InvalidOperationException){return false;}
        catch(System.ComponentModel.Win32Exception){return false;}
    }
    internal static Process[] Running(string exe){
        return Process.GetProcessesByName(Path.GetFileNameWithoutExtension(exe)).Where(p=>Matches(p,exe)).OrderBy(p=>p.StartTime).ToArray();
    }
    static Identity Identify(Process p){
        long time=p.StartTime.ToUniversalTime().ToFileTimeUtc();
        return new Identity{pid=(uint)p.Id,created=new System.Runtime.InteropServices.ComTypes.FILETIME{
            dwLowDateTime=unchecked((int)time),dwHighDateTime=(int)(time>>32)}};
    }
    // Register only the main instance at the selected path. Do not force shutdown or close unrelated programs.
    internal static bool Stop(Process main,string exe){
        if(main.HasExited)return true;
        if(!Matches(main,exe))return false;
        uint session;
        if(RmStartSession(out session,0,new StringBuilder(33))!=0)return false;
        try{
            var targets=new[]{Identify(main)};
            if(RmRegisterResources(session,0,IntPtr.Zero,1,targets,0,IntPtr.Zero)!=0)return false;
            RmShutdown(session,0,IntPtr.Zero);
            bool stopped=main.WaitForExit(3500);
            RmRestart(session,0,IntPtr.Zero);
            return stopped;
        }finally{RmEndSession(session);}
    }
    internal static bool Restart(string exe,int originalPid){
        var live=Running(exe);
        var main=live.FirstOrDefault(p=>p.Id==originalPid);
        if(main!=null){
            if(!Stop(main,exe))return false;
            for(int i=0;i<40 && live.Any(p=>!p.HasExited);i++)Thread.Sleep(100);
        }
        if(Running(exe).Length==0){
            // Dispatch the verified desktop executable through the shell so
            // Electron's log stream does not inherit a short-lived setup pipe.
            Process.Start(new ProcessStartInfo(exe){WorkingDirectory=Path.GetDirectoryName(exe),UseShellExecute=true});
        }
        return true;
    }
}
