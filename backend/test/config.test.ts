import { describe,it,expect } from 'vitest';
import { loadConfig } from '../src/config.js';
const base={DATABASE_URL:'postgres://demo/demo@127.0.0.1:5433/mvp'};

describe('LLM configuration',()=>{
 it('defaults to deterministic mock without a provider key',()=>{
  const config=loadConfig(base as NodeJS.ProcessEnv);expect(config.LLM_MODE).toBe('mock');expect(config.QUANTEEX_MODEL).toBe('gpt-6-luna');expect(config.QUANTEEX_API_KEY).toBeUndefined();
 });
 it('refuses external browser binds unless the container-only switch is explicit',()=>{
  expect(()=>loadConfig({...base,HTTP_HOST:'0.0.0.0'} as NodeJS.ProcessEnv)).toThrow(/loopback/);
  expect(loadConfig({...base,HTTP_HOST:'0.0.0.0',ALLOW_CONTAINER_BIND:'true'} as NodeJS.ProcessEnv).HTTP_HOST).toBe('0.0.0.0');
 });
 it('requires the provider key only when Quanteex is selected',()=>{
  expect(()=>loadConfig({...base,LLM_MODE:'quanteex'} as NodeJS.ProcessEnv)).toThrow(/QUANTEEX_API_KEY/);
  const config=loadConfig({...base,LLM_MODE:'quanteex',QUANTEEX_API_KEY:'configured-locally'} as NodeJS.ProcessEnv);expect(config.LLM_MODE).toBe('quanteex');
 });
});
