using System;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Runtime.InteropServices;

static class SetupDependencies {
    const string Digest="5f980c10aaee7983843dbdc540c2d2a45bb6a266f9683635ce538bc9a9190643";
    const string Installer="https://github.com/Vencord/Installer/releases/download/v1.5.3/VencordInstallerCli.exe";
    const string Runtime="https://go.microsoft.com/fwlink/p/?LinkId=2124703";
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    struct TrustFile {public uint size;public IntPtr path,handle,subject;}
    [StructLayout(LayoutKind.Sequential)]
    struct TrustData {
        public uint size;public IntPtr policy,sip;
        public uint ui,revocation,choice;public IntPtr file;
        public uint action;public IntPtr state,url;public uint flags,context;
        public IntPtr signatureSettings;
    }
    [DllImport("wintrust.dll",ExactSpelling=true)]
    static extern int WinVerifyTrust(IntPtr hwnd,ref Guid policy,ref TrustData data);
    static bool MicrosoftSigned(string path){
        Guid policy=new Guid("00AAC56B-CD44-11D0-8CC2-00C04FC295EE");
        var f=new TrustFile{size=(uint)Marshal.SizeOf(typeof(TrustFile)),path=Marshal.StringToCoTaskMemUni(path)};
        IntPtr info=Marshal.AllocHGlobal((int)f.size);
        try{
            Marshal.StructureToPtr(f,info,false);
            var d=new TrustData{size=(uint)Marshal.SizeOf(typeof(TrustData)),ui=2,choice=1,file=info};
            if(WinVerifyTrust(new IntPtr(-1),ref policy,ref d)!=0)return false;
            using(var cert=new X509Certificate2(X509Certificate.CreateFromSignedFile(path)))
                return cert.GetNameInfo(X509NameType.SimpleName,false)=="Microsoft Corporation";
        }finally{Marshal.FreeHGlobal(info);Marshal.FreeCoTaskMem(f.path);}
    }
    internal static bool Pinned(string file){
        using(var sha=SHA256.Create())using(var stream=File.OpenRead(file))
            return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-","").Equals(Digest,StringComparison.OrdinalIgnoreCase);
    }
    internal static string GetInstaller(string dir){
        string file=Path.Combine(dir,"VencordInstallerCli.exe");
        if(File.Exists(file)){
            if(!Pinned(file))throw new InvalidDataException("설치 도구의 무결성을 확인하지 못했습니다.");
            return file;
        }
#if STORE_RELEASE
        throw new InvalidDataException("설치 도구가 누락되었습니다.");
#else
        string temp=file+".download";
        try{
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            var req=(HttpWebRequest)WebRequest.Create(Installer);
            req.UserAgent="Musicord-Setup";req.Timeout=25000;req.ReadWriteTimeout=25000;
            using(var resp=(HttpWebResponse)req.GetResponse()){
                if(resp.StatusCode!=HttpStatusCode.OK||resp.ResponseUri.Scheme!="https")throw new InvalidDataException("설치 도구를 다운로드하지 못했습니다.");
                using(var src=resp.GetResponseStream())using(var dest=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    byte[] buffer=new byte[65536];int n;
                    while((n=src.Read(buffer,0,buffer.Length))>0){
                        if(dest.Length+n>8*1024*1024)throw new InvalidDataException("설치 도구 크기를 확인할 수 없습니다.");
                        dest.Write(buffer,0,n);
                    }
                }
            }
            if(!Pinned(temp))throw new InvalidDataException("설치 도구의 무결성을 확인하지 못했습니다.");
            File.Move(temp,file);
            return file;
        }catch(WebException e){throw new IOException("Discord 연결 도구를 받지 못했습니다. 인터넷 연결을 확인해 주세요.",e);}
        finally{if(File.Exists(temp))File.Delete(temp);}
#endif
    }
    internal static string GetRuntime(string dir){
        string file=Path.Combine(dir,"webbootstrap.exe");
        string temp=file+".download";
        try{
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            var req=(HttpWebRequest)WebRequest.Create(Runtime);
            req.UserAgent="Musicord-Setup";req.Timeout=25000;req.ReadWriteTimeout=25000;
            using(var resp=(HttpWebResponse)req.GetResponse()){
                if(resp.StatusCode!=HttpStatusCode.OK||resp.ResponseUri.Scheme!="https")throw new InvalidDataException("다운로드에 실패했습니다.");
                using(var src=resp.GetResponseStream())using(var dest=new FileStream(temp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                    byte[] buffer=new byte[65536];int n;
                    while((n=src.Read(buffer,0,buffer.Length))>0){
                        if(dest.Length+n>16777216)throw new InvalidDataException("설치 도구 크기를 확인할 수 없습니다.");
                        dest.Write(buffer,0,n);
                    }
                }
            }
            File.Move(temp,file);
            if(!MicrosoftSigned(file)){
                File.Delete(file);
                throw new InvalidDataException("설치 도구의 무결성을 확인하지 못했습니다.");
            }
            return file;
        }catch(WebException e){
            throw new IOException("WebView2 설치 도구를 받지 못했습니다. 인터넷 연결을 확인해 주세요.",e);
        }finally{if(File.Exists(temp))File.Delete(temp);}
    }
}

