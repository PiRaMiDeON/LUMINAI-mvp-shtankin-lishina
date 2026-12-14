import { afterEach,beforeEach,describe,it,expect } from 'vitest';
import { randomBytes,createHash,randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { createTestApp } from '../src/test-app.js';
import type { Apps } from '../src/app.js';
import type { PostgresStore } from '../src/postgres.js';

let apps:Apps&{store:PostgresStore;pool:Pool};
const token=randomBytes(32).toString('base64url');
const worker='test-worker-token-which-is-long-enough-123456';
const origin='http://127.0.0.1:3081';
const headers=(extra:Record<string,string>={})=>({'content-type':'application/json',origin,host:'127.0.0.1:3081',...extra});
const wheaders=(extra:Record<string,string>={})=>({'content-type':'application/json',authorization:`Bearer ${worker}`,host:'backend:3082',...extra});
const secretHeader={authorization:`Bearer ${token}`};
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');

beforeEach(async()=>{
  apps=await createTestApp();
  await apps.pool.query('TRUNCATE idempotency_records,order_events,agent_jobs,artifacts,messages,orders,daily_limits RESTART IDENTITY CASCADE');
  await apps.pool.query("UPDATE control_flags SET value='false'::jsonb WHERE key='outbound_pause'");
});
afterEach(async()=>{await apps.browser.close();await apps.worker.close();await apps.cleanup();});

async function postResult(lease:any,result:any){
  return apps.worker.inject({method:'POST',url:`/internal/worker/jobs/${lease.job_id}/result`,headers:wheaders(),payload:{attempt_id:lease.attempt_id,lease_token:lease.lease_token,outcome:'success',result,provider_request_id:null}});
}
async function claim(block:string){
  const r=await apps.worker.inject({method:'POST',url:'/internal/worker/jobs/claim',headers:wheaders(),payload:{}});
  if(r.statusCode!==200||r.json().block!==block) throw new Error(`Expected ${block} claim, got ${r.statusCode} ${r.body}`);
  return r.json();
}

describe('HTTP contracts over PostgreSQL',()=>{
  it('creates one order for an idempotent retry and claims B1 only on private worker API',async()=>{
    const key=randomUUID();const body={message:'Напиши короткий пост для кофейни.'};
    const first=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:headers({...secretHeader,'idempotency-key':key}),payload:body});
    expect(first.statusCode).toBe(201);const id=first.json().order_id;
    const second=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:headers({...secretHeader,'idempotency-key':key}),payload:body});expect(second.statusCode).toBe(201);expect(second.json().order_id).toBe(id);
    expect((await apps.pool.query('SELECT count(*)::int n FROM orders')).rows[0].n).toBe(1);
    const forbidden=await apps.worker.inject({method:'POST',url:'/internal/worker/jobs/claim',headers:{'content-type':'application/json',authorization:'Bearer wrong',host:'backend:3082'},payload:{}});expect(forbidden.statusCode).toBe(401);
    const lease=await claim('B1');
    const b1={score:90,category:'text',red_flags:[],decision:'accept',reason:'типовая заявка'};
    const accepted=await postResult(lease,b1);expect(accepted.statusCode).toBe(200);
    expect((await apps.pool.query('SELECT status FROM orders WHERE id=$1',[id])).rows[0].status).toBe('negotiating');
    const next=await claim('B2');expect(next.block).toBe('B2');
    const duplicate=await postResult(lease,b1);expect(duplicate.statusCode).toBe(200);expect(duplicate.json().duplicate).toBe(true);
  });

  it('does not reveal an order to the wrong chat secret',async()=>{
    const key=randomUUID();const res=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:headers({...secretHeader,'idempotency-key':key}),payload:{message:'Пост'}});const id=res.json().order_id;
    const wrong=Buffer.from(randomBytes(32)).toString('base64url');const got=await apps.browser.inject({method:'GET',url:`/api/chat/orders/${id}`,headers:{host:'127.0.0.1:3081',authorization:`Bearer ${wrong}`}});expect(got.statusCode).toBe(404);
    expect((await apps.pool.query('SELECT chat_secret_hash FROM orders WHERE id=$1',[id])).rows[0].chat_secret_hash).toBe(sha(token));
  });

  it('rejects browser mutations from another origin and a non-loopback host',async()=>{
    const badOrigin=await apps.browser.inject({method:'POST',url:'/api/control/pause',headers:{...headers(),origin:'http://evil.example'},payload:{on:true}});expect(badOrigin.statusCode).toBe(403);
    const badHost=await apps.browser.inject({method:'GET',url:'/api/overview',headers:{host:'evil.example'}});expect(badHost.statusCode).toBe(403);
  });

  it('holds a QA-passed artifact during pause and publishes it only after unpause',async()=>{
    const created=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:headers({...secretHeader,'idempotency-key':randomUUID()}),payload:{message:'Пост для открытия кофейни'}});const id=created.json().order_id;
    const b1=await claim('B1');await postResult(b1,{score:90,category:'text',red_flags:[],decision:'accept',reason:'ok'});
    const b2=await claim('B2');await postResult(b2,{reply:'Какой тон?',ready_to_work:false,clarify_needed:true,brief_checklist:['(предполагаю) дружелюбный'],escalate:false,escalate_reason:null});
    await apps.browser.inject({method:'POST',url:'/api/control/pause',headers:headers(),payload:{on:true}});
    await apps.browser.inject({method:'POST',url:`/api/chat/orders/${id}/messages`,headers:headers({...secretHeader,'idempotency-key':randomUUID()}),payload:{text:'Дружелюбный'}});
    const b2again=await claim('B2');await postResult(b2again,{reply:null,ready_to_work:true,clarify_needed:false,brief_checklist:['Пост об открытии кофейни'],escalate:false,escalate_reason:null});
    const b3=await claim('B3');expect((await postResult(b3,{artifact_md:'# Открытие кофейни\nЖдём вас!',filename:'result.md',notes:'',self_check:['готово']})).statusCode).toBe(200);
    const b4=await claim('B4');expect((await postResult(b4,{verdict:'pass',issues:[],fix_instructions:[]})).statusCode).toBe(200);
    expect((await apps.pool.query('SELECT status,outbound_held FROM orders WHERE id=$1',[id])).rows[0]).toMatchObject({status:'qa',outbound_held:true});
    expect((await apps.browser.inject({method:'GET',url:`/api/chat/orders/${id}/artifact`,headers:{host:'127.0.0.1:3081',...secretHeader}})).statusCode).toBe(404);
    await apps.browser.inject({method:'POST',url:'/api/control/pause',headers:headers(),payload:{on:false}});
    expect((await apps.pool.query('SELECT status,outbound_held FROM orders WHERE id=$1',[id])).rows[0]).toMatchObject({status:'delivered',outbound_held:false});
    expect((await apps.browser.inject({method:'GET',url:`/api/chat/orders/${id}/artifact`,headers:{host:'127.0.0.1:3081',...secretHeader}})).statusCode).toBe(200);
  });
});
