/*
 * Musicord · local Vencord integration
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { Devs } from "@utils/constants";
import definePlugin from "@utils/types";
import { Panel } from "./renderer";
type MusicordActivity = { type?: number; application_id?: string; name?: string; buttons?: string[]; metadata?: { button_urls?: string[] }; state?: string; timestamps?: { start?: number; end?: number } };
let panel: Panel | undefined;
export default definePlugin({
    name: "Musicord",
    description: "SoundCloud, Spotify and YouTube Music in the account panel.",
    authors: [Devs.LocalMusic],
    enabledByDefault: true,
    isMusicordActivity(activity: MusicordActivity | undefined) {
        return activity?.type === 2 && activity.application_id === "0" && ["SoundCloud", "Spotify", "YouTube Music"].includes(activity.name ?? "") && activity.buttons?.[0] === "Musicord" && activity.metadata?.button_urls?.[0] === "https://musicord.lil0ri.com/";
    },
    isPausedMusicordActivity(activity: MusicordActivity | undefined) {
        return this.isMusicordActivity(activity) && activity?.timestamps?.start == null && /(?:^| · )일시 정지(?: · [0-9:]+ \/ [0-9:]+)?$/.test(activity?.state ?? "");
    },
    patches: [{
        find: ".USER_PROFILE_ACTIVITY_BUTTONS),",
        replacement: [{
            match: /(if\()(\i)(\)return [^;]+;if\()(\i)(\?\.buttons!=null)/,
            replace: "$1$2&&!$self.isMusicordActivity($4)$3$4$5"
        }, {
            match: /(let \i=)(await \(0,\i\.\i\)\((\i),\i.id\))(?=;if\(\i.button_urls.length<=\i\)return)/,
            replace: "$1$self.isMusicordActivity($3)?$3.metadata:$2"
        }]
    }, {
        // Discord falls back to created_at when an activity has no timestamps.
        find: /let\{activity:\i\}=\i,\i=\i\.timestamps\?\.start\?\?\i\.created_at,\{now:\i\}/,
        replacement: {
            match: /(if\(null==\i\|\|\(0,\i\.\i\)\((\i)\))(\)return null;let \i=\2\.timestamps\?\.end)/,
            replace: "$1||$self.isPausedMusicordActivity($2)$3"
        }
    }],
    start() { panel=new Panel(); panel.start(); },
    stop() { panel?.stop(); panel=undefined; }
});