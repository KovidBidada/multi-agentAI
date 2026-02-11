/**
 * Schema Validation Utility
 * =========================
 * JSON Schema validation for structured outputs using Zod.
 */

import { z, ZodError, ZodSchema } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { ValidationResult, ValidationError, JSONSchema } from '../types/index.js';
import { logger } from './logger.js';

/**
 * Validate data against a Zod schema
 */
export function validateWithZod<T>(
  schema: ZodSchema<T>,
  data: unknown
): ValidationResult<T> {
  try {
    const parsed = schema.parse(data);
    return { valid: true, data: parsed };
  } catch (error) {
    if (error instanceof ZodError) {
      const errors: ValidationError[] = error.errors.map((e) => ({
        path: e.path.join('.'),
        message: e.message,
        code: e.code,
      }));
      
      logger.debug({ errors }, 'Schema validation failed');
      return { valid: false, errors };
    }
    
    return {
      valid: false,
      errors: [{ path: '', message: 'Unknown validation error', code: 'unknown' }],
    };
  }
}

/**
 * Safe validation that doesn't throw
 */
export function safeValidate<T>(
  schema: ZodSchema<T>,
  data: unknown
): ValidationResult<T> {
  const result = schema.safeParse(data);
  
  if (result.success) {
    return { valid: true, data: result.data };
  }
  
  const errors: ValidationError[] = result.error.errors.map((e) => ({
    path: e.path.join('.'),
    message: e.message,
    code: e.code,
  }));
  
  return { valid: false, errors };
}

/**
 * Convert a Zod schema to JSON Schema format
 */
export function zodToJSONSchema(schema: ZodSchema): JSONSchema {
  return zodToJsonSchema(schema) as JSONSchema;
}

/**
 * Validate JSON against a JSON Schema (without Zod)
 * This is a simplified validator for runtime use
 */
export function validateJSONSchema(
  schema: JSONSchema,
  data: unknown
): ValidationResult {
  const errors: ValidationError[] = [];
  
  function validate(
    schema: JSONSchema,
    value: unknown,
    path: string
  ): boolean {
    // Type check
    if (schema.type === 'object') {
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        errors.push({
          path,
          message: `Expected object, got ${typeof value}`,
          code: 'invalid_type',
        });
        return false;
      }
      
      const obj = value as Record<string, unknown>;
      
      // Check required properties
      if (schema.required) {
        for (const prop of schema.required) {
          if (!(prop in obj)) {
            errors.push({
              path: path ? `${path}.${prop}` : prop,
              message: `Required property '${prop}' is missing`,
              code: 'required',
            });
          }
        }
      }
      
      // Validate properties
      if (schema.properties) {
        for (const [key, propSchema] of Object.entries(schema.properties)) {
          if (key in obj) {
            validate(propSchema, obj[key], path ? `${path}.${key}` : key);
          }
        }
      }
    } else if (schema.type === 'array') {
      if (!Array.isArray(value)) {
        errors.push({
          path,
          message: `Expected array, got ${typeof value}`,
          code: 'invalid_type',
        });
        return false;
      }
      
      if (schema.items) {
        value.forEach((item, index) => {
          validate(schema.items!, item, `${path}[${index}]`);
        });
      }
    } else if (schema.type === 'string') {
      if (typeof value !== 'string') {
        errors.push({
          path,
          message: `Expected string, got ${typeof value}`,
          code: 'invalid_type',
        });
        return false;
      }
      
      if (schema.enum && !schema.enum.includes(value)) {
        errors.push({
          path,
          message: `Value must be one of: ${schema.enum.join(', ')}`,
          code: 'invalid_enum',
        });
      }
    } else if (schema.type === 'number' || schema.type === 'integer') {
      if (typeof value !== 'number') {
        errors.push({
          path,
          message: `Expected number, got ${typeof value}`,
          code: 'invalid_type',
        });
        return false;
      }
    } else if (schema.type === 'boolean') {
      if (typeof value !== 'boolean') {
        errors.push({
          path,
          message: `Expected boolean, got ${typeof value}`,
          code: 'invalid_type',
        });
        return false;
      }
    }
    
    return errors.length === 0;
  }
  
  const isValid = validate(schema, data, '');
  
  if (isValid) {
    return { valid: true, data };
  }
  
  return { valid: false, errors };
}

/**
 * Create a validator function for a specific schema
 */
export function createValidator<T>(
  schema: ZodSchema<T>
): (data: unknown) => ValidationResult<T> {
  return (data: unknown) => safeValidate(schema, data);
}
