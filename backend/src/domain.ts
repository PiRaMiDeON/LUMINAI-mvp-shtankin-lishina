import { createHash as nodeCreateHash, randomBytes } from 'node:crypto';

export const statuses = [
  'new', 'rejected', 'negotiating', 'waiting_client', 'awaiting_approval',
  'in_work', 'qa', 'delivered', 'cancelled',
] as const;
export type OrderStatus = typeof statuses[number];
export const blocks = ['B1', 'B2', 'B3', 'B4'] as const;
export type Block = typeof blocks[number];
export type EscalationReason = 'risk' | 'brief_conflict' | 'qa_limit' | 'block_failure';

export type BlockResult = Record<string, unknown>;

export class DomainError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 409) {
    super(message);
  }
}

export interface OrderSnapshot {
  id: string;
  status: OrderStatus;
  brief: Record<string, unknown>;
  qaRounds: number;
  artifactVersion?: number;
  escalationId?: string | null;
  escalationReason?: EscalationReason | null;
  escalationStage?: Block | null;
}

export type Transition =
  | { status: 'new'; enqueue: 'B1'; payload: Record<string, unknown> }
  | { status: 'rejected' }
  | { status: 'negotiating'; enqueue: 'B2'; payload: Record<string, unknown> }
  | { status: 'waiting_client'; publish: { role: 'manager'; text: string } }
  | { status: 'in_work'; enqueue: 'B3'; payload: Record<string, unknown> }
  | { status: 'qa'; enqueue: 'B4'; payload: Record<string, unknown> }
  | { status: 'awaiting_approval'; reason: EscalationReason; description: string; stage?: Block }
  | { status: 'delivered'; publishArtifactVersion: number }
  | { status: 'cancelled' };

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
const string = (value: unknown): string => typeof value === 'string' ? value : '';
const list = (value: unknown): string[] => Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
const bool = (value: unknown): boolean => value === true;

export function validateBlockResult(block: Block, raw: unknown, clarifies = 0): BlockResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new DomainError('INVALID_BLOCK_RESULT', 'Результат блока должен быть JSON-объектом.', 400);
  const r = raw as Record<string, unknown>;
  const exact = (fields: string[]) => {
    if (Object.keys(r).sort().join(',') !== [...fields].sort().join(',')) throw new DomainError('INVALID_BLOCK_RESULT', 'Результат блока не соответствует контракту.', 400);
  };
  if (block === 'B1') {
    exact(['score','category','red_flags','decision','reason']);
    if (!Number.isInteger(r.score) || (r.score as number) < 0 || (r.score as number) > 100 || !['text','script','report','other'].includes(String(r.category)) || !['accept','reject','escalate'].includes(String(r.decision)) || !Array.isArray(r.red_flags) || !r.red_flags.every((x) => typeof x === 'string') || typeof r.reason !== 'string' || !r.reason.trim()) throw new DomainError('INVALID_BLOCK_RESULT', 'Некорректный результат B1.', 400);
    if ((r.red_flags as unknown[]).length > 0 && r.decision !== 'escalate') throw new DomainError('INVALID_BLOCK_RESULT', 'B1 обязан эскалировать заявку с красными флагами.', 400);
  } else if (block === 'B2') {
    exact(['reply','ready_to_work','clarify_needed','brief_checklist','escalate','escalate_reason']);
    if (![r.ready_to_work,r.clarify_needed,r.escalate].every((x) => typeof x === 'boolean') || !Array.isArray(r.brief_checklist) || !r.brief_checklist.every((x) => typeof x === 'string' && x.trim()) || (r.reply !== null && typeof r.reply !== 'string') || (r.escalate_reason !== null && typeof r.escalate_reason !== 'string')) throw new DomainError('INVALID_BLOCK_RESULT', 'Некорректный результат B2.', 400);
    const outcomes = [bool(r.ready_to_work), bool(r.clarify_needed), bool(r.escalate)].filter(Boolean).length;
    if (outcomes !== 1 || (bool(r.clarify_needed) && (!string(r.reply).trim() || clarifies >= 2)) || (bool(r.ready_to_work) && (r.reply !== null || !(r.brief_checklist as string[]).length)) || (bool(r.escalate) && (r.reply !== null || !string(r.escalate_reason).trim()))) throw new DomainError('INVALID_BLOCK_RESULT', 'Исход B2 противоречив или выходит за лимит уточнений.', 400);
  } else if (block === 'B3') {
    exact(['artifact_md','filename','notes','self_check']);
    if (typeof r.artifact_md !== 'string' || !r.artifact_md.trim() || r.artifact_md.length > 100_000 || typeof r.filename !== 'string' || !r.filename.trim() || typeof r.notes !== 'string' || !Array.isArray(r.self_check) || !r.self_check.every((x) => typeof x === 'string' && x.trim())) throw new DomainError('INVALID_BLOCK_RESULT', 'Некорректный результат B3.', 400);
  } else {
    exact(['verdict','issues','fix_instructions']);
    if (!['pass','fix'].includes(String(r.verdict)) || !Array.isArray(r.issues) || !r.issues.every((x) => typeof x === 'string' && x.trim()) || !Array.isArray(r.fix_instructions) || !r.fix_instructions.every((x) => typeof x === 'string' && x.trim()) || (r.verdict === 'pass' && ((r.issues as unknown[]).length || (r.fix_instructions as unknown[]).length)) || (r.verdict === 'fix' && (!(r.issues as unknown[]).length || !(r.fix_instructions as unknown[]).length))) throw new DomainError('INVALID_BLOCK_RESULT', 'Некорректный результат B4.', 400);
  }
  return r;
}

export function decideTransition(order: OrderSnapshot, block: Block, raw: unknown, context: { clarifies?: number; nextArtifactVersion?: number } = {}): Transition {
  const r = validateBlockResult(block, raw, context.clarifies ?? 0);
  if (block === 'B1') {
    if (order.status !== 'new') throw new DomainError('INVALID_STATE', 'B1 больше не актуален для этого заказа.');
    if (r.decision === 'reject') return { status: 'rejected' };
    if (r.decision === 'escalate') return { status: 'awaiting_approval', reason: 'risk', description: string(r.reason) };
    return { status: 'negotiating', enqueue: 'B2', payload: { briefChecklist: [], clarifies: 0 } };
  }
  if (block === 'B2') {
    if (order.status !== 'negotiating') throw new DomainError('INVALID_STATE', 'B2 больше не актуален для этого заказа.');
    const checklist = list(r.brief_checklist);
    if (r.escalate === true) return { status: 'awaiting_approval', reason: 'brief_conflict', description: string(r.escalate_reason) };
    const brief = { ...order.brief, checklist };
    if (r.clarify_needed === true) return { status: 'waiting_client', publish: { role: 'manager', text: string(r.reply) } };
    if (r.ready_to_work === true) return { status: 'in_work', enqueue: 'B3', payload: { briefChecklist: checklist, fixInstructions: [], operatorComment: null } };
    throw new DomainError('INVALID_BLOCK_RESULT', 'B2 не выбрал исход.', 400);
  }
  if (block === 'B3') {
    if (order.status !== 'in_work') throw new DomainError('INVALID_STATE', 'B3 больше не актуален для этого заказа.');
    const version = context.nextArtifactVersion ?? (order.artifactVersion ?? 0) + 1;
    return { status: 'qa', enqueue: 'B4', payload: { briefChecklist: list(order.brief.checklist), artifactVersion: version } };
  }
  if (order.status !== 'qa') throw new DomainError('INVALID_STATE', 'B4 больше не актуален для этого заказа.');
  if (r.verdict === 'pass') return { status: 'delivered', publishArtifactVersion: order.artifactVersion ?? 1 };
  if (order.qaRounds < 2) return { status: 'in_work', enqueue: 'B3', payload: { briefChecklist: list(order.brief.checklist), fixInstructions: list(r.fix_instructions), operatorComment: null } };
  return { status: 'awaiting_approval', reason: 'qa_limit', description: list(r.fix_instructions).join('\n') };
}

export function escalationActions(reason: EscalationReason): string[] {
  return reason === 'risk' || reason === 'brief_conflict' || reason === 'qa_limit' || reason === 'block_failure'
    ? ['approve', 'reject']
    : [];
}

export function resolveEscalation(order: OrderSnapshot, decision: 'approve'|'reject', comment: string | null): Transition {
  if (order.status !== 'awaiting_approval' || !order.escalationReason) throw new DomainError('INVALID_STATE', 'Для заказа нет активной эскалации.');
  if (decision === 'reject') return { status: 'cancelled' };
  const reason = order.escalationReason;
  if ((reason === 'brief_conflict' || reason === 'qa_limit') && !comment?.trim()) throw new DomainError('COMMENT_REQUIRED', 'Для этого решения нужен комментарий оператора.', 400);
  if (reason === 'risk') return { status: 'negotiating', enqueue: 'B2', payload: { briefChecklist: list(order.brief.checklist), clarifies: 0, operatorComment: comment } };
  if (reason === 'brief_conflict') return { status: 'negotiating', enqueue: 'B2', payload: { briefChecklist: list(order.brief.checklist), clarifies: 0, operatorComment: comment } };
  if (reason === 'qa_limit') return { status: 'in_work', enqueue: 'B3', payload: { briefChecklist: list(order.brief.checklist), fixInstructions: [], operatorComment: comment, operatorExtraAttempt: true } };
  if (!order.escalationStage) throw new DomainError('INVALID_STATE', 'Не сохранён этап остановленного задания.');
  const statusByStage: Record<Block, 'new'|'negotiating'|'in_work'|'qa'> = { B1:'new', B2:'negotiating', B3:'in_work', B4:'qa' };
  if (order.escalationStage === 'B1') return { status: 'new', enqueue: 'B1', payload: { operatorComment: comment } };
  if (order.escalationStage === 'B2') return { status: 'negotiating', enqueue: 'B2', payload: { briefChecklist: list(order.brief.checklist), clarifies: 0, operatorComment: comment } };
  if (order.escalationStage === 'B3') return { status: 'in_work', enqueue: 'B3', payload: { briefChecklist: list(order.brief.checklist), fixInstructions: [], operatorComment: comment } };
  return { status: 'qa', enqueue: 'B4', payload: { briefChecklist: list(order.brief.checklist), artifactVersion: order.artifactVersion ?? 1 } };
}

export function createChatSecret(): { secret: string; hash: string } {
  const secret = randomBytes(32).toString('base64url');
  return { secret, hash: createSha256(secret) };
}

export function createSha256(value: string): string {
  return nodeCreateHash('sha256').update(value).digest('hex');
}
