# Multi-AgentAI

> Production-style, model-agnostic AI Agent Runtime for Onebeam

[![TypeScript](https://img.shields.io/badge/TypeScript-5.6-blue.svg)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20+-green.svg)](https://nodejs.org/)
[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

## Overview

Multi-AgentAI is a production-ready agent runtime that supports multiple frontier LLMs while enforcing strict safety boundaries. It's designed for platforms like Onebeam where:

- Users can build real apps using natural language
- Users can choose which AI model powers their app
- AI actions are safe, permissioned, and reversible

## Supported Models

| Model | Provider | Use Case |
|-------|----------|----------|
| **GPT-5.2** | OpenAI | Structured output / tool calling |
| **Claude Opus 4.6** | Anthropic | Tool use with structured JSON output |
| **Gemini 3** | Google | Function calling / structured JSON |

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        API / CLI Layer                          │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌─────────────┐    ┌─────────────┐    ┌─────────────┐         │
│  │   Agent     │    │   Phase     │    │ Permission  │         │
│  │   Runtime   │────│   Manager   │────│  Enforcer   │         │
│  └─────────────┘    └─────────────┘    └─────────────┘         │
│         │                                     │                 │
│         ▼                                     ▼                 │
│  ┌─────────────────────────────────────────────────────┐       │
│  │                 Tool Registry                        │       │
│  │  ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌────────┐ │       │
│  │  │ readTask │ │updateTask│ │createWkfl│ │  ...   │ │       │
│  │  └──────────┘ └──────────┘ └──────────┘ └────────┘ │       │
│  └─────────────────────────────────────────────────────┘       │
│                                                                 │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌─────────────────────────────────────────────────────┐       │
│  │              LLM Adapter Factory                     │       │
│  │                                                      │       │
│  │  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ │       │
│  │  │   OpenAI     │ │  Anthropic   │ │    Gemini    │ │       │
│  │  │   Adapter    │ │   Adapter    │ │    Adapter   │ │       │
│  │  │  (GPT-5.2)   │ │(Claude 4.6)  │ │  (Gemini 3)  │ │       │
│  │  └──────────────┘ └──────────────┘ └──────────────┘ │       │
│  └─────────────────────────────────────────────────────┘       │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## Model Adapter Design

All LLM providers implement a unified interface:

```typescript
interface LLMProvider {
  readonly modelId: ModelId;
  readonly provider: ModelProvider;
  
  generateStructuredOutput(options: GenerateOptions): Promise<StructuredResult>;
  isConfigured(): boolean;
  getConfig(): ModelConfig;
}
```

This design ensures:
- **Model Agnosticism**: The runtime never knows which model is being used
- **Consistent Behavior**: Switching models doesn't change permissions, tools, or execution flow
- **Easy Extension**: Adding new models only requires implementing the interface

### Adapter Implementation

Each adapter handles model-specific concerns:

```typescript
// OpenAI: Uses function calling and JSON mode
formatTools(tools) → OpenAI function format
formatOutputSchema(schema) → response_format: { type: "json_schema" }

// Anthropic: Uses tool_use and system prompt instructions
formatTools(tools) → Anthropic tool format
formatOutputSchema(schema) → System prompt with JSON instructions

// Gemini: Uses function declarations and response schema
formatTools(tools) → FunctionDeclaration format
formatOutputSchema(schema) → generationConfig.responseSchema
```

## How GPT-5.2, Claude Opus 4.6, and Gemini 3 are Unified

The unification happens at three levels:

### 1. Input Normalization
All models receive the same:
- System prompt with agent instructions
- User prompt with the request
- Tool definitions in a common format
- Output schema specification

### 2. Output Normalization
All responses are converted to:
```typescript
interface StructuredResult {
  content: string;          // Text response
  toolCalls: ToolCall[];    // Requested tool invocations
  structuredOutput?: any;   // Parsed JSON output
  usage: TokenUsage;        // Token consumption
  finishReason: string;     // Why generation stopped
}
```

### 3. Tool Call Format
Regardless of provider, tool calls are standardized:
```typescript
interface ToolCall {
  id: string;                        // Unique identifier
  name: string;                      // Tool name
  arguments: Record<string, unknown>; // Parsed arguments
}
```

## Safety Guarantees

### How Onebeam Stays Safe Across GPT-5.2, Claude Opus 4.6, and Gemini 3

Safety is enforced at multiple layers, independent of which model is used:

#### 1. Tool Boundary Enforcement

```typescript
// Agents can ONLY call explicitly allowed tools
const agentConfig = {
  name: "workflow-agent",
  allowedTools: ["readTask", "createWorkflow"],  // Whitelist
  permissions: ["read:tasks", "write:workflows"], // Required permissions
};

// Any tool call is validated BEFORE execution
if (!allowedTools.includes(toolCall.name)) {
  reject("Tool not allowed");
}

if (!hasRequiredPermissions(toolCall, agentPermissions)) {
  reject("Permission denied");
}
```

**Safety Properties:**
- ✅ No tool can be called unless explicitly allowed
- ✅ Each tool requires specific permissions
- ✅ Permission checks happen before execution, not during
- ✅ All violations are logged for audit

#### 2. Structured Output Enforcement

```typescript
// All outputs MUST match a JSON schema
const outputSchema = z.object({
  workflow: z.object({
    name: z.string(),
    trigger: z.enum(["task.created", "task.overdue", ...]),
    steps: z.array(WorkflowStepSchema),
  }),
});

// Validation happens BEFORE any action
const validation = outputSchema.safeParse(llmOutput);
if (!validation.success) {
  reject("Invalid output structure");
}
```

**Safety Properties:**
- ✅ Free-form text NEVER drives execution
- ✅ Invalid outputs are rejected before processing
- ✅ Schema validation is model-agnostic

#### 3. Two-Phase Execution

```
┌──────────────────┐         ┌──────────────────┐
│  DISCUSSION      │         │  EXECUTION       │
│  (Planning)      │──────▶  │  (Apply)         │
├──────────────────┤  User   ├──────────────────┤
│ ✅ Reason        │ Confirms│ ✅ Write to DB    │
│ ✅ Propose plans │         │ ✅ Execute tools  │
│ ✅ Generate JSON │         │ ✅ Trigger effects│
│ ❌ Write to DB   │         │                  │
│ ❌ Side effects  │         │                  │
└──────────────────┘         └──────────────────┘
```

**Safety Properties:**
- ✅ AI cannot write to database during planning
- ✅ User must explicitly confirm before execution
- ✅ All actions are logged and reversible
- ✅ Phase transition requires explicit confirmation

#### 4. No Dangerous Operations

The runtime explicitly prevents:
- ❌ Raw database access
- ❌ Arbitrary code execution
- ❌ Dynamic eval
- ❌ Unlogged operations

```typescript
// Tools are the ONLY way to interact with the system
// Each tool is:
// 1. Explicitly defined with schema
// 2. Permission-gated
// 3. Logged on every call
// 4. Validated on input AND output
```

#### 5. Model-Independent Safety

The safety layer operates ABOVE the model layer:

```
User Request
     │
     ▼
┌─────────────────────────┐
│   SAFETY LAYER          │  ◀── Model-independent
│   • Permission check    │
│   • Tool validation     │
│   • Output validation   │
│   • Phase enforcement   │
└─────────────────────────┘
     │
     ▼
┌─────────────────────────┐
│   MODEL LAYER           │
│   • GPT-5.2             │
│   • Claude Opus 4.6     │
│   • Gemini 3            │
└─────────────────────────┘
```

This means:
- Switching models doesn't bypass safety
- All models are subject to the same rules
- Safety violations are caught regardless of model
- A compromised model response is still validated

## Installation

```bash
# Clone the repository
git clone https://github.com/yourusername/multi-agentai.git
cd multi-agentai

# Install dependencies
npm install

# Copy environment file
cp .env.example .env

# Add your API keys to .env
# OPENAI_API_KEY=sk-...
# ANTHROPIC_API_KEY=sk-ant-...
# GOOGLE_API_KEY=...

# Build
npm run build

# Start the server
npm start

# Or run in development mode
npm run dev
```

## Usage

### CLI

```bash
# List available models
npm run cli models

# List available tools
npm run cli tools

# List registered agents
npm run cli agents

# Run an agent interactively
npm run cli run

# Run the interactive demo
npm run cli demo
```

### API

```bash
# Start the server
npm start

# List models
curl http://localhost:3000/api/models

# List agents
curl http://localhost:3000/api/agents

# Run an agent (Discussion Phase)
curl -X POST http://localhost:3000/api/run \
  -H "Content-Type: application/json" \
  -d '{
    "agentName": "workflow-agent",
    "input": "Create a workflow that marks overdue tasks as urgent",
    "model": "claude-opus-4.6"
  }'

# Confirm execution
curl -X POST http://localhost:3000/api/run/{runId}/execute \
  -H "Content-Type: application/json" \
  -d '{"confirmed": true}'
```

### Programmatic

```typescript
import {
  initializeAdapters,
  registerAgent,
  runAgent,
} from 'multi-agentai';

// Initialize adapters
initializeAdapters();

// Register an agent
registerAgent({
  name: 'my-agent',
  model: 'gpt-5.2',
  instructions: 'Help users manage tasks',
  allowedTools: ['readTask', 'updateTask'],
  permissions: ['read:tasks', 'write:tasks'],
});

// Run the agent
const result = await runAgent({
  agentName: 'my-agent',
  input: 'Show me all overdue tasks',
  modelOverride: 'claude-opus-4.6', // Optional override
  confirmExecution: true,
});

console.log(result);
```

## Project Structure

```
multi-agentAI/
├── src/
│   ├── adapters/           # LLM provider adapters
│   │   ├── base.ts         # Base adapter & factory
│   │   ├── openai.ts       # OpenAI GPT-5.2 adapter
│   │   ├── anthropic.ts    # Anthropic Claude adapter
│   │   ├── gemini.ts       # Google Gemini adapter
│   │   └── index.ts
│   ├── agent/
│   │   ├── runtime.ts      # Core agent runtime
│   │   ├── tools.ts        # Tool registry
│   │   └── index.ts
│   ├── safety/
│   │   ├── phases.ts       # Discussion/Execution phases
│   │   ├── permissions.ts  # Permission enforcement
│   │   └── index.ts
│   ├── api/
│   │   └── server.ts       # Fastify REST API
│   ├── cli/
│   │   └── index.ts        # CLI interface
│   ├── types/
│   │   └── index.ts        # TypeScript types
│   ├── utils/
│   │   ├── logger.ts       # Structured logging
│   │   ├── validation.ts   # Schema validation
│   │   └── index.ts
│   └── index.ts            # Main export
├── tests/
├── package.json
├── tsconfig.json
└── README.md
```

## Testing

```bash
# Run all tests
npm test

# Run tests once
npm run test:run

# Run with coverage
npm test -- --coverage
```

## Design Decisions & Trade-offs

### 1. Mock Adapters for Missing API Keys
**Decision**: Fall back to mock adapters when API keys aren't available.
**Trade-off**: Enables development without keys, but mock behavior may differ from real APIs.

### 2. Synchronous Permission Checking
**Decision**: Check permissions before execution, not during.
**Trade-off**: Slightly less flexible, but guarantees no unauthorized actions occur.

### 3. In-Memory State for Demo
**Decision**: Use in-memory maps for agent configs and active runs.
**Trade-off**: Simple for demonstration, but needs Redis/DB for production.

### 4. Zod for Schema Validation
**Decision**: Use Zod for runtime validation and JSON Schema generation.
**Trade-off**: Extra dependency, but excellent TypeScript integration.

## License

MIT

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Run tests
5. Submit a pull request

---

Built for [TheAISignal](https://theaisignal.com) / Onebeam
