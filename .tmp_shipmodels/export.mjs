import { createServer } from "vite";
import c from "@sparticuz/chromium";
import { chromium } from "playwright-core";
import fs from "node:fs";
import validator from "gltf-validator";
import { execFileSync } from "node:child_process";
const ships = JSON.parse(fs.readFileSync("catalog.json"));
const dir = "assets/models/ships";
fs.mkdirSync("public/" + dir, { recursive: true });
fs.mkdirSync("public/thumb", { recursive: true });
const server = await createServer({
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { host: "127.0.0.1", port: 5183 },
});
await server.listen();
const browser = await chromium.launch({
  args: c.args,
  executablePath: await c.executablePath(),
});
try {
  let page = await browser.newPage();
  page.on("console", (m) => {
    if (["error", "warning"].includes(m.type()))
      console.log(m.text().slice(0, 200));
  });
  await page.goto(server.resolvedUrls.local[0] + "sea.jpg");
  await page.evaluate(async () => {
    const { build } = await import("/forge.js"),
      { studio } = await import("/studio.js"),
      { GLTFExporter } =
        await import("/node_modules/three/examples/jsm/exporters/GLTFExporter.js"),
      { GLTFLoader } =
        await import("/node_modules/three/examples/jsm/loaders/GLTFLoader.js");
    let cv = document.createElement("canvas"),
      view = studio(cv);
    window.make = async (ship) => {
      const group = build(ship);
      const bytes = await new GLTFExporter().parseAsync(group, {
        binary: true,
      });
      let { scene } = await new GLTFLoader().parseAsync(bytes, "");
      let triangles = 0,
        materials = 0;
      scene.traverse((o) => {
        if (o.isMesh) {
          if (!o.material.map || !o.material.isMeshStandardMaterial)
            throw Error("Missing texture");
          triangles += o.geometry.index.count / 3;
          materials++;
        }
      });
      if (!triangles) throw Error("empty");
      view.show(scene);
      view.draw(640, 460, 1.14, 0.21, 1, true);
      let pic = cv.toDataURL("image/webp", 0.93);
      let blob = await new Promise((ok) => {
        let r = new FileReader();
        r.onload = () => ok(r.result);
        r.readAsDataURL(new Blob([bytes]));
      });
      return { pic, blob, triangles, materials };
    };
  });
  let rows = [];
  for (let s of ships) {
    let { blob, pic, ...data } = await page.evaluate((s) => window.make(s), s);
    let file = `${dir}/${s.id}.glb`,
      buf = Buffer.from(blob.split(",")[1], "base64");
    let v = await validator.validateBytes(new Uint8Array(buf));
    if (v.issues.numErrors)
      throw Error(JSON.stringify(v.issues.messages.slice(0, 3)));
    console.log(s.name, buf.length, data.triangles, v.issues.numWarnings);
    fs.writeFileSync("public/" + file, buf);
    fs.writeFileSync(
      `public/thumb/${s.id}.webp`,
      Buffer.from(pic.split(",")[1], "base64"),
    );
    rows.push({
      ...s,
      ...data,
      file,
      bytes: buf.length,
      errors: v.issues.numErrors,
      warnings: v.issues.numWarnings,
    });
  }
  fs.writeFileSync("src/fleet.json", JSON.stringify(rows, null, 2));
  fs.writeFileSync("public/manifest.json", JSON.stringify(rows, null, 2));
  fs.writeFileSync(
    "public/Entegrasyon.txt",
    `Gemi Simulator — 3b035ffc625b9b180c2c3f5d73a80176a7e5338c\nscript.js getModel(i) → fleet-models.js SHIP_BUILDERS[i] → improveShip(model,i).\nYeni GLB dosyaları statik görsellerdir. Oyunun otomatik GLB gemi yükleyicisi yok. Eski dosyaların üzerine yazmadan manifest.json içindeki file alanlarını GLTFLoader ile yükleyin; GLB hazır olana kadar prosedürel modeli koruyun. Sadece görsel katmanı değiştirin. Mantıksal model, grup dönüşümü, fizik, istatistikler ve seçim kodunu koruyun. Hareketli parçalar ve ışıklar için ayrıca bağlama gerekir. Boyutlar oyun L×B değerleri; donanım hariç. +Y yukarı, +Z baş, merkez su hattı.\n\nID | Ad | Oluşturucu | Sınıf | L × B | Prestij | Dosya | GLTFLoader / doğrulama\n` +
      rows
        .map(
          (s) =>
            `${s.id} | ${s.name} | ${s.key} | ${s.kind} | ${s.L} × ${s.B} | P${s.prestige} | ${s.file} | OK / ${s.errors} hata`,
        )
        .join("\n"),
  );
  execFileSync(
    "zip",
    [
      "-q",
      "-9",
      "filo.zip",
      "manifest.json",
      "Entegrasyon.txt",
      ...rows.map((s) => s.file),
    ],
    { cwd: "public" },
  );
} finally {
  await browser.close();
  await server.close();
}
