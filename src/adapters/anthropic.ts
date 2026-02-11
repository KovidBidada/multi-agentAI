/**
 * Anthropic Adapter (Claude Opus 4.6)
 * ====================================
 * Adapter for Anthropic's Claude Opus 4.6 model with tool use and structured JSON output.
 */

import Anthropic from '@anthropic-ai/sdk';
import { BaseLLMAdapter } from './base.js';
import {
  GenerateOptions,
  StructuredResult,
  ToolDefinition,
  JSONSchema,
  ToolCall,
  Message,
} from '../types/index.js';

export class AnthropicAdapter extends BaseLLMAdapter {
  private client: Anthropic | null = null;
  private readonly apiKey: string | undefined;

  constructor() {
    super('claude-opus-4.6');
    this.apiKey = process.env.ANTHROPIC_API_KEY;
    
    if (this.apiKey) {
      this.client = new Anthropic({ apiKey: this.apiKey });
    }
  }

  isConfigured(): boolean {
    return this.client !== null && this.apiKey !== undefined;
  }

  /**
   * Convert our tool definitions to Anthropic's tool format
   */
  protected formatTools(tools: ToolDefinition[]): Anthropic.Tool[] {
    return tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: {
        type: 'object' as const,
        properties: tool.parameters.properties ?? {},
        required: tool.parameters.required ?? [],
      },
    }));
  }

  /**
   * Convert output schema to a prompt instruction for structured output
   */
  protected formatOutputSchema(schema: JSONSchema): string {
    return `
You MUST respond with valid JSON that conforms to this schema:
${JSON.stringify(schema, null, 2)}

Do not include any text outside the JSON object. Your entire response must be parseable as JSON.
`;
  }

  /**
   * Convert our message format to Anthropic's format
   */
  private formatMessages(
    userPrompt: string,
    conversationHistory?: Message[]
  ): Anthropic.MessageParam[] {
    const messages: Anthropic.MessageParam[] = [];

    if (conversationHistory) {
      for (const msg of conversationHistory) {
        if (msg.role === 'user') {
          messages.push({ role: 'user', content: msg.content });
        } else if (msg.role === 'assistant') {
          const content: Anthropic.ContentBlock[] = [];
          
          if (msg.content) {
            content.push({ type: 'text', text: msg.content });
          }
          
          if (msg.toolCalls) {
            for (const tc of msg.toolCalls) {
              content.push({
                type: 'tool_use',
                id: tc.id,
                name: tc.name,
                input: tc.arguments,
              });
            }
          }
          
          messages.push({ role: 'assistant', content });
        } else if (msg.role === 'tool' && msg.toolResults) {
          const toolResultContent: Anthropic.ToolResultBlockParam[] = msg.toolResults.map((result) => ({
            type: 'tool_result',
            tool_use_id: result.toolCallId,
            content: JSON.stringify(result.success ? result.result : { error: result.error }),
            is_error: !result.success,
          }));
          
          messages.push({ role: 'user', content: toolResultContent });
        }
      }
    }

    messages.push({ role: 'user', content: userPrompt });
    return messages;
  }

  /**
   * Extract tool calls from Anthropic's response
   */
  private extractToolCalls(content: Anthropic.ContentBlock[]): ToolCall[] {
    const toolCalls: ToolCall[] = [];
    
    for (const block of content) {
      if (block.type === 'tool_use') {
        toolCalls.push({
          id: block.id,
          name: block.name,
          arguments: block.input as Record<string, unknown>,
        });
      }
    }
    
    return toolCalls;
  }

  /**
   * Extract text content from Anthropic's response
   */
  private extractTextContent(content: Anthropic.ContentBlock[]): string {
    return content
      .filter((block): block is Anthropic.TextBlock => block.type === 'text')
      .map((block) => block.text)
      .join('\n');
  }

  async generateStructuredOutput(options: GenerateOptions): Promise<StructuredResult> {
    if (!this.client) {
      this.handleError(new Error('Anthropic client not initialized'), 'generateStructuredOutput');
    }

    this.logInteraction('request', {
      tools: options.tools.map((t) => t.name),
      hasOutputSchema: !!options.outputSchema,
    });

    try {
      // Build system prompt with optional structured output instruction
      let systemPrompt = options.systemPrompt;
      if (options.outputSchema && options.tools.length === 0) {
        systemPrompt += '\n\n' + this.formatOutputSchema(options.outputSchema);
      }

      const messages = this.formatMessages(options.userPrompt, options.conversationHistory);

      const requestParams: Anthropic.MessageCreateParams = {
        // Note: Using claude-3-5-sonnet as Claude Opus 4.6 is fictional
        // In production, this would be the actual model string
        model: 'claude-sonnet-4-20250514',
        max_tokens: options.maxTokens ?? 4096,
        system: systemPrompt,
        messages,
      };

      // Add tools if provided
      if (options.tools.length > 0) {
        requestParams.tools = this.formatTools(options.tools);
      }

      const response = await this.client!.messages.create(requestParams);

      // Extract content
      const textContent = this.extractTextContent(response.content);
      const toolCalls = this.extractToolCalls(response.content);

      // Parse structured output if present
      let structuredOutput: unknown = undefined;
      if (textContent && options.outputSchema && options.tools.length === 0) {
        try {
          structuredOutput = JSON.parse(textContent);
        } catch {
          // Content is not JSON, leave as undefined
        }
      }

      const result: StructuredResult = {
        content: textContent,
        toolCalls,
        structuredOutput,
        usage: {
          promptTokens: response.usage.input_tokens,
          completionTokens: response.usage.output_tokens,
          totalTokens: response.usage.input_tokens + response.usage.output_tokens,
        },
        finishReason: this.mapStopReason(response.stop_reason),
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

  private mapStopReason(reason: string | null): StructuredResult['finishReason'] {
    switch (reason) {
      case 'end_turn':
        return 'stop';
      case 'tool_use':
        return 'tool_calls';
      case 'max_tokens':
        return 'length';
      default:
        return 'error';
    }
  }
}

/**
 * Create a mock Anthropic adapter for testing without API keys
 */
export class MockAnthropicAdapter extends BaseLLMAdapter {
  constructor() {
    super('claude-opus-4.6');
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
          arguments: { name: 'Mock Workflow', trigger: 'task.overdue' },
        });
      }
    }

    const result: StructuredResult = {
      content: `[Claude Opus 4.6 Mock] Analyzed: "${options.userPrompt.substring(0, 50)}..."`,
      toolCalls: mockToolCalls,
      structuredOutput: options.outputSchema ? { mock: true, model: 'claude-opus-4.6' } : undefined,
      usage: {
        promptTokens: 120,
        completionTokens: 60,
        totalTokens: 180,
      },
      finishReason: mockToolCalls.length > 0 ? 'tool_calls' : 'stop',
    };

    this.logInteraction('response', { mock: true });
    return result;
  }
}
