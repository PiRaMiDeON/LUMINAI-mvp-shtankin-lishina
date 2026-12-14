import { Pool } from 'pg';
import { loadConfig } from './config.js';
import { buildApps } from './app.js';
import { PostgresStore } from './postgres.js';

const config=loadConfig();
const pool=new Pool({connectionString:config.DATABASE_URL,max:10,application_name:'ai-agency-mvp'});
const store=new PostgresStore(pool,{cap:config.DAILY_ORDER_CAP,leaseSeconds:config.JOB_LEASE_SECONDS});
const apps=await buildApps(store,config);
let stopping=false;
const reaper=setInterval(()=>{void store.expireLeases().catch(err=>console.error('lease reaper failed',err));},15_000);
reaper.unref();
await Promise.all([
  apps.browser.listen({host:config.HTTP_HOST,port:config.HTTP_PORT}),
  apps.worker.listen({host:config.WORKER_HOST,port:config.WORKER_PORT}),
]);
console.log(`Browser API listening at http://${config.HTTP_HOST}:${config.HTTP_PORT}`);
console.log(`Worker API listening on private listener ${config.WORKER_HOST}:${config.WORKER_PORT}`);
async function shutdown(){if(stopping)return;stopping=true;clearInterval(reaper);await Promise.allSettled([apps.browser.close(),apps.worker.close(),store.close()]);process.exit(0);}
process.once('SIGINT',()=>void shutdown());process.once('SIGTERM',()=>void shutdown());
