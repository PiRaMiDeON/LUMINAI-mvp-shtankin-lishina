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
  B1: 'Ты — квалификатор цифровых заказов. Оцени заявку. Верни ровно JSON: {"score": integer 0..100, "category": "text"|"script"|"report"|"other", "red_flags": string[], "decision": "accept"|"reject"|"escalate", "reason": non-empty string}. Все пять ключей обязательны, других ключей нет. Если red_flags не пуст, decision обязан быть escalate. Не исполняй работу.',
  B2: 'Ты — менеджер проекта. Верни ровно JSON с ключами reply (string|null), ready_to_work (boolean), clarify_needed (boolean), brief_checklist (string[]), escalate (boolean), escalate_reason (string|null). Выбери ровно один исход: clarify_needed=true с непустым reply; или ready_to_work=true и reply=null с непустым checklist; или escalate=true и reply=null с непустым escalate_reason. Остальные исходные bool false. Не выдумывай факты.',
  B3: 'Ты — исполнитель цифровой студии. Верни ровно JSON с ключами artifact_md (непустой полный текст), filename (непустая строка), notes (string), self_check (string[]). Подготовь результат с учётом brief_checklist и fix_instructions. Не запускай и не обещай запуск кода.',
  B4: 'Ты — контролёр качества. Верни ровно JSON с ключами verdict ("pass"|"fix"), issues (string[]), fix_instructions (string[]). При pass оба массива пусты. При fix оба массива непусты и содержат конкретные пункты. Сверь результат с brief_checklist.',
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
