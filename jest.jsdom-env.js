import JSDOMEnvironment from 'jest-environment-jsdom';

/**
 * jsdom without the web globals that Node has and React Router needs.
 * AbortController must come from Node too: Node's Request rejects jsdom's signals.
 */
const FROM_NODE = [
  'TextEncoder',
  'TextDecoder',
  'Request',
  'Response',
  'Headers',
  'AbortController',
  'AbortSignal',
  'ReadableStream',
  'structuredClone',
];

export default class Environment extends JSDOMEnvironment {
  constructor(...args) {
    super(...args);
    for (const name of FROM_NODE) this.global[name] = globalThis[name];
  }
}
