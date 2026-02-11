#!/usr/bin/env node
/**
 * Multi-AgentAI CLI
 * =================
 * Command-line interface for testing the agent runtime.
 */

import { Command } from 'commander';
import inquirer from 'inquirer';
import chalk from 'chalk';
import {
  AgentConfig,
  AgentRunRequest,
  ModelId,
  MODEL_REGISTRY,
} from '../types/index.js';
import { initializeAdapters, LLMAdapterFactory } from '../adapters/index.js';
import {
  registerAgent,
  getAgent,
  listAgents,
  runAgentDiscussion,
  runAgentExecution,
  getConfirmationSummary,
} from '../agent/runtime.js';
import { ToolRegistry } from '../agent/tools.js';

const program = new Command();

// =============================================================================
// HELPERS
// =============================================================================

function printHeader(): void {
  console.log(chalk.cyan(`
╔═══════════════════════════════════════════════════════════════╗
║                                                               ║
║   🤖 Multi-AgentAI CLI                                        ║
║   Model-Agnostic Agent Runtime for Onebeam                    ║
║                                                               ║
╚═══════════════════════════════════════════════════════════════╝
  `));
}

function printSuccess(message: string): void {
  console.log(chalk.green(`✓ ${message}`));
}

function printError(message: string): void {
  console.log(chalk.red(`✗ ${message}`));
}

function printInfo(message: string): void {
  console.log(chalk.blue(`ℹ ${message}`));
}

function printWarning(message: string): void {
  console.log(chalk.yellow(`⚠ ${message}`));
}

function printJSON(data: unknown): void {
  console.log(chalk.gray(JSON.stringify(data, null, 2)));
}

// =============================================================================
// INITIALIZATION
// =============================================================================

function initialize(): void {
  // Initialize adapters (always use mocks in CLI for demo)
  const useMocks = !process.env.OPENAI_API_KEY && 
                   !process.env.ANTHROPIC_API_KEY && 
                   !process.env.GOOGLE_API_KEY;
  
  initializeAdapters(useMocks);

  if (useMocks) {
    printWarning('No API keys found - using mock adapters for demonstration');
  }

  // Register default agents
  registerAgent({
    name: 'workflow-agent',
    model: 'claude-opus-4.6',
    instructions: 'Create workflows safely for Onebeam apps',
    allowedTools: ['readTask', 'readWorkflow', 'createWorkflow'],
    permissions: ['read:tasks', 'read:workflows', 'write:workflows'],
  });

  registerAgent({
    name: 'task-agent',
    model: 'gpt-5.2',
    instructions: 'Manage tasks for Onebeam apps',
    allowedTools: ['readTask', 'updateTask'],
    permissions: ['read:tasks', 'write:tasks'],
  });

  registerAgent({
    name: 'analyst-agent',
    model: 'gemini-3',
    instructions: 'Analyze tasks and workflows (read-only)',
    allowedTools: ['readTask', 'readWorkflow'],
    permissions: ['read:tasks', 'read:workflows'],
  });
}

// =============================================================================
// COMMANDS
// =============================================================================

program
  .name('multi-agentai')
  .description('Multi-AgentAI CLI - Model-Agnostic Agent Runtime')
  .version('1.0.0');

/**
 * List available models
 */
program
  .command('models')
  .description('List available AI models')
  .action(() => {
    printHeader();
    console.log(chalk.bold('\n📦 Available Models:\n'));
    
    const available = LLMAdapterFactory.getAvailableModels();
    
    for (const [id, config] of Object.entries(MODEL_REGISTRY)) {
      const isAvailable = available.includes(id as ModelId);
      const status = isAvailable ? chalk.green('✓') : chalk.red('✗');
      console.log(`  ${status} ${chalk.bold(config.displayName)} (${id})`);
      console.log(`     Provider: ${config.provider}`);
      console.log(`     Max Tokens: ${config.maxTokens.toLocaleString()}`);
      console.log('');
    }
  });

/**
 * List available tools
 */
program
  .command('tools')
  .description('List available tools')
  .action(() => {
    printHeader();
    console.log(chalk.bold('\n🔧 Available Tools:\n'));
    
    const tools = ToolRegistry.getAllDefinitions();
    
    for (const tool of tools) {
      console.log(`  ${chalk.cyan(tool.name)}`);
      console.log(`     ${tool.description}`);
      console.log(`     Permissions: ${tool.permissions.join(', ')}`);
      console.log(`     Requires Confirmation: ${tool.requiresConfirmation ? 'Yes' : 'No'}`);
      console.log('');
    }
  });

/**
 * List registered agents
 */
program
  .command('agents')
  .description('List registered agents')
  .action(() => {
    initialize();
    printHeader();
    console.log(chalk.bold('\n🤖 Registered Agents:\n'));
    
    const agents = listAgents();
    
    for (const agent of agents) {
      console.log(`  ${chalk.cyan(agent.name)}`);
      console.log(`     Model: ${agent.model}`);
      console.log(`     Tools: ${agent.allowedTools.join(', ')}`);
      console.log(`     Permissions: ${agent.permissions.join(', ')}`);
      console.log('');
    }
  });

/**
 * Run an agent interactively
 */
program
  .command('run')
  .description('Run an agent interactively')
  .option('-a, --agent <name>', 'Agent name')
  .option('-m, --model <model>', 'Override model (gpt-5.2, claude-opus-4.6, gemini-3)')
  .option('-i, --input <text>', 'Input prompt')
  .action(async (options) => {
    initialize();
    printHeader();
    
    const agents = listAgents();
    
    // Get agent
    let agentName = options.agent;
    if (!agentName) {
      const answer = await inquirer.prompt([{
        type: 'list',
        name: 'agent',
        message: 'Select an agent:',
        choices: agents.map((a) => ({
          name: `${a.name} (${a.model})`,
          value: a.name,
        })),
      }]);
      agentName = answer.agent;
    }

    // Get model override
    let modelOverride = options.model as ModelId | undefined;
    if (!modelOverride) {
      const answer = await inquirer.prompt([{
        type: 'list',
        name: 'model',
        message: 'Select a model (or use agent default):',
        choices: [
          { name: 'Use agent default', value: null },
          { name: 'GPT-5.2 (OpenAI)', value: 'gpt-5.2' },
          { name: 'Claude Opus 4.6 (Anthropic)', value: 'claude-opus-4.6' },
          { name: 'Gemini 3 (Google)', value: 'gemini-3' },
        ],
      }]);
      modelOverride = answer.model;
    }

    // Get input
    let input = options.input;
    if (!input) {
      const answer = await inquirer.prompt([{
        type: 'input',
        name: 'input',
        message: 'Enter your request:',
        default: 'Create a workflow that marks overdue tasks as urgent',
      }]);
      input = answer.input;
    }

    console.log('');
    printInfo(`Running agent: ${agentName}`);
    printInfo(`Model: ${modelOverride || 'agent default'}`);
    printInfo(`Input: ${input}`);
    console.log('');

    // Run discussion phase
    console.log(chalk.bold('📝 Discussion Phase:\n'));
    
    const request: AgentRunRequest = {
      agentName,
      input,
      modelOverride: modelOverride || undefined,
    };

    const discussionResult = await runAgentDiscussion(request);
    
    if (discussionResult.status === 'error') {
      printError(`Error: ${discussionResult.error}`);
      return;
    }

    console.log(chalk.gray('Response:'));
    printJSON({
      model: discussionResult.model,
      toolCalls: discussionResult.toolCalls,
      proposedOutput: discussionResult.proposedOutput,
    });

    // Check if confirmation needed
    if (discussionResult.status === 'pending_confirmation') {
      console.log('');
      printWarning('This action requires confirmation before execution.');
      
      const summary = getConfirmationSummary(discussionResult.runId);
      if (summary) {
        console.log(chalk.yellow('\n' + summary));
      }

      const confirm = await inquirer.prompt([{
        type: 'confirm',
        name: 'confirmed',
        message: 'Do you want to execute these actions?',
        default: false,
      }]);

      console.log('');
      
      if (confirm.confirmed) {
        console.log(chalk.bold('🚀 Execution Phase:\n'));
        
        const executionResult = await runAgentExecution(
          discussionResult.runId,
          true
        );
        
        if (executionResult.status === 'error') {
          printError(`Error: ${executionResult.error}`);
        } else {
          printSuccess('Execution completed!');
          console.log('');
          console.log(chalk.gray('Results:'));
          printJSON({
            executedTools: executionResult.executedTools,
            finalOutput: executionResult.finalOutput,
          });
        }
      } else {
        printInfo('Execution cancelled.');
      }
    } else {
      printSuccess('No confirmation needed - discussion complete.');
    }
  });

/**
 * Interactive demo mode
 */
program
  .command('demo')
  .description('Run interactive demo showcasing all features')
  .action(async () => {
    initialize();
    printHeader();
    
    console.log(chalk.bold('\n🎮 Interactive Demo Mode\n'));
    printInfo('This demo showcases the model-agnostic agent runtime.');
    console.log('');

    // Demo 1: Show models
    console.log(chalk.bold.underline('Demo 1: Model Selection\n'));
    printInfo('The runtime supports multiple AI models:');
    
    const models = LLMAdapterFactory.getAvailableModels();
    for (const model of models) {
      console.log(`  • ${MODEL_REGISTRY[model].displayName} (${model})`);
    }
    console.log('');

    // Demo 2: Run with different models
    console.log(chalk.bold.underline('Demo 2: Same Agent, Different Models\n'));
    printInfo('Running the same request with all three models...\n');

    const testInput = 'List all overdue tasks';
    
    for (const model of ['gpt-5.2', 'claude-opus-4.6', 'gemini-3'] as ModelId[]) {
      console.log(chalk.cyan(`\n→ Running with ${MODEL_REGISTRY[model].displayName}:`));
      
      const result = await runAgentDiscussion({
        agentName: 'analyst-agent',
        input: testInput,
        modelOverride: model,
      });
      
      console.log(chalk.gray(`  Status: ${result.status}`));
      console.log(chalk.gray(`  Tool Calls: ${result.toolCalls.length}`));
    }

    // Demo 3: Permission enforcement
    console.log(chalk.bold.underline('\n\nDemo 3: Permission Enforcement\n'));
    printInfo('Attempting to use a tool without permission...\n');

    // The analyst agent doesn't have write:tasks permission
    const badResult = await runAgentDiscussion({
      agentName: 'analyst-agent',
      input: 'Update task-1 to be urgent',
      modelOverride: 'gpt-5.2',
    });

    if (badResult.error?.includes('Permission') || badResult.error?.includes('not in the allowed tools')) {
      printSuccess('Permission violation correctly detected!');
      console.log(chalk.gray(`  Error: ${badResult.error}`));
    }

    // Demo 4: Two-phase execution
    console.log(chalk.bold.underline('\n\nDemo 4: Two-Phase Execution\n'));
    printInfo('Demonstrating Discussion → Confirmation → Execution flow...\n');

    const createResult = await runAgentDiscussion({
      agentName: 'workflow-agent',
      input: 'Create a workflow that marks overdue tasks as urgent',
      modelOverride: 'claude-opus-4.6',
    });

    console.log(chalk.cyan('Phase 1 - Discussion:'));
    console.log(chalk.gray(`  Status: ${createResult.status}`));
    console.log(chalk.gray(`  Tool Calls Proposed: ${createResult.toolCalls.length}`));

    if (createResult.status === 'pending_confirmation') {
      console.log(chalk.yellow('\n  ⚠ Confirmation required before execution'));
      
      console.log(chalk.cyan('\nPhase 2 - Execution (confirmed):'));
      const execResult = await runAgentExecution(createResult.runId, true);
      console.log(chalk.gray(`  Status: ${execResult.status}`));
      console.log(chalk.gray(`  Tools Executed: ${execResult.executedTools.length}`));
      
      if (execResult.executedTools.length > 0) {
        for (const tool of execResult.executedTools) {
          console.log(chalk.gray(`    • ${tool.toolCallId}: ${tool.success ? 'Success' : 'Failed'}`));
        }
      }
    }

    console.log(chalk.bold.green('\n\n✓ Demo completed!\n'));
    printInfo('Use "multi-agentai run" for interactive agent execution.');
    printInfo('Use "multi-agentai --help" for all available commands.\n');
  });

// Parse arguments
program.parse();
