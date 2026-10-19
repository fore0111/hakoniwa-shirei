// ライブ通報の単体確認: fetch を差し替えて、混ぜても deptOf・計画の判定が崩れないことを見る。
const fs=require('fs');
let lib=fs.readFileSync('lib3.js','utf8');
lib=lib.replace('return { get S()','return { LIVE, liveApply, livePrefetch, deptOf, get S()')
  .replace("const win={","const win={location:global.__loc,");
fs.writeFileSync('lib_live.js',lib);
const assert=(c,m)=>{if(!c)throw new Error('ASSERT '+m);};
const calls=[];
const ITEMS={
 'medical.severe':[['主婦','急に倒れて、呼んでも意識がないんです'],['主婦','夫が転んで頭から血が出て、ぐったりしてる'],['近所の人','胸を押さえて息ができないみたい']],
 'medical.mild':[['主婦','昨日から熱があって、話はできます'],['主婦','階段で転んで足が腫れてます。歩けます']],
 'fire.severe':[['近所の人','隣の家から煙と炎が見える!']],
 'suspicious.mild':[['近所の人','知らない人がずっと立ってて怪しいです']],
 'crash_injury.mild':[['主婦','自転車で転んで膝をすりむいたけど歩けます']],
};
global.fetch=async(url)=>{
  calls.push(url);
  if(url.startsWith('/api/status'))return{json:async()=>({live:true,model:'m'})};
  const u=new URL(url,'http://x');const cell=u.searchParams.get('type')+(u.searchParams.get('sev')?'.'+u.searchParams.get('sev'):'');
  return{json:async()=>({items:(ITEMS[cell]||[]).splice(0,+u.searchParams.get('n'))})};
};
(async()=>{
  // 1) file:// 相当ではライブにならない
  global.__loc={protocol:'file:',hostname:''};
  let L=await require('./lib_live.js').load(false);
  assert(!L.api.LIVE.on && calls.length===0,'file:// stays off');
  // 2) localhost ではライブになり、差し替えても dept が計画と一致する
  global.__loc={protocol:'http:',hostname:'localhost'};
  L=await require('./lib_live.js').load(false);
  await new Promise(r=>setTimeout(r,50));
  const {api}=L; assert(api.LIVE.on,'live on'); assert(calls.some(u=>u.includes('/api/calls')),'warm-up fetch');
  L.frame(); L.key('Enter'); L.frame();
  api.toBriefing(); await new Promise(r=>setTimeout(r,20));
  api.LIVE.buf={'medical.severe':ITEMS['medical.severe'].slice(),'medical.mild':[['主婦','昨日から熱があって、話はできます'],['主婦','階段で転んで足が腫れてます。歩けます'],['主婦','おなかが痛いと言ってます。歩けます']]};
  const S=api.S; const before=S.plan.map(c=>[c.text,c.dept,c.type,c.sev]);
  api.liveApply(S.plan);
  let live=0;
  S.plan.forEach((c,i)=>{ if(c.live){live++; assert(c.dept===before[i][1],'dept kept'); if(c.patient) assert(api.deptOf(c.type,c.text)===c.dept,'deptOf match'); assert(c.type===before[i][2]&&c.sev===before[i][3],'type/sev kept');} else assert(c.text===before[i][0],'template kept'); });
  console.log('plan',S.plan.length,'live',live,'badge',api.LIVE.used+'/'+(api.LIVE.used+api.LIVE.kept));
  assert(live>0,'some live');
  // 3) バッファが空なら全部テンプレート
  api.LIVE.buf={}; api.toBriefing(); const b2=S.plan.map(c=>c.text); api.liveApply(S.plan);
  assert(S.plan.every((c,i)=>c.text===b2[i]&&!c.live),'empty buf -> template');
  // 4) 夜を通しで回してもエラーなし
  L.key('Enter'); L.frame(); assert(S.state==='night','night');
  for(let i=0;i<600;i++){ if(i%7===0)L.key('1'); L.frame(); }
  assert(L.errs.length===0,'errors '+L.errs[0]);
  console.log('PASS');
})().catch(e=>{console.log('FAIL',e.stack);process.exit(1);});
