import { afterEach,beforeEach,describe,it,expect } from 'vitest';
import { randomBytes,createHash,randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { createTestApp } from '../src/test-app.js';
import type { Apps } from '../src/app.js';
import type { PostgresStore } from '../src/postgres.js';
import { JobWorker } from '../src/worker.js';
import { MockProvider } from '../src/llm.js';

let apps:Apps&{store:PostgresStore;pool:Pool;cleanup:()=>Promise<void>};
const token=randomBytes(32).toString('base64url');
const origin='http://127.0.0.1:3081';
const headers=(extra:Record<string,string>={})=>({'content-type':'application/json',origin,host:'127.0.0.1:3081',...extra});
const secretHeader={authorization:`Bearer ${token}`};
const sha=(s:string)=>createHash('sha256').update(s).digest('hex');
let worker:JobWorker;
beforeEach(async()=>{apps=await createTestApp();await apps.pool.query('TRUNCATE idempotency_records,order_events,agent_jobs,artifacts,messages,orders,daily_limits RESTART IDENTITY CASCADE');await apps.pool.query("UPDATE control_flags SET value='false'::jsonb WHERE key='outbound_pause'");worker=new JobWorker(apps.store,new MockProvider(),1,1,300,()=>{});});
afterEach(async()=>{await apps.browser.close();await apps.cleanup();});
async function runNext(){return worker.runOne();}

describe('HTTP contracts and TypeScript worker over PostgreSQL',()=>{
  it('creates one order for an idempotent retry and runs B1 then B2 without a worker HTTP API',async()=>{
    const key=randomUUID();const body={message:'Напиши короткий пост для кофейни.'};
    const first=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:headers({...secretHeader,'idempotency-key':key}),payload:body});expect(first.statusCode).toBe(201);const id=first.json().order_id;
    const second=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:headers({...secretHeader,'idempotency-key':key}),payload:body});expect(second.statusCode).toBe(201);expect(second.json().order_id).toBe(id);expect((await apps.pool.query('SELECT count(*)::int n FROM orders')).rows[0].n).toBe(1);
    expect(await runNext()).toBe(true);expect((await apps.pool.query('SELECT status FROM orders WHERE id=$1',[id])).rows[0].status).toBe('negotiating');
    expect(await runNext()).toBe(true);expect((await apps.pool.query("SELECT count(*)::int n FROM agent_jobs WHERE order_id=$1 AND block='B2' AND state='done'",[id])).rows[0].n).toBe(1);
  });
  it('rejects idempotency-key reuse with another chat secret',async()=>{
    const key=randomUUID();const body={message:'Один заказ'};
    const first=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:headers({...secretHeader,'idempotency-key':key}),payload:body});expect(first.statusCode).toBe(201);
    const other=`Bearer ${randomBytes(32).toString('base64url')}`;const second=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:headers({authorization:other,'idempotency-key':key}),payload:body});expect(second.statusCode).toBe(409);expect((await apps.pool.query('SELECT count(*)::int n FROM orders')).rows[0].n).toBe(1);
  });
  it('does not reveal an order to the wrong chat secret',async()=>{
    const res=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:headers({...secretHeader,'idempotency-key':randomUUID()}),payload:{message:'Пост'}});const id=res.json().order_id;
    const wrong=`Bearer ${randomBytes(32).toString('base64url')}`;const got=await apps.browser.inject({method:'GET',url:`/api/chat/orders/${id}`,headers:{host:'127.0.0.1:3081',authorization:wrong}});expect(got.statusCode).toBe(404);
    expect((await apps.pool.query('SELECT chat_secret_hash FROM orders WHERE id=$1',[id])).rows[0].chat_secret_hash).toBe(sha(token));
  });
  it('rejects browser mutations from another origin and a non-loopback host',async()=>{
    expect((await apps.browser.inject({method:'POST',url:'/api/control/pause',headers:{...headers(),origin:'http://evil.example'},payload:{on:true}})).statusCode).toBe(403);
    expect((await apps.browser.inject({method:'GET',url:'/api/overview',headers:{host:'evil.example'}})).statusCode).toBe(403);
  });
  it('holds a QA-passed artifact during pause and publishes it only after unpause',async()=>{
    const created=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:headers({...secretHeader,'idempotency-key':randomUUID()}),payload:{message:'Пост для открытия кофейни'}});const id=created.json().order_id;
    await runNext();await runNext();await apps.browser.inject({method:'POST',url:'/api/control/pause',headers:headers(),payload:{on:true}});
    await apps.browser.inject({method:'POST',url:`/api/chat/orders/${id}/messages`,headers:headers({...secretHeader,'idempotency-key':randomUUID()}),payload:{text:'Дружелюбный'}});
    await runNext();await runNext();await runNext();
    expect((await apps.pool.query('SELECT status,outbound_held FROM orders WHERE id=$1',[id])).rows[0]).toMatchObject({status:'qa',outbound_held:true});
    expect((await apps.browser.inject({method:'GET',url:`/api/chat/orders/${id}/artifact`,headers:{host:'127.0.0.1:3081',...secretHeader}})).statusCode).toBe(404);
    await apps.browser.inject({method:'POST',url:'/api/control/pause',headers:headers(),payload:{on:false}});
    expect((await apps.pool.query('SELECT status,outbound_held FROM orders WHERE id=$1',[id])).rows[0]).toMatchObject({status:'delivered',outbound_held:false});
    expect((await apps.browser.inject({method:'GET',url:`/api/chat/orders/${id}/artifact`,headers:{host:'127.0.0.1:3081',...secretHeader}})).statusCode).toBe(200);
  });
});
