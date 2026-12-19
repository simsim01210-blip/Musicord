const fs=require('fs');
const read=p=>fs.readFileSync(p,'utf8').replace(/\r/g,"");
const path="vencord-src/src/userplugins/musicControls.desktop/";
fs.mkdirSync(path,{recursive:true});
let c=read("SoundCloudControls.plugin.js");
function between(first,last,repl) {
 const i=c.indexOf(first),j=c.indexOf(last,i+1);
 if(i<0||j<0)throw Error(first);
 c=c.slice(0,i)+repl+c.slice(j)
}
between('const fs = require','const STALE_AFTER',read("vc-ui.js")+'\nconst VERSION="2.7.1";\n');
between('const url = "https://soundcloud.com/oembed', '            done(image);','try {image=safeCover(await api().thumbnail(path));}catch{}\n');
between('module.exports = class SoundCloudControls','        this.sequence = 0;','export class Panel {\n    start() {\n        this.stopped=false;\n        this.expanded=false;\n');
between('        this.refresh();\n        this.timer =','    stop() {',
'        this.library=makeUI();\n        this.TrackDetails=trackDetails(this.library);\n        this.css=document.createElement("style");\n        this.css.textContent=playerStyle(this.library)+platformCss;\n        document.head.append(this.css);\n        api().expansion().then(expanded=>{if(!this.stopped){this.expanded=expanded;this.refresh();}}).catch(()=>this.refresh());\n        schedulePanelRefresh(this);\n    }\n\n');
between('        this.watcher?.close();','        clearTimeout(this.drawerTimer);','        this.stopped=true;\n');
between('        BdApi.DOM.removeStyle(NAME);','        if (this.pendingToggle) {',
'        this.css?.remove();\n    }\n    async refresh(){\n        if(this.stopped||this.busy)return;\n        this.busy=true;\n        let states=[];\n        try{states=await api().states();}catch{}finally{this.busy=false;}\n        if(this.stopped)return;\n        const same=s=>s.session===this.current?.session;\n        const previous=this.current;\n        const next=states.find(s=>s.library&&s.track.playing)||states.find(s=>same(s)&&s.track.playing)||states.find(s=>s.track.playing)||states.find(s=>s.library)||states.find(same)||states[0]||(previous?.session==="idle"?previous:idleState());\n        this.current=next;\n        if(!same(previous||{})||previous?.receivedAt!==next.receivedAt||!this.host?.isConnected||!this.host.querySelector(".soundcloud-controls")||this.pendingToggle||this.pendingSeek||!(Date.now()-this.lastReady<15000))this.paint();\n        schedulePanelRefresh(this);\n    }\n    paint(){\n');
between('    requestCatalog(action, fields) {','    send(action, value) {',
'    async requestCatalog(action,fields){\n        try{return await api().send(this.current.session,{action,...fields});}\n        catch{return {status:"error",message:"음악 서비스에서 목록을 다시 열어 주세요."};}\n    }\n\n');
between('    writeCommand(command) {','    async copyTrackLink()',
'    writeCommand(command){\n        if(!this.current)return false;\n        api().send(this.current.session,command).then(()=>{if(!this.stopped)setTimeout(()=>this.refresh(),64)}).catch(()=>toast("플레이어와 연결이 끊어졌어요."));\n        return true;\n    }\n\n');
c=c.replace(/        try\{fs.unlinkSync.*\n/,'').replace(/try\{fs.writeFileSync\(path.join\(this.folder,"panel.ready".*\n/,'this.lastReady=Date.now();panelReady(this).catch(()=>{});\n');
c=c.replaceAll('BdApi.React','React').replaceAll('BdApi.UI.showToast','toast').replaceAll('BdApi.Data.save(NAME, "expanded", this.expanded);','api().expansion(this.expanded).catch(()=>{});')
.replaceAll('BDFDB','UI').replaceAll('[SoundCloudControls]','[Musicord]').replace('this.refresh();\n        } else if (action === "seek"','this.paint();\n        } else if (action === "seek"')
.replace('            this.root = this.library.ReactUtils.createRoot(this.host);','            this.root = this.library.ReactUtils.createRoot(this.host);')
.replace('const SESSION_FILE = /^state-([a-f0-9]{32})\\.json$/;','');
fs.writeFileSync(path+"renderer.js",c);
fs.copyFileSync("vc-native.ts",path+"native.ts");
const constants="vencord-src/src/utils/constants.ts";
const d=read(constants);
if(!d.includes("LocalMusic:"))fs.writeFileSync(constants,d.replace("    Ven: {",'    LocalMusic: { name: "Local", id: 0n, badge: false },\n    Ven: {'));
fs.writeFileSync(path+"index.ts",[
'/*',' * Musicord · local Vencord integration',' * SPDX-License-Identifier: GPL-3.0-or-later',' */',
'import { Devs } from "@utils/constants";',
'import definePlugin from "@utils/types";',
'import { Panel } from "./renderer";',
'type MusicordActivity = { type?: number; application_id?: string; name?: string; buttons?: string[]; metadata?: { button_urls?: string[] }; assets?: { small_text?: string }; state?: string; timestamps?: { start?: number; end?: number } };',
'let panel: Panel | undefined;',
'export default definePlugin({',
'    name: "Musicord",',
'    description: "SoundCloud, Spotify and YouTube Music in the account panel.",',
'    authors: [Devs.LocalMusic],',
'    enabledByDefault: true,',
'    isMusicordActivity(activity: MusicordActivity | undefined) {',
'        return activity?.type === 2 && activity.application_id === "0" && ["SoundCloud", "Spotify", "YouTube Music"].includes(activity.name ?? "") && activity.buttons?.[0] === "Musicord" && activity.metadata?.button_urls?.[0] === "https://musicord.lil0ri.com/";',
'    },',
'    isPausedMusicordActivity(activity: MusicordActivity | undefined) {',
'        return activity?.type === 2 && (activity.application_id === "0" || activity.application_id == null) && ["SoundCloud", "Spotify", "YouTube Music"].includes(activity.name ?? "") && (activity.buttons?.includes("Musicord") || activity.assets?.small_text === "Musicord") && activity.timestamps?.start == null && /(?:^| · )일시 정지(?: · [0-9:]+ \\/ [0-9:]+)?$/.test(activity.state ?? "");',
'    },',
'    pausedMusicordProgress(activity: MusicordActivity | undefined) {',
'        if (!this.isPausedMusicordActivity(activity)) return null;',
'        const times = /일시 정지 · (\\d+(?::\\d{2}){1,2}) \\/ (\\d+(?::\\d{2}){1,2})$/.exec(activity?.state ?? "");',
'        if (!times) return null;',
'        const seconds = (value: string) => value.split(":").reduce((total, digit) => total * 60 + Number(digit), 0);',
'        const elapsed = seconds(times[1]), duration = seconds(times[2]);',
'        return Number.isFinite(duration) && duration > 0 && elapsed <= duration ? { elapsed, duration } : null;',
'    },',
'    musicordDisplayState(activity: MusicordActivity | undefined) {',
'        return this.pausedMusicordProgress(activity) ? activity?.state?.replace(/ · [0-9:]+ \\/ [0-9:]+$/, "") : activity?.state;',
'    },',
'    patches: [{',
'        find: ".USER_PROFILE_ACTIVITY_BUTTONS),",',
'        replacement: [{',
'            match: /(if\\()(\\i)(\\)return [^;]+;if\\()(\\i)(\\?\\.buttons!=null)/,',
'            replace: "$1$2&&!$self.isMusicordActivity($4)$3$4$5"',
'        }, {',
'            match: /(let \\i=)(await \\(0,\\i\\.\\i\\)\\((\\i),\\i.id\\))(?=;if\\(\\i.button_urls.length<=\\i\\)return)/,',
'            replace: "$1$self.isMusicordActivity($3)?$3.metadata:$2"',
'        }]',
'    }, {',
'        // Discord falls back to created_at when an activity has no timestamps.',
'        find: /let\\{activity:\\i\\}=\\i,\\i=\\i\\.timestamps\\?\\.start\\?\\?\\i\\.created_at,\\{now:\\i\\}/,',
'        replacement: {',
'            match: /(if\\(null==\\i\\|\\|\\(0,\\i\\.\\i\\)\\((\\i)\\))(\\)return null;let \\i=\\2\\.timestamps\\?\\.end)/,',
'            replace: "$1||$self.isPausedMusicordActivity($2)$3"',
'        }',
'    }, {',
'        // Use the native time bar for paused tracks, keeping the public text bar as a fallback.',
'        find: /function\\(\\)\\{if\\(!\\(0,\\i\\.\\i\\)\\(\\i\\)\\)return null;let\\{start:\\i,end:\\i\\}=\\i\\.timestamps;return\\(0,\\i\\.jsx\\)\\(\\i\\.A,\\{start:\\i,end:\\i\\}\\)\\}/,',
'        replacement: [{',
'            match: /if\\(!\\(0,\\i\\.\\i\\)\\((\\i)\\)\\)return null;let\\{start:(\\i),end:(\\i)\\}=\\1\\.timestamps;return\\(0,(\\i)\\.jsx\\)\\((\\i)\\.A,\\{start:\\2,end:\\3\\}\\)/,',
'            replace: "const musicordProgress=$self.pausedMusicordProgress($1);if(musicordProgress)return(0,$4.jsx)($5.A,{start:0,end:musicordProgress.duration*1000,frozenElapsed:musicordProgress.elapsed});$&"',
'        }, {',
'            match: /return (\\i)(\\.assets\\?\\.large_text!=null\\?)/,',
'            replace: "if($self.pausedMusicordProgress($1))return null;return $1$2"',
'        }, {',
'            match: /(href:(\\i)\\.state_url,children:\\(0,\\i\\.jsx\\)\\(\\i\\.A,\\{variant:"body-xs\\/normal",text:)\\2\\.state(?=\\}\\)\\}\\)\\}function)/,',
'            replace: "$1$self.musicordDisplayState($2)"',
'        }]',
'    }, {',
'        find: /let\\{start:\\i,end:\\i\\}=\\i,\\{elapsed:\\i,duration:\\i,percentage:\\i\\}=/,',
'        replacement: {',
'            match: /(let\\{start:(\\i),end:(\\i)\\}=(\\i),\\{elapsed:\\i,duration:\\i,percentage:\\i\\}=\\(0,\\i\\.\\i\\)\\(\\{start:\\2,end:\\3)(\\}\\))/,',
'            replace: "$1,frozenElapsed:$4.frozenElapsed$5"',
'        }',
'    }, {',
'        // Frozen progress does not need a repeating clock or a presence update.',
'        find: /return\\{elapsed:\\i,duration:\\i,percentage:Math\\.max\\(Math\\.min\\(\\i\\/\\i,1\\),0\\)\\}/,',
'        replacement: [{',
'            match: /(let\\{start:\\i,end:\\i)(\\}=\\i,\\[\\i\\]=\\(0,\\i\\.useState\\)\\(new \\i\\.\\i\\),\\[\\i,\\i\\]=\\(0,\\i\\.useState\\)\\(\\(\\)=>Date\\.now\\(\\)\\))/,',
'            replace: "$1,frozenElapsed:musicordFrozen$2"',
'        }, {',
'            match: /(\\(0,\\i\\.useEffect\\)\\(\\(\\)=>)(\\(\\i\\.start\\(\\i\\.\\i\\.Millis\\.HALF_SECOND,\\(\\)=>\\i\\(Date\\.now\\(\\)\\)\\),\\(\\)=>\\i\\.stop\\(\\)\\))(,\\[(\\i)\\]\\))/,',
'            replace: "$1musicordFrozen==null?$2:void 0,[$4,musicordFrozen==null])"',
'        }, {',
'            match: /(Math\\.max\\(Math\\.min\\()\\(\\i-(\\i)\\)(\\/\\i\\.\\i\\.Millis\\.SECOND)(,\\i\\),0\\);return\\{elapsed:)/,',
'            replace: "$1musicordFrozen??(Date.now()-$2)$3$4"',
'        }]',
'    }],',
'    start() { panel=new Panel(); panel.start(); },',
'    stop() { panel?.stop(); panel=undefined; }',
'});'].join('\n'));
if(/BdApi|BDFDB|require\("fs"\)/.test(c))throw Error("Unported dependency");

