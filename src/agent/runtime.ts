/**
 * Agent Runtime
 * =============
 * The core agent execution engine - model-agnostic and safety-first.
 */

import { v4 as uuidv4 } from 'uuid';
import {
  AgentConfig,
  AgentRunRequest,
  AgentRunResponse,
  ModelId,
  ToolCall,
  ToolResult,
  Message,
  GenerateOptions,
  StructuredResult,
} from '../types/index.js';
import { LLMAdapterFactory } from '../adapters/index.js';
import { ToolRegistry } from './tools.js';
import { PhaseManager, createConfirmationSummary } from '../safety/phases.js';
import { PermissionEnforcer } from '../safety/permissions.js';
import { logger, logExecution } from '../utils/logger.js';
import { zodToJSONSchema, safeValidate } from '../utils/validation.js';

/**
 * Agent configuration store
 */
const agentConfigs: Map<string, AgentConfig> = new Map();

/**
 * Active agent runs
 */
const activeRuns: Map<string, {
  phaseManager: PhaseManager;
  enforcer: PermissionEnforcer;
  config: AgentConfig;
  currentModel: ModelId;
}> = new Map();

/**
 * Register an agent configuration
 */
export function registerAgent(config: AgentConfig): void {
  agentConfigs.set(config.name, config);
  logger.info({ agent: config.name, model: config.model }, 'Agent registered');
}

/**
 * Get an agent configuration
 */
export function getAgent(name: string): AgentConfig | undefined {
  return agentConfigs.get(name);
}

/**
 * List all registered agents
 */
export function listAgents(): AgentConfig[] {
  return Array.from(agentConfigs.values());
}

/**
 * Build the system prompt for an agent
 */
function buildSystemPrompt(config: AgentConfig): string {
  return `You are an AI agent named "${config.name}".

${config.instructions}

IMPORTANT RULES:
1. You can ONLY use the tools that have been explicitly provided to you.
2. You must NEVER attempt to access data or perform actions outside your allowed tools.
3. All your outputs must be structured and valid JSON when requested.
4. You are currently in DISCUSSION mode - you can propose actions but they won't be executed until confirmed.

Available tools: ${config.allowedTools.join(', ')}

When proposing actions, clearly explain what you intend to do before using any tools.`;
}

/**
 * Execute an agent run - Discussion Phase
 */
export async function runAgentDiscussion(
  request: AgentRunRequest
): Promise<AgentRunResponse> {
  const runId = uuidv4();
  
  // Get agent config
  const config = agentConfigs.get(request.agentName);
  if (!config) {
    return {
      runId,
      agentName: request.agentName,
      model: request.modelOverride ?? 'gpt-5.2',
      phase: 'discussion',
      status: 'error',
      toolCalls: [],
      executedTools: [],
      error: `Agent '${request.agentName}' not found`,
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };
  }

  // Determine which model to use
  const modelId = request.modelOverride ?? config.model;
  
  // Get the LLM adapter
  let adapter;
  try {
    adapter = LLMAdapterFactory.get(modelId);
  } catch (error) {
    return {
      runId,
      agentName: request.agentName,
      model: modelId,
      phase: 'discussion',
      status: 'error',
      toolCalls: [],
      executedTools: [],
      error: error instanceof Error ? error.message : 'Failed to get LLM adapter',
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };
  }

  // Initialize phase manager and permission enforcer
  const phaseManager = new PhaseManager(config.name, runId);
  const enforcer = new PermissionEnforcer(config);

  // Store active run
  activeRuns.set(runId, {
    phaseManager,
    enforcer,
    config,
    currentModel: modelId,
  });

  logExecution('agent_run_started', {
    runId,
    agent: config.name,
    model: modelId,
    phase: 'discussion',
  });

  try {
    // Get allowed tools
    const tools = ToolRegistry.getFilteredDefinitions(config.allowedTools);

    // Build generation options
    const options: GenerateOptions = {
      systemPrompt: buildSystemPrompt(config),
      userPrompt: request.input,
      tools,
      outputSchema: config.outputSchema 
        ? zodToJSONSchema(config.outputSchema)
        : { type: 'object', properties: {} },
      temperature: config.temperature ?? 0.7,
      maxTokens: 4096,
    };

    // Call the LLM
    const result = await adapter.generateStructuredOutput(options);

    // Process tool calls
    if (result.toolCalls.length > 0) {
      // Validate permissions for each tool call
      const toolPermissions = (toolName: string) => 
        ToolRegistry.getDefinition(toolName)?.permissions ?? [];
      
      const permCheck = enforcer.validateToolCalls(result.toolCalls, toolPermissions);
      
      if (!permCheck.allowed) {
        return {
          runId,
          agentName: config.name,
          model: modelId,
          phase: 'discussion',
          status: 'error',
          toolCalls: result.toolCalls,
          executedTools: [],
          error: `Permission violations: ${permCheck.violations.map(v => v.reason).join('; ')}`,
          usage: result.usage,
        };
      }

      // Queue tool calls for later execution
      phaseManager.queueToolCalls(result.toolCalls);
    }

    // Set proposed output if present
    if (result.structuredOutput) {
      phaseManager.setProposedOutput(result.structuredOutput);
    }

    // Check if confirmation is needed
    const needsConfirmation = result.toolCalls.some(
      (tc) => ToolRegistry.requiresConfirmation(tc.name)
    );

    logExecution('discussion_completed', {
      runId,
      agent: config.name,
      toolCallsProposed: result.toolCalls.length,
      needsConfirmation,
    });

    return {
      runId,
      agentName: config.name,
      model: modelId,
      phase: 'discussion',
      status: needsConfirmation ? 'pending_confirmation' : 'completed',
      proposedOutput: result.structuredOutput,
      toolCalls: result.toolCalls,
      executedTools: [],
      usage: result.usage,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    
    logExecution('agent_run_error', {
      runId,
      agent: config.name,
      error: message,
    });

    return {
      runId,
      agentName: config.name,
      model: modelId,
      phase: 'discussion',
      status: 'error',
      toolCalls: [],
      executedTools: [],
      error: message,
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };
  }
}

/**
 * Execute an agent run - Execution Phase (requires confirmation)
 */
export async function runAgentExecution(
  runId: string,
  confirmed: boolean
): Promise<AgentRunResponse> {
  const run = activeRuns.get(runId);
  
  if (!run) {
    return {
      runId,
      agentName: 'unknown',
      model: 'gpt-5.2',
      phase: 'execution',
      status: 'error',
      toolCalls: [],
      executedTools: [],
      error: `Run '${runId}' not found or expired`,
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };
  }

  const { phaseManager, enforcer, config, currentModel } = run;

  if (!confirmed) {
    // User cancelled
    activeRuns.delete(runId);
    
    return {
      runId,
      agentName: config.name,
      model: currentModel,
      phase: 'discussion',
      status: 'completed',
      proposedOutput: phaseManager.getState().proposedOutput,
      toolCalls: phaseManager.getPendingToolCalls(),
      executedTools: [],
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };
  }

  try {
    // Transition to execution phase
    phaseManager.transitionToExecution(true);

    const executedTools: ToolResult[] = [];
    const pendingCalls = phaseManager.getPendingToolCalls();

    // Execute each tool call
    for (const call of pendingCalls) {
      const result = await ToolRegistry.execute(call, config.permissions);
      phaseManager.recordToolResult(result);
      executedTools.push(result);
    }

    // Finalize output
    const state = phaseManager.getState();
    phaseManager.finalizeOutput(state.proposedOutput);

    // Clean up
    activeRuns.delete(runId);

    logExecution('execution_completed', {
      runId,
      agent: config.name,
      toolsExecuted: executedTools.length,
      allSucceeded: executedTools.every((t) => t.success),
    });

    return {
      runId,
      agentName: config.name,
      model: currentModel,
      phase: 'execution',
      status: 'completed',
      proposedOutput: state.proposedOutput,
      finalOutput: state.proposedOutput,
      toolCalls: pendingCalls,
      executedTools,
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    
    activeRuns.delete(runId);

    return {
      runId,
      agentName: config.name,
      model: currentModel,
      phase: 'execution',
      status: 'error',
      toolCalls: phaseManager.getPendingToolCalls(),
      executedTools: phaseManager.getState().executedToolCalls,
      error: message,
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };
  }
}

/**
 * Combined run that handles both phases
 */
export async function runAgent(
  request: AgentRunRequest
): Promise<AgentRunResponse> {
  // First, run discussion phase
  const discussionResult = await runAgentDiscussion(request);
  
  if (discussionResult.status === 'error') {
    return discussionResult;
  }

  // If no confirmation needed or auto-confirm is set
  if (discussionResult.status === 'completed' || request.confirmExecution) {
    if (discussionResult.toolCalls.length > 0) {
      return runAgentExecution(discussionResult.runId, request.confirmExecution ?? false);
    }
  }

  return discussionResult;
}

/**
 * Get pending confirmation summary for a run
 */
export function getConfirmationSummary(runId: string): string | null {
  const run = activeRuns.get(runId);
  if (!run) return null;

  const state = run.phaseManager.getState();
  return createConfirmationSummary(
    run.phaseManager.getPendingToolCalls(),
    state.proposedOutput
  );
}

/**
 * Cancel an active run
 */
export function cancelRun(runId: string): boolean {
  return activeRuns.delete(runId);
}

/**
 * Get active runs count
 */
export function getActiveRunsCount(): number {
  return activeRuns.size;
}
