/*
 * Musicord · local Vencord integration
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { Devs } from "@utils/constants";
import definePlugin from "@utils/types";
import { Panel } from "./renderer";
import { heartTitle, startHearts, stopHearts } from "./hearts";
import type { ReactNode } from "react";
type MusicordActivity = { type?: number; application_id?: string; name?: string; details?: string; details_url?: string; buttons?: string[]; metadata?: { button_urls?: string[] }; assets?: { small_text?: string; small_url?: string; large_text?: string; large_url?: string }; state?: string; timestamps?: { start?: number; end?: number } };
type ActivityImage = { text?: string; alt?: string; url?: string };
const musicordSite = "https://musicord.lil0ri.com/";
const MusicordTooltipless = ({children}: {children: ReactNode}) => children;
let panel: Panel | undefined;
export default definePlugin({
    name: "Musicord",
    description: "SoundCloud, Spotify and YouTube Music in the account panel.",
    authors: [Devs.LocalMusic],
    enabledByDefault: true,
    isMusicordActivity(activity: MusicordActivity | undefined) {
        if (activity?.type !== 2 || !["SoundCloud", "Spotify", "YouTube Music"].includes(activity.name ?? "")) return false;
        const local = panel?.activity?.published;
        return activity.assets?.small_text === "Musicord" || activity.assets?.small_url === musicordSite || activity.assets?.large_url === musicordSite || activity.buttons?.includes("Musicord") || !!(local && local.name === activity.name && local.details === activity.details && local.state === activity.state);
    },
    isPausedMusicordActivity(activity: MusicordActivity | undefined) {
        return activity?.type === 2 && ["SoundCloud", "Spotify", "YouTube Music"].includes(activity.name ?? "") && activity.timestamps?.end == null && (this.isMusicordActivity(activity) || /(?:^| · )(?:일시 정지 · )?\d+(?::\d{2}){1,2} \/ \d+(?::\d{2}){1,2}$/.test(activity.state ?? ""));
    },
    pausedMusicordProgress(activity: MusicordActivity | undefined) {
        if (!this.isPausedMusicordActivity(activity)) return null;
        const times = /(?:^| · )(?:일시 정지 · )?(\d+(?::\d{2}){1,2}) \/ (\d+(?::\d{2}){1,2})$/.exec(activity?.state ?? "");
        if (!times) return null;
        const seconds = (value: string) => value.split(":").reduce((total, digit) => total * 60 + Number(digit), 0);
        const elapsed = seconds(times[1]), duration = seconds(times[2]);
        return Number.isFinite(duration) && duration > 0 && elapsed <= duration ? { elapsed, duration } : null;
    },
    musicordDisplayState(activity: MusicordActivity | undefined) {
        return this.pausedMusicordProgress(activity) ? activity?.state?.replace(/(?:^| · )(?:일시 정지 · )?[0-9:]+ \/ [0-9:]+$/, "") || undefined : activity?.state;
    },
    musicordTitle(content: ReactNode, activity: MusicordActivity | undefined, recipient: string) {
        if (!this.isMusicordActivity(activity) || !activity?.details_url) return content;
        return heartTitle(content,recipient,activity.details_url);
    },
    musicordHideLargeText(activity: MusicordActivity | undefined) {
        return this.isMusicordActivity(activity) && activity?.assets?.large_text === activity?.details || !!this.pausedMusicordProgress(activity);
    },
    musicordBadgeIs(image: ActivityImage | undefined) { return image?.text?.trim() === "Musicord" || image?.alt === "Musicord" || image?.url === musicordSite; },
    musicordBadgeAsset(assets: MusicordActivity["assets"]) { return assets?.small_text?.trim() === "Musicord" || assets?.small_url === musicordSite; },
    musicordTooltip(component: unknown, suppress: boolean) { return suppress ? MusicordTooltipless : component; },
    musicordImageBadgeClass(className: string | undefined, assets: MusicordActivity["assets"]) {
        return this.musicordBadgeAsset(assets) ? (className ?? "")+" musicord-overlay-badge" : className;
    },
    musicordBadgeClass(className: string,image: ActivityImage | undefined,inner = false) {
        return this.musicordBadgeIs(image) ? className+(inner?" musicord-square-badge-image":" musicord-square-badge") : className;
    },
    musicordBadgeUrl(image: ActivityImage | undefined) {
        return this.musicordBadgeIs(image) ? musicordSite : image?.url;
    },
    patches: [{
        // Discord falls back to created_at when an activity has no timestamps.
        find: /let\{activity:\i\}=\i,\i=\i\.timestamps\?\.start\?\?\i\.created_at,\{now:\i\}/,
        replacement: {
            match: /(if\(null==\i\|\|\(0,\i\.\i\)\((\i)\))(\)return null;let \i=\2\.timestamps\?\.end)/,
            replace: "$1||$self.isPausedMusicordActivity($2)$3"
        }
    }, {
        // Use the native time bar for paused tracks, keeping the public text bar as a fallback.
        find: /function\(\)\{if\(!\(0,\i\.\i\)\(\i\)\)return null;let\{start:\i,end:\i\}=\i\.timestamps;return\(0,\i\.jsx\)\(\i\.A,\{start:\i,end:\i\}\)\}/,
        replacement: [{
            match: /if\(!\(0,\i\.\i\)\((\i)\)\)return null;let\{start:(\i),end:(\i)\}=\1\.timestamps;return\(0,(\i)\.jsx\)\((\i)\.A,\{start:\2,end:\3\}\)/,
            replace: "const musicordProgress=$self.pausedMusicordProgress($1);if(musicordProgress)return(0,$4.jsx)($5.A,{start:0,end:musicordProgress.duration*1000,frozenElapsed:musicordProgress.elapsed});$&"
        }, {
            match: /return (\i)(\.assets\?\.large_text!=null\?)/,
            replace: "if($self.musicordHideLargeText($1))return null;return $1$2"
        }, {
            match: /(href:(\i)\.state_url,children:\(0,\i\.jsx\)\(\i\.A,\{variant:"body-xs\/normal",text:)\2\.state(?=\}\)\}\)\}function)/,
            replace: "$1$self.musicordDisplayState($2)"
        }, {
            match: /(let\{user:(\i),currentUser:\i,activity:(\i),application:\i,[^}]+\}=\i,[\s\S]*?function \i\(\)\{return)([\s\S]*?)(?=\}function \i\(\)\{return \3\.type===)/,
            replace: "$1 $self.musicordTitle($4,$3,$2.id)"
        }]
    }, {
        find: /"size-60":\{imageSize:60,smallImageSize:24,mask:/,
        replacement: [{
            // Match the Musicord square overlay with an unmasked album image.
            match: /(children:null!=(\i)\?\(0,(\i)\.jsx\)\(\i\.m,\{text:\i\.text,children:)(\(0,\3\.jsx\)\(\i\.Ay,\{className:(\i\.\i),mask:\i,width:\i,height:\i,children:(\i)\}\))/,
            replace: "$1$self.musicordBadgeIs($2)?(0,$3.jsx)(\"div\",{className:$5+\" musicord-cover-unmasked\",children:$6}):$4"
        }, {
            match: /(children:null!=(\i)\?\(0,\i\.jsx\)\()(\i\.m)(,\{text:(\i)\.text,children:)/,
            replace: "$1$self.musicordTooltip($3,$self.musicordBadgeIs($2)||$self.musicordBadgeIs($5))$4"
        }, {
            match: /(\}\):\(0,\i\.jsx\)\()(\i\.m)(,\{text:(\i)\.text,children:\(0,\i\.jsx\)\(\"div\",\{className:)/,
            replace: "$1$self.musicordTooltip($2,$self.musicordBadgeIs($4))$3"
        }, {
            match: /(null!=(\i)&&\(0,\i\.jsx\)\("div",\{className:)(\i\.\i)(,children:\(0,\i\.jsx\)\(\i\.\i,\{href:)\2\.url/,
            replace: "$1$self.musicordBadgeClass($3,$2)$4$self.musicordBadgeUrl($2)"
        }, {
            match: /(children:\(0,\i\.jsx\)\()(\i\.m)(,\{text:(\i)\.text,children:\(0,\i\.jsx\)\("div",\{className:)(\i\.\i)(,children:\(0,\i\.jsx\)\(\i\.\i,\{src:\4\.src)/,
            replace: "$1$self.musicordTooltip($2,$self.musicordBadgeIs($4))$3$self.musicordBadgeClass($5,$4,true)$6"
        }]
    }, {
        // Older activity cards still apply a separate CSS circle cutout.
        find: /getTypeClass\("assetsLargeMask"\)/,
        replacement: [{
            match: /(\[this\.getTypeClass\("assetsLargeMask"\)\?\?""\]:null!=(\i)\.small_image)/,
            replace: "$1&&!$self.musicordBadgeAsset($2)"
        }, {
            match: /(alt:(\i)\.small_text\?\?"",src:\(0,\i\.\i\)\([^)]*\),className:)(this\.getTypeClass\("assetsSmallImage",null==\i\?"WithoutLargeImage":void 0\))/,
            replace: "$1$self.musicordImageBadgeClass($3,$2)"
        }, {
            match: /(=\(0,\i\.jsx\)\()(\i\.m)(,\{text:""!==((?:\i))\.small_text\?\4\.small_text:null,position:"top",children:)/,
            replace: "$1$self.musicordTooltip($2,$self.musicordBadgeAsset($4))$3"
        }]
    }, {
        // Compact activity cards apply their own mask to a sibling image.
        find: /\[\i\.\i\]:null!=\i\.small_image\}\)\}\),null!=\i\.small_image\?\(0,\i\.jsx\)\("img",\{alt:\i\.small_text/,
        replacement: [{
            match: /(\[\i\.\i\]:null!=(\i)\.small_image)(\}\)\}\),null!=\2\.small_image\?\(0,\i\.jsx\)\("img",\{alt:\2\.small_text)/,
            replace: "$1&&!$self.musicordBadgeAsset($2)$3"
        }, {
            match: /(alt:(\i)\.small_text\?\?"",src:\i\(\i,\2\.small_image,\[64,64\]\),className:)(\i\.\i)/,
            replace: "$1$self.musicordImageBadgeClass($3,$2)"
        }]
    }, {
        find: /let\{start:\i,end:\i\}=\i,\{elapsed:\i,duration:\i,percentage:\i\}=/,
        replacement: {
            match: /(let\{start:(\i),end:(\i)\}=(\i),\{elapsed:\i,duration:\i,percentage:\i\}=\(0,\i\.\i\)\(\{start:\2,end:\3)(\}\))/,
            replace: "$1,frozenElapsed:$4.frozenElapsed$5"
        }
    }, {
        // Frozen progress does not need a repeating clock or a presence update.
        find: /return\{elapsed:\i,duration:\i,percentage:Math\.max\(Math\.min\(\i\/\i,1\),0\)\}/,
        replacement: [{
            match: /(let\{start:\i,end:\i)(\}=\i,\[\i\]=\(0,\i\.useState\)\(new \i\.\i\),\[\i,\i\]=\(0,\i\.useState\)\(\(\)=>Date\.now\(\)\))/,
            replace: "$1,frozenElapsed:musicordFrozen$2"
        }, {
            match: /(\(0,\i\.useEffect\)\(\(\)=>)(\(\i\.start\(\i\.\i\.Millis\.HALF_SECOND,\(\)=>\i\(Date\.now\(\)\)\),\(\)=>\i\.stop\(\)\))(,\[(\i)\]\))/,
            replace: "$1musicordFrozen==null?$2:void 0,[$4,musicordFrozen==null])"
        }, {
            match: /(Math\.max\(Math\.min\()\(\i-(\i)\)(\/\i\.\i\.Millis\.SECOND)(,\i\),0\);return\{elapsed:)/,
            replace: "$1musicordFrozen??(Date.now()-$2)$3$4"
        }]
    }],
    start() { panel=new Panel(); panel.start(); startHearts(panel); },
    stop() { stopHearts(); panel?.stop(); panel=undefined; }
});