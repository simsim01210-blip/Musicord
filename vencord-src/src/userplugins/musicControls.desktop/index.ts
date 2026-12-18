/*
 * Musicord · local Vencord integration
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { Devs } from "@utils/constants";
import definePlugin from "@utils/types";
import { Panel } from "./renderer";
let panel: Panel | undefined;
export default definePlugin({
    name: "Musicord",
    description: "SoundCloud, Spotify and YouTube Music in the account panel.",
    authors: [Devs.LocalMusic],
    enabledByDefault: true,
    isMusicordActivity(activity: { type?: number; application_id?: string; name?: string; buttons?: string[]; metadata?: { button_urls?: string[] } } | undefined) {
        return activity?.type === 2 && activity.application_id === "0" && ["SoundCloud", "Spotify", "YouTube Music"].includes(activity.name ?? "") && activity.buttons?.[0] === "Musicord 다운로드" && activity.metadata?.button_urls?.[0] === "https://musicord.lil0ri.com/";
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
    }],
    start() { panel=new Panel(); panel.start(); },
    stop() { panel?.stop(); panel=undefined; }
});