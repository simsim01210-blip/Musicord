const fs=require("fs"),read=f=>fs.readFileSync(f,'utf8').replace(/\r/g,''),write=(f,s)=>fs.writeFileSync(f,s);
const ext=n=>read("music-source/2.2-backup/browser-final/"+n+".js");
const setup=read("adapter.js");
for(const main of [true,false]){
let js="(()=>{'use strict'; if(window!==top || location.origin!=='https://soundcloud.com')return;\nconst isMain="+main+";\n"+
 setup.replace("/* LIB */",()=>ext("soundcloud").split("function announce")[0]+read("sc-account-page.js")+(main?read("sc-account-catalog.js").replaceAll("Chrome의 ",""):""))+"\n})();";
js=js.replace("SoundCloud에서 곡을 먼저 재생해 주세요.","SoundCloud 연결을 다시 확인해 주세요.");
js+=";"+read("spotify.js")+";"+read("youtube.js");
 const fade=main?read("playback-fade.js")+
   '\nconst musicFade=window===top&&["https://soundcloud.com","https://open.spotify.com","https://music.youtube.com"].includes(location.origin)&&window.chrome?.webview&&typeof HTMLMediaElement!=="undefined"?createPlaybackFade(window.chrome.webview):()=>false;':
   "const musicFade=()=>false;";
 js=js.replace("    const volumeValue = Number.parseFloat(volume?.getAttribute(\"aria-valuenow\"));",`    const mediaCandidates=[musicFade.mediaClock?.(),...document.querySelectorAll("audio")].filter(node=>node&&Number.isFinite(node.duration)&&duration>0&&Math.abs(node.duration-duration)<2&&Math.abs(node.currentTime-elapsed)<1.5);
    const audio=mediaCandidates.find(node=>!node.paused)||mediaCandidates[0];
    const volumeValue = Number.parseFloat(volume?.getAttribute("aria-valuenow"));`);
 js=js.replace("        position: elapsed ?? 0,","        lyrics:isMain&&soundCloudLyricsEnabled?serviceLyrics(audio):null, position: audio?.currentTime ?? elapsed ?? 0, positionPrecise:!!audio,");
 js="(()=>{'use strict';\nconst musicordMain="+main+";\n"+(main?read("service-lyrics.js"):"function serviceLyrics(){return null;}")+"\n"+fade+"\n"+read("playback-transport.js")+"\n"+js+"\n})();";
 new Function(js);write(main?"main.js":"library.js",js);
}
