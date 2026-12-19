import { preview } from "vite";
import c from "@sparticuz/chromium";
import { chromium } from "playwright-core";
import fs from "node:fs";
const server = await preview({ preview: { host: "127.0.0.1", port: 4199 } });
const browser = await chromium.launch({
  args: c.args,
  executablePath: await c.executablePath(),
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  p.on("console", (msg) => {
    if (msg.type() === "error") console.log(msg.text().slice(0, 550));
  });
  p.on("pageerror", console.error);
  await p.goto(server.resolvedUrls.local[0]);
  await p.waitForSelector(".toolbar", { timeout: 9000 });
  await p.waitForTimeout(800);
  fs.mkdirSync("review", { recursive: true });
  await p.screenshot({ path: "review/screen.jpg" });
  let rows = JSON.parse(fs.readFileSync("dist/manifest.json"));
  for (let s of rows) {
    let r = await p.request.get(server.resolvedUrls.local[0] + s.file);
    if (
      !r.ok() ||
      !(await r.body()).equals(fs.readFileSync("public/" + s.file))
    )
      throw Error(s.file);
  }
  let r = await p.request.get(server.resolvedUrls.local[0] + "filo.zip");
  if (!r.ok() || !(await r.body()).equals(fs.readFileSync("public/filo.zip")))
    throw Error("zip");
  console.log("HTTP verified", rows.length, "GLB + ZIP");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.waitForTimeout(420);
  await p.screenshot({ path: "review/mobile.jpg" });
  await p.click(".mobile");
  await p.fill("input", "savaş");
  await p.click(".ship");
  await p.waitForSelector(".toolbar");
  console.log(await p.innerText("h1"));
  await p.click(".corner button");
  console.log(await p.innerText("article"));
} finally {
  await browser.close();
  server.httpServer.close();
}
