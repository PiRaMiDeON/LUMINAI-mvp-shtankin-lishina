import { Pool } from 'pg';
import { loadConfig } from './config.js';
import { buildApps } from './app.js';
import { PostgresStore } from './postgres.js';
import { JobWorker } from './worker.js';
import { MockProvider, QuanteexChatProvider, type LlmProvider } from './llm.js';

const config=loadConfig();
const pool=new Pool({connectionString:config.DATABASE_URL,max:10,application_name:'ai-agency-mvp'});
const store=new PostgresStore(pool,{cap:config.DAILY_ORDER_CAP,leaseSeconds:config.JOB_LEASE_SECONDS});
const provider:LlmProvider=config.LLM_MODE==='mock'
  ?new MockProvider()
  :new QuanteexChatProvider({apiKey:config.QUANTEEX_API_KEY!,model:config.QUANTEEX_MODEL,baseUrl:config.QUANTEEX_BASE_URL,timeoutMs:config.LLM_TIMEOUT_MS});
const apps=await buildApps(store,config);
const worker=new JobWorker(store,provider,250,3000,config.JOB_LEASE_SECONDS);
let stopping=false;
const reaper=setInterval(()=>{void store.expireLeases().catch(err=>console.error('lease reaper failed',err));},15_000);
reaper.unref();
await apps.browser.listen({host:config.HTTP_HOST,port:config.HTTP_PORT});
worker.start();
console.log(`Browser API listening at http://${config.HTTP_HOST}:${config.HTTP_PORT}; LLM_MODE=${config.LLM_MODE}; model=${config.LLM_MODE==='quanteex'?config.QUANTEEX_MODEL:'mock'}`);
async function shutdown(){if(stopping)return;stopping=true;clearInterval(reaper);await worker.stop();await Promise.allSettled([apps.browser.close(),store.close()]);process.exit(0);}
process.once('SIGINT',()=>void shutdown());process.once('SIGTERM',()=>void shutdown());
