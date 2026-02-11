/**
 * Logger Utility
 * ==============
 * Structured logging for the agent runtime using Pino.
 */

import pino from 'pino';

const isDevelopment = process.env.NODE_ENV !== 'production';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (isDevelopment ? 'debug' : 'info'),
  transport: isDevelopment
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      }
    : undefined,
  base: {
    service: 'multi-agentai',
  },
});

/**
 * Create a child logger with additional context
 */
export function createLogger(context: Record<string, unknown>): pino.Logger {
  return logger.child(context);
}

/**
 * Log execution events for audit trail
 */
export function logExecution(
  event: string,
  details: Record<string, unknown>
): void {
  logger.info({ event, ...details }, `Execution: ${event}`);
}

/**
 * Log security-relevant events
 */
export function logSecurity(
  event: string,
  details: Record<string, unknown>
): void {
  logger.warn({ event, security: true, ...details }, `Security: ${event}`);
}
