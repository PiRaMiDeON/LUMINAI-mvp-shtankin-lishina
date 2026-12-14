import { afterEach,beforeEach,describe,it,expect } from 'vitest';
import { randomBytes,randomUUID } from 'node:crypto';
import { createTestApp } from '../src/test-app.js';
import type { Apps } from '../src/app.js';
import type { PostgresStore } from '../src/postgres.js';
import type { Pool } from 'pg';

let apps:Apps&{store:PostgresStore;pool:Pool;cleanup:()=>Promise<void>};const chat=randomBytes(32).toString('base64url');const worker={host:'backend:3082','content-type':'application/json',authorization:'Bearer test-worker-token-which-is-long-enough-123456'};
beforeEach(async()=>{apps=await createTestApp();await apps.pool.query('TRUNCATE idempotency_records,order_events,agent_jobs,artifacts,messages,orders,daily_limits RESTART IDENTITY CASCADE');await apps.pool.query("UPDATE control_flags SET value='false'::jsonb WHERE key='outbound_pause'");});
afterEach(async()=>{await apps.browser.close();await apps.worker.close();await apps.cleanup();});

describe('worker lease expiry',()=>{
 it('escalates an expired block once and never auto-replays the provider call',async()=>{
  const created=await apps.browser.inject({method:'POST',url:'/api/chat/orders',headers:{host:'127.0.0.1:3081',origin:'http://127.0.0.1:3081','content-type':'application/json',authorization:`Bearer ${chat}`,'idempotency-key':randomUUID()},payload:{message:'Напиши пост'}});const id=created.json().order_id;
  const lease=await apps.worker.inject({method:'POST',url:'/internal/worker/jobs/claim',headers:worker,payload:{}});expect(lease.statusCode).toBe(200);
  await apps.pool.query("UPDATE agent_jobs SET lease_expires_at=now()-interval '1 second' WHERE id=$1",[lease.json().job_id]);
  expect(await apps.store.expireLeases()).toBe(1);expect(await apps.store.expireLeases()).toBe(0);
  const row=(await apps.pool.query('SELECT status,escalation_reason,escalation_stage FROM orders WHERE id=$1',[id])).rows[0];expect(row).toMatchObject({status:'awaiting_approval',escalation_reason:'block_failure',escalation_stage:'B1'});
  expect((await apps.pool.query("SELECT count(*)::int n FROM agent_jobs WHERE order_id=$1 AND state='queued'",[id])).rows[0].n).toBe(0);
 });
});
