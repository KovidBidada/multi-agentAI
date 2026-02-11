/**
 * Safety Layer Tests
 * ==================
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { PhaseManager } from '../src/safety/phases.js';
import { PermissionEnforcer, PERMISSION_PRESETS } from '../src/safety/permissions.js';
import { AgentConfig, ToolCall, ToolPermission } from '../src/types/index.js';

describe('Safety Layer', () => {
  describe('PhaseManager', () => {
    let phaseManager: PhaseManager;

    beforeEach(() => {
      phaseManager = new PhaseManager('test-agent');
    });

    it('should start in discussion phase', () => {
      expect(phaseManager.currentPhase).toBe('discussion');
    });

    it('should allow reasoning in discussion phase', () => {
      expect(phaseManager.canPerformAction('reason')).toBe(true);
      expect(phaseManager.canPerformAction('propose')).toBe(true);
    });

    it('should not allow execution in discussion phase', () => {
      expect(phaseManager.canPerformAction('execute')).toBe(false);
      expect(phaseManager.canPerformAction('write')).toBe(false);
    });

    it('should queue tool calls in discussion phase', () => {
      const toolCall: ToolCall = {
        id: 'tc-1',
        name: 'createWorkflow',
        arguments: { name: 'Test' },
      };

      phaseManager.queueToolCalls([toolCall]);
      
      expect(phaseManager.hasPendingToolCalls()).toBe(true);
      expect(phaseManager.getPendingToolCalls()).toHaveLength(1);
    });

    it('should require confirmation to transition to execution', () => {
      expect(() => phaseManager.transitionToExecution(false)).toThrow();
    });

    it('should transition to execution with confirmation', () => {
      phaseManager.transitionToExecution(true);
      expect(phaseManager.currentPhase).toBe('execution');
    });

    it('should allow execution actions after transition', () => {
      phaseManager.transitionToExecution(true);
      
      expect(phaseManager.canPerformAction('execute')).toBe(true);
      expect(phaseManager.canPerformAction('write')).toBe(true);
    });

    it('should not allow discussion actions after transition', () => {
      phaseManager.transitionToExecution(true);
      
      expect(phaseManager.canPerformAction('reason')).toBe(false);
      expect(phaseManager.canPerformAction('propose')).toBe(false);
    });

    it('should not allow queuing tool calls in execution phase', () => {
      phaseManager.transitionToExecution(true);
      
      const toolCall: ToolCall = {
        id: 'tc-1',
        name: 'createWorkflow',
        arguments: {},
      };

      expect(() => phaseManager.queueToolCalls([toolCall])).toThrow();
    });

    it('should track execution logs', () => {
      const toolCall: ToolCall = {
        id: 'tc-1',
        name: 'readTask',
        arguments: {},
      };

      phaseManager.queueToolCalls([toolCall]);
      phaseManager.setProposedOutput({ test: true });

      const logs = phaseManager.getLogs();
      expect(logs.length).toBeGreaterThan(0);
    });
  });

  describe('PermissionEnforcer', () => {
    const createConfig = (
      permissions: ToolPermission[],
      allowedTools: string[]
    ): AgentConfig => ({
      name: 'test-agent',
      model: 'gpt-5.2',
      instructions: 'Test agent',
      allowedTools,
      permissions,
    });

    it('should check if tool is allowed', () => {
      const enforcer = new PermissionEnforcer(
        createConfig(['read:tasks'], ['readTask'])
      );

      expect(enforcer.isToolAllowed('readTask')).toBe(true);
      expect(enforcer.isToolAllowed('updateTask')).toBe(false);
    });

    it('should check individual permissions', () => {
      const enforcer = new PermissionEnforcer(
        createConfig(['read:tasks', 'write:tasks'], ['readTask'])
      );

      expect(enforcer.hasPermission('read:tasks')).toBe(true);
      expect(enforcer.hasPermission('write:workflows')).toBe(false);
    });

    it('should validate tool calls against permissions', () => {
      const enforcer = new PermissionEnforcer(
        createConfig(['read:tasks'], ['readTask'])
      );

      const validCall: ToolCall = {
        id: 'tc-1',
        name: 'readTask',
        arguments: {},
      };

      const result = enforcer.validateToolCall(validCall, ['read:tasks']);
      expect(result.allowed).toBe(true);
      expect(result.violations).toHaveLength(0);
    });

    it('should reject tool calls with missing permissions', () => {
      const enforcer = new PermissionEnforcer(
        createConfig(['read:tasks'], ['updateTask'])
      );

      const invalidCall: ToolCall = {
        id: 'tc-1',
        name: 'updateTask',
        arguments: {},
      };

      const result = enforcer.validateToolCall(invalidCall, ['write:tasks']);
      expect(result.allowed).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
    });

    it('should reject tool calls for non-allowed tools', () => {
      const enforcer = new PermissionEnforcer(
        createConfig(['read:tasks', 'write:tasks'], ['readTask'])
      );

      const invalidCall: ToolCall = {
        id: 'tc-1',
        name: 'updateTask', // Not in allowedTools
        arguments: {},
      };

      const result = enforcer.validateToolCall(invalidCall, ['write:tasks']);
      expect(result.allowed).toBe(false);
    });

    it('should validate multiple tool calls', () => {
      const enforcer = new PermissionEnforcer(
        createConfig(['read:tasks'], ['readTask'])
      );

      const calls: ToolCall[] = [
        { id: 'tc-1', name: 'readTask', arguments: {} },
        { id: 'tc-2', name: 'updateTask', arguments: {} }, // Invalid
      ];

      const getPerms = (name: string) => 
        name === 'readTask' ? ['read:tasks'] as ToolPermission[] : ['write:tasks'] as ToolPermission[];

      const result = enforcer.validateToolCalls(calls, getPerms);
      expect(result.allowed).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
    });
  });

  describe('Permission Presets', () => {
    it('should have readonly preset', () => {
      expect(PERMISSION_PRESETS.readonly).toContain('read:tasks');
      expect(PERMISSION_PRESETS.readonly).not.toContain('write:tasks');
    });

    it('should have fullAccess preset with all permissions', () => {
      const fullAccess = PERMISSION_PRESETS.fullAccess;
      expect(fullAccess).toContain('read:tasks');
      expect(fullAccess).toContain('write:tasks');
      expect(fullAccess).toContain('read:workflows');
      expect(fullAccess).toContain('write:workflows');
      expect(fullAccess).toContain('execute:workflows');
    });
  });
});
