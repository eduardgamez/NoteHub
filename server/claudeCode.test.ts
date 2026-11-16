import { describe, expect, it } from 'vitest';
import { claudeArguments, claudeEnvironment } from './claudeCode';

describe('Claude Code subscription provider', () => {
  it('never inherits API billing or a parent Claude Code session', () => {
    const env = claudeEnvironment({ ANTHROPIC_API_KEY: 'sk', ANTHROPIC_AUTH_TOKEN: 't', CLAUDECODE: '1', CLAUDE_CODE_OAUTH_TOKEN: 'subscription', PATH: '/bin' });
    expect(env).toEqual({ CLAUDE_CODE_OAUTH_TOKEN: 'subscription', PATH: '/bin' });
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
});
