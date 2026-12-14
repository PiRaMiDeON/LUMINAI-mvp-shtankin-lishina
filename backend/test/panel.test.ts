import { afterEach,beforeEach,describe,it,expect } from 'vitest';
import { randomBytes,randomUUID } from 'node:crypto';
import type { Apps } from '../src/app.js';
import type { PostgresStore } from '../src/postgres.js';
import { createTestApp } from '../src/test-app.js';
import type { Pool } from 'pg';

let apps:Apps&{store:PostgresStore;pool:Pool;cleanup:()=>Promise<void>};
const token=randomBytes(32).toString('base64url');
const base={origin:'http://127.0.0.1:3081',host:'127.0.0.1:3081','content-type':'application/json'};
const worker={...base,authorization:'Bearer test-worker-token-which-is-long-enough-123456',host:'backend:3082'};
const chatToken=randomBytes(32).toString('base64url');
const panel=(key?:string,authorization?:string)=>({...base,...(key?{'idempotency-key':key}:{}),...(authorization?{authorization}:{})});
async function claim(block:string){const r=await apps.worker.inject({method:'POST',url:'/internal/worker/jobs/claim',headers:worker,payload:{}});expect(r.statusCode).toBe(200);expect(r.json().block).toBe(block);return r.json();}
async function result(job:any,body:any){return apps.worker.inject({method:'POST',url:`/internal/worker/jobs/${job.job_id}/result`,headers:worker,payload:{attempt_id:job.attempt_id,lease_token:job.lease_token,outcome:'success',result:body,provider_request_id:null}});}

beforeEach(async()=>{apps=await createTestApp();await apps.pool.query('TRUNCATE idempotency_records,order_events,agent_jobs,artifacts,messages,orders,daily_limits RESTART IDENTITY CASCADE');await apps.pool.query("UPDATE control_flags SET value='false'::jsonb WHERE key='outbound_pause'");});
afterEach(async()=>{await apps.browser.close();await apps.worker.close();await apps.cleanup();});

describe('operator panel',()=>{
 it('returns counts, card, timeline and overview in agreed shapes',async()=>{
  const c=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:panel(randomUUID(),`Bearer ${chatToken}`),payload:{message:'Напиши пост'}});const id=c.json().order_id;
  const b1=await claim('B1');await result(b1,{score:10,category:'text',red_flags:['спорная тема'],decision:'escalate',reason:'Проверить оператору.'});
  const overview=await apps.browser.inject({method:'GET',url:'/api/overview',headers:{host:'127.0.0.1:3081'}});expect(overview.statusCode).toBe(200);expect(overview.json()).toHaveProperty('outbound_paused');
  const list=await apps.browser.inject({method:'GET',url:'/api/orders',headers:{host:'127.0.0.1:3081'}});expect(list.json().counts.awaiting_approval).toBe(1);expect(list.json().items[0].escalation_reason).toBe('risk');
  const card=await apps.browser.inject({method:'GET',url:`/api/order/${id}`,headers:{host:'127.0.0.1:3081'}});expect(card.statusCode).toBe(200);expect(card.json().escalation.allowed_actions).toEqual(['approve','reject']);
  const events=await apps.browser.inject({method:'GET',url:`/api/order/${id}/events`,headers:{host:'127.0.0.1:3081'}});expect(events.statusCode).toBe(200);expect(events.json().items.length).toBeGreaterThan(0);
  const done=await apps.browser.inject({method:'POST',url:`/api/order/${id}/approval`,headers:panel(randomUUID()),payload:{escalation_id:card.json().escalation.id,decision:'approve',comment:null}});expect(done.statusCode).toBe(200);expect(done.json().status).toBe('negotiating');
 });
 it('rejects order creation at the daily cap without inserting a row',async()=>{
  await apps.browser.close();await apps.worker.close();await apps.cleanup();
  apps=await createTestApp('postgres://mvp:mvp_local_only@127.0.0.1:5433/mvp',0);
  const before=Number((await apps.pool.query('SELECT count(*) n FROM orders')).rows[0].n);
  const r=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:panel(randomUUID(),`Bearer ${chatToken}`),payload:{message:'Ещё один заказ'}});
  expect(r.statusCode).toBe(429);expect(r.headers['retry-after']).toBeDefined();expect(Number((await apps.pool.query('SELECT count(*) n FROM orders')).rows[0].n)).toBe(before);
 });
});
