using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

// Local, optional music captioning. No audio is sent to an Internet
// service. The engine and multilingual quantized model are fetched only for
// an explicitly enabled AI fallback, verified against pinned SHA-256 values.
internal sealed class AiLyrics : IDisposable
{
    const int Rate=16000, InitialWindow=Rate*4, Window=Rate*6, Overlap=Rate*3;
    const string EngineUrl="https://github.com/ggml-org/whisper.cpp/releases/download/v1.7.6/whisper-bin-x64.zip";
    const string ModelUrl="https://huggingface.co/ggerganov/whisper.cpp/resolve/f281eb45af861ab5e5297d23694b7d46e090c02c/ggml-base-q5_1.bin";
    const string EngineHash="0d2eca299c248f965bd0341bcb219db4b433c7f0c0ce2200d4df85765e8156a9";
    const string ModelHash="422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898";
    static readonly Dictionary<string,string> EngineFiles=new Dictionary<string,string>{
        {"whisper-server.exe","27dd0e748809b42f8cf4e3aba5e405cd7eeefe04f454d5892bd4ea6e6362a2e9"},
        {"whisper.dll","bbeceed370799687a363244edc583bac3dc5d472f5bd14691a26f22c7e710bb8"},
        {"ggml.dll","f91ef57cfd6d2f07a5fc33e5dca114b3dc3abe8495f47b46dfbe178d6d775c37"},
        {"ggml-base.dll","e912e19071c32d673a81de4aab058d36328cc6b0c59c75889a0ba4c65fd6a4e6"},
        {"ggml-cpu.dll","341ed96e2520ef9b44509f18b5ac4f60d171e47a6c55ab390d704ea7b06ae617"}
    };
    static readonly string Cache=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"SoundCloudControls","AiLyrics","v1.7.6");
    static readonly SemaphoreSlim Preparation=new SemaphoreSlim(1,1);
    readonly CancellationTokenSource cancellation=new CancellationTokenSource();
    readonly Action<AiLyrics,string,string> update;
    readonly uint browserPid;
    readonly string directory;
    volatile string languageHint;
    internal readonly string Key;
    internal readonly Task Completion;
    internal string FailureReason {get;private set;}
    internal sealed class Cue {internal double Start,End;internal string Text;}
    internal sealed class Batch {internal long CapturedAt;internal double Duration;internal Cue[] Cues;}
    sealed class CapturedWindow {internal short[] Samples;internal long CapturedAt;}
    internal Batch LastBatch {get;private set;}
    internal void SetLanguageHint(string language){if(language=="ko"||language=="en")languageHint=language;}

    internal AiLyrics(string key,uint processId,Action<AiLyrics,string,string> publish,string fixtureDirectory=null,string language=null)
    {
        Key=key;browserPid=processId;update=publish;directory=fixtureDirectory??Cache;languageHint=language;
        Completion=Task.Run((Action)Run);
    }

    void Notify(string status,string line=null)
    {
        if(!cancellation.IsCancellationRequested)update(this,status,line);
    }

    static bool Verified(string file,string hash)
    {
        if(!File.Exists(file))return false;
        using(var sha=SHA256.Create())using(var stream=File.OpenRead(file))
            return String.Equals(BitConverter.ToString(sha.ComputeHash(stream)).Replace("-",""),hash,StringComparison.OrdinalIgnoreCase);
    }

    static void Download(string url,string file,string hash,long maximum,CancellationToken stop)
    {
        if(Verified(file,hash))return;
        string temporary=file+"."+Guid.NewGuid().ToString("N")+".part";
        try {
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            var request=(HttpWebRequest)WebRequest.Create(url);
            request.Timeout=20000;request.ReadWriteTimeout=20000;request.UserAgent="Musicord/2.7.1";
            using(stop.Register(()=>request.Abort()))using(var response=(HttpWebResponse)request.GetResponse()){
                if(response.ResponseUri.Scheme!="https"||response.ContentLength>maximum)throw new IOException("Invalid AI dependency response.");
                using(var source=response.GetResponseStream())using(var dest=File.Create(temporary)){
                    byte[] buffer=new byte[65536];int count;long total=0;
                    while((count=source.Read(buffer,0,buffer.Length))>0){
                        stop.ThrowIfCancellationRequested();total+=count;if(total>maximum)throw new IOException("AI dependency is too large.");
                        dest.Write(buffer,0,count);
                    }
                }
            }
            stop.ThrowIfCancellationRequested();
            if(!Verified(temporary,hash))throw new IOException("AI dependency checksum failed.");
            if(File.Exists(file))File.Replace(temporary,file,null);else File.Move(temporary,file);
        } finally {if(File.Exists(temporary))File.Delete(temporary);}
    }

    void Prepare(CancellationToken stop)
    {
        Preparation.Wait(stop);
        try {
            Directory.CreateDirectory(directory);
            bool complete=true;
            foreach(var file in EngineFiles)complete&=Verified(Path.Combine(directory,file.Key),file.Value);
            string model=Path.Combine(directory,"ggml-base-q5_1.bin");
            if(complete&&Verified(model,ModelHash)){RemoveLegacyModel();return;}
            Notify("downloading");
            if(!complete){
                string zip=Path.Combine(directory,"engine.zip");
                Download(EngineUrl,zip,EngineHash,3675974,stop);
                using(var stream=File.OpenRead(zip))using(var archive=new ZipArchive(stream,ZipArchiveMode.Read)){
                    foreach(var file in EngineFiles){
                        stop.ThrowIfCancellationRequested();
                        var entry=archive.GetEntry("Release/"+file.Key);
                        if(entry==null||entry.Length>2000000)throw new IOException("Missing AI engine file.");
                        string target=Path.Combine(directory,file.Key),temporary=target+".new";
                        try {
                            using(var input=entry.Open())using(var output=File.Create(temporary))input.CopyTo(output);
                            if(!Verified(temporary,file.Value))throw new IOException("AI engine checksum failed.");
                            if(File.Exists(target))File.Replace(temporary,target,null);else File.Move(temporary,target);
                        } finally {if(File.Exists(temporary))File.Delete(temporary);}
                    }
                }
                File.Delete(zip);
            }
            Download(ModelUrl,model,ModelHash,59707625,stop);
            RemoveLegacyModel();
        } finally {Preparation.Release();}
    }
    void RemoveLegacyModel(){
        string old=Path.Combine(directory,"ggml-tiny-q5_1.bin");
        try{if(File.Exists(old)&&Verified(old,"818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7"))File.Delete(old);}catch(IOException){}catch(UnauthorizedAccessException){}
    }

    void Run()
    {
        var stop=cancellation.Token;
        try {
            if(!ProcessAudioCapture.Supported){Notify("unsupported");return;}
            using(var queue=new BlockingCollection<CapturedWindow>(1))
            using(var linked=CancellationTokenSource.CreateLinkedTokenSource(stop)){
                var token=linked.Token;
                using(var capture=new ProcessAudioCapture(browserPid)){
                    // Start capturing as soon as a lyric lookup has failed.
                    // Model downloads and startup run concurrently, with just
                    // one recent audio window queued to avoid a stale backlog.
                    var inference=Task.Run(()=>{
                        Prepare(token);token.ThrowIfCancellationRequested();Notify("starting");
                        using(var engine=new Engine(directory,token,languageHint)){
                            Notify("listening");Infer(engine,queue,token);
                        }
                    });
                    var window=new short[Window];int length=0,target=InitialWindow,phase=0,sum=0,n=0;
                    try {
                        while(!token.IsCancellationRequested&&!inference.IsCompleted){
                            capture.Read(token,(samples,count)=>{
                                for(int i=0;i+1<count;i+=2){
                                    sum+=(samples[i]+samples[i+1])/2;n++;phase+=Rate;
                                    if(phase<ProcessAudioCapture.SampleRate)continue;
                                    phase-=ProcessAudioCapture.SampleRate;
                                    window[length++]=(short)(sum/n);sum=0;n=0;
                                    if(length!=target)continue;
                                    var samplesForRecognition=new short[length];Array.Copy(window,samplesForRecognition,length);
                                    var chunk=new CapturedWindow{Samples=samplesForRecognition,CapturedAt=Stopwatch.GetTimestamp()};
                                    // Keep latency bounded if a slower machine falls behind.
                                    CapturedWindow old;
                                    if(!queue.TryAdd(chunk)){queue.TryTake(out old);queue.TryAdd(chunk);}
                                    Array.Copy(window,length-Overlap,window,0,Overlap);length=Overlap;target=Window;
                                }
                            });
                        }
                    } finally {linked.Cancel();queue.CompleteAdding();try{inference.Wait(3000);}catch(AggregateException){}}
                    if(inference.IsFaulted)throw inference.Exception.GetBaseException();
                }
            }
        } catch(Exception ex){
            if(!stop.IsCancellationRequested){FailureReason=ex.GetType().Name+": "+ex.Message;Notify("unavailable");}
        }
    }

    void Infer(Engine engine,BlockingCollection<CapturedWindow> queue,CancellationToken stop)
    {
        int silent=0;long lastWindow=0;
        foreach(var window in queue.GetConsumingEnumerable(stop)){
            var wav=Wave(window.Samples);
            if(wav==null){
                if(++silent>=4)throw new IOException("The active player did not provide audible audio.");
                LastBatch=null;Notify("listening","");continue;
            }
            silent=0;
            engine.ApplyHint(languageHint);
            engine.Transcribe(wav,stop);
            // On later windows the first half is context already analyzed;
            // if a slower device skipped a queued window, include its unseen
            // audio rather than discarding that overlap too.
            double duration=window.Samples.Length/(double)Rate;
            double freshStart=lastWindow==0?0:Math.Max(0,duration-(window.CapturedAt-lastWindow)/(double)Stopwatch.Frequency-.15);
            lastWindow=window.CapturedAt;
            var cues=Array.FindAll(engine.Cues,c=>c.End>freshStart);
            var text=cues.Length>0?cues[cues.Length-1].Text:"";
            LastBatch=new Batch{CapturedAt=window.CapturedAt,Duration=duration,Cues=cues};
            if(String.IsNullOrWhiteSpace(text)){Notify("listening","");continue;}
            Notify("listening",text);
        }
    }

    internal static byte[] Wave(short[] samples)
    {
        double energy=0;int peak=0;
        foreach(short value in samples){energy+=(double)value*value;peak=Math.Max(peak,Math.Abs((int)value));}
        double rms=Math.Sqrt(energy/Math.Max(1,samples.Length));
        if(rms<4||peak<20)return null;
        // Low playback volume should not prevent recognition. Normalization
        // affects the independent analysis copy only.
        double gain=Math.Max(1,Math.Min(32,Math.Min(2800/rms,30000.0/peak)));
        using(var stream=new MemoryStream(44+samples.Length*2))using(var writer=new BinaryWriter(stream)){
            writer.Write(Encoding.ASCII.GetBytes("RIFF"));writer.Write(36+samples.Length*2);
            writer.Write(Encoding.ASCII.GetBytes("WAVEfmt "));writer.Write(16);writer.Write((short)1);writer.Write((short)1);
            writer.Write(Rate);writer.Write(Rate*2);writer.Write((short)2);writer.Write((short)16);
            writer.Write(Encoding.ASCII.GetBytes("data"));writer.Write(samples.Length*2);
            foreach(short value in samples)writer.Write((short)(value*gain));
            return stream.ToArray();
        }
    }

    internal sealed class Engine : IDisposable
    {
        readonly Process process;
        readonly string endpoint;
        readonly ProcessJob job=new ProcessJob();
        internal Cue[] Cues {get;private set;}
        string language,languageCandidate="";
        int languageVotes;
        bool explicitHint;
        string appliedHint;
        internal Engine(string directory,CancellationToken stop,string hint=null)
        {
            language=hint=="ko"||hint=="en"?hint:"auto";explicitHint=language!="auto";appliedHint=hint;
            var listener=new TcpListener(IPAddress.Loopback,0);listener.Start();
            int port=((IPEndPoint)listener.LocalEndpoint).Port;listener.Stop();
            string route="/"+Guid.NewGuid().ToString("N");endpoint="http://127.0.0.1:"+port+route;
            string model=Path.Combine(directory,"ggml-base-q5_1.bin");
            var info=new ProcessStartInfo{
                FileName=Path.Combine(directory,"whisper-server.exe"),WorkingDirectory=directory,
                Arguments="--host 127.0.0.1 --port "+port+" --inference-path "+route+" -m \""+model+"\" -t 2 -l auto -ng -ac 384 -ml 48 -sow -bo 1 -bs 1 -nf -nc -sns",
                UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true
            };
            try {
                process=Process.Start(info);job.Assign(process);
                try{process.PriorityClass=ProcessPriorityClass.BelowNormal;}catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){}
                process.OutputDataReceived+=(s,e)=>{};process.ErrorDataReceived+=(s,e)=>{};
                process.BeginOutputReadLine();process.BeginErrorReadLine();
                var timer=Stopwatch.StartNew();
                while(timer.ElapsedMilliseconds<15000){
                    stop.ThrowIfCancellationRequested();if(process.HasExited)throw new IOException("AI engine stopped.");
                    try{using(var client=new TcpClient()){client.Connect(IPAddress.Loopback,port);return;}}
                    catch(SocketException){stop.WaitHandle.WaitOne(100);}
                }
                throw new TimeoutException("AI engine did not start.");
            }catch{Dispose();throw;}
        }
        internal void ApplyHint(string hint){
            if(hint==appliedHint||hint!="ko"&&hint!="en")return;
            appliedHint=hint;language=hint;explicitHint=true;languageCandidate="";languageVotes=0;
        }

        internal string Transcribe(byte[] wav,CancellationToken stop)
        {
            Cues=new Cue[0];
            string boundary="Musicord"+Guid.NewGuid().ToString("N");
            byte[] prefix=Encoding.UTF8.GetBytes("--"+boundary+"\r\nContent-Disposition: form-data; name=\"response_format\"\r\n\r\nverbose_json\r\n--"+boundary+"\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\n"+language+"\r\n--"+boundary+"\r\nContent-Disposition: form-data; name=\"file\"; filename=\"audio.wav\"\r\nContent-Type: audio/wav\r\n\r\n");
            byte[] suffix=Encoding.ASCII.GetBytes("\r\n--"+boundary+"--\r\n");
            var request=(HttpWebRequest)WebRequest.Create(endpoint);
            request.Proxy=null;request.Method="POST";request.ContentType="multipart/form-data; boundary="+boundary;request.ContentLength=prefix.Length+wav.Length+suffix.Length;
            request.Timeout=10000;request.ReadWriteTimeout=10000;request.KeepAlive=false;
            using(stop.Register(()=>request.Abort())){
                using(var stream=request.GetRequestStream()){stream.Write(prefix,0,prefix.Length);stream.Write(wav,0,wav.Length);stream.Write(suffix,0,suffix.Length);}
                using(var response=(HttpWebResponse)request.GetResponse())using(var reader=new StreamReader(response.GetResponseStream())){
                    string raw=reader.ReadToEnd();if(raw.Length>65536)return "";
                    var json=new JavaScriptSerializer{MaxJsonLength=65536};var data=json.Deserialize<Dictionary<string,object>>(raw);
                    var accepted=new List<Cue>();
                    object segments;
                    if(data.TryGetValue("segments",out segments)&&segments is System.Collections.IEnumerable){
                        double duration=(wav.Length-44)/(Rate*2.0);
                        foreach(var item in (System.Collections.IEnumerable)segments){
                            var segment=item as Dictionary<string,object>;object part,prob,begin,finish,confidence;
                            if(segment==null||!segment.TryGetValue("text",out part)||!(part is string))continue;
                            if(segment.TryGetValue("no_speech_prob",out prob)&&Convert.ToDouble(prob,CultureInfo.InvariantCulture)>.6)continue;
                            if(segment.TryGetValue("avg_logprob",out confidence)&&Convert.ToDouble(confidence,CultureInfo.InvariantCulture)<-1.45)continue;
                            if(!segment.TryGetValue("start",out begin)||!segment.TryGetValue("end",out finish))continue;
                            double from=Convert.ToDouble(begin,CultureInfo.InvariantCulture),to=Convert.ToDouble(finish,CultureInfo.InvariantCulture);
                            // The actual SoundCloud tests exposed impossible Whisper timestamps
                            // (e.g. a 19-second line in a four-second audio window).
                            if(Double.IsNaN(from)||Double.IsNaN(to)||from<0||from>=duration||to<=from||to>duration+.75)continue;
                            string line=((string)part).Trim();
                            if(line.Length==0||line.StartsWith("[")&&line.EndsWith("]")||line.StartsWith("(")&&line.EndsWith(")"))continue;
                            if(line.Length>280)line=line.Substring(0,280);
                            accepted.Add(new Cue{Start=from,End=Math.Min(to,duration),Text=line});
                        }
                    }
                    Cues=accepted.ToArray();
                    if(Cues.Length==0)return "";
                    UpdateLanguage(data);
                    return Cues[Cues.Length-1].Text;
                }
            }
        }
        void UpdateLanguage(Dictionary<string,object> data){
            object raw;var probabilities=data.TryGetValue("language_probabilities",out raw)?raw as Dictionary<string,object>:null;
            if(probabilities==null)return;
            string best="";double score=0;
            foreach(var pair in probabilities){
                if(!System.Text.RegularExpressions.Regex.IsMatch(pair.Key,@"\A[a-z]{2,3}\z"))continue;
                double p=Convert.ToDouble(pair.Value,CultureInfo.InvariantCulture);
                if(p>score){score=p;best=pair.Key;}
            }
            if(best==language||score<(language=="auto" ? .65 : explicitHint ? .94 : .87)){languageCandidate="";languageVotes=0;return;}
            if(best==languageCandidate)languageVotes++;else{languageCandidate=best;languageVotes=1;}
            if(languageVotes>=(explicitHint?3:2)){language=best;languageVotes=0;languageCandidate="";}
        }

        public void Dispose()
        {
            job.Dispose();
            if(process!=null){try{if(!process.HasExited)process.Kill();}catch(InvalidOperationException){}catch(System.ComponentModel.Win32Exception){}finally{process.Dispose();}}
        }
    }

    // Cancel work when the player pauses, changes track or leaves AI mode.
    int disposed;
    public void Dispose(){
        if(Interlocked.Exchange(ref disposed,1)!=0)return;
        cancellation.Cancel();Completion.ContinueWith(t=>cancellation.Dispose(),TaskScheduler.Default);
    }
}

// Ensure a local recognition worker is terminated even if Musicord crashes.
internal sealed class ProcessJob : IDisposable
{
    [StructLayout(LayoutKind.Sequential)]
    struct BasicLimits {
        public long PerProcessTime,PerJobTime;
        public uint Flags;
        public UIntPtr MinimumWorkingSet,MaximumWorkingSet;
        public uint ActiveProcesses;
        public UIntPtr Affinity;
        public uint PriorityClass,SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ExtendedLimits {
        public BasicLimits Basic;
        public ulong ReadOperations,WriteOperations,OtherOperations,ReadBytes,WriteBytes,OtherBytes;
        public UIntPtr ProcessMemory,JobMemory,PeakProcessMemory,PeakJobMemory;
    }
    [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)] static extern IntPtr CreateJobObject(IntPtr attributes,string name);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetInformationJobObject(IntPtr job,int type,ref ExtendedLimits limits,uint size);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool AssignProcessToJobObject(IntPtr job,IntPtr process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
    IntPtr handle;
    internal ProcessJob(){
        handle=CreateJobObject(IntPtr.Zero,null);
        if(handle==IntPtr.Zero)throw new System.ComponentModel.Win32Exception();
        var limits=new ExtendedLimits{Basic=new BasicLimits{Flags=0x2000}};
        if(!SetInformationJobObject(handle,9,ref limits,(uint)Marshal.SizeOf(typeof(ExtendedLimits)))){
            var error=new System.ComponentModel.Win32Exception();Dispose();throw error;
        }
    }
    internal void Assign(Process process){if(!AssignProcessToJobObject(handle,process.Handle))throw new System.ComponentModel.Win32Exception();}
    public void Dispose(){if(handle!=IntPtr.Zero){CloseHandle(handle);handle=IntPtr.Zero;}}
}
