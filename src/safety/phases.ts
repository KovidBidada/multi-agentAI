/**
 * Execution Phases - Safety Layer
 * ================================
 * Implements the Discussion vs Execution phase separation for safe AI operations.
 */

import { v4 as uuidv4 } from 'uuid';
import {
  ExecutionPhase,
  AgentState,
  ToolCall,
  ToolResult,
  Message,
  ExecutionLog,
} from '../types/index.js';
import { logger, logExecution, logSecurity } from '../utils/logger.js';

/**
 * Phase Manager - Controls the execution phase state machine
 */
export class PhaseManager {
  private state: AgentState;
  private executionLogs: ExecutionLog[] = [];
  private readonly runId: string;
  private readonly agentName: string;

  constructor(agentName: string, runId?: string) {
    this.agentName = agentName;
    this.runId = runId ?? uuidv4();
    this.state = {
      phase: 'discussion',
      conversationHistory: [],
      pendingToolCalls: [],
      executedToolCalls: [],
    };
  }

  /**
   * Get current phase
   */
  get currentPhase(): ExecutionPhase {
    return this.state.phase;
  }

  /**
   * Get the run ID
   */
  getRunId(): string {
    return this.runId;
  }

  /**
   * Get current state
   */
  getState(): Readonly<AgentState> {
    return { ...this.state };
  }

  /**
   * Get execution logs
   */
  getLogs(): ExecutionLog[] {
    return [...this.executionLogs];
  }

  /**
   * Check if the current phase allows an action
   */
  canPerformAction(action: 'reason' | 'propose' | 'execute' | 'write'): boolean {
    const discussionActions = ['reason', 'propose'];
    const executionActions = ['execute', 'write'];

    if (this.state.phase === 'discussion') {
      return discussionActions.includes(action);
    } else {
      return executionActions.includes(action);
    }
  }

  /**
   * Add a message to conversation history
   */
  addMessage(message: Message): void {
    this.state.conversationHistory.push(message);
  }

  /**
   * Queue tool calls for pending execution
   */
  queueToolCalls(toolCalls: ToolCall[]): void {
    if (this.state.phase !== 'discussion') {
      logSecurity('phase_violation', {
        runId: this.runId,
        agent: this.agentName,
        action: 'queue_tool_calls',
        currentPhase: this.state.phase,
      });
      throw new Error('Can only queue tool calls during discussion phase');
    }

    this.state.pendingToolCalls.push(...toolCalls);
    
    this.log('tool_call', {
      action: 'queued',
      toolCalls: toolCalls.map((tc) => ({ id: tc.id, name: tc.name })),
    });
  }

  /**
   * Set proposed output (during discussion phase)
   */
  setProposedOutput(output: unknown): void {
    if (this.state.phase !== 'discussion') {
      throw new Error('Can only set proposed output during discussion phase');
    }

    this.state.proposedOutput = output;
    
    this.log('output_generated', {
      action: 'proposed',
      hasOutput: !!output,
    });
  }

  /**
   * Transition to execution phase (requires confirmation)
   */
  transitionToExecution(confirmed: boolean): void {
    if (!confirmed) {
      logSecurity('execution_rejected', {
        runId: this.runId,
        agent: this.agentName,
        reason: 'User did not confirm',
      });
      throw new Error('Execution requires explicit confirmation');
    }

    if (this.state.phase !== 'discussion') {
      throw new Error('Can only transition to execution from discussion phase');
    }

    this.state.phase = 'execution';
    
    this.log('execution_confirmed', {
      pendingToolCalls: this.state.pendingToolCalls.length,
      hasProposedOutput: !!this.state.proposedOutput,
    });

    logExecution('phase_transition', {
      runId: this.runId,
      agent: this.agentName,
      from: 'discussion',
      to: 'execution',
    });
  }

  /**
   * Record a tool execution result
   */
  recordToolResult(result: ToolResult): void {
    if (this.state.phase !== 'execution') {
      logSecurity('phase_violation', {
        runId: this.runId,
        agent: this.agentName,
        action: 'record_tool_result',
        currentPhase: this.state.phase,
      });
      throw new Error('Can only record tool results during execution phase');
    }

    this.state.executedToolCalls.push(result);
    
    // Remove from pending
    this.state.pendingToolCalls = this.state.pendingToolCalls.filter(
      (tc) => tc.id !== result.toolCallId
    );

    this.log('tool_result', {
      toolCallId: result.toolCallId,
      success: result.success,
    });
  }

  /**
   * Finalize the output after execution
   */
  finalizeOutput(output: unknown): void {
    if (this.state.phase !== 'execution') {
      throw new Error('Can only finalize output during execution phase');
    }

    this.state.finalOutput = output;
    
    this.log('output_validated', {
      hasOutput: !!output,
      matchesProposed: JSON.stringify(output) === JSON.stringify(this.state.proposedOutput),
    });
  }

  /**
   * Reset state for a new run
   */
  reset(): void {
    this.state = {
      phase: 'discussion',
      conversationHistory: [],
      pendingToolCalls: [],
      executedToolCalls: [],
    };
    this.executionLogs = [];
  }

  /**
   * Check if there are pending tool calls that need confirmation
   */
  hasPendingToolCalls(): boolean {
    return this.state.pendingToolCalls.length > 0;
  }

  /**
   * Get pending tool calls
   */
  getPendingToolCalls(): ToolCall[] {
    return [...this.state.pendingToolCalls];
  }

  /**
   * Get tool calls that require confirmation
   */
  getToolCallsRequiringConfirmation(
    requiresConfirmation: (toolName: string) => boolean
  ): ToolCall[] {
    return this.state.pendingToolCalls.filter((tc) => requiresConfirmation(tc.name));
  }

  /**
   * Get read-only tool calls (don't require confirmation)
   */
  getReadOnlyToolCalls(
    requiresConfirmation: (toolName: string) => boolean
  ): ToolCall[] {
    return this.state.pendingToolCalls.filter((tc) => !requiresConfirmation(tc.name));
  }

  /**
   * Log an execution event
   */
  private log(action: ExecutionLog['action'], details: Record<string, unknown>): void {
    const entry: ExecutionLog = {
      timestamp: new Date(),
      runId: this.runId,
      agentName: this.agentName,
      model: 'gpt-5.2', // Will be set properly by runtime
      phase: this.state.phase,
      action,
      details,
    };

    this.executionLogs.push(entry);

    logger.debug({
      ...entry,
      timestamp: entry.timestamp.toISOString(),
    });
  }
}

/**
 * Create a summary of pending actions for user confirmation
 */
export function createConfirmationSummary(
  pendingToolCalls: ToolCall[],
  proposedOutput: unknown
): string {
  const lines: string[] = ['=== Pending Actions (Require Confirmation) ==='];
  
  if (pendingToolCalls.length > 0) {
    lines.push('\nTool Calls:');
    for (const tc of pendingToolCalls) {
      lines.push(`  - ${tc.name}(${JSON.stringify(tc.arguments)})`);
    }
  }
  
  if (proposedOutput) {
    lines.push('\nProposed Output:');
    lines.push(JSON.stringify(proposedOutput, null, 2));
  }
  
  lines.push('\n=== End of Pending Actions ===');
  
  return lines.join('\n');
}
