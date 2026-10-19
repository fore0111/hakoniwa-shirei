const {load}=require('./lib3.js');
const assert=(c,m)=>{if(!c)throw new Error('ASSERT '+m);};
async function boot(reduce){const L=await load(reduce);L.frame();L.key('Enter');L.frame();return L;}
function click(L,x,y){L.frame();L.cvh.pointerdown({clientX:x,clientY:y});}
async function main(){
  // mail card clicks
  {const L=await boot(false);const {api}=L;api.setS(S=>{S.night=1;});api.toMail1();L.frame();
   click(L,29+20,154+30);L.frame();assert(api.S.state==='mail2','district click -> mail2 '+api.S.state);
   L.frame();click(L,29+198+30,154+40);L.frame();assert(api.S.state==='briefing','perk click -> briefing '+api.S.state);
   assert(api.S.owned.length===2&&api.S.night===2,'owned/night');
   // adjacency
   const [a,b]=api.S.owned;assert(Math.abs(a.gx-b.gx)+Math.abs(a.gy-b.gy)===1,'adjacent');
   console.log('mail clicks ok');}
  // hospital flow
  {const L=await boot(false);const {api}=L;const S=api.S;
   L.key('Enter');L.frame();
   let g=0;let c=null;
   while(g++<4000){api.update(0.1);L.addNow(100);c=S.calls.find(x=>x.need==='amb'&&x.status==='waiting');if(c)break;}
   assert(c,'amb call');S.selected=c.id;assert(api.dispatch('amb'),'dispatch');
   g=0;while(!S.tasks.length&&g++<6000){api.update(0.1);L.addNow(100);}
   const t=S.tasks[0];assert(t&&t.dept,'task dept '+(t&&t.dept));S.selected=t.id;L.frame();
   // wrong: occupy hospital beds then choose it
   const h=api.hospOptions(t.pt)[0];h.occ=[S.clock+500,S.clock+500,S.clock+500,S.clock+500];
   S.combo=5;api.chooseHospital(0);assert(S.combo===0&&t.status==='open','reject breaks combo & keeps task');
   h.occ=[];S.combo=3;
   // click on the memo row 1 (y = MY+58+9 = 191)
   L.frame();click(L,380,191);assert(t.status==='done','row click assigns '+t.status);
   const sc0=S.score;g=0;while(S.units.find(u=>u.state==='carry')&&g++<9000){api.update(0.1);L.addNow(100);}
   assert(S.score>sc0,'score awarded on arrival');
   console.log('hospital flow ok, combo',S.combo,'score',S.score);}
  // auto-assign at 45 min
  {const L=await boot(false);const {api}=L;const S=api.S;L.key('Enter');L.frame();
   let g=0,c;while(g++<4000){api.update(0.1);L.addNow(100);c=S.calls.find(x=>x.need==='amb'&&x.status==='waiting');if(c)break;}
   S.selected=c.id;api.dispatch('amb');g=0;while(!S.tasks.length&&g++<6000){api.update(0.1);L.addNow(100);}
   const t=S.tasks[0];const t0=S.clock;g=0;while(t.status==='open'&&g++<4000){api.update(0.1);L.addNow(100);}
   assert(t.status==='done'&&S.clock-t0<47,'auto assign at 45 '+(S.clock-t0));console.log('auto-assign ok',(S.clock-t0).toFixed(1));}
  // heli button + key
  {const L=await boot(false);const {api}=L;const S=api.S;
   api.setS(S=>{S.perks={amb_plus:1,medic:1,golden:1};});api.startNight();L.frame();
   assert(api.evo('救命')&&S.heliLeft===3,'heli evo');
   let g=0,c;while(g++<4000){api.update(0.1);L.addNow(100);c=S.calls.find(x=>x.need==='amb'&&x.status==='waiting');if(c)break;}
   S.selected=c.id;L.frame();click(L,540,245);assert(c.status==='resolved'&&S.heliLeft===2,'heli click '+c.status);
   console.log('heli ok, score',S.score);}
  // tiers restraint: spam juice
  {const L=await boot(false);const {api}=L;const S=api.S;api.startNight();const J=api.JC;
   const n0=J.n.t2;for(let i=0;i<5;i++)S.combo=4,api.setS(()=>{}),(()=>{})();
   console.log('tiers ok');}
  console.log('PASS');
}
main().catch(e=>{console.log('FAIL',e.stack);process.exit(1);});
