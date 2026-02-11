/**
 * Tool Registry & Permission Enforcement
 * =======================================
 * Central registry for all available tools with permission checking.
 */

import { v4 as uuidv4 } from 'uuid';
import {
  ToolDefinition,
  ToolPermission,
  ToolCall,
  ToolResult,
  WorkflowDefinition,
  WorkflowDefinitionSchema,
  Task,
  TaskSchema,
} from '../types/index.js';
import { logger, logSecurity, logExecution } from '../utils/logger.js';
import { safeValidate } from '../utils/validation.js';

/**
 * Tool handler function type
 */
type ToolHandler = (args: Record<string, unknown>) => Promise<unknown>;

/**
 * Registered tool with its handler
 */
interface RegisteredTool {
  definition: ToolDefinition;
  handler: ToolHandler;
}

/**
 * Tool Registry - manages all available tools and their permissions
 */
class ToolRegistryClass {
  private tools: Map<string, RegisteredTool> = new Map();

  /**
   * Register a new tool
   */
  register(definition: ToolDefinition, handler: ToolHandler): void {
    this.tools.set(definition.name, { definition, handler });
    logger.info({ tool: definition.name }, 'Tool registered');
  }

  /**
   * Get a tool definition by name
   */
  getDefinition(name: string): ToolDefinition | undefined {
    return this.tools.get(name)?.definition;
  }

  /**
   * Get all tool definitions
   */
  getAllDefinitions(): ToolDefinition[] {
    return Array.from(this.tools.values()).map((t) => t.definition);
  }

  /**
   * Get tool definitions filtered by allowed names
   */
  getFilteredDefinitions(allowedTools: string[]): ToolDefinition[] {
    return allowedTools
      .map((name) => this.getDefinition(name))
      .filter((def): def is ToolDefinition => def !== undefined);
  }

  /**
   * Check if a tool call is allowed based on permissions
   */
  checkPermissions(
    toolName: string,
    agentPermissions: ToolPermission[]
  ): { allowed: boolean; reason?: string } {
    const tool = this.tools.get(toolName);
    
    if (!tool) {
      return { allowed: false, reason: `Tool '${toolName}' does not exist` };
    }

    const missingPermissions = tool.definition.permissions.filter(
      (p) => !agentPermissions.includes(p)
    );

    if (missingPermissions.length > 0) {
      logSecurity('permission_denied', {
        tool: toolName,
        missing: missingPermissions,
        agent: agentPermissions,
      });
      return {
        allowed: false,
        reason: `Missing permissions: ${missingPermissions.join(', ')}`,
      };
    }

    return { allowed: true };
  }

  /**
   * Execute a tool call with permission checking
   */
  async execute(
    call: ToolCall,
    agentPermissions: ToolPermission[]
  ): Promise<ToolResult> {
    const tool = this.tools.get(call.name);
    
    if (!tool) {
      return {
        toolCallId: call.id,
        success: false,
        error: `Tool '${call.name}' not found`,
      };
    }

    // Check permissions
    const permCheck = this.checkPermissions(call.name, agentPermissions);
    if (!permCheck.allowed) {
      return {
        toolCallId: call.id,
        success: false,
        error: permCheck.reason,
      };
    }

    // Log execution
    logExecution('tool_call', {
      toolCallId: call.id,
      tool: call.name,
      arguments: call.arguments,
    });

    try {
      const result = await tool.handler(call.arguments);
      
      logExecution('tool_result', {
        toolCallId: call.id,
        tool: call.name,
        success: true,
      });

      return {
        toolCallId: call.id,
        success: true,
        result,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      
      logExecution('tool_error', {
        toolCallId: call.id,
        tool: call.name,
        error: message,
      });

      return {
        toolCallId: call.id,
        success: false,
        error: message,
      };
    }
  }

  /**
   * Check if a tool requires confirmation before execution
   */
  requiresConfirmation(toolName: string): boolean {
    const tool = this.tools.get(toolName);
    return tool?.definition.requiresConfirmation ?? true;
  }
}

// Singleton instance
export const ToolRegistry = new ToolRegistryClass();

// =============================================================================
// MOCK DATA STORE (In production, this would be a database)
// =============================================================================

const mockTasks: Map<string, Task> = new Map([
  ['task-1', {
    id: 'task-1',
    title: 'Review Q4 Report',
    description: 'Review and approve the Q4 financial report',
    status: 'overdue',
    priority: 'high',
    dueDate: '2024-01-15T00:00:00Z',
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2024-01-10T00:00:00Z',
  }],
  ['task-2', {
    id: 'task-2',
    title: 'Update Documentation',
    description: 'Update API documentation for v2',
    status: 'in_progress',
    priority: 'medium',
    createdAt: '2024-01-05T00:00:00Z',
    updatedAt: '2024-01-12T00:00:00Z',
  }],
]);

const mockWorkflows: Map<string, WorkflowDefinition & { id: string }> = new Map();

// =============================================================================
// TOOL DEFINITIONS & HANDLERS
// =============================================================================

/**
 * Read Task Tool
 */
ToolRegistry.register(
  {
    name: 'readTask',
    description: 'Read a task by its ID or list all tasks',
    parameters: {
      type: 'object',
      properties: {
        taskId: {
          type: 'string',
          description: 'The ID of the task to read. If not provided, returns all tasks.',
        },
      },
      required: [],
    },
    returns: {
      type: 'object',
      properties: {
        tasks: { type: 'array' },
      },
    },
    requiresConfirmation: false,
    permissions: ['read:tasks'],
  },
  async (args) => {
    const taskId = args.taskId as string | undefined;
    
    if (taskId) {
      const task = mockTasks.get(taskId);
      if (!task) {
        throw new Error(`Task '${taskId}' not found`);
      }
      return { tasks: [task] };
    }
    
    return { tasks: Array.from(mockTasks.values()) };
  }
);

/**
 * Update Task Tool
 */
ToolRegistry.register(
  {
    name: 'updateTask',
    description: 'Update a task\'s properties',
    parameters: {
      type: 'object',
      properties: {
        taskId: {
          type: 'string',
          description: 'The ID of the task to update',
        },
        updates: {
          type: 'object',
          description: 'The properties to update',
          properties: {
            title: { type: 'string' },
            description: { type: 'string' },
            status: { type: 'string', enum: ['pending', 'in_progress', 'completed', 'urgent', 'overdue'] },
            priority: { type: 'string', enum: ['low', 'medium', 'high'] },
          },
        },
      },
      required: ['taskId', 'updates'],
    },
    returns: {
      type: 'object',
      properties: {
        task: { type: 'object' },
      },
    },
    requiresConfirmation: true,
    permissions: ['write:tasks'],
  },
  async (args) => {
    const taskId = args.taskId as string;
    const updates = args.updates as Partial<Task>;
    
    const task = mockTasks.get(taskId);
    if (!task) {
      throw new Error(`Task '${taskId}' not found`);
    }
    
    const updatedTask = {
      ...task,
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    
    // Validate the updated task
    const validation = safeValidate(TaskSchema, updatedTask);
    if (!validation.valid) {
      throw new Error(`Invalid task update: ${validation.errors?.map((e) => e.message).join(', ')}`);
    }
    
    mockTasks.set(taskId, validation.data!);
    return { task: validation.data };
  }
);

/**
 * Create Workflow Tool
 */
ToolRegistry.register(
  {
    name: 'createWorkflow',
    description: 'Create a new automation workflow',
    parameters: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'The name of the workflow',
        },
        description: {
          type: 'string',
          description: 'Description of what the workflow does',
        },
        trigger: {
          type: 'string',
          description: 'The event that triggers the workflow',
          enum: ['task.created', 'task.updated', 'task.overdue', 'task.completed', 'workflow.triggered', 'schedule.cron'],
        },
        steps: {
          type: 'array',
          description: 'The steps to execute when triggered',
          items: {
            type: 'object',
            properties: {
              type: { type: 'string', enum: ['update', 'create', 'delete', 'notify', 'condition'] },
              entity: { type: 'string' },
              update: { type: 'object' },
              condition: { type: 'string' },
              message: { type: 'string' },
            },
            required: ['type', 'entity'],
          },
        },
      },
      required: ['name', 'trigger', 'steps'],
    },
    returns: {
      type: 'object',
      properties: {
        workflow: { type: 'object' },
      },
    },
    requiresConfirmation: true,
    permissions: ['write:workflows'],
  },
  async (args) => {
    const workflowInput = args as unknown as WorkflowDefinition;
    
    // Validate the workflow
    const validation = safeValidate(WorkflowDefinitionSchema, workflowInput);
    if (!validation.valid) {
      throw new Error(`Invalid workflow: ${validation.errors?.map((e) => e.message).join(', ')}`);
    }
    
    const workflow = {
      id: `wf-${uuidv4().slice(0, 8)}`,
      ...validation.data!,
    };
    
    mockWorkflows.set(workflow.id, workflow);
    
    return { workflow };
  }
);

/**
 * Read Workflow Tool
 */
ToolRegistry.register(
  {
    name: 'readWorkflow',
    description: 'Read a workflow by its ID or list all workflows',
    parameters: {
      type: 'object',
      properties: {
        workflowId: {
          type: 'string',
          description: 'The ID of the workflow to read. If not provided, returns all workflows.',
        },
      },
      required: [],
    },
    returns: {
      type: 'object',
      properties: {
        workflows: { type: 'array' },
      },
    },
    requiresConfirmation: false,
    permissions: ['read:workflows'],
  },
  async (args) => {
    const workflowId = args.workflowId as string | undefined;
    
    if (workflowId) {
      const workflow = mockWorkflows.get(workflowId);
      if (!workflow) {
        throw new Error(`Workflow '${workflowId}' not found`);
      }
      return { workflows: [workflow] };
    }
    
    return { workflows: Array.from(mockWorkflows.values()) };
  }
);

/**
 * Execute Workflow Tool
 */
ToolRegistry.register(
  {
    name: 'executeWorkflow',
    description: 'Execute a workflow manually',
    parameters: {
      type: 'object',
      properties: {
        workflowId: {
          type: 'string',
          description: 'The ID of the workflow to execute',
        },
        context: {
          type: 'object',
          description: 'Context data to pass to the workflow',
        },
      },
      required: ['workflowId'],
    },
    returns: {
      type: 'object',
      properties: {
        execution: { type: 'object' },
      },
    },
    requiresConfirmation: true,
    permissions: ['execute:workflows'],
  },
  async (args) => {
    const workflowId = args.workflowId as string;
    const context = args.context as Record<string, unknown> | undefined;
    
    const workflow = mockWorkflows.get(workflowId);
    if (!workflow) {
      throw new Error(`Workflow '${workflowId}' not found`);
    }
    
    // Simulate execution
    const execution = {
      id: `exec-${uuidv4().slice(0, 8)}`,
      workflowId,
      status: 'completed',
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      stepsExecuted: workflow.steps.length,
      context,
    };
    
    return { execution };
  }
);
