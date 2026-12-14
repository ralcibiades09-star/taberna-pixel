import fs from 'node:fs';
import { PNG } from 'pngjs';
const files=[
"public/assets/raw/rpg/armas/Shikashi's Fantasy Icons Pack/#1 - Transparent Icons.png",
"public/assets/raw/rpg/armas/Shikashi's Fantasy Icons Pack v2/#1 - Transparent Icons.png",
"public/assets/raw/rpg/jefes/Necromancer_creativekind-Sheet.png",
"public/assets/raw/rpg/jefes/NightBorne.png",
"public/assets/raw/rpg/jefes/Mecha-stone Golem 0.1/PNG sheet/Character_sheet.png",
"public/assets/raw/rpg/cofres/Animated Chests/Chests.png",
];
for(const f of files){
 const img=PNG.sync.read(fs.readFileSync(f));
 console.log('\n===',f,img.width,img.height);
 // alpha column/row projections
 const rows=[]; const cols=[];
 for(let y=0;y<img.height;y++){let c=0;for(let x=0;x<img.width;x++){if(img.data[(y*img.width+x)*4+3]>8)c++;}rows.push(c);}
 for(let x=0;x<img.width;x++){let c=0;for(let y=0;y<img.height;y++){if(img.data[(y*img.width+x)*4+3]>8)c++;}cols.push(c);}
 const runs=(arr,th=0)=>{const r=[];let s=-1;for(let i=0;i<arr.length;i++){if(arr[i]>th&&s<0)s=i;if(arr[i]<=th&&s>=0){r.push([s,i-1]);s=-1;}}if(s>=0)r.push([s,arr.length-1]);return r;};
 console.log('col runs',runs(cols,0).slice(0,40));
 console.log('row runs',runs(rows,0).slice(0,40));
}
