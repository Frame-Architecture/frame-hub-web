// Builds the site into dist/. Vercel runs this on every push to main.
import { cpSync, copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
// HUB_OPEN=1 in Vercel skips sign-in (temporary). Remove it and run supabase/temp_open_off.sql to turn sign-in back on.
if (!url || !key) throw new Error("Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY in Vercel.");

// This key ends up in the browser, so refuse the kind that bypasses security rules.
let role = "";
try { role = JSON.parse(Buffer.from(key.split(".")[1], "base64url").toString()).role; } catch {}
if (key.startsWith("sb_secret_") || role === "service_role") throw new Error("That is the secret key. Use the publishable (anon) key.");

const page = readFileSync("app/index.html", "utf8");
const marker = '<script src="https://cdnjs.cloudflare.com/ajax/libs/xlsx/';
if (page.split(marker).length !== 2) throw new Error("Could not find where to connect the database in app/index.html.");

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
cpSync("app/ads", "dist/ads", { recursive: true });
copyFileSync("app/adapter.js", "dist/adapter.js");
copyFileSync("node_modules/@supabase/supabase-js/dist/umd/supabase.js", "dist/supabase.js");
writeFileSync("dist/config.js", `window.HUB_CONFIG=${JSON.stringify({ url, key, open: process.env.HUB_OPEN === "1" })};\n`);
writeFileSync("dist/index.html", page.replace(marker, () => '<script src="supabase.js"></script>\n<script src="config.js"></script>\n<script src="adapter.js"></script>\n' + marker));
console.log("Built dist/");
