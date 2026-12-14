import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
const ROOT='/home/ruix/Proyectos/taberna-pixel/public/assets/raw/rpg';
const dirs=[
 'monstruos/Monsters_Creatures_Fantasy',
 'monstruos/Tiny RPG Character Asset Pack 01 v2.0 -Free Soldier&Orc',
 'monstruos/1 Pink_Monster','monstruos/2 Owlet_Monster','monstruos/3 Dude_Monster',
 'jefes','cofres','efectos','armas','mapa/0x72_DungeonTilesetII_v1.7','mapa/MiniWorldSprites','mapa/Texture'
];
function walk(d){let out=[];for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())out=out.concat(walk(p));else if(/\.png$/i.test(e.name))out.push(p);}return out;}
const seen=new Set();
for(const d of dirs){const base=path.join(ROOT,d);if(!fs.existsSync(base))continue;for(const f of walk(base)){if(seen.has(f))continue;seen.add(f);const p=PNG.sync.read(fs.readFileSync(f));const rel=f.slice(ROOT.length+1);console.log(`${p.width}x${p.height}\t${rel}`);}}
