/**
 * Base LLM Adapter
 * ================
 * Abstract base class for all LLM provider adapters.
 * Provides common functionality and ensures consistent behavior across models.
 */

import {
  LLMProvider,
  ModelId,
  ModelProvider,
  ModelConfig,
  GenerateOptions,
  StructuredResult,
  ToolDefinition,
  JSONSchema,
  MODEL_REGISTRY,
} from '../types/index.js';
import { logger } from '../utils/logger.js';

/**
 * Abstract base class for LLM providers
 */
export abstract class BaseLLMAdapter implements LLMProvider {
  protected readonly config: ModelConfig;

  constructor(public readonly modelId: ModelId) {
    const config = MODEL_REGISTRY[modelId];
    if (!config) {
      throw new Error(`Unknown model: ${modelId}`);
    }
    this.config = config;
  }

  get provider(): ModelProvider {
    return this.config.provider;
  }

  getConfig(): ModelConfig {
    return { ...this.config };
  }

  abstract isConfigured(): boolean;

  abstract generateStructuredOutput(options: GenerateOptions): Promise<StructuredResult>;

  /**
   * Convert tool definitions to provider-specific format
   */
  protected abstract formatTools(tools: ToolDefinition[]): unknown;

  /**
   * Convert output schema to provider-specific format
   */
  protected abstract formatOutputSchema(schema: JSONSchema): unknown;

  /**
   * Log an LLM interaction
   */
  protected logInteraction(
    action: 'request' | 'response',
    details: Record<string, unknown>
  ): void {
    logger.info({
      provider: this.provider,
      model: this.modelId,
      action,
      ...details,
    });
  }

  /**
   * Handle errors consistently across providers
   */
  protected handleError(error: unknown, context: string): never {
    const message = error instanceof Error ? error.message : String(error);
    logger.error({
      provider: this.provider,
      model: this.modelId,
      context,
      error: message,
    });
    throw new Error(`[${this.provider}/${this.modelId}] ${context}: ${message}`);
  }
}

/**
 * Factory for creating LLM adapters
 */
export class LLMAdapterFactory {
  private static adapters: Map<ModelId, LLMProvider> = new Map();

  /**
   * Register an adapter for a specific model
   */
  static register(adapter: LLMProvider): void {
    this.adapters.set(adapter.modelId, adapter);
    logger.info({ model: adapter.modelId, provider: adapter.provider }, 'Registered LLM adapter');
  }

  /**
   * Get an adapter for a specific model
   */
  static get(modelId: ModelId): LLMProvider {
    const adapter = this.adapters.get(modelId);
    if (!adapter) {
      throw new Error(`No adapter registered for model: ${modelId}`);
    }
    if (!adapter.isConfigured()) {
      throw new Error(`Adapter for ${modelId} is not properly configured. Check API keys.`);
    }
    return adapter;
  }

  /**
   * Check if an adapter is available for a model
   */
  static has(modelId: ModelId): boolean {
    const adapter = this.adapters.get(modelId);
    return adapter !== undefined && adapter.isConfigured();
  }

  /**
   * Get all available models
   */
  static getAvailableModels(): ModelId[] {
    return Array.from(this.adapters.entries())
      .filter(([_, adapter]) => adapter.isConfigured())
      .map(([modelId, _]) => modelId);
  }

  /**
   * Clear all registered adapters (useful for testing)
   */
  static clear(): void {
    this.adapters.clear();
  }
}
