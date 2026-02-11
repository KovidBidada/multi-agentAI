/**
 * LLM Adapters Index
 * ==================
 * Central export for all LLM provider adapters.
 */

export { BaseLLMAdapter, LLMAdapterFactory } from './base.js';
export { OpenAIAdapter, MockOpenAIAdapter } from './openai.js';
export { AnthropicAdapter, MockAnthropicAdapter } from './anthropic.js';
export { GeminiAdapter, MockGeminiAdapter } from './gemini.js';

import { LLMAdapterFactory } from './base.js';
import { OpenAIAdapter, MockOpenAIAdapter } from './openai.js';
import { AnthropicAdapter, MockAnthropicAdapter } from './anthropic.js';
import { GeminiAdapter, MockGeminiAdapter } from './gemini.js';

/**
 * Initialize all adapters and register them with the factory.
 * Uses real adapters if API keys are available, otherwise falls back to mocks.
 */
export function initializeAdapters(useMocks = false): void {
  if (useMocks) {
    // Register mock adapters for testing
    LLMAdapterFactory.register(new MockOpenAIAdapter());
    LLMAdapterFactory.register(new MockAnthropicAdapter());
    LLMAdapterFactory.register(new MockGeminiAdapter());
  } else {
    // Try real adapters first, fall back to mocks if not configured
    const openaiAdapter = new OpenAIAdapter();
    if (openaiAdapter.isConfigured()) {
      LLMAdapterFactory.register(openaiAdapter);
    } else {
      LLMAdapterFactory.register(new MockOpenAIAdapter());
    }

    const anthropicAdapter = new AnthropicAdapter();
    if (anthropicAdapter.isConfigured()) {
      LLMAdapterFactory.register(anthropicAdapter);
    } else {
      LLMAdapterFactory.register(new MockAnthropicAdapter());
    }

    const geminiAdapter = new GeminiAdapter();
    if (geminiAdapter.isConfigured()) {
      LLMAdapterFactory.register(geminiAdapter);
    } else {
      LLMAdapterFactory.register(new MockGeminiAdapter());
    }
  }
}
