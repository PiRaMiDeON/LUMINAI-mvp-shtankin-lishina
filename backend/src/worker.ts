import { createHash } from 'node:crypto';
import { validateBlockResult } from './domain.js';
import { ProviderError, type LlmProvider } from './llm.js';
import type { Store } from './store.js';

export class JobWorker {
  private stopped=true;
  private active=false;
  private timer:NodeJS.Timeout|null=null;
  private idleWaitMs:number;
  constructor(private readonly store:Store,private readonly provider:LlmProvider,private readonly pollMs=250,private readonly idleMaxMs=3000,private readonly leaseSeconds=300,private readonly onError:(message:string)=>void=(message)=>console.error(message)){this.idleWaitMs=pollMs;}

  async runOne():Promise<boolean>{
    const job=await this.store.claimJob();if(!job)return false;
    const controller=new AbortController();let leaseLost=false;
    const heartbeat=setInterval(()=>{void this.store.extendJobLease(job.jobId,job.attemptId,job.token,this.leaseSeconds).then(ok=>{if(!ok){leaseLost=true;controller.abort();}}).catch(error=>{leaseLost=true;this.onError(`Worker heartbeat failed for job ${job.jobId}: ${safeError(error)}`);controller.abort();});},Math.max(10_000,Math.floor(this.leaseSeconds*1000/3)));
    heartbeat.unref();
    try{
      const answer=await this.provider.generate({block:job.block,input:job.input},controller.signal);
      if(leaseLost)return true;
      const result=validateBlockResult(job.block,answer.result,Number(job.input.clarifies??0));
      const payload={outcome:'success',result,provider_request_id:answer.requestId};
      await this.store.acceptJobResult({jobId:job.jobId,attemptId:job.attemptId,leaseToken:job.token,outcome:'success',result,providerRequestId:answer.requestId,payloadHash:hash(payload)});
    }catch(error){
      if(leaseLost)return true;
      const provider=error instanceof ProviderError?error:null;const code=provider?.code??'WORKER_FAILURE';const message=provider?.retryAfter?`${provider.message} Retry-After=${provider.retryAfter}`:(provider?.message??'Не удалось обработать задание.');
      try{const body={outcome:'failure',error:{code,message},provider_request_id:null};await this.store.acceptJobResult({jobId:job.jobId,attemptId:job.attemptId,leaseToken:job.token,outcome:'failure',error:{code,message},providerRequestId:null,payloadHash:hash(body)});}catch(callbackError){this.onError(`Worker failure callback failed for job ${job.jobId}: ${safeError(callbackError)}`);}
    }finally{clearInterval(heartbeat);}
    return true;
  }

  start(){if(!this.stopped)return;this.stopped=false;void this.loop();}
  async stop(){this.stopped=true;if(this.timer)clearTimeout(this.timer);while(this.active)await new Promise(resolve=>setTimeout(resolve,10));}
  private async loop(){if(this.stopped||this.active)return;this.active=true;let delay=this.idleWaitMs;try{const worked=await this.runOne();if(worked){this.idleWaitMs=this.pollMs;delay=0;}else{delay=this.idleWaitMs;this.idleWaitMs=Math.min(this.idleMaxMs,this.idleWaitMs*2);}}catch(error){this.onError(`Worker loop failed: ${safeError(error)}`);delay=this.pollMs;}finally{this.active=false;if(!this.stopped)this.timer=setTimeout(()=>void this.loop(),delay);}}
}
function hash(value:unknown){return createHash('sha256').update(JSON.stringify(value)).digest('hex');}
function safeError(error:unknown){return error instanceof Error?error.message:'unknown error';}
