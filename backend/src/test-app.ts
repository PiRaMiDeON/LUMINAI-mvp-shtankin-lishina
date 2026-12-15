import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Config } from './config.js';
import { buildApps } from './app.js';
import { PostgresStore } from './postgres.js';

export async function createTestApp(databaseUrl='postgres://mvp:mvp_local_only@127.0.0.1:5433/mvp',cap=50){
 const schema=`test_${randomUUID().replaceAll('-','')}`;const admin=new Pool({connectionString:databaseUrl});await admin.query(`CREATE SCHEMA ${schema}`);const pool=new Pool({connectionString:databaseUrl,options:`-c search_path=${schema},public`});const migration=await readFile(fileURLToPath(new URL('../migrations/001_init.sql',import.meta.url)),'utf8');await pool.query(migration);const store=new PostgresStore(pool,{cap,leaseSeconds:300});const config:Config={HTTP_HOST:'127.0.0.1',HTTP_PORT:3081,ALLOW_CONTAINER_BIND:'false',DATABASE_URL:databaseUrl,LLM_MODE:'mock',QUANTEEX_API_KEY:undefined,QUANTEEX_MODEL:'gpt-6-luna',QUANTEEX_BASE_URL:'https://api.quanteex.com/v1',LLM_TIMEOUT_MS:90000,DAILY_ORDER_CAP:cap,JOB_LEASE_SECONDS:300,MAX_REQUEST_BYTES:262144,ALLOWED_ORIGINS:'http://127.0.0.1:3081'};const apps=await buildApps(store,config);return {...apps,store,pool,cleanup:async()=>{await store.close();await admin.query(`DROP SCHEMA ${schema} CASCADE`);await admin.end();}};
}
