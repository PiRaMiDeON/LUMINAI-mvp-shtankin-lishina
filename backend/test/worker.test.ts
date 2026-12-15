import { afterEach,beforeEach,describe,it,expect,vi } from 'vitest';
import { randomBytes,randomUUID } from 'node:crypto';
import type { Apps } from '../src/app.js';
import type { PostgresStore } from '../src/postgres.js';
import type { Pool } from 'pg';
import { createTestApp } from '../src/test-app.js';
import { JobWorker } from '../src/worker.js';
import { MockProvider, ProviderError, type LlmProvider } from '../src/llm.js';
let apps:Apps&{store:PostgresStore;pool:Pool;cleanup:()=>Promise<void>};
const chat=randomBytes(32).toString('base64url');
const base={origin:'http://127.0.0.1:3081',host:'127.0.0.1:3081','content-type':'application/json'};
beforeEach(async()=>{apps=await createTestApp();});
afterEach(async()=>{await apps.browser.close();await apps.cleanup();});

describe('in-process TypeScript worker',()=>{
 it('runs one queued job and persists the next state',async()=>{
  const created=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:{...base,authorization:`Bearer ${chat}`,'idempotency-key':randomUUID()},payload:{message:'Напиши короткий текст'}});
  const id=created.json().order_id;const worker=new JobWorker(apps.store,new MockProvider(),1,2,300,()=>{});
  expect(await worker.runOne()).toBe(true);expect((await apps.pool.query('SELECT status FROM orders WHERE id=$1',[id])).rows[0].status).toBe('negotiating');
  expect((await apps.pool.query("SELECT block,state FROM agent_jobs WHERE order_id=$1 AND block='B2'",[id])).rows[0]).toMatchObject({block:'B2',state:'queued'});
 });
 it('runs the queued full demo cycle and stops cleanly',async()=>{
  const created=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:{...base,authorization:`Bearer ${chat}`,'idempotency-key':randomUUID()},payload:{message:'Напиши пост'}});
  const id=created.json().order_id;await apps.store.setPause(false);const worker=new JobWorker(apps.store,new MockProvider(),5,20,300,()=>{});worker.start();
  const deadline=Date.now()+7000;let status='new';let answered=false;
  while(Date.now()<deadline){status=(await apps.pool.query('SELECT status FROM orders WHERE id=$1',[id])).rows[0].status;if(status==='waiting_client'&&!answered){await apps.browser.inject({method:'POST',url:`/api/chat/orders/${id}/messages`,headers:{...base,authorization:`Bearer ${chat}`,'idempotency-key':randomUUID()},payload:{text:'Дружелюбный тон.'}});answered=true;}if(status==='delivered')break;await new Promise(resolve=>setTimeout(resolve,20));}
  await worker.stop();expect(status).toBe('delivered');expect((await apps.pool.query("SELECT count(*)::int n FROM agent_jobs WHERE order_id=$1 AND state='done'",[id])).rows[0].n).toBe(5);
 });
 it('routes Quanteex rate-limit errors with Retry-After to approval and does not retry',async()=>{
  const created=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:{...base,authorization:`Bearer ${chat}`,'idempotency-key':randomUUID()},payload:{message:'Напиши короткий текст'}});
  const id=created.json().order_id;const provider={generate:vi.fn().mockRejectedValue(new ProviderError('PROVIDER_RATE_LIMIT','Quanteex rate limited.',429,'7'))};const worker=new JobWorker(apps.store,provider as unknown as LlmProvider,1,2,300,()=>{});
  await worker.runOne();expect(provider.generate).toHaveBeenCalledOnce();const row=await apps.pool.query('SELECT status,escalation_reason,escalation_description FROM orders WHERE id=$1',[id]);expect(row.rows[0]).toMatchObject({status:'awaiting_approval',escalation_reason:'block_failure'});expect(row.rows[0].escalation_description).toContain('Retry-After=7');expect((await apps.pool.query("SELECT count(*)::int n FROM agent_jobs WHERE order_id=$1 AND state='queued'",[id])).rows[0].n).toBe(0);
 });
});
