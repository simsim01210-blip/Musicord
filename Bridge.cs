using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Web.Script.Serialization;

internal static class Bridge
{

    private const int MaxMessageBytes = 512 * 1024;
    private static readonly Encoding Utf8 = new UTF8Encoding(false, true);
    internal static string Folder = File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"vencord-mode")) ?
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "MusicControls", "bridge") :
        Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "BetterDiscord", "SoundCloudControls", "bridge");
    internal static readonly string Session = Guid.NewGuid().ToString("N");
    internal static string StateFile { get {return Path.Combine(Folder,"state-"+Session+".json");} }
    private static readonly Regex CommandName = new Regex(
        "^command-" + Session + "-[0-9]+-[0-9]+\\.json$", RegexOptions.CultureInvariant);
    private static readonly Regex BridgeFile = new Regex(
        "^(state-[a-f0-9]{32}\\.json|catalog-[a-f0-9]{32}-[0-9]+-[0-9]+\\.json|command-[a-f0-9]{32}-[0-9]+-[0-9]+\\.json)(?:\\.tmp)?$",
        RegexOptions.CultureInvariant);
    private static readonly Regex RequestId = new Regex("^[0-9]{1,17}-[0-9]{1,10}$", RegexOptions.CultureInvariant);
    private static readonly Regex ItemKey = new Regex(@"\A(?:[a-z][0-9]{1,8}|v:[a-zA-Z0-9_-]{11}|p:[a-zA-Z0-9_-]{2,140})\z", RegexOptions.CultureInvariant);
    private static readonly HashSet<string> CatalogKinds = new HashSet<string>(StringComparer.Ordinal)
    {
        "queue", "playlists", "playlist", "likes", "search"
    };
    private static readonly HashSet<string> Actions = new HashSet<string>(StringComparer.Ordinal)
    {
        "toggle", "previous", "next", "shuffle", "repeat", "mute", "volume", "seek"
    };

    internal static int PollMs=800;
    static string last;
    static DateTime published=DateTime.MinValue;
    static readonly object sync=new object();
    internal static void Publish(string state){
        lock(sync){
            if(last==state&&(DateTime.UtcNow-published).TotalSeconds<2.9)return;
            Receive(state);last=state;published=DateTime.UtcNow;
        }
    }
    internal static void Receive(string data){ if(data.Length>MaxMessageBytes)return; var json=new JavaScriptSerializer {MaxJsonLength=MaxMessageBytes, RecursionLimit=12};var message=json.Deserialize<Dictionary<string,object>>(data);
            if (message == null) return;
            string type = GetString(message, "type");
            string filename = StateFile;
            if (type == "catalog")
            {
                string request = GetString(message, "request");
                if (!RequestId.IsMatch(request)) return;
                filename = Path.Combine(Folder, "catalog-" + Session + "-" + request + ".json");
            }
            else if (type != "state") return;

            message["session"] = Session;
            message["receivedAt"] = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalMilliseconds;
            string temporary = filename + ".tmp";
            try
            {
                File.WriteAllText(temporary, json.Serialize(message), Utf8);
                if (File.Exists(filename)) File.Replace(temporary, filename, null);
                else File.Move(temporary, filename);
            }
            catch (IOException)
            {
                // A simultaneous read can briefly lock the file. The next update carries the whole state.
            }
    }
    internal static void Run(Action<string> emit, ManualResetEvent stop){ Directory.CreateDirectory(Folder);CleanupStaleFiles();try{ ForwardCommands(emit,stop); }finally{TryDelete(StateFile);TryDelete(StateFile+".tmp");} }
    private static void ForwardCommands(Action<string> emit, ManualResetEvent stopped)
    {
        var json = new JavaScriptSerializer { MaxJsonLength = 1024, RecursionLimit = 4 };
        try
        {
            using (var wake = new AutoResetEvent(true))
            using (var watch = new FileSystemWatcher(Folder, "command-" + Session + "-*.json"))
            {
                watch.Renamed += (sender, args) => wake.Set();
                watch.Created += (sender, args) => wake.Set();
                watch.EnableRaisingEvents = true;
                WaitHandle[] signals = { stopped, wake };
                DateTime nextPoll = DateTime.UtcNow;
                while (WaitHandle.WaitAny(signals, Math.Max(1, Math.Min(PollMs,(int)(nextPoll-DateTime.UtcNow).TotalMilliseconds))) != 0)
                {
                    if (DateTime.UtcNow >= nextPoll)
                    {
                        emit("{\"type\":\"poll\"}");
                        nextPoll = DateTime.UtcNow.AddMilliseconds(PollMs);
                    }
                    DispatchCommands(emit, json);
                }
            }
        }
        catch (IOException) { }
        catch (ObjectDisposedException) { }
    }

    private static void DispatchCommands(Action<string> emit, JavaScriptSerializer json)
    {
        var files = Directory.GetFiles(Folder, "command-" + Session + "-*.json");
        Array.Sort(files, StringComparer.Ordinal);
        foreach (string path in files)
        {
            if (!CommandName.IsMatch(Path.GetFileName(path))) continue;
            Dictionary<string, object> command = null;
            try
            {
                var info = new FileInfo(path);
                if (info.Length <= 1024 && DateTime.UtcNow - info.LastWriteTimeUtc < TimeSpan.FromSeconds(5))
                {
                    command = json.Deserialize<Dictionary<string, object>>(File.ReadAllText(path, Utf8));
                }
            }
            catch (IOException) { continue; }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
            if (!TryDelete(path) || command == null) continue;

            string rawAction = GetString(command, "action");
            if(rawAction=="lyricsAi"){
                string key=GetString(command,"key");object enabled;
                if(key.Length>0&&key.Length<=512&&command.TryGetValue("enabled",out enabled)&&enabled is bool)
                    emit(json.Serialize(new{type="control",action="lyricsAi",key=key,enabled=enabled}));
                continue;
            }
            if (rawAction == "catalog" || rawAction == "playItem" || rawAction == "catalogClose")
            {
                var catalog = CatalogCommand(command, rawAction);
                if (catalog != null) emit(json.Serialize(catalog));
                continue;
            }
            if(rawAction=="platform"){
                string name=GetString(command,"platform");
                if(name=="soundcloud"||name=="spotify"||name=="youtube"||name=="login")
                    emit(json.Serialize(new{type="control",action="platform",platform=name,
                        temporary=name=="youtube"&&command.ContainsKey("temporary")&&Equals(command["temporary"],true)}));
                continue;
            }
            if (!Actions.Contains(rawAction)) continue;
            var payload = new Dictionary<string, object> { { "type", "control" }, { "action", rawAction } };
            if (Equals(rawAction, "volume") || Equals(rawAction, "seek"))
            {
                object rawValue;
                double value;
                if (!command.TryGetValue("value", out rawValue) ||
                    !Double.TryParse(Convert.ToString(rawValue, CultureInfo.InvariantCulture),
                        NumberStyles.Float, CultureInfo.InvariantCulture, out value) ||
                    Double.IsNaN(value) || value < 0 || value > 1) continue;
                payload["value"] = value;
            }
            emit(json.Serialize(payload));
        }
    }

    private static string GetString(Dictionary<string, object> message, string key)
    {
        object value;
        return message.TryGetValue(key, out value) ? value as string ?? "" : "";
    }

    private static Dictionary<string, object> CatalogCommand(Dictionary<string, object> command, string action)
    {
        var payload = new Dictionary<string, object> { { "type", "control" }, { "action", action } };
        if (action == "catalogClose") return payload;

        string request = GetString(command, "request");
        string kind = GetString(command, "kind");
        string collection = GetString(command, "collection");
        if (!RequestId.IsMatch(request) || !CatalogKinds.Contains(kind) ||
            (kind == "playlist" && !ItemKey.IsMatch(collection))) return null;
        payload["request"] = request;
        payload["kind"] = kind;
        if (kind == "playlist") payload["collection"] = collection;

        if (action == "playItem")
        {
            string item = GetString(command, "item");
            if (!ItemKey.IsMatch(item) || kind == "playlists") return null;
            payload["item"] = item;
        }
        else
        {
            if(kind=="search"){
                string query=GetString(command,"query").Trim();
                if(query.Length==0||query.Length>120||Regex.IsMatch(query,@"[\x00-\x1f]"))return null;
                payload["query"]=query;
            }
            object more;
            object refresh;
            if(command.TryGetValue("refresh",out refresh)&&Equals(refresh,true))payload["refresh"]=true;
            payload["more"] = command.TryGetValue("more", out more) && Equals(more, true);
        }
        return payload;
    }

    private static bool TryDelete(string path)
    {
        try { File.Delete(path); return true; }
        catch (IOException) { return false; }
        catch (UnauthorizedAccessException) { return false; }
    }

    private static void CleanupStaleFiles()
    {
        var cutoff = DateTime.UtcNow.AddHours(-1);
        foreach (string path in Directory.EnumerateFiles(Folder, "*.json*"))
        {
            if (BridgeFile.IsMatch(Path.GetFileName(path)) && File.GetLastWriteTimeUtc(path) < cutoff) TryDelete(path);
        }
    }
}

