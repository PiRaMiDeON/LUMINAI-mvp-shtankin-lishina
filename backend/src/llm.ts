import { z } from 'zod';
import { validateBlockResult, type Block, type BlockResult } from './domain.js';

export interface LlmInput {
  block: Block;
  input: Record<string, unknown>;
}
export interface LlmAnswer {
  result: BlockResult;
  model: string;
  requestId: string | null;
}
export interface LlmProvider {
  generate(input: LlmInput, signal?: AbortSignal): Promise<LlmAnswer>;
}

const responseSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  model: z.string().optional(),
  id: z.string().optional(),
}).passthrough();

const prompts: Record<Block, string> = {
  B1: 'Ты — квалификатор цифровых заказов. Оцени заявку и верни только JSON по контракту B1. Если red_flags не пуст, decision обязан быть escalate. Не исполняй работу.',
  B2: 'Ты — менеджер проекта. Верни только JSON по контракту B2. Выбери ровно один исход: задать вопрос, подготовить чек-лист или эскалировать противоречие. Не выдумывай факты.',
  B3: 'Ты — исполнитель цифровой студии. Подготовь полный текстовый результат с учётом brief_checklist и fix_instructions. Верни только JSON по контракту B3. Не запускай и не обещай запуск кода.',
  B4: 'Ты — контролёр качества. Сверь артефакт с brief_checklist. Верни только JSON по контракту B4. При verdict=pass issues и fix_instructions должны быть пустыми; при fix обе содержат конкретные пункты.',
};

export class QuanteexChatProvider implements LlmProvider {
  constructor(private readonly options: { apiKey: string; model: string; baseUrl: string; timeoutMs: number }) {}

  async generate({block,input}: LlmInput, outerSignal?: AbortSignal): Promise<LlmAnswer> {
    const timeout = AbortSignal.timeout(this.options.timeoutMs);
    const signal = outerSignal ? AbortSignal.any([outerSignal,timeout]) : timeout;
    const response = await fetch(`${this.options.baseUrl.replace(/\/$/,'')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.options.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: this.options.model,
        messages: [
          { role: 'system', content: prompts[block] },
          { role: 'user', content: JSON.stringify(input) },
        ],
        stream: false,
        n: 1,
        response_format: { type: 'json_object' },
      }),
      signal,
    });
    if (!response.ok) {
      const retryAfter=response.headers.get('retry-after');
      const code=response.status===401?'PROVIDER_AUTH':response.status===402?'PROVIDER_BUDGET':response.status===429?'PROVIDER_RATE_LIMIT':response.status>=500?'PROVIDER_UNAVAILABLE':'PROVIDER_REQUEST';
      const error=new ProviderError(code,`Quanteex вернул HTTP ${response.status}.`,response.status,retryAfter);
      throw error;
    }
    let parsed: z.infer<typeof responseSchema>;
    try { parsed=responseSchema.parse(await response.json()); }
    catch { throw new ProviderError('PROVIDER_INVALID_RESPONSE','Quanteex вернул ответ неожиданного формата.',502); }
    const content=parsed.choices[0]?.message.content;
    if (!content) throw new ProviderError('PROVIDER_EMPTY_RESPONSE','Quanteex вернул пустой ответ.',502);
    let jsonValue: unknown;
    try { jsonValue=JSON.parse(content); }
    catch { throw new ProviderError('PROVIDER_INVALID_JSON','Ответ модели не является JSON.',502); }
    const result=validateBlockResult(block,jsonValue,Number(input.clarifies??0));
    return {result,model:parsed.model??this.options.model,requestId:parsed.id??null};
  }
}

export class MockProvider implements LlmProvider {
  async generate({block,input}:LlmInput):Promise<LlmAnswer> {
    const history=Array.isArray(input.dialog_history)?input.dialog_history as Array<{role:string;text:string}>:[];
    const checklist=Array.isArray(input.brief_checklist)?input.brief_checklist as string[]:[];
    const result:Record<Block,BlockResult>={
      B1:{score:90,category:'text',red_flags:[],decision:'accept',reason:'Типовая демонстрационная заявка.'},
      B2:Number(input.clarifies??0)>=1
        ?{reply:null,ready_to_work:true,clarify_needed:false,brief_checklist:checklist.length?checklist:['(предполагаю) подготовить текст по исходной заявке'],escalate:false,escalate_reason:null}
        :{reply:'Какой тон использовать для текста?',ready_to_work:false,clarify_needed:true,brief_checklist:['(предполагаю) короткий текст'],escalate:false,escalate_reason:null},
      B3:{artifact_md:'# Демонстрационный результат\n\nТекст подготовлен по требованиям заказа.',filename:'result.md',notes:'Создан mock-провайдером для демонстрации.',self_check:['Текстовый артефакт создан']},
      B4:{verdict:'pass',issues:[],fix_instructions:[]},
    };
    return {result:validateBlockResult(block,result[block],Number(input.clarifies??0)),model:'mock',requestId:null};
  }
}

export class ProviderError extends Error {
  constructor(public readonly code:string,message:string,public readonly httpStatus=502,public readonly retryAfter:string|null=null){super(message);}
}
