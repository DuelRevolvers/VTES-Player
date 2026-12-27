/**
 * App entry point (docs/shell-design.md).
 *
 * Boots the SHELL — profile, menu, new game — which then hands a dealt
 * game to the table (docs/debug-ui-design.md). Until 2026-09-04 this
 * file started one hand-authored mid-game snapshot and nothing else.
 */

import { applyLook } from "./ui/looks.ts";
import { loadSettings } from "./ui/settings.ts";
import { Shell } from "./ui/shell.ts";
import "./ui/style.css";
import "./ui/handmenu.css";
import "./ui/bars.css";
import "./ui/frame.css";
import "./ui/lobby.css";
import "./ui/library.css";
import "./ui/menus.css";
import "./ui/looktokens.css";
import "./ui/looks.css";

// Before the first screen is drawn, so it never flashes the other look.
applyLook(loadSettings());

const app = document.querySelector<HTMLDivElement>("#app");
if (app) new Shell(app);
