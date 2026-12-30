import { describe, expect, it } from 'vitest';
import { claudeArguments, claudeEnvironment, jsonEnvelope } from './claudeCode';

describe('Claude Code subscription provider', () => {
  it('never inherits API billing or a parent Claude Code session', () => {
    const env = claudeEnvironment({ ANTHROPIC_API_KEY: 'sk', ANTHROPIC_AUTH_TOKEN: 't', CLAUDECODE: '1', CLAUDE_CODE_OAUTH_TOKEN: 'subscription', PATH: '/bin' });
    expect(env).toEqual({ PATH: '/bin' });
  });
  it('runs without tools unless web search is permitted', () => {
    const { args, model } = claudeArguments({ system: 'S', model: 'unknown', effort: 'ultra' });
    expect(model).toBe('sonnet');
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args).not.toContain('--allowedTools');
    expect(args[args.indexOf('--effort') + 1]).toBe('medium');
    const web = claudeArguments({ system: 'S', model: 'haiku', effort: 'high', web: true }).args;
    expect(web[web.indexOf('--tools') + 1]).toBe('WebSearch');
    expect(web).not.toContain('--effort');
  });
  it('tells Claude to ask for workspace data in its reply instead of through a tool', () => {
    const system = (web: boolean) => { const { args } = claudeArguments({ system: 'S', web }); return args[args.indexOf('--system-prompt') + 1]; };
    expect(system(false)).toContain('You have no tools in this step');
    expect(system(true)).toContain('never call it as a placeholder');
    expect(system(true)).toContain('readWorkspace');
  });
  it('keeps proposals when Claude wraps the JSON in text', () => {
    const json = '{"text":"Hecho","proposals":[{"kind":"task.delete"}]}';
    expect(jsonEnvelope(`Aquí tienes:\n\`\`\`json\n${json}\n\`\`\``)).toBe(json);
    expect(jsonEnvelope(json)).toBe(json);
    expect(jsonEnvelope('Usa {x} aquí')).toBe('Usa {x} aquí');
  });
});
