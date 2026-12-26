from playwright.sync_api import sync_playwright
import os
with sync_playwright() as p:
    b=p.chromium.launch(args=['--no-sandbox']); g=b.new_page(); g.set_content('<p>x</p>'); g.add_script_tag(path=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../strata/js/strata-sync.js'))
    print(g.evaluate('''()=>{const S=StrataSync.section,P=(i,t,c)=>`<p class="${c||'n'}" data-pid="${i}">${t}</p>`,B=P('A','one two three')+P('B','second line here')+P('C','third'),R=[];
    const T=(n,m,t,w,l)=>{const lost=[];const r=S(B,m,t,lost).replace(/<[^>]+>/g,'|').replace(/\\|+/g,'|');R.push((r===w&&(l===undefined||lost.length===l)?'ok   ':'FAIL ')+n+(r===w?'':'  got '+r+' lost '+lost))};
    T('only mine',P('A','one two 3')+P('B','second line here')+P('C','third'),B,'|one two 3|second line here|third|',0);
    T('only theirs',B,P('A','one two 3')+P('B','second line here')+P('C','third'),'|one two 3|second line here|third|',0);
    T('different lines',P('A','ONE two three')+P('B','second line here')+P('C','third'),P('A','one two three')+P('B','second line here')+P('C','third!'),'|ONE two three|second line here|third!|',0);
    T('same line, apart',P('A','ONE two three')+P('B','second line here')+P('C','third'),P('A','one two three four')+P('B','second line here')+P('C','third'),'|ONE two three four|second line here|third|',0);
    T('same line, over each other: theirs stays, mine reported',P('A','one MINE three')+P('B','second line here')+P('C','third'),P('A','one THEIRS three')+P('B','second line here')+P('C','third'),'|one THEIRS three|second line here|third|',1);
    T('kept here and saved already, then changed by them: once',P('A','one two three. Mine.')+P('B','second line here')+P('C','third'),P('A','one 2 three. Mine.')+P('B','second line here')+P('C','third'),'|one 2 three. Mine.|second line here|third|',0);
    T('the first half was saved already',P('A','one two three. Mine is longer.')+P('B','second line here')+P('C','third'),P('A','one 2 three. Mine is')+P('B','second line here')+P('C','third'),'|one 2 three. Mine is longer.|second line here|third|',0);
    T('both add at the end, they changed more',P('A','one two three Mine')+P('B','second line here')+P('C','third'),P('A','one 2 three Theirs')+P('B','second line here')+P('C','third'),'|one 2 three Theirs Mine|second line here|third|',0);
    T('I add, they change',P('A','one two three')+P('X','new')+P('B','second line here')+P('C','third'),P('A','one two three')+P('B','second line here now')+P('C','third'),'|one two three|new|second line here now|third|',0);
    T('both add at one place',P('A','one two three')+P('X','mine')+P('B','second line here')+P('C','third'),P('A','one two three')+P('Y','theirs')+P('B','second line here')+P('C','third'),'|one two three|mine|theirs|second line here|third|',0);
    T('I remove, they change another',P('A','one two three')+P('C','third'),P('A','one two three')+P('B','second line here')+P('C','third and'),'|one two three|third and|',0);
    T('I remove what they changed: it stays',P('A','one two three')+P('C','third'),P('A','one two three')+P('B','second CHANGED')+P('C','third'),'|one two three|second CHANGED|third|',0);
    T('they remove what I changed: it stays',P('A','one two three')+P('B','second MINE')+P('C','third'),P('A','one two three')+P('C','third'),'|one two three|second MINE|third|',0);
    T('I move, they change',P('C','third')+P('A','one two three')+P('B','second line here'),P('A','one two 3')+P('B','second line here')+P('C','third'),'|third|one two 3|second line here|',0);
    const v=(a)=>`<p class="u" data-wp="5">at <span class="v g" data-f="address">${a}</span>, on</p>`, l2=[];const r2=StrataSync.section(v('1 A St'),v('2 B Rd'),v('1 A St').replace(', on',', on it'),l2);R.push((r2.includes('data-f="address">2 B Rd</span>, on it')?'ok   ':'FAIL ')+'value and words in one line '+(r2.includes('2 B Rd')?'':r2));
    const cl=StrataSync.section('<p class="n" data-pid="A" style="x">a&nbsp;b</p><p class="n" data-pid="B">c</p>','<p class="n" data-pid="A" style="x">a&nbsp;b</p><p class="n" data-pid="B">c1</p>','<p class="n" data-pid="A">a b</p><p class="n" data-pid="B">c</p><p class="n" data-pid="Q">q</p>',[]);R.push((/c1.*q/.test(cl)?'ok   ':'FAIL ')+'written down differently is not a change');
    const Q=(n,b,m,t,w)=>{const r=StrataSync.section(b,m,t,[]).replace(/<[^>]+>/g,'|').replace(/\\|+/g,'|');R.push((r===w?'ok   ':'FAIL ')+n+(r===w?'':' got '+r))},N=(t,i)=>`<p class="n"${i?` data-pid="${i}"`:''}>${t}</p>`;
    Q('no ids: both gave their own, one edits',N('aa')+N('bb')+N('cc'),N('aa','1')+N('bb x','2')+N('cc','3'),N('aa','7')+N('bb','8')+N('cc','9'),'|aa|bb x|cc|');
    Q('no ids: both edit other lines',N('aa')+N('bb')+N('cc'),N('aa','1')+N('bb x','2')+N('cc','3'),N('aa','7')+N('bb','8')+N('cc y','9'),'|aa|bb x|cc y|');
    Q('no ids: one line added',N('aa')+N('bb'),N('aa','1')+N('new','5')+N('bb','2'),N('aa','7')+N('bb y','8'),'|aa|new|bb y|');
    Q('not into the middle of a word',N('One. P r','1'),N('One. P ridge.','1'),N('One. P r Other.','1'),'|One. P ridge. Other.|');Q('nor mine into theirs',N('One. P r','1'),N('One. P r Mine.','1'),N('One. P ridge.','1'),'|One. P ridge. Mine.|');Q('two kinds of spaces written down for the same one',N('One. P','1'),N('One. P&nbsp;ridge.','1'),N('One. P rid','1'),'|One. P ridge.|');Q('behind a finished one',N('One.','1'),N('One. Mine.','1'),N('One. Theirs.','1'),'|One. Theirs. Mine.|');
    const V=(n,a,b,c,w)=>{const r=JSON.stringify(StrataSync.value(a,b,c));R.push((r===JSON.stringify(w)?'ok   ':'FAIL ')+n+' '+(r===JSON.stringify(w)?'':r))};window.VC=[
     ['names',['a','b'],['a','c'],['b','d','a'],['d','a','c']],['things',[{id:1,t:'x'},{id:2,t:'y'}],[{id:1,t:'x1'},{id:2,t:'y'}],[{id:2,t:'y'},{id:3,t:'z'}],[{id:1,t:'x1'},{id:2,t:'y'},{id:3,t:'z'}]],
     ['map',{a:1,b:2,c:3},{a:9,b:2},{a:1,b:5,c:3,d:4},{a:9,b:5,d:4}],['order',[{id:1},{id:2},{id:3}],[{id:3},{id:1},{id:2}],[{id:1},{id:2,k:1},{id:3}],[{id:3},{id:1},{id:2,k:1}]]];
    VC.forEach(x=>V(...x));
    return R.join('\\n')}''')); b.close()
