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
    start() { panel=new Panel(); panel.start(); },
    stop() { panel?.stop(); panel=undefined; }
});