using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Reflection;
using System.Windows.Forms;
using System.Runtime.InteropServices;

static class Brand {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
    static readonly string DiscordFolder=System.IO.Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Discord")+System.IO.Path.DirectorySeparatorChar;
    static bool IsDiscord(uint pid){
        try{
            using(var process=System.Diagnostics.Process.GetProcessById((int)pid)){
                if(!String.Equals(process.ProcessName,"Discord",StringComparison.OrdinalIgnoreCase))return false;
                string exe=process.MainModule.FileName;
                return exe.StartsWith(DiscordFolder,StringComparison.OrdinalIgnoreCase);
            }
        }catch(ArgumentException){return false;}
        catch(InvalidOperationException){return false;}
        catch(System.ComponentModel.Win32Exception){return false;}
    }
    // Never activate Discord or steal focus. Release the window when another app takes focus.
    internal static void AboveDiscord(Form window){
        var timer=new Timer{Interval=120};
        uint previous=0;
        bool discord=false;
        int ours=System.Diagnostics.Process.GetCurrentProcess().Id;
        Action update=()=>{
            if(window.IsDisposed||window.Disposing||!window.IsHandleCreated)return;
            bool shown=window.Visible&&window.WindowState!=FormWindowState.Minimized;
            if(!shown){
                if(window.TopMost)window.TopMost=false;
                timer.Stop();previous=0;return;
            }
            uint pid;
            GetWindowThreadProcessId(GetForegroundWindow(),out pid);
            if(pid!=previous){previous=pid;discord=pid!=0&&pid!=ours&&IsDiscord(pid);}
            bool above=(pid==ours||discord)&&IsWindowEnabled(window.Handle);
            if(window.TopMost!=above)window.TopMost=above;
            if(!timer.Enabled)timer.Start();
        };
        timer.Tick+=(s,e)=>update();
        window.VisibleChanged+=(s,e)=>update();
        window.Resize+=(s,e)=>update();
        window.Activated+=(s,e)=>update();
        window.Disposed+=(s,e)=>timer.Dispose();
    }
    internal static readonly Icon WindowIcon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
    static readonly Bitmap logo=ReadLogo();
    static Bitmap ReadLogo(){
        using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Musicord.logo"))
        using(var source=new Bitmap(stream))return new Bitmap(source);
    }
    internal static void Draw(Graphics g, int x, int y, int size){
        var state=g.Save();
        g.InterpolationMode=InterpolationMode.HighQualityBicubic;
        g.PixelOffsetMode=PixelOffsetMode.HighQuality;
        g.DrawImage(logo,new Rectangle(x,y,size,size));
        g.Restore(state);
    }
}
