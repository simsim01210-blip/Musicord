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
 js=js.replace("        position: elapsed ?? 0,","        lyrics:serviceLyrics(), position: elapsed ?? 0,");
 js="(()=>{'use strict';\n"+(main?read("service-lyrics.js"):"function serviceLyrics(){return null;}")+"\n"+fade+"\n"+js+"\n})();";
 new Function(js);write(main?"main.js":"library.js",js);
}
