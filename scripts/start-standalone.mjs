import { cpSync } from "node:fs";

const source = new URL("../.next/static", import.meta.url);
const target = new URL("../.next/standalone/.next/static", import.meta.url);
cpSync(source, target, { recursive: true });
cpSync(new URL("../public", import.meta.url), new URL("../.next/standalone/public", import.meta.url), { recursive: true });

process.env.HOSTNAME = process.env.AUTHGUARD_BIND_HOST ?? "127.0.0.1";
await import("../.next/standalone/server.js");
