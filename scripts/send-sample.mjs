#!/usr/bin/env node
import { readFile } from "node:fs/promises";

const file = process.argv[2] ?? new URL("../fixtures/sample.eml", import.meta.url);
const port = process.env.PORT ?? "8790";
const from = process.env.FROM ?? "billing@example.com";
const to = process.env.TO ?? "me@your-domain.com";

const raw = await readFile(file);
const url = `http://localhost:${port}/cdn-cgi/handler/email?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
const res = await fetch(url, { method: "POST", body: raw });
console.log(res.status, await res.text());
