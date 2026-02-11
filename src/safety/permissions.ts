/**
 * Permission Enforcement
 * ======================
 * Centralized permission checking and enforcement for the agent runtime.
 */

import {
  ToolPermission,
  ToolCall,
  AgentConfig,
} from '../types/index.js';
import { logSecurity } from '../utils/logger.js';

/**
 * Permission check result
 */
export interface PermissionCheckResult {
  allowed: boolean;
  violations: PermissionViolation[];
}

/**
 * Details of a permission violation
 */
export interface PermissionViolation {
  toolName: string;
  toolCallId: string;
  requiredPermissions: ToolPermission[];
  missingPermissions: ToolPermission[];
  reason: string;
}

/**
 * Permission Enforcer - Validates all tool calls against agent permissions
 */
export class PermissionEnforcer {
  private readonly agentPermissions: Set<ToolPermission>;
  private readonly allowedTools: Set<string>;
  private readonly agentName: string;

  constructor(config: AgentConfig) {
    this.agentPermissions = new Set(config.permissions);
    this.allowedTools = new Set(config.allowedTools);
    this.agentName = config.name;
  }

  /**
   * Check if a specific tool is allowed for this agent
   */
  isToolAllowed(toolName: string): boolean {
    return this.allowedTools.has(toolName);
  }

  /**
   * Check if the agent has a specific permission
   */
  hasPermission(permission: ToolPermission): boolean {
    return this.agentPermissions.has(permission);
  }

  /**
   * Check if the agent has all required permissions
   */
  hasAllPermissions(required: ToolPermission[]): boolean {
    return required.every((p) => this.agentPermissions.has(p));
  }

  /**
   * Get missing permissions from a required set
   */
  getMissingPermissions(required: ToolPermission[]): ToolPermission[] {
    return required.filter((p) => !this.agentPermissions.has(p));
  }

  /**
   * Validate a tool call against agent permissions
   */
  validateToolCall(
    call: ToolCall,
    toolPermissions: ToolPermission[]
  ): PermissionCheckResult {
    const violations: PermissionViolation[] = [];

    // Check if tool is in allowed list
    if (!this.isToolAllowed(call.name)) {
      violations.push({
        toolName: call.name,
        toolCallId: call.id,
        requiredPermissions: [],
        missingPermissions: [],
        reason: `Tool '${call.name}' is not in the allowed tools list for agent '${this.agentName}'`,
      });

      logSecurity('tool_not_allowed', {
        agent: this.agentName,
        tool: call.name,
        allowedTools: Array.from(this.allowedTools),
      });
    }

    // Check permissions
    const missingPermissions = this.getMissingPermissions(toolPermissions);
    if (missingPermissions.length > 0) {
      violations.push({
        toolName: call.name,
        toolCallId: call.id,
        requiredPermissions: toolPermissions,
        missingPermissions,
        reason: `Agent '${this.agentName}' is missing permissions: ${missingPermissions.join(', ')}`,
      });

      logSecurity('permission_denied', {
        agent: this.agentName,
        tool: call.name,
        required: toolPermissions,
        missing: missingPermissions,
      });
    }

    return {
      allowed: violations.length === 0,
      violations,
    };
  }

  /**
   * Validate multiple tool calls
   */
  validateToolCalls(
    calls: ToolCall[],
    getToolPermissions: (toolName: string) => ToolPermission[]
  ): PermissionCheckResult {
    const allViolations: PermissionViolation[] = [];

    for (const call of calls) {
      const permissions = getToolPermissions(call.name);
      const result = this.validateToolCall(call, permissions);
      allViolations.push(...result.violations);
    }

    return {
      allowed: allViolations.length === 0,
      violations: allViolations,
    };
  }

  /**
   * Get a summary of agent permissions
   */
  getPermissionSummary(): {
    agent: string;
    permissions: ToolPermission[];
    allowedTools: string[];
  } {
    return {
      agent: this.agentName,
      permissions: Array.from(this.agentPermissions),
      allowedTools: Array.from(this.allowedTools),
    };
  }
}

/**
 * Pre-defined permission sets for common agent types
 */
export const PERMISSION_PRESETS: Record<string, ToolPermission[]> = {
  // Read-only agent - can only read data
  readonly: ['read:tasks', 'read:workflows', 'read:entities'],
  
  // Task manager - can read and write tasks
  taskManager: ['read:tasks', 'write:tasks', 'read:entities'],
  
  // Workflow builder - can create and manage workflows
  workflowBuilder: ['read:workflows', 'write:workflows', 'read:tasks', 'read:entities'],
  
  // Full access - all permissions (use with caution)
  fullAccess: [
    'read:tasks',
    'write:tasks',
    'read:workflows',
    'write:workflows',
    'read:entities',
    'write:entities',
    'execute:workflows',
  ],
};

/**
 * Create a permission enforcer with a preset
 */
export function createEnforcerWithPreset(
  agentName: string,
  preset: keyof typeof PERMISSION_PRESETS,
  allowedTools: string[]
): PermissionEnforcer {
  return new PermissionEnforcer({
    name: agentName,
    model: 'gpt-5.2', // Default, will be overridden
    instructions: '',
    allowedTools,
    permissions: PERMISSION_PRESETS[preset],
  });
}
