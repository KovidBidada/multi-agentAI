/**
 * LLM Adapter Tests
 * =================
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  LLMAdapterFactory,
  MockOpenAIAdapter,
  MockAnthropicAdapter,
  MockGeminiAdapter,
} from '../src/adapters/index.js';
import { GenerateOptions, ToolDefinition } from '../src/types/index.js';

describe('LLM Adapters', () => {
  beforeEach(() => {
    LLMAdapterFactory.clear();
  });

  describe('LLMAdapterFactory', () => {
    it('should register and retrieve adapters', () => {
      const adapter = new MockOpenAIAdapter();
      LLMAdapterFactory.register(adapter);
      
      const retrieved = LLMAdapterFactory.get('gpt-5.2');
      expect(retrieved).toBe(adapter);
    });

    it('should throw for unregistered models', () => {
      expect(() => LLMAdapterFactory.get('gpt-5.2')).toThrow();
    });

    it('should list available models', () => {
      LLMAdapterFactory.register(new MockOpenAIAdapter());
      LLMAdapterFactory.register(new MockAnthropicAdapter());
      
      const models = LLMAdapterFactory.getAvailableModels();
      expect(models).toContain('gpt-5.2');
      expect(models).toContain('claude-opus-4.6');
    });
  });

  describe('MockOpenAIAdapter', () => {
    it('should be configured', () => {
      const adapter = new MockOpenAIAdapter();
      expect(adapter.isConfigured()).toBe(true);
    });

    it('should return correct model info', () => {
      const adapter = new MockOpenAIAdapter();
      expect(adapter.modelId).toBe('gpt-5.2');
      expect(adapter.provider).toBe('openai');
    });

    it('should generate structured output', async () => {
      const adapter = new MockOpenAIAdapter();
      
      const options: GenerateOptions = {
        systemPrompt: 'You are a helpful assistant',
        userPrompt: 'Hello',
        tools: [],
        outputSchema: { type: 'object', properties: {} },
      };

      const result = await adapter.generateStructuredOutput(options);
      
      expect(result.content).toContain('GPT-5.2');
      expect(result.usage.totalTokens).toBeGreaterThan(0);
    });

    it('should generate tool calls when prompted', async () => {
      const adapter = new MockOpenAIAdapter();
      
      const tool: ToolDefinition = {
        name: 'createWorkflow',
        description: 'Create a workflow',
        parameters: { type: 'object', properties: {} },
        returns: { type: 'object', properties: {} },
        requiresConfirmation: true,
        permissions: ['write:workflows'],
      };

      const options: GenerateOptions = {
        systemPrompt: 'You are a helpful assistant',
        userPrompt: 'Create a new workflow',
        tools: [tool],
        outputSchema: { type: 'object', properties: {} },
      };

      const result = await adapter.generateStructuredOutput(options);
      
      expect(result.toolCalls.length).toBeGreaterThan(0);
      expect(result.toolCalls[0].name).toBe('createWorkflow');
    });
  });

  describe('MockAnthropicAdapter', () => {
    it('should return correct model info', () => {
      const adapter = new MockAnthropicAdapter();
      expect(adapter.modelId).toBe('claude-opus-4.6');
      expect(adapter.provider).toBe('anthropic');
    });

    it('should generate structured output', async () => {
      const adapter = new MockAnthropicAdapter();
      
      const options: GenerateOptions = {
        systemPrompt: 'You are a helpful assistant',
        userPrompt: 'Hello',
        tools: [],
        outputSchema: { type: 'object', properties: {} },
      };

      const result = await adapter.generateStructuredOutput(options);
      
      expect(result.content).toContain('Claude Opus 4.6');
    });
  });

  describe('MockGeminiAdapter', () => {
    it('should return correct model info', () => {
      const adapter = new MockGeminiAdapter();
      expect(adapter.modelId).toBe('gemini-3');
      expect(adapter.provider).toBe('google');
    });

    it('should generate structured output', async () => {
      const adapter = new MockGeminiAdapter();
      
      const options: GenerateOptions = {
        systemPrompt: 'You are a helpful assistant',
        userPrompt: 'Hello',
        tools: [],
        outputSchema: { type: 'object', properties: {} },
      };

      const result = await adapter.generateStructuredOutput(options);
      
      expect(result.content).toContain('Gemini 3');
    });
  });

  describe('Unified Interface', () => {
    it('all adapters should implement the same interface', async () => {
      const adapters = [
        new MockOpenAIAdapter(),
        new MockAnthropicAdapter(),
        new MockGeminiAdapter(),
      ];

      const options: GenerateOptions = {
        systemPrompt: 'Test',
        userPrompt: 'Test',
        tools: [],
        outputSchema: { type: 'object', properties: {} },
      };

      for (const adapter of adapters) {
        // All adapters should have the same methods
        expect(typeof adapter.generateStructuredOutput).toBe('function');
        expect(typeof adapter.isConfigured).toBe('function');
        expect(typeof adapter.getConfig).toBe('function');

        // All adapters should return structured results
        const result = await adapter.generateStructuredOutput(options);
        expect(result).toHaveProperty('content');
        expect(result).toHaveProperty('toolCalls');
        expect(result).toHaveProperty('usage');
        expect(result).toHaveProperty('finishReason');
      }
    });
  });
});
