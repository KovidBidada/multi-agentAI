/**
 * OpenAI Adapter (GPT-5.2)
 * ========================
 * Adapter for OpenAI's GPT-5.2 model with structured output and tool calling support.
 */

import OpenAI from 'openai';
import { BaseLLMAdapter } from './base.js';
import {
  GenerateOptions,
  StructuredResult,
  ToolDefinition,
  JSONSchema,
  ToolCall,
  Message,
} from '../types/index.js';

export class OpenAIAdapter extends BaseLLMAdapter {
  private client: OpenAI | null = null;
  private readonly apiKey: string | undefined;

  constructor() {
    super('gpt-5.2');
    this.apiKey = process.env.OPENAI_API_KEY;
    
    if (this.apiKey) {
      this.client = new OpenAI({ apiKey: this.apiKey });
    }
  }

  isConfigured(): boolean {
    return this.client !== null && this.apiKey !== undefined;
  }

  /**
   * Convert our tool definitions to OpenAI's function calling format
   */
  protected formatTools(tools: ToolDefinition[]): OpenAI.Chat.Completions.ChatCompletionTool[] {
    return tools.map((tool) => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters as Record<string, unknown>,
      },
    }));
  }

  /**
   * Convert output schema to OpenAI's response format
   */
  protected formatOutputSchema(schema: JSONSchema): OpenAI.Chat.Completions.ResponseFormatJSONSchema {
    return {
      type: 'json_schema',
      json_schema: {
        name: 'structured_output',
        strict: true,
        schema: schema as Record<string, unknown>,
      },
    };
  }

  /**
   * Convert our message format to OpenAI's format
   */
  private formatMessages(
    systemPrompt: string,
    userPrompt: string,
    conversationHistory?: Message[]
  ): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
    const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
      { role: 'system', content: systemPrompt },
    ];

    if (conversationHistory) {
      for (const msg of conversationHistory) {
        if (msg.role === 'user') {
          messages.push({ role: 'user', content: msg.content });
        } else if (msg.role === 'assistant') {
          const assistantMsg: OpenAI.Chat.Completions.ChatCompletionAssistantMessageParam = {
            role: 'assistant',
            content: msg.content,
          };
          if (msg.toolCalls && msg.toolCalls.length > 0) {
            assistantMsg.tool_calls = msg.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function' as const,
              function: {
                name: tc.name,
                arguments: JSON.stringify(tc.arguments),
              },
            }));
          }
          messages.push(assistantMsg);
        } else if (msg.role === 'tool' && msg.toolResults) {
          for (const result of msg.toolResults) {
            messages.push({
              role: 'tool',
              tool_call_id: result.toolCallId,
              content: JSON.stringify(result.result ?? result.error),
            });
          }
        }
      }
    }

    messages.push({ role: 'user', content: userPrompt });
    return messages;
  }

  /**
   * Extract tool calls from OpenAI's response
   */
  private extractToolCalls(
    toolCalls?: OpenAI.Chat.Completions.ChatCompletionMessageToolCall[]
  ): ToolCall[] {
    if (!toolCalls) return [];
    
    return toolCalls.map((tc) => ({
      id: tc.id,
      name: tc.function.name,
      arguments: JSON.parse(tc.function.arguments),
    }));
  }

  async generateStructuredOutput(options: GenerateOptions): Promise<StructuredResult> {
    if (!this.client) {
      this.handleError(new Error('OpenAI client not initialized'), 'generateStructuredOutput');
    }

    this.logInteraction('request', {
      tools: options.tools.map((t) => t.name),
      hasOutputSchema: !!options.outputSchema,
    });

    try {
      const messages = this.formatMessages(
        options.systemPrompt,
        options.userPrompt,
        options.conversationHistory
      );

      const requestParams: OpenAI.Chat.Completions.ChatCompletionCreateParams = {
        // Note: Using gpt-4o as GPT-5.2 is fictional
        // In production, this would be the actual model string
        model: 'gpt-4o',
        messages,
        temperature: options.temperature ?? 0.7,
        max_tokens: options.maxTokens ?? 4096,
      };

      // Add tools if provided
      if (options.tools.length > 0) {
        requestParams.tools = this.formatTools(options.tools);
        requestParams.tool_choice = 'auto';
      }

      // Add structured output format if no tools (can't use both)
      if (options.tools.length === 0 && options.outputSchema) {
        requestParams.response_format = this.formatOutputSchema(options.outputSchema);
      }

      const response = await this.client!.chat.completions.create(requestParams);
      const choice = response.choices[0];
      const message = choice.message;

      // Extract tool calls
      const toolCalls = this.extractToolCalls(message.tool_calls);

      // Parse structured output if present
      let structuredOutput: unknown = undefined;
      if (message.content && options.outputSchema && options.tools.length === 0) {
        try {
          structuredOutput = JSON.parse(message.content);
        } catch {
          // Content is not JSON, leave as undefined
        }
      }

      const result: StructuredResult = {
        content: message.content ?? '',
        toolCalls,
        structuredOutput,
        usage: {
          promptTokens: response.usage?.prompt_tokens ?? 0,
          completionTokens: response.usage?.completion_tokens ?? 0,
          totalTokens: response.usage?.total_tokens ?? 0,
        },
        finishReason: this.mapFinishReason(choice.finish_reason),
      };

      this.logInteraction('response', {
        toolCallCount: toolCalls.length,
        hasStructuredOutput: !!structuredOutput,
        finishReason: result.finishReason,
      });

      return result;
    } catch (error) {
      this.handleError(error, 'generateStructuredOutput');
    }
  }

  private mapFinishReason(reason: string | null): StructuredResult['finishReason'] {
    switch (reason) {
      case 'stop':
        return 'stop';
      case 'tool_calls':
        return 'tool_calls';
      case 'length':
        return 'length';
      default:
        return 'error';
    }
  }
}

/**
 * Create a mock OpenAI adapter for testing without API keys
 */
export class MockOpenAIAdapter extends BaseLLMAdapter {
  constructor() {
    super('gpt-5.2');
  }

  isConfigured(): boolean {
    return true; // Always configured for mocking
  }

  protected formatTools(tools: ToolDefinition[]): unknown {
    return tools;
  }

  protected formatOutputSchema(schema: JSONSchema): unknown {
    return schema;
  }

  async generateStructuredOutput(options: GenerateOptions): Promise<StructuredResult> {
    this.logInteraction('request', { mock: true });

    // Simulate processing delay
    await new Promise((resolve) => setTimeout(resolve, 100));

    // Generate mock response based on input
    const mockToolCalls: ToolCall[] = [];
    
    // If tools are available and the prompt suggests tool use
    if (options.tools.length > 0 && options.userPrompt.toLowerCase().includes('create')) {
      const tool = options.tools.find((t) => t.name.includes('create'));
      if (tool) {
        mockToolCalls.push({
          id: `mock-tc-${Date.now()}`,
          name: tool.name,
          arguments: { name: 'Mock Workflow', trigger: 'task.created' },
        });
      }
    }

    const result: StructuredResult = {
      content: `[GPT-5.2 Mock] Processed: "${options.userPrompt.substring(0, 50)}..."`,
      toolCalls: mockToolCalls,
      structuredOutput: options.outputSchema ? { mock: true, model: 'gpt-5.2' } : undefined,
      usage: {
        promptTokens: 100,
        completionTokens: 50,
        totalTokens: 150,
      },
      finishReason: mockToolCalls.length > 0 ? 'tool_calls' : 'stop',
    };

    this.logInteraction('response', { mock: true });
    return result;
  }
}
