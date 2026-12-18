from pathlib import Path
import fitz,json
root=Path(__file__).resolve().parents[1]
out=root/'build'/'visual-review'
out.mkdir(parents=True,exist_ok=True)
records=[]
for p in (root/'design'/'figma').rglob('*.pdf'):
    d=fitz.open(p); page=d[0]
    rel=str(p.relative_to(root/'design'/'figma'))
    if rel.startswith(('Дашборд','Чат','Лендинг','Страница регистрации','Мобильный')):
        filename=f'ref-{len(records):02}'
        page.get_pixmap(matrix=fitz.Matrix(1,1),alpha=False).save(out/f'{filename}.png')
        blocks=page.get_text('dict')['blocks']
        spans=[{'text':s['text'],'bbox':s['bbox'],'font':s['font'],'size':s['size'],'color':s['color']} for b in blocks if 'lines' in b for l in b['lines'] for s in l['spans']]
        records.append({'source':rel,'image':filename+'.png','width':page.rect.width,'height':page.rect.height,'spans':spans})
(out/'design-metrics.json').write_text(json.dumps(records,ensure_ascii=False,indent=2),encoding='utf-8')
for r in records:
    print(r['image'],r['source'],r['width'],r['height'])
print('First screen metrics:')
for r in records[:2]:
    print(r['source'])
    print(json.dumps(r['spans'][:24],ensure_ascii=False))
