/**
 * Multi-AgentAI
 * =============
 * Production-style, model-agnostic AI Agent Runtime for Onebeam.
 * 
 * Supports:
 * - OpenAI GPT-5.2
 * - Anthropic Claude Opus 4.6
 * - Google Gemini 3
 * 
 * Features:
 * - Unified LLM adapter interface
 * - User-selectable models
 * - Tool boundary enforcement
 * - Structured output validation
 * - Two-phase execution (Discussion → Execution)
 */

export * from './types/index.js';
export * from './adapters/index.js';
export * from './agent/index.js';
export * from './safety/index.js';
export * from './utils/index.js';
