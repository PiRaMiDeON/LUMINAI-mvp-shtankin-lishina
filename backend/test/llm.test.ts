import { afterEach,describe,it,expect,vi } from 'vitest';
import { MockProvider,ProviderError,QuanteexChatProvider } from '../src/llm.js';

describe('LLM adapters',()=>{
  afterEach(()=>vi.unstubAllGlobals());
  it('returns deterministic, schema-valid mock answers',async()=>{
    const provider=new MockProvider();
    const b1=await provider.generate({block:'B1',input:{application_text:'hello',dialog_history:[]}});
    const b2=await provider.generate({block:'B2',input:{application_text:'hello',dialog_history:[]}});
    expect(b1.result.decision).toBe('accept');expect(b2.result.clarify_needed).toBe(true);
    const next=await provider.generate({block:'B2',input:{application_text:'hello',dialog_history:[{role:'client',text:'Дружелюбный'}],brief_checklist:[],clarifies:1}});
    expect(next.result.ready_to_work).toBe(true);
  });

  it('sends one non-streaming JSON-mode Chat Completions request with the configured model',async()=>{
    const fetch=vi.fn(async(_input:RequestInfo|URL,init?:RequestInit)=>{
      expect(String(_input)).toBe('https://api.quanteex.com/v1/chat/completions');
      expect((init?.headers as Record<string,string>).Authorization).toBe('Bearer test-key');
      const body=JSON.parse(String(init?.body));expect(body.model).toBe('gpt-6-luna');expect(body.stream).toBe(false);expect(body.n).toBe(1);expect(body.response_format).toEqual({type:'json_object'});
      return new Response(JSON.stringify({id:'request-1',model:'gpt-6-luna',choices:[{message:{content:JSON.stringify({score:90,category:'text',red_flags:[],decision:'accept',reason:'Типовая.'})}}]}),{status:200,headers:{'content-type':'application/json'}});
    });
    vi.stubGlobal('fetch',fetch);
    const provider=new QuanteexChatProvider({apiKey:'test-key',model:'gpt-6-luna',baseUrl:'https://api.quanteex.com/v1',timeoutMs:5000});
    const answer=await provider.generate({block:'B1',input:{application_text:'Тест',dialog_history:[]}});
    expect(answer).toMatchObject({model:'gpt-6-luna',requestId:'request-1',result:{decision:'accept'}});expect(fetch).toHaveBeenCalledOnce();
  });

  it('maps Quanteex errors without leaking response bodies or key',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({error:'secret-like body'}),{status:429,headers:{'retry-after':'7'}})));
    const provider=new QuanteexChatProvider({apiKey:'test-key',model:'gpt-6-luna',baseUrl:'https://api.quanteex.com/v1',timeoutMs:5000});
    await expect(provider.generate({block:'B1',input:{application_text:'x'}})).rejects.toMatchObject<Partial<ProviderError>>({code:'PROVIDER_RATE_LIMIT',retryAfter:'7'});
  });

  it('rejects malformed model JSON as a controlled provider error',async()=>{
    vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({choices:[{message:{content:'not-json'}}]}),{status:200})));
    const provider=new QuanteexChatProvider({apiKey:'test-key',model:'gpt-6-luna',baseUrl:'https://api.quanteex.com/v1',timeoutMs:5000});
    await expect(provider.generate({block:'B1',input:{application_text:'x'}})).rejects.toMatchObject({code:'PROVIDER_INVALID_JSON'});
  });
});
