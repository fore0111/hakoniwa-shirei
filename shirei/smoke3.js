const {load}=require('./lib3.js');
async function run(reduce){
  const L=await load(reduce); const {api,key,frame,errs,cvh}=L;
  const must=(c,m)=>{if(!c)throw new Error(m);};
  frame(); must(api.S.state==='title','title'); key('Enter'); frame(); must(api.S.state==='briefing','briefing');
  for(let night=1;night<=7;night++){
    frame(); key('Enter'); frame(); must(api.S.state==='night','night '+night+' '+api.S.state);
    for(let i=0;i<1700&&api.S.state==='night';i++){
      if(i%7===0)key('1'); if(i%11===0)key('4'); if(i%13===0)key('2'); if(i%17===0)key('3'); if(i%19===0)key('5');
      if(i%5===0)key('ArrowDown'); if(i%9===0)key('ArrowUp'); if(i%300===150)key(' ');
      if(i%40===0&&cvh.pointerdown)cvh.pointerdown({clientX:350,clientY:40});
      api.setHover({x:100,y:100}); frame();
    }
    must(api.S.state==='result'||api.S.state==='night','state '+api.S.state);
    api.S.paused=false; api.S.clock=479.9; for(let i=0;i<10&&api.S.state==='night';i++)frame();
    must(api.S.state==='result','no result'); api.S.score=99999; api.S.passed=true; frame();
    if(night<7){ key('Enter'); frame(); must(api.S.state==='mail1','mail1 '+api.S.state); frame(); frame();
      // click card 1 via hits
      key('1'); frame(); must(api.S.state==='mail2','mail2'); frame(); key('2'); frame();
      if(api.S.state==='evo'){frame();key('Enter');frame();}
      must(api.S.state==='briefing','b2 '+api.S.state); }
    else { key('Enter'); frame(); must(api.S.state==='clear','clear'); frame(); }
  }
  key('Enter'); frame(); must(api.S.state==='briefing','restart');
  must(errs.length===0,'console.error: '+errs[0]);
  console.log('ok',reduce?'reduced':'normal');
}
(async()=>{try{await run(false);await run(true);console.log('PASS');}catch(e){console.log('FAIL',e.stack);process.exit(1);}})();
