parts=['a_head.html','r_base.js','r_tpl.js','b_core.js','c_game.js','r_live.js','r_ledphone.js','r_overlay.js','d_ui.js','r_stampface.js','r_shade.js','e_screens.js']
out=''.join(open('src/'+p,encoding='utf8').read().rstrip('\n')+'\n' for p in parts)
open('shirei.html','w',encoding='utf8').write(out)
i=out.index('<script>')+8; j=out.rindex('</script>')
open('chk_new.js','w',encoding='utf8').write(out[i:j])
