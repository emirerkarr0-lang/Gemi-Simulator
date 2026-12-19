#!/usr/bin/env node
/* GEÇİCİ: yeni filo GLB'lerini assets/models/ships/ altına taşır ve
   assets/manifests/assets.json içine model + rol kayıtlarını yazar. */
import fs from 'node:fs';
import path from 'node:path';

const SRC = '.tmp_shipmodels/public/assets/models/ships';
const DST = 'assets/models/ships';
const MANIFEST = 'assets/manifests/assets.json';
const INSPECT = '.tmp_shipmodels/inspect.json';
const CATALOG = '.tmp_shipmodels/catalog.json';

const SLUGS = ['galleon', 'sloop', 'freighter', 'tugboat', 'catamaran', 'yacht',
  'fishing-boat', 'paddle-steamer', 'speedboat', 'frigate', 'patrol-boat', 'speed-catamaran',
  'container-ship', 'oil-tanker', 'ferry', 'trawler', 'gulet', 'trimaran',
  'destroyer', 'mega-yacht', 'jet-speed', 'storm-catamaran', 'royal-pearl'];

const inst = JSON.parse(fs.readFileSync(INSPECT, 'utf8'));
const cat = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
const man = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));

const pad = (n) => String(n).padStart(2, '0');
const rows = [];

for (let id = 0; id < SLUGS.length; id++) {
  const srcFile = path.join(SRC, id + '.glb');
  const fileName = `fleet-${pad(id)}-${SLUGS[id]}.glb`;
  const dstFile = path.join(DST, fileName);
  fs.copyFileSync(srcFile, dstFile);
  const bytes = fs.statSync(dstFile).size;
  const info = inst.find((o) => parseInt(o.f, 10) === id) || {};
  const meta = cat.find((o) => o.id === id) || {};
  const modelKey = 'fleet.ship.' + pad(id);
  const roleKey = 'ship.model.' + id;

  delete man.models[modelKey];
  delete man.roles[roleKey];

  man.models[modelKey] = {
    file: 'assets/models/ships/' + fileName,
    category: 'ships',
    source: 'Project Fleet (redesign)',
    license: 'Project-owned',
    shipId: id,
    shipName: meta.name || ('Gemi ' + id),
    hull: { L: meta.L, B: meta.B, kind: meta.kind, prestige: meta.prestige },
    triangles: info.tris || null,
    bytes,
    embeddedTexture: (info.images || 0) > 0,
    unit: 'game',                      // oyun birimi: 1 birim = 1 m, pruva +Z, su hattı y=0
    animations: info.anims || 0
  };

  man.roles[roleKey] = {
    id: roleKey,
    category: 'ship',
    variants: [modelKey],
    lods: { low: modelKey, medium: modelKey, high: modelKey, ultra: modelKey },
    meta: { ext: true, unit: true, shipId: id },
    note: 'Yeni GLB filo modeli — oyun ölçeğinde (L×B), pruva +Z, pivot su hattı merkezli.'
  };

  rows.push({ id, fileName, bytes, triangles: info.tris });
}

man.counts.models = Object.keys(man.models).length;
man.counts.roles = Object.keys(man.roles).length;
man.missing = (man.missing || []).filter((m) => m.id !== 'ship.semireal.<0-23>');
man.counts.missing = man.missing.length;
fs.writeFileSync(MANIFEST, JSON.stringify(man, null, 2) + '\n');

const bad = rows.filter((r) => !fs.existsSync(path.join(DST, r.fileName)));
console.log(JSON.stringify({ copied: rows.length, bad: bad.length, rows }, null, 1));