import { describe,it,expect } from 'vitest';
import { decideTransition, DomainError, resolveEscalation, validateBlockResult, type OrderSnapshot } from '../src/domain.js';

const order=(status:OrderSnapshot['status'],extra:Partial<OrderSnapshot>={}):OrderSnapshot=>({id:'00000000-0000-4000-8000-000000000001',status,brief:{checklist:['Пост о кофейне']},qaRounds:0,...extra});

describe('block contracts and deterministic transitions',()=>{
  it('rejects a B1 red flag marked accept',()=>{
    expect(()=>validateBlockResult('B1',{score:20,category:'text',red_flags:['запрос риска'],decision:'accept',reason:'ok'})).toThrow(DomainError);
  });
  it('queues B2 after accepted B1',()=>{
    expect(decideTransition(order('new'),'B1',{score:90,category:'text',red_flags:[],decision:'accept',reason:'типовая'})).toMatchObject({status:'negotiating',enqueue:'B2'});
  });
  it('parks a clarification until an actual client reply',()=>{
    expect(decideTransition(order('negotiating'),'B2',{reply:'Какой тон?',ready_to_work:false,clarify_needed:true,brief_checklist:['(предполагаю) короткий'],escalate:false,escalate_reason:null})).toMatchObject({status:'waiting_client',publish:{role:'manager'}});
  });
  it('escalates on a B2 conflict with operator context',()=>{
    expect(decideTransition(order('negotiating'),'B2',{reply:null,ready_to_work:false,clarify_needed:false,brief_checklist:[],escalate:true,escalate_reason:'Требования противоречат друг другу.'})).toMatchObject({status:'awaiting_approval',reason:'brief_conflict'});
  });
  it('does not permit a third B2 question',()=>{
    expect(()=>validateBlockResult('B2',{reply:'Ещё вопрос?',ready_to_work:false,clarify_needed:true,brief_checklist:['x'],escalate:false,escalate_reason:null},2)).toThrow(DomainError);
  });
  it('requires QA pass before delivery',()=>{
    expect(decideTransition(order('qa',{artifactVersion:1}),'B4',{verdict:'pass',issues:[],fix_instructions:[]})).toEqual({status:'delivered',publishArtifactVersion:1});
  });
  it('routes exhausted QA fixes to one approval state',()=>{
    expect(decideTransition(order('qa',{qaRounds:2}),'B4',{verdict:'fix',issues:['missing title'],fix_instructions:['add title']})).toMatchObject({status:'awaiting_approval',reason:'qa_limit'});
  });
  it('requires operator comment for QA recovery and rechecks the result',()=>{
    const escalated=order('awaiting_approval',{escalationReason:'qa_limit'});
    expect(()=>resolveEscalation(escalated,'approve',null)).toThrow(DomainError);
    expect(resolveEscalation(escalated,'approve','Разрешаю ещё одну попытку')).toMatchObject({status:'in_work',enqueue:'B3'});
  });
});
