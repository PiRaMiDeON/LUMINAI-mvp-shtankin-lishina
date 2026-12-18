from datetime import datetime, timedelta
from pathlib import Path
import argparse, json
from playwright.sync_api import sync_playwright

parser=argparse.ArgumentParser();parser.add_argument('iteration');args=parser.parse_args()
out=Path(__file__).resolve().parents[1]/'build'/'visual-review';out.mkdir(parents=True,exist_ok=True)
base=datetime.fromisoformat('2021-10-19T14:46:00+00:00')
def ago(m):return (base-timedelta(minutes=m)).isoformat()
columns={'new':['Welcome email for a yoga studio','Weekly sales summary from a spreadsheet','Captions for 10 Instagram posts'],'negotiating':['Product descriptions, 12 items','Landing page copy for a dental clinic'],'waiting_client':['Script for a Google Sheets table','Report structure for a quarterly review'],'awaiting_approval':['40-page brochure by tomorrow','Script that collects prices from a competitor site'],'in_work':['Newsletter for a bakery','CSV cleanup script','Press release for a product launch','Market overview outline'],'qa':['Coffee shop opening post'],'delivered':['Completed product description bundle','Monthly report outline','Spring campaign email','Website launch copy','Instagram captions'],'rejected':['Restricted topic request'],'cancelled':[]}
orders=[dict(id=f'{s}-{i}',title=t,status=s,category='script' if 'script' in t.lower() else 'report' if 'report' in t.lower() else 'text',status_changed_at=ago(23 if i==0 else 8),escalation_reason='risk' if s=='awaiting_approval' else None,escalation_description=('Deadline is tomorrow for about 40 pages\nVolume is not a typical order' if s=='awaiting_approval' and i==0 else 'May break the site terms of use' if s=='awaiting_approval' else None),has_unread=(i==1 and s in ('negotiating','waiting_client'))) for s,ts in columns.items() for i,t in enumerate(ts)]
counts={s:len(ts) for s,ts in columns.items()};counts.update(delivered=5,rejected=1,done=21,escalated=1)
entries=[(14,'B4','Passed QC: Coffee shop opening post','delivered'),(16,'B3','Draft ready: Coffee shop opening post','qa'),(25,'B1','Red flags on 40-page brochure by tomorrow','awaiting_approval'),(41,'B2','Asked the client which columns the table has','waiting_client'),(48,'B1','New request: welcome email for a yoga studio','new'),(66,'system','Sent back to Executor after QC fix, round 1','in_work'),(74,'B2','Brief ready: 12 product descriptions','in_work'),(119,'B1','Rejected: topic on the stop list','rejected')]
recent=[dict(created_at=ago(m),actor=a,type='status_changed',details={'description':t,'status':s}) for m,a,t,s in entries]
chat=[dict(id=str(i),role=r,text=t,created_at=ago(m)) for i,(m,r,t) in enumerate([(54,'client','Need a post about our coffee shop opening, about 1,500 characters.'),(53,'manager','Thanks! Do you have a tone or an example post you like?'),(48,'client','Friendly and warm. We liked this one from a bakery nearby: t.me/bakery_post')])]
brief={'checklist':['About 1,500 characters','Friendly, warm tone, like the example','Opening date and address','Offer for the first visitors','No invented facts or prices']}
artifact={'filename':'post.md','published':True,'text':'We open on Saturday, December 20!\n\nFor months we have been roasting, tasting and arguing about the perfect flat white. Now the doors at 14 Garden Street are finally open, and the kettle is on.\n\nCome by between 8:00 and 20:00. The first 50 guests get their coffee on us, and every pastry is baked here in the morning.\n\nBring a friend, take a window seat and tell us what you think. We will be here, smelling of fresh beans.','version':2}
qa={'verdict':'pass','issues':[],'revision_count':2,'revision_notes':['Round 1 was sent back: the offer for first visitors was missing. Round 2 adds it.']}
events=[dict(created_at=ago(m),type='status_changed',actor=a,details={'description':t,'status':s}) for m,a,t,s in entries]
coffee=next(x for x in orders if x['status']=='qa');risk=next(x for x in orders if x['status']=='awaiting_approval');delivered=next(x for x in orders if x['status']=='delivered')
responses={'/api/overview':{'today_orders':12,'in_work':5,'delivered_last_7_days':38,'average_delivery_seconds':8040,'outbound_paused':False,'recent_events':recent},'/api/orders':{'items':orders,'counts':counts},'/api/order/qa-0':None,'/api/order/awaiting_approval-0':None,'/api/order/history':None,'/api/chat/orders/sample':None}
def make_detail(order,messages,eventlist,escalation=None,intake_score=None):
 return dict(order,id=order['id'],has_unread=False,brief=brief,qa=qa,artifact=artifact,escalation=escalation,intake_score=intake_score,messages={'items':messages},events={'items':eventlist})
ready=dict(created_at=ago(46),type='block_result',actor='B2',details={'block':'B2','result':{'ready_to_work':True},'description':'Brief ready, 5 checklist items','status':'in_work'})
responses['/api/order/qa-0']=make_detail(coffee,chat,[*events,ready])
history_events=[dict(created_at=ago(m),type='status_changed',actor=a,details={'description':t,'status':s}) for m,a,t,s in [(54,'B1','New request in the chat','new'),(54,'B1','Accepted, score 84, category Text',None),(53,'B2','Asked one question about tone','waiting_client'),(53,'client','Answered with an example','negotiating'),(46,'B2','Brief ready, 5 checklist items','in_work'),(40,'B3','Draft ready, self-check done','qa'),(39,'B4','Fix: offer for first visitors missing',None),(34,'B3','Version 2 ready','qa'),(33,'B4','Pass, all 5 items met',None),(32,'system','File sent to the client','delivered')]]
history_detail=make_detail({**delivered,'id':'history','title':'Coffee shop opening post','category':'text','status':'delivered','status_changed_at':ago(4)},chat,history_events)
responses['/api/order/history']=history_detail
risk_events=[dict(created_at=ago(m),type='status_changed',actor=a,details={'description':t,'status':s}) for m,a,t,s in [(7,'B1','New request in the chat','new'),(6,'system','Polite pause sent to the client','new'),(5,'B1','Score 41, 2 red flags: escalate','awaiting_approval'),(5,'system','Order paused, waiting for the operator','awaiting_approval')]]
riskdetail=make_detail({**risk,'id':'awaiting_approval-0'},[dict(chat[0],text='We need a 40-page product brochure by tomorrow morning, budget we can discuss.'),dict(chat[1],text='Thanks, we got your request. We will reply within a day.')],risk_events,{'id':'sample','reason':'risk','description':'Deadline is tomorrow morning for about 40 pages\nVolume is far above a typical order\nBudget is not set: “we can discuss”','allowed_actions':['approve','reject']},41)
responses['/api/order/awaiting_approval-0']=riskdetail
chat_order={'id':'sample','status':'qa','artifact_available':False,'title':'Coffee shop opening post','category':'text','brief':{'summary':'Text, about 1,500 characters, friendly tone','progress':75,'progress_label':'Checking the draft, round 1 of 2','checklist':[{'label':x,'state':'done' if i<2 else 'active' if i==2 else 'pending'} for i,x in enumerate(brief['checklist'])]},'qa':qa,'created_at':ago(54),'expected':'Today','files':'1 attached'}
messages=[dict(chat[0],text='I need a post about our coffee shop opening, about 1,500 characters. We open on December 20 at 14 Garden Street.'),dict(chat[1],text='Thanks! One question before we start: do you have a tone or an example post you like?',label='Clarifies the brief'),dict(chat[2],text='Friendly and warm. We liked the post from the bakery next door, it is attached.'),dict(chat[1],id='fourth',text='Got it. The brief has 5 items: about 1,500 characters, a friendly tone, the date and address, an offer for first visitors, and no invented facts. The Executor is on it.',label='Clarifies the brief',chip='Brief ready, 5 items')]
responses['/api/chat/orders/sample']={'order':chat_order,'items':messages,'next_cursor':None,'poll_cursor':'sample'}
mobile_chat=[dict(m,text=t) for m,t in zip(messages,['A post about our coffee shop opening, about 1,500 characters.','Thanks! One question: do you have a tone or an example post you like?','Friendly and warm, like the bakery post I attached.','Got it. 5 items in the brief, the Executor is on it.'])]
fixture_requests=[('sample','Coffee shop opening post',ago(54)),('yoga','Welcome email for a yoga studio',ago(70)),('csv','CSV cleanup script',(base-timedelta(days=1)).isoformat()),('review','Quarterly review outline',(base-timedelta(days=1)).isoformat()),('products','Product descriptions, 12 items',(base-timedelta(days=1)).isoformat())]
def fixture(route):
 path=route.request.url.split('3081',1)[-1].split('?',1)[0]
 if route.request.method!='GET': return route.abort()
 if path=='/api/orders':
  from urllib.parse import urlparse,parse_qs
  status=parse_qs(urlparse(route.request.url).query).get('status',[None])[0]
  items=orders if not status else [o for o in orders if o['status']==status]
  return route.fulfill(status=200,json={'items':items,'counts':counts,'next_cursor':None})
 if path in responses and responses[path] is not None: return route.fulfill(status=200,json=responses[path])
 return route.abort()
with sync_playwright() as p:
 browser=p.chromium.connect_over_cdp('http://127.0.0.1:60946')
 cases=[('overview','/',1440,900),('funnel','/?page=funnel',1440,900),('detail','/order/qa-0',1440,900),('approval','/order/awaiting_approval-0',1440,900),('history','/order/history',1440,900),('chat','/chat?id=sample',1440,900),('mobile-chat','/chat?id=sample',390,844)]
 for theme in ('dark','light'):
  for name,url,w,h in cases:
   w=1520 if name=='funnel' and theme=='dark' else w
   context=browser.new_context(viewport={'width':w,'height':h},timezone_id='UTC',device_scale_factor=1)
   context.route('**/api/**',lambda route:route.fulfill(status=200,json={**responses['/api/chat/orders/sample'],'items':mobile_chat}) if name=='mobile-chat' and '/api/chat/orders/sample' in route.request.url and route.request.method=='GET' else fixture(route))
   page=context.new_page();page.clock.set_fixed_time(base)
   page.add_init_script(f"localStorage.setItem('luminai-theme',{theme!r});")
   if 'chat' in name:
    script='for (const [id,title,created] of '+json.dumps(fixture_requests if name=='chat' else fixture_requests[:1])+') {localStorage.setItem("luminai-chat:"+id,"visual-test-only");localStorage.setItem("luminai-title:"+id,title);localStorage.setItem("luminai-created:"+id,created)}'
    page.add_init_script(script)
   page.goto('http://127.0.0.1:3081'+url,wait_until='domcontentloaded',timeout=45000)
   if name in ('detail','approval'):page.locator('[data-detail-tab=history]').wait_for()
   elif name=='history':page.locator('[data-detail-tab=history]').click();page.locator('.timeline').wait_for()
   elif 'chat' in name:page.locator('.chat-message.agent').first.wait_for()
   else:page.locator('.topbar').wait_for()
   page.evaluate('document.fonts.ready')
   page.screenshot(path=out/f'{args.iteration}-{theme}-{name}.png',animations='disabled')
   context.close()
