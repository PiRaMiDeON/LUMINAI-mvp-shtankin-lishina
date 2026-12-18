import Fastify, { type FastifyInstance } from 'fastify';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { DomainError, statuses } from './domain.js';
import type { Config } from './config.js';
import type { Store } from './store.js';

const uuid=z.string().uuid();
const orderParams=z.object({order_id:uuid});
const cursorQuery=z.object({cursor:z.string().max(512).optional(),limit:z.coerce.number().int().min(1).max(100).default(50)});
const chatQuery=z.object({after:z.string().max(512).optional(),limit:z.coerce.number().int().min(1).max(100).default(50)});
const idemHeader=z.string().uuid();
const canonicalHash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
function fail(code:string,message:string,status:number):never{throw new DomainError(code,message,status);}
function parse<T>(schema:z.ZodType<T>,value:unknown):T{const p=schema.safeParse(value);if(!p.success)fail('INVALID_REQUEST','Запрос не соответствует контракту.',400);return p.data;}
function chatSecret(header:string|undefined){if(!header?.startsWith('Bearer '))fail('CHAT_NOT_FOUND','Заказ не найден.',404);const s=header.slice(7);if(!/^[A-Za-z0-9_-]{43}$/.test(s))fail('CHAT_NOT_FOUND','Заказ не найден.',404);return createHash('sha256').update(s).digest('hex');}
function errorBody(code:string,message:string,status:number,requestId:string){return {error:{code,message,status,request_id:requestId}};}
export interface Apps{browser:FastifyInstance}

export async function buildApps(store:Store,config:Config,webDir?:string):Promise<Apps>{
  const webRoot=webDir??process.env.WEB_ROOT??resolve(import.meta.dirname,'../../frontend');
  const staticAssets:Record<string,{file:string;type:string}>={};
  staticAssets['/']={file:'index.html',type:'text/html; charset=utf-8'};
  staticAssets['/index.html']={file:'index.html',type:'text/html; charset=utf-8'};
  staticAssets['/app.css']={file:'app.css',type:'text/css; charset=utf-8'};
  staticAssets['/app.js']={file:'app.js',type:'text/javascript; charset=utf-8'};
  staticAssets['/chat-view.js']={file:'chat-view.js',type:'text/javascript; charset=utf-8'};
  staticAssets['/chat.css']={file:'chat.css',type:'text/css; charset=utf-8'};
  const browser=Fastify({bodyLimit:config.MAX_REQUEST_BYTES,logger:false});
  browser.addHook('onRequest',async(req,reply)=>{reply.header('Cache-Control','no-store');const host=req.headers.host?.toLowerCase();if(!host||!(host.startsWith('127.0.0.1:')||host==='127.0.0.1'||host.startsWith('localhost:')||host==='localhost'))return reply.code(403).send(errorBody('INVALID_HOST','Недопустимый Host.',403,req.id));if(req.method!=='GET'&&req.method!=='HEAD'&&req.method!=='OPTIONS'){if(req.headers['content-type']?.split(';')[0]!=='application/json')return reply.code(403).send(errorBody('INVALID_CONTENT_TYPE','Изменяющие запросы принимаются только как JSON.',403,req.id));const origin=req.headers.origin;if(!origin||!config.ALLOWED_ORIGINS.split(',').map(x=>x.trim()).includes(origin))return reply.code(403).send(errorBody('INVALID_ORIGIN','Недопустимый Origin.',403,req.id));}});
  browser.setErrorHandler((err,req,reply)=>{if(err instanceof DomainError){if(err.status===429)reply.header('Retry-After','3600');return reply.code(err.status).send(errorBody(err.code,err.message,err.status,req.id));}if((err as any).statusCode===413)return reply.code(413).send(errorBody('PAYLOAD_TOO_LARGE','Тело запроса слишком велико.',413,req.id));if((err as any).statusCode===429){reply.header('Retry-After',String(Math.ceil(Number((err as any).ttl??60000)/1000)));return reply.code(429).send(errorBody('RATE_LIMITED','Слишком много запросов.',429,req.id));}req.log.error({err},'request failed');return reply.code(500).send(errorBody('INTERNAL_ERROR','Внутренняя ошибка.',500,req.id));});

  browser.get('/health',async()=>({ok:true}));
  if(webRoot){for(const [url,asset] of Object.entries(staticAssets)){browser.get(url,async(_req,reply)=>{try{return reply.type(asset.type).send(await readFile(resolve(webRoot,asset.file)));}catch{return reply.code(404).send('Frontend asset not found');}});}
    browser.get('/chat',async(_req,reply)=>reply.type('text/html; charset=utf-8').send(await readFile(resolve(webRoot,'index.html'))));
    browser.get('/order/:order_id',async(_req,reply)=>reply.type('text/html; charset=utf-8').send(await readFile(resolve(webRoot,'index.html'))));
  }
  browser.post('/api/chat/orders',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(req,reply)=>{const body=parse(z.object({message:z.string().trim().min(1).max(8000)}).strict(),req.body);const auth=req.headers.authorization;const supplied=auth?.startsWith('Bearer ')?auth.slice(7):'';if(!/^[A-Za-z0-9_-]{43}$/.test(supplied))fail('INVALID_CHAT_SECRET','Нужен 32-байтовый секрет чата в base64url.',400);const key=parse(idemHeader,req.headers['idempotency-key']);const r=await store.createOrder({message:body.message,secretHash:createHash('sha256').update(supplied).digest('hex'),idempotencyKey:key,requestHash:canonicalHash(body)});return reply.code(201).send({order_id:r.orderId,status:r.status,created_at:r.createdAt});});
  browser.get('/api/chat/orders/:order_id',{config:{rateLimit:{max:60,timeWindow:'1 minute'}}},async(req,reply)=>{const {order_id}=parse(orderParams,req.params);const q=parse(chatQuery,req.query);const secret=chatSecret(req.headers.authorization);const order=await store.getChatOrder(order_id,secret);if(!order)fail('CHAT_NOT_FOUND','Заказ не найден.',404);const page=await store.listChatMessages(order_id,secret,q.after??null,q.limit??50);return reply.send({order:{id:order.id,status:order.status,artifact_available:order.status==='delivered',title:order.title,category:order.category,brief:{checklist:Array.isArray(order.brief.checklist)?order.brief.checklist:[]}},items:page.items.map(m=>({id:m.id,role:m.role,text:m.text,created_at:m.createdAt})),next_cursor:page.nextCursor,poll_cursor:page.pollCursor});});
  browser.post('/api/chat/orders/:order_id/messages',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(req,reply)=>{const {order_id}=parse(orderParams,req.params);const b=parse(z.object({text:z.string().trim().min(1).max(8000)}).strict(),req.body);const key=parse(idemHeader,req.headers['idempotency-key']);const out=await store.addClientMessage({orderId:order_id,secretHash:chatSecret(req.headers.authorization),text:b.text,idempotencyKey:key,requestHash:canonicalHash(b)});return reply.code(201).send(out);});
  browser.get('/api/chat/orders/:order_id/artifact',{config:{rateLimit:{max:30,timeWindow:'1 minute'}}},async(req,reply)=>{const {order_id}=parse(orderParams,req.params);const f=await store.getPublishedArtifact(order_id,chatSecret(req.headers.authorization));if(!f)fail('CHAT_NOT_FOUND','Заказ не найден.',404);const filename=f.filename.replace(/[\r\n"\\/\x00-\x1f\x7f]/g,'_').replace(/^\.+/,'').slice(0,120)||'result.md';return reply.header('Content-Type','text/markdown; charset=utf-8').header('Content-Disposition',`attachment; filename="${filename}"`).send(f.text);});

  browser.get('/api/overview',async()=>store.getOverview());
  browser.get('/api/orders',async(req)=>{const q=parse(cursorQuery.extend({status:z.enum(statuses).optional()}),req.query);return store.listOrders(q.status??null,q.cursor??null,q.limit??50);});
  browser.get('/api/order/:order_id',async(req,reply)=>{const {order_id}=parse(orderParams,req.params);const r=await store.getOrder(order_id);if(!r)fail('ORDER_NOT_FOUND','Заказ не найден.',404);return reply.send(r);});
  browser.get('/api/order/:order_id/messages',async(req,reply)=>{const {order_id}=parse(orderParams,req.params);const q=parse(cursorQuery,req.query);const r=await store.listMessages(order_id,q.cursor??null,q.limit??50);if(!r)fail('ORDER_NOT_FOUND','Заказ не найден.',404);return reply.send(r);});
  browser.get('/api/order/:order_id/events',async(req,reply)=>{const {order_id}=parse(orderParams,req.params);const q=parse(cursorQuery,req.query);const r=await store.listEvents(order_id,q.cursor??null,q.limit??50);if(!r)fail('ORDER_NOT_FOUND','Заказ не найден.',404);return reply.send(r);});
  browser.post('/api/order/:order_id/read',async(req,reply)=>{const {order_id}=parse(orderParams,req.params);const b=parse(z.object({through_message_id:uuid}).strict(),req.body);const unread=await store.markRead(order_id,b.through_message_id);if(unread===null)fail('INVALID_MESSAGE','Сообщение не найдено у этого заказа.',400);return reply.send({has_unread:unread});});
  browser.post('/api/order/:order_id/approval',async(req,reply)=>{const {order_id}=parse(orderParams,req.params);const b=parse(z.object({escalation_id:uuid,decision:z.enum(['approve','reject']),comment:z.string().max(2000).nullable()}).strict(),req.body);const key=parse(idemHeader,req.headers['idempotency-key']);return reply.send(await store.resolveApproval(order_id,{escalationId:b.escalation_id,decision:b.decision,comment:b.comment,idempotencyKey:key}));});
  browser.post('/api/control/pause',async(req,reply)=>{const b=parse(z.object({on:z.boolean()}).strict(),req.body);return reply.send(await store.setPause(b.on));});
  return {browser};
}
