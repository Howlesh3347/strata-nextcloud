import zipfile,sys
from lxml import etree
W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
def rows(f):
    z=zipfile.ZipFile(f); bd=etree.fromstring(z.read('word/document.xml')).find(W+'body'); o=[]
    for p in bd.iter(W+'p'):
        if any(a.tag.endswith('}Fallback') for a in p.iterancestors()): continue
        pp=p.find(W+'pPr'); g=lambda q:(pp.find(W+q) if pp is not None else None)
        st=g('pStyle'); n=g('numPr'); ind=g('ind'); t=''.join((x.text or '') if x.tag==W+'t' else ' ' for x in p.iter(W+'t',W+'tab',W+'br'))
        r=[x for x in p.iter(W+'r') if x.find(W+'t') is not None]; B=bool(r) and all((x.find(W+'rPr/'+W+'b') is not None) for x in r)
        o.append((st.get(W+'val') if st is not None else '-','%s/%s'%(n.find(W+'numId').get(W+'val') if n.find(W+'numId') is not None else '',n.find(W+'ilvl').get(W+'val') if n.find(W+'ilvl') is not None else '') if n is not None else '',' '.join('%s=%s'%(k.split('}')[1],v) for k,v in ind.items()) if ind is not None else '','B' if B else '','PIC' if p.find('.//'+W+'drawing') is not None else '',t.strip()))
    return o
if __name__=='__main__':
    on=0
    for r in rows(sys.argv[1]):
        if r[0].startswith('Heading1') and r[-1]=='Introduction': on=1
        if on and (r[-1] or r[4]): print(' | '.join(x for x in r[:5]),'|',r[-1][:150])
