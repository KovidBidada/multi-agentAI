


/**
 * API Server
 * ==========
 * RESTful API for the Multi-AgentAI runtime using Fastify.
 */

import Fastify from 'fastify';
import cors from '@fastify/cors';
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
  cancelRun,
} from '../agent/runtime.js';
import { ToolRegistry } from '../agent/tools.js';
import { logger } from '../utils/logger.js';

// Initialize Fastify
const app = Fastify({
  logger: false, // We use our own logger
});

// =============================================================================
// ROUTES
// =============================================================================

/**
 * Health check
 */
app.get('/health', async () => {
  return { status: 'ok', timestamp: new Date().toISOString() };
});

/**
 * Get available models
 */
app.get('/api/models', async () => {
  const available = LLMAdapterFactory.getAvailableModels();
  const models = available.map((id) => ({
    ...MODEL_REGISTRY[id],
    available: true,
  }));
  
  return { models };
});

/**
 * Get all tools
 */
app.get('/api/tools', async () => {
  const tools = ToolRegistry.getAllDefinitions();
  return { tools };
});

/**
 * Register a new agent
 */
app.post<{
  Body: AgentConfig;
}>('/api/agents', async (request, reply) => {
  const config = request.body;
  
  // Validate model
  if (!MODEL_REGISTRY[config.model]) {
    reply.status(400);
    return { error: `Invalid model: ${config.model}` };
  }
  
  // Validate tools
  const availableTools = ToolRegistry.getAllDefinitions().map((t) => t.name);
  const invalidTools = config.allowedTools.filter((t) => !availableTools.includes(t));
  if (invalidTools.length > 0) {
    reply.status(400);
    return { error: `Invalid tools: ${invalidTools.join(', ')}` };
  }
  
  registerAgent(config);
  
  return { success: true, agent: config };
});

/**
 * Get all agents
 */
app.get('/api/agents', async () => {
  const agents = listAgents();
  return { agents };
});

/**
 * Get a specific agent
 */
app.get<{
  Params: { name: string };
}>('/api/agents/:name', async (request, reply) => {
  const agent = getAgent(request.params.name);
  
  if (!agent) {
    reply.status(404);
    return { error: `Agent '${request.params.name}' not found` };
  }
  
  return { agent };
});

/**
 * Run an agent (Discussion Phase)
 */
app.post<{
  Body: {
    agentName: string;
    input: string;
    model?: ModelId;
  };
}>('/api/run', async (request, reply) => {
  const { agentName, input, model } = request.body;
  
  if (!agentName || !input) {
    reply.status(400);
    return { error: 'agentName and input are required' };
  }
  
  const runRequest: AgentRunRequest = {
    agentName,
    input,
    modelOverride: model,
    phase: 'discussion',
  };
  
  const result = await runAgentDiscussion(runRequest);
  
  if (result.status === 'error') {
    reply.status(400);
  }
  
  return result;
});

/**
 * Confirm or cancel execution
 */
app.post<{
  Params: { runId: string };
  Body: { confirmed: boolean };
}>('/api/run/:runId/execute', async (request, reply) => {
  const { runId } = request.params;
  const { confirmed } = request.body;
  
  if (typeof confirmed !== 'boolean') {
    reply.status(400);
    return { error: 'confirmed (boolean) is required' };
  }
  
  const result = await runAgentExecution(runId, confirmed);
  
  if (result.status === 'error') {
    reply.status(400);
  }
  
  return result;
});

/**
 * Get confirmation summary for a run
 */
app.get<{
  Params: { runId: string };
}>('/api/run/:runId/summary', async (request, reply) => {
  const summary = getConfirmationSummary(request.params.runId);
  
  if (!summary) {
    reply.status(404);
    return { error: 'Run not found or already completed' };
  }
  
  return { summary };
});

/**
 * Cancel a run
 */
app.delete<{
  Params: { runId: string };
}>('/api/run/:runId', async (request, reply) => {
  const cancelled = cancelRun(request.params.runId);
  
  if (!cancelled) {
    reply.status(404);
    return { error: 'Run not found or already completed' };
  }
  
  return { success: true };
});

// =============================================================================
// INITIALIZATION & START
// =============================================================================

/**
 * Initialize default agents
 */
function initializeDefaultAgents(): void {
  // Workflow Builder Agent
  registerAgent({
    name: 'workflow-agent',
    model: 'claude-opus-4.6',
    instructions: `You are a workflow automation specialist for Onebeam apps.
Your job is to help users create automation workflows that respond to events and perform actions.
Always explain what each workflow step does before creating it.
Be conservative with permissions - only request what's needed.`,
    allowedTools: ['readTask', 'readWorkflow', 'createWorkflow'],
    permissions: ['read:tasks', 'read:workflows', 'write:workflows'],
    temperature: 0.7,
  });

  // Task Manager Agent
  registerAgent({
    name: 'task-agent',
    model: 'gpt-5.2',
    instructions: `You are a task management assistant for Onebeam apps.
Your job is to help users manage their tasks - reading, updating, and organizing them.
Always confirm before making changes to tasks.
Provide clear summaries of task states.`,
    allowedTools: ['readTask', 'updateTask'],
    permissions: ['read:tasks', 'write:tasks'],
    temperature: 0.5,
  });

  // Read-Only Analyst Agent
  registerAgent({
    name: 'analyst-agent',
    model: 'gemini-3',
    instructions: `You are a data analyst for Onebeam apps.
Your job is to analyze tasks and workflows and provide insights.
You can only read data, not modify it.
Provide detailed analysis and recommendations.`,
    allowedTools: ['readTask', 'readWorkflow'],
    permissions: ['read:tasks', 'read:workflows'],
    temperature: 0.3,
  });

  logger.info('Default agents initialized');
}

/**
 * Start the server
 */
async function start(): Promise<void> {
  try {
    // Register CORS
    await app.register(cors, {
      origin: true,
    });

    // Initialize LLM adapters (use mocks if no API keys)
    const useMocks = !process.env.OPENAI_API_KEY && 
                     !process.env.ANTHROPIC_API_KEY && 
                     !process.env.GOOGLE_API_KEY;
    
    initializeAdapters(useMocks);
    
    if (useMocks) {
      logger.warn('No API keys found - using mock adapters');
    }

    // Initialize default agents
    initializeDefaultAgents();

    // Start server
    const port = parseInt(process.env.PORT ?? '3000', 10);
    const host = process.env.HOST ?? '0.0.0.0';
    
    await app.listen({ port, host });
    
    logger.info({ port, host }, 'Multi-AgentAI server started');
    console.log(`
╔═══════════════════════════════════════════════════════════════╗
║                                                               ║
║   🤖 Multi-AgentAI Runtime Started                            ║
║                                                               ║
║   API:     http://${host}:${port}                               ║
║   Health:  http://${host}:${port}/health                        ║
║   Docs:    http://${host}:${port}/api/models                    ║
║                                                               ║
║   Available Models:                                           ║
║   - GPT-5.2 (OpenAI)                                          ║
║   - Claude Opus 4.6 (Anthropic)                               ║
║   - Gemini 3 (Google)                                         ║
║                                                               ║
╚═══════════════════════════════════════════════════════════════╝
    `);
  } catch (error) {
    logger.error(error, 'Failed to start server');
    process.exit(1);
  }
}

// Start the server
start();

export { app };