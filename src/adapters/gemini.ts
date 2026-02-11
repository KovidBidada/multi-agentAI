/**
 * Google Gemini Adapter (Gemini 3)
 * =================================
 * Adapter for Google's Gemini 3 model with function calling and structured JSON output.
 */

import { GoogleGenerativeAI } from '@google/generative-ai';
import { BaseLLMAdapter } from './base.js';
import {
  GenerateOptions,
  StructuredResult,
  ToolDefinition,
  JSONSchema,
  ToolCall,
  Message,
} from '../types/index.js';

export class GeminiAdapter extends BaseLLMAdapter {
  private client: GoogleGenerativeAI | null = null;
  private readonly apiKey: string | undefined;

  constructor() {
    // Use 'gemini-3' to match MODEL_REGISTRY
    super('gemini-3');
    this.apiKey = process.env.GOOGLE_API_KEY;

    if (this.apiKey) {
      this.client = new GoogleGenerativeAI(this.apiKey);
    }
  }

  isConfigured(): boolean {
    return this.client !== null && this.apiKey !== undefined;
  }

  /**
   * Convert our tool definitions to Gemini function declarations
   */
  protected formatTools(tools: ToolDefinition[]): unknown {
    return {
      functionDeclarations: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: {
          type: "object",
          properties: this.convertSchemaProperties(tool.parameters.properties ?? {}),
          required: tool.parameters.required ?? [],
        },
      })),
    };
  }

  /**
   * Convert JSON Schema properties to Gemini format
   */
  private convertSchemaProperties(
    properties: Record<string, JSONSchema>
  ): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(properties)) {
      result[key] = {
        type: value.type ?? "string",
        description: value.description ?? "",
        ...(value.enum && { enum: value.enum }),
        ...(value.items && {
          items: { type: value.items.type ?? "string" },
        }),
      };
    }

    return result;
  }

  /**
   * Convert output schema to Gemini response schema format
   */
  protected formatOutputSchema(schema: JSONSchema): unknown {
    return {
      type: "object",
      properties: this.convertSchemaProperties(schema.properties ?? {}),
      required: schema.required ?? [],
    };
  }

  /**
   * Convert messages to Gemini chat format
   */
  private formatMessages(
    systemPrompt: string,
    userPrompt: string,
    conversationHistory?: Message[]
  ): { history: unknown[]; systemInstruction: string } {
    const history: unknown[] = [];

    if (conversationHistory) {
      for (const msg of conversationHistory) {
        if (msg.role === 'user') {
          history.push({
            role: 'user',
            parts: [{ text: msg.content }],
          });
        } else if (msg.role === 'assistant') {
          const parts: unknown[] = [];

          if (msg.content) {
            parts.push({ text: msg.content });
          }

          if (msg.toolCalls) {
            for (const tc of msg.toolCalls) {
              parts.push({
                functionCall: {
                  name: tc.name,
                  args: tc.arguments,
                },
              });
            }
          }

          history.push({ role: 'model', parts });
        } else if (msg.role === 'tool' && msg.toolResults) {
          const parts = msg.toolResults.map((result) => ({
            functionResponse: {
              name: result.toolCallId.split('-')[0],
              response: result.success
                ? result.result
                : { error: result.error },
            },
          }));

          history.push({ role: 'function', parts });
        }
      }
    }

    return { history, systemInstruction: systemPrompt };
  }

  private extractToolCalls(response: unknown): ToolCall[] {
    const toolCalls: ToolCall[] = [];

    const resp = response as {
      candidates?: Array<{ content?: { parts?: unknown[] } }>;
    };

    const parts = resp.candidates?.[0]?.content?.parts ?? [];

    for (const part of parts) {
      const p = part as {
        functionCall?: { name: string; args: Record<string, unknown> };
      };

      if (p.functionCall) {
        toolCalls.push({
          id: `gemini-tc-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          name: p.functionCall.name,
          arguments: p.functionCall.args,
        });
      }
    }

    return toolCalls;
  }

  private extractTextContent(response: unknown): string {
    const resp = response as {
      candidates?: Array<{ content?: { parts?: unknown[] } }>;
    };

    const parts = resp.candidates?.[0]?.content?.parts ?? [];

    return parts
      .filter((p): p is { text: string } =>
        typeof (p as { text?: string }).text === 'string'
      )
      .map((p) => p.text)
      .join('\n');
  }

  async generateStructuredOutput(
    options: GenerateOptions
  ): Promise<StructuredResult> {
    if (!this.client) {
      this.handleError(
        new Error('Gemini client not initialized'),
        'generateStructuredOutput'
      );
    }

    this.logInteraction('request', {
      tools: options.tools.map((t) => t.name),
      hasOutputSchema: !!options.outputSchema,
    });

    try {
      // Note: Using gemini-1.5-pro as Gemini 3 is fictional
      // In production, this would be the actual model string
      const model = this.client!.getGenerativeModel({
        model: 'gemini-1.5-pro',
        systemInstruction: options.systemPrompt,
      });

      const generationConfig: Record<string, unknown> = {
        temperature: options.temperature ?? 0.7,
        maxOutputTokens: options.maxTokens ?? 4096,
      };

      if (options.outputSchema && options.tools.length === 0) {
        generationConfig.responseMimeType = 'application/json';
        generationConfig.responseSchema =
          this.formatOutputSchema(options.outputSchema);
      }

      const { history } = this.formatMessages(
        options.systemPrompt,
        options.userPrompt,
        options.conversationHistory
      );

      const chat = model.startChat({
        history: history as Parameters<typeof model.startChat>[0]['history'],
        generationConfig,
        tools:
          options.tools.length > 0
            ? [this.formatTools(options.tools)]
            : undefined,
      } as Parameters<typeof model.startChat>[0]);

      const response = await chat.sendMessage(options.userPrompt);
      const responseData = response.response;

      const textContent = this.extractTextContent(responseData);
      const toolCalls = this.extractToolCalls(responseData);

      let structuredOutput: unknown = undefined;

      if (textContent && options.outputSchema && options.tools.length === 0) {
        try {
          structuredOutput = JSON.parse(textContent);
        } catch {
          // Ignore parse errors
        }
      }

      const usageMetadata = responseData.usageMetadata;

      const result: StructuredResult = {
        content: textContent,
        toolCalls,
        structuredOutput,
        usage: {
          promptTokens: usageMetadata?.promptTokenCount ?? 0,
          completionTokens: usageMetadata?.candidatesTokenCount ?? 0,
          totalTokens: usageMetadata?.totalTokenCount ?? 0,
        },
        finishReason: toolCalls.length > 0 ? 'tool_calls' : 'stop',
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
}

/**
 * Mock Gemini Adapter for testing without API keys
 */
export class MockGeminiAdapter extends BaseLLMAdapter {
  constructor() {
    // Use 'gemini-3' to match MODEL_REGISTRY
    super('gemini-3');
  }

  isConfigured(): boolean {
    return true;
  }

  protected formatTools(tools: ToolDefinition[]): unknown {
    return tools;
  }

  protected formatOutputSchema(schema: JSONSchema): unknown {
    return schema;
  }

  async generateStructuredOutput(
    options: GenerateOptions
  ): Promise<StructuredResult> {
    this.logInteraction('request', { mock: true });

    // Simulate processing delay
    await new Promise((resolve) => setTimeout(resolve, 100));

    const mockToolCalls: ToolCall[] = [];

    if (
      options.tools.length > 0 &&
      options.userPrompt.toLowerCase().includes('create')
    ) {
      const tool = options.tools.find((t) => t.name.includes('create'));

      if (tool) {
        mockToolCalls.push({
          id: `mock-tc-${Date.now()}`,
          name: tool.name,
          arguments: {
            name: 'Mock Workflow',
            trigger: 'task.completed',
          },
        });
      }
    }

    const result: StructuredResult = {
      content: `[Gemini 3 Mock] Understood: "${options.userPrompt.substring(0, 50)}..."`,
      toolCalls: mockToolCalls,
      structuredOutput: options.outputSchema
        ? { mock: true, model: 'gemini-3' }
        : undefined,
      usage: {
        promptTokens: 80,
        completionTokens: 40,
        totalTokens: 120,
      },
      finishReason: mockToolCalls.length > 0 ? 'tool_calls' : 'stop',
    };

    this.logInteraction('response', { mock: true });
    return result;
  }
}