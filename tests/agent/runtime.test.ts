/**
 * Agent Runtime Tests
 * ====================
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  registerAgent,
  getAgent,
  listAgents,
  runAgentDiscussion,
  runAgentExecution,
} from '../src/agent/runtime.js';
import { initializeAdapters, LLMAdapterFactory } from '../src/adapters/index.js';
import { AgentConfig, AgentRunRequest } from '../src/types/index.js';

describe('Agent Runtime', () => {
  beforeEach(() => {
    LLMAdapterFactory.clear();
    initializeAdapters(true); // Use mocks
  });

  describe('Agent Registration', () => {
    it('should register an agent', () => {
      const config: AgentConfig = {
        name: 'test-agent',
        model: 'gpt-5.2',
        instructions: 'Test instructions',
        allowedTools: ['readTask'],
        permissions: ['read:tasks'],
      };

      registerAgent(config);
      
      const retrieved = getAgent('test-agent');
      expect(retrieved).toBeDefined();
      expect(retrieved?.name).toBe('test-agent');
    });

    it('should list all agents', () => {
      registerAgent({
        name: 'agent-1',
        model: 'gpt-5.2',
        instructions: 'Agent 1',
        allowedTools: [],
        permissions: [],
      });

      registerAgent({
        name: 'agent-2',
        model: 'claude-opus-4.6',
        instructions: 'Agent 2',
        allowedTools: [],
        permissions: [],
      });

      const agents = listAgents();
      expect(agents.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Agent Execution', () => {
    beforeEach(() => {
      registerAgent({
        name: 'workflow-agent',
        model: 'claude-opus-4.6',
        instructions: 'Create workflows',
        allowedTools: ['readTask', 'createWorkflow'],
        permissions: ['read:tasks', 'write:workflows'],
      });

      registerAgent({
        name: 'readonly-agent',
        model: 'gemini-3',
        instructions: 'Read-only agent',
        allowedTools: ['readTask'],
        permissions: ['read:tasks'],
      });
    });

    it('should run discussion phase', async () => {
      const request: AgentRunRequest = {
        agentName: 'workflow-agent',
        input: 'List all tasks',
      };

      const result = await runAgentDiscussion(request);

      expect(result.agentName).toBe('workflow-agent');
      expect(result.phase).toBe('discussion');
      expect(result.status).toBeDefined();
    });

    it('should use default model from agent config', async () => {
      const request: AgentRunRequest = {
        agentName: 'workflow-agent',
        input: 'Hello',
      };

      const result = await runAgentDiscussion(request);

      expect(result.model).toBe('claude-opus-4.6');
    });

    it('should allow model override', async () => {
      const request: AgentRunRequest = {
        agentName: 'workflow-agent',
        input: 'Hello',
        modelOverride: 'gpt-5.2',
      };

      const result = await runAgentDiscussion(request);

      expect(result.model).toBe('gpt-5.2');
    });

    it('should return error for unknown agent', async () => {
      const request: AgentRunRequest = {
        agentName: 'non-existent-agent',
        input: 'Hello',
      };

      const result = await runAgentDiscussion(request);

      expect(result.status).toBe('error');
      expect(result.error).toContain('not found');
    });

    it('should track tool calls in discussion phase', async () => {
      const request: AgentRunRequest = {
        agentName: 'workflow-agent',
        input: 'Create a new workflow for overdue tasks',
      };

      const result = await runAgentDiscussion(request);

      expect(result.toolCalls).toBeDefined();
      expect(Array.isArray(result.toolCalls)).toBe(true);
    });

    it('should require confirmation for write operations', async () => {
      const request: AgentRunRequest = {
        agentName: 'workflow-agent',
        input: 'Create a workflow',
      };

      const result = await runAgentDiscussion(request);

      // If there are tool calls that require confirmation
      if (result.toolCalls.length > 0) {
        expect(result.status).toBe('pending_confirmation');
      }
    });

    it('should execute after confirmation', async () => {
      const request: AgentRunRequest = {
        agentName: 'workflow-agent',
        input: 'Create a workflow',
      };

      const discussionResult = await runAgentDiscussion(request);

      if (discussionResult.status === 'pending_confirmation') {
        const executionResult = await runAgentExecution(
          discussionResult.runId,
          true
        );

        expect(executionResult.phase).toBe('execution');
        expect(executionResult.status).toBeDefined();
      }
    });

    it('should cancel execution when not confirmed', async () => {
      const request: AgentRunRequest = {
        agentName: 'workflow-agent',
        input: 'Create a workflow',
      };

      const discussionResult = await runAgentDiscussion(request);

      if (discussionResult.status === 'pending_confirmation') {
        const cancelResult = await runAgentExecution(
          discussionResult.runId,
          false
        );

        expect(cancelResult.phase).toBe('discussion');
        expect(cancelResult.executedTools).toHaveLength(0);
      }
    });
  });

  describe('Model Agnosticism', () => {
    beforeEach(() => {
      registerAgent({
        name: 'multi-model-agent',
        model: 'gpt-5.2',
        instructions: 'Test agent',
        allowedTools: ['readTask'],
        permissions: ['read:tasks'],
      });
    });

    it('should work with all three models', async () => {
      const models = ['gpt-5.2', 'claude-opus-4.6', 'gemini-3'] as const;

      for (const model of models) {
        const request: AgentRunRequest = {
          agentName: 'multi-model-agent',
          input: 'Hello',
          modelOverride: model,
        };

        const result = await runAgentDiscussion(request);

        expect(result.model).toBe(model);
        expect(result.status).not.toBe('error');
      }
    });

    it('should produce consistent output structure across models', async () => {
      const models = ['gpt-5.2', 'claude-opus-4.6', 'gemini-3'] as const;
      const results = [];

      for (const model of models) {
        const request: AgentRunRequest = {
          agentName: 'multi-model-agent',
          input: 'List tasks',
          modelOverride: model,
        };

        results.push(await runAgentDiscussion(request));
      }

      // All results should have the same structure
      for (const result of results) {
        expect(result).toHaveProperty('runId');
        expect(result).toHaveProperty('agentName');
        expect(result).toHaveProperty('model');
        expect(result).toHaveProperty('phase');
        expect(result).toHaveProperty('status');
        expect(result).toHaveProperty('toolCalls');
        expect(result).toHaveProperty('executedTools');
        expect(result).toHaveProperty('usage');
      }
    });
  });
});
