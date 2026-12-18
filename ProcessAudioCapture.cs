using System;
using System.Runtime.InteropServices;
using System.Threading;

// Windows process-loopback capture. This interface includes only the selected
// browser process tree and never opens a microphone or a system-wide endpoint.
public sealed class ProcessAudioCapture : IDisposable
{
    [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioClient
    {
        void Initialize(int shareMode, uint flags, long duration, long periodicity, ref WaveFormat format, IntPtr session);
        void GetBufferSize(out uint frames);
        void GetStreamLatency(out long latency);
        void GetCurrentPadding(out uint padding);
        void IsFormatSupported(int shareMode, IntPtr format, IntPtr closest);
        void GetMixFormat(out IntPtr format);
        void GetDevicePeriod(out long normal, out long minimum);
        void Start();
        void Stop();
        void Reset();
        void SetEventHandle(IntPtr handle);
        void GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object service);
    }
    [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioCaptureClient
    {
        void GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong devicePosition, out ulong qpcPosition);
        void ReleaseBuffer(uint frames);
        void GetNextPacketSize(out uint frames);
    }
    [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IActivationOperation
    {
        void GetActivateResult(out int result, [MarshalAs(UnmanagedType.IUnknown)] out object activated);
    }
    [ComVisible(true), Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IActivationHandler { void ActivateCompleted(IActivationOperation operation); }
    [ComVisible(true), Guid("94EA2B94-E9CC-49E0-C0FF-EE64CA8F5B90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    public interface IAgileObject {}

    [ComVisible(true), ClassInterface(ClassInterfaceType.None)]
    public sealed class ActivationHandler : IActivationHandler, IAgileObject
    {
        internal readonly ManualResetEvent Completed = new ManualResetEvent(false);
        internal object Client;
        internal Exception Error;
        public void ActivateCompleted(IActivationOperation operation)
        {
            try {
                int hr; object client;
                operation.GetActivateResult(out hr,out client);
                Marshal.ThrowExceptionForHR(hr); Client=client;
            } catch(Exception e) { Error=e; }
            finally { Completed.Set(); }
        }
    }
    [StructLayout(LayoutKind.Sequential, Pack=2)]
    struct WaveFormat
    {
        public ushort Format,Channels;
        public uint Rate,BytesPerSecond;
        public ushort BlockAlign,Bits,Extra;
    }
    [StructLayout(LayoutKind.Explicit,Size=24)]
    struct ActivationVariant
    {
        [FieldOffset(0)] public ushort Type;
        [FieldOffset(8)] public uint Size;
        [FieldOffset(16)] public IntPtr Data;
    }
    [DllImport("Mmdevapi.dll",CharSet=CharSet.Unicode,ExactSpelling=true)]
    static extern int ActivateAudioInterfaceAsync(string device,ref Guid iid,ref ActivationVariant parameters,
        [MarshalAs(UnmanagedType.Interface)] IActivationHandler completion,out IActivationOperation operation);
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    struct WindowsVersion{public uint Size,Major,Minor,Build,Platform;[MarshalAs(UnmanagedType.ByValTStr,SizeConst=128)] public string ServicePack;}
    [DllImport("ntdll.dll")] static extern int RtlGetVersion(ref WindowsVersion version);
    internal static bool Supported{
        get{var v=new WindowsVersion{Size=(uint)Marshal.SizeOf(typeof(WindowsVersion))};return RtlGetVersion(ref v)==0&&v.Major>=10&&v.Build>=20348;}
    }

    public const int SampleRate=44100;
    readonly AutoResetEvent ready=new AutoResetEvent(false);
    IAudioClient client;
    IAudioCaptureClient capture;
    short[] samples=new short[0];
    bool started;

    public ProcessAudioCapture(uint processId)
    {
        if(processId==0)throw new ArgumentException("Musicord audio process is unavailable.");
        try {
            var handler=new ActivationHandler();
            IntPtr data=Marshal.AllocHGlobal(12);
            IActivationOperation operation=null;
            try {
                Marshal.WriteInt32(data,0,1); // AUDIOCLIENT_ACTIVATION_TYPE_PROCESS_LOOPBACK
                Marshal.WriteInt32(data,4,(int)processId);
                Marshal.WriteInt32(data,8,0); // PROCESS_LOOPBACK_MODE_INCLUDE_TARGET_PROCESS_TREE
                var parameters=new ActivationVariant{Type=65,Size=12,Data=data}; // VT_BLOB
                Guid iid=typeof(IAudioClient).GUID;
                Marshal.ThrowExceptionForHR(ActivateAudioInterfaceAsync("VAD\\Process_Loopback",ref iid,ref parameters,handler,out operation));
                if(!handler.Completed.WaitOne(5000))throw new TimeoutException("Audio capture initialization timed out.");
                if(handler.Error!=null)throw handler.Error;
                client=(IAudioClient)handler.Client;
            } finally {
                // The activation method copies the parameter blob. Keep the
                // callback alive until completion or timeout.
                Marshal.FreeHGlobal(data);
                if(operation!=null)Marshal.ReleaseComObject(operation);
                if(handler.Completed.WaitOne(0))handler.Completed.Dispose();
                GC.KeepAlive(handler);
            }
            var format=new WaveFormat{Format=1,Channels=2,Rate=SampleRate,BytesPerSecond=SampleRate*4,BlockAlign=4,Bits=16};
            client.Initialize(0,0x20000|0x40000,0,0,ref format,IntPtr.Zero);
            client.SetEventHandle(ready.SafeWaitHandle.DangerousGetHandle());
            Guid captureId=typeof(IAudioCaptureClient).GUID; object instance;
            client.GetService(ref captureId,out instance);
            capture=(IAudioCaptureClient)instance;
            client.Start(); started=true;
        } catch {Dispose();throw;}
    }

    public void Read(CancellationToken stop,Action<short[],int> consume)
    {
        if(WaitHandle.WaitAny(new[]{ready,stop.WaitHandle},250)!=0)return;
        uint frames;
        capture.GetNextPacketSize(out frames);
        while(frames>0&&!stop.IsCancellationRequested){
            IntPtr data; uint flags; ulong device,qpc;
            capture.GetBuffer(out data,out frames,out flags,out device,out qpc);
            int count=checked((int)frames*2);
            try {
                if(samples.Length<count)samples=new short[count];
                if((flags&2)!=0||data==IntPtr.Zero)Array.Clear(samples,0,count);
                else Marshal.Copy(data,samples,0,count);
                consume(samples,count);
            } finally {capture.ReleaseBuffer(frames);}
            capture.GetNextPacketSize(out frames);
        }
    }

    public void Dispose()
    {
        if(started)try{client.Stop();}catch(COMException){}finally{started=false;}
        if(capture!=null){Marshal.ReleaseComObject(capture);capture=null;}
        if(client!=null){Marshal.ReleaseComObject(client);client=null;}
        ready.Dispose();
    }
}
