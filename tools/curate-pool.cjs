// pool.json から目視で落とした文を除いて pool.curated.json を作る。番号は pool.json の並び順(追記すると変わるので、再生成後は見直すこと)。
//   node tools/curate-pool.cjs data/gen/pool.json data/gen/pool.curated.json
const fs=require('fs');
const src=process.argv[2], dst=process.argv[3];
const p=JSON.parse(fs.readFileSync(src,'utf8'));
const drop={
 'medical.mild':[9,11,12,16,18,19,20,23],
 'fire.severe':[9],
 'crash_injury.severe':[3,4,9,10],
 'crash_injury.mild':[0,3,5,6,9,10,12,13,14,16,17,19,20,21,22,23],
 'crash_property.mild':[2,6,9,16,19,23,24],
 'suspicious.severe':[2,3,14],
 'suspicious.mild':[20,23],
 'absurd':[4,6,8,10,14,17,22],
};
let kept={};
const cut=(k,a)=>{const d=new Set(drop[k]||[]);const r=a.filter((_,i)=>!d.has(i));kept[k]=r.length;return r};
for(const [k,v] of Object.entries(p)){
  if(Array.isArray(v)) p[k]=cut(k,v);
  else for(const [s,a] of Object.entries(v)) v[s]=cut(k+'.'+s,a);
}
fs.writeFileSync(dst,JSON.stringify(p,null,1));
console.log(kept);
