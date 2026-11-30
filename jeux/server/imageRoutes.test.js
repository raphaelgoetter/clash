import assert from "assert";
import path from "path";
import express from "express";
import { Redis } from "@upstash/redis";
import router from "./imageRoutes.js";
import { loadFrames } from "../services/frames.js";

// Cache des images : immuable seulement pour une manche postée (200), jamais
// pour un 404. Écrit dans Redis : seulement sur le Redis en mémoire.
if (Redis.isFake) {
  const app = express().use(router);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const gameId = path.parse((await loadFrames())[0].image).name;
    // Jamais postée : 404 sans cache
    let res = await fetch(`${base}/api/frames/image?gameId=${gameId}`);
    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.headers.get("cache-control"), null);

    await new Redis({}).sadd("frame:posted_games", gameId);
    res = await fetch(`${base}/api/frames/image?gameId=${gameId}&v=1`);
    assert.strictEqual(res.status, 200);
    assert.match(res.headers.get("cache-control"), /immutable/);

    // Sans gameId (manche en cours, aucune ici) : 404 sans cache
    res = await fetch(`${base}/api/frames/image`);
    assert.strictEqual(res.status, 404);
    assert.strictEqual(res.headers.get("cache-control"), null);
  } finally {
    server.close();
  }
}

console.log("imageRoutes.test.js OK");
