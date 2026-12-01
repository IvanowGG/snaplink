import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('applies defaults', () => {
    const config = loadConfig({});
    expect(config).toMatchObject({
      PORT: 3000,
      HOST: '0.0.0.0',
      API_KEYS: [],
      CODE_LENGTH: 7,
      TRUST_PROXY: false,
    });
  });

  it('parses comma-separated API keys and numbers', () => {
    const config = loadConfig({ API_KEYS: ' a , b,,c ', PORT: '8080', TRUST_PROXY: 'true' });
    expect(config.API_KEYS).toEqual(['a', 'b', 'c']);
    expect(config.PORT).toBe(8080);
    expect(config.TRUST_PROXY).toBe(true);
  });

  it('reports every invalid variable', () => {
    let message = '';
    try {
      loadConfig({ PORT: 'abc', BASE_URL: 'nope' });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('PORT');
    expect(message).toContain('BASE_URL');
  });
});
