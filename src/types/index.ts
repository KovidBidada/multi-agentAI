/**
 * Core Types for Multi-AgentAI Runtime
 * =====================================
 * This file defines all the fundamental types used across the agent runtime.
 */

import { z } from 'zod';

// =============================================================================
// MODEL TYPES
// =============================================================================

/**
 * Supported AI models in the runtime
 */
export type ModelId = 'gpt-5.2' | 'claude-opus-4.6' | 'gemini-3';

export type ModelProvider = 'openai' | 'anthropic' | 'google';

export interface ModelConfig {
  id: ModelId;
  provider: ModelProvider;
  displayName: string;
  maxTokens: number;
  supportsToolCalling: boolean;
  supportsStructuredOutput: boolean;
}

export const MODEL_REGISTRY: Record<ModelId, ModelConfig> = {
  'gpt-5.2': {
    id: 'gpt-5.2',
    provider: 'openai',
    displayName: 'GPT-5.2',
    maxTokens: 128000,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
  },
  'claude-opus-4.6': {
    id: 'claude-opus-4.6',
    provider: 'anthropic',
    displayName: 'Claude Opus 4.6',
    maxTokens: 200000,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
  },
  'gemini-3': {
    id: 'gemini-3',
    provider: 'google',
    displayName: 'Gemini 3',
    maxTokens: 1000000,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
  },
};

// =============================================================================
// TOOL TYPES
// =============================================================================

/**
 * JSON Schema type for tool parameters and outputs
 */
export interface JSONSchema {
  type: string;
  properties?: Record<string, JSONSchema>;
  required?: string[];
  items?: JSONSchema;
  description?: string;
  enum?: string[];
  default?: unknown;
  additionalProperties?: boolean | JSONSchema;
}

/**
 * Tool definition that agents can call
 */
export interface ToolDefinition {
  name: string;
  description: string;
  parameters: JSONSchema;
  returns: JSONSchema;
  requiresConfirmation: boolean;
  permissions: ToolPermission[];
}

/**
 * Permission levels for tools
 */
export type ToolPermission = 
  | 'read:tasks'
  | 'write:tasks'
  | 'read:workflows'
  | 'write:workflows'
  | 'read:entities'
  | 'write:entities'
  | 'execute:workflows';

/**
 * Tool call request from the LLM
 */
export interface ToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

/**
 * Result of a tool execution
 */
export interface ToolResult {
  toolCallId: string;
  success: boolean;
  result?: unknown;
  error?: string;
}

// =============================================================================
// AGENT TYPES
// =============================================================================

/**
 * Agent configuration
 */
export interface AgentConfig {
  name: string;
  model: ModelId;
  instructions: string;
  allowedTools: string[];
  permissions: ToolPermission[];
  outputSchema?: z.ZodSchema;
  maxIterations?: number;
  temperature?: number;
}

/**
 * Agent execution phase
 */
export type ExecutionPhase = 'discussion' | 'execution';

/**
 * Agent execution state
 */
export interface AgentState {
  phase: ExecutionPhase;
  conversationHistory: Message[];
  pendingToolCalls: ToolCall[];
  executedToolCalls: ToolResult[];
  proposedOutput?: unknown;
  finalOutput?: unknown;
}

// =============================================================================
// MESSAGE TYPES
// =============================================================================

export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface Message {
  role: MessageRole;
  content: string;
  toolCalls?: ToolCall[];
  toolResults?: ToolResult[];
}

// =============================================================================
// LLM PROVIDER TYPES
// =============================================================================

/**
 * Options for generating structured output from an LLM
 */
export interface GenerateOptions {
  systemPrompt: string;
  userPrompt: string;
  tools: ToolDefinition[];
  outputSchema: JSONSchema;
  conversationHistory?: Message[];
  temperature?: number;
  maxTokens?: number;
}

/**
 * Structured result from an LLM call
 */
export interface StructuredResult {
  content: string;
  toolCalls: ToolCall[];
  structuredOutput?: unknown;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  finishReason: 'stop' | 'tool_calls' | 'length' | 'error';
}

/**
 * Unified LLM Provider Interface
 * All model adapters must implement this interface
 */
export interface LLMProvider {
  readonly modelId: ModelId;
  readonly provider: ModelProvider;
  
  /**
   * Generate structured output with optional tool calling
   */
  generateStructuredOutput(options: GenerateOptions): Promise<StructuredResult>;
  
  /**
   * Check if the provider is properly configured
   */
  isConfigured(): boolean;
  
  /**
   * Get the provider's configuration
   */
  getConfig(): ModelConfig;
}

// =============================================================================
// RUNTIME TYPES
// =============================================================================

/**
 * Agent run request
 */
export interface AgentRunRequest {
  agentName: string;
  input: string;
  modelOverride?: ModelId;
  phase?: ExecutionPhase;
  confirmExecution?: boolean;
}

/**
 * Agent run response
 */
export interface AgentRunResponse {
  runId: string;
  agentName: string;
  model: ModelId;
  phase: ExecutionPhase;
  status: 'pending_confirmation' | 'completed' | 'error';
  proposedOutput?: unknown;
  finalOutput?: unknown;
  toolCalls: ToolCall[];
  executedTools: ToolResult[];
  error?: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
}

/**
 * Execution log entry
 */
export interface ExecutionLog {
  timestamp: Date;
  runId: string;
  agentName: string;
  model: ModelId;
  phase: ExecutionPhase;
  action: 'tool_call' | 'tool_result' | 'output_generated' | 'output_validated' | 'execution_confirmed';
  details: Record<string, unknown>;
}

// =============================================================================
// VALIDATION TYPES
// =============================================================================

export interface ValidationResult<T = unknown> {
  valid: boolean;
  data?: T;
  errors?: ValidationError[];
}

export interface ValidationError {
  path: string;
  message: string;
  code: string;
}

// =============================================================================
// WORKFLOW TYPES (Domain-specific for Onebeam)
// =============================================================================

export const WorkflowTriggerSchema = z.enum([
  'task.created',
  'task.updated',
  'task.overdue',
  'task.completed',
  'workflow.triggered',
  'schedule.cron',
]);

export type WorkflowTrigger = z.infer<typeof WorkflowTriggerSchema>;

export const WorkflowStepSchema = z.object({
  type: z.enum(['update', 'create', 'delete', 'notify', 'condition']),
  entity: z.string(),
  condition: z.string().optional(),
  update: z.record(z.unknown()).optional(),
  create: z.record(z.unknown()).optional(),
  message: z.string().optional(),
});

export type WorkflowStep = z.infer<typeof WorkflowStepSchema>;

export const WorkflowDefinitionSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().optional(),
  trigger: WorkflowTriggerSchema,
  steps: z.array(WorkflowStepSchema).min(1),
  enabled: z.boolean().default(true),
});

export type WorkflowDefinition = z.infer<typeof WorkflowDefinitionSchema>;

export const TaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().optional(),
  status: z.enum(['pending', 'in_progress', 'completed', 'urgent', 'overdue']),
  priority: z.enum(['low', 'medium', 'high']).default('medium'),
  dueDate: z.string().datetime().optional(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});

export type Task = z.infer<typeof TaskSchema>;
