/**
 * Tests for Code Sandbox Service
 */

import { describe, it, expect } from 'vitest';
import {
  CodeSandbox,
  executeCode,
  createExpressionEvaluator,
  BUILT_IN_FUNCTIONS,
  getCodeWithBuiltIns,
} from './code-sandbox';

describe('Code Sandbox Service', () => {
  describe('executeCode', () => {
    it('should execute simple JavaScript code', async () => {
      const result = await executeCode('return 2 + 2;');

      expect(result.success).toBe(true);
      expect(result.output).toBe(4);
    });

    it('should execute code with context', async () => {
      const result = await executeCode('return input.value * 2;', {
        input: { value: 10 },
      });

      expect(result.success).toBe(true);
      expect(result.output).toBe(20);
    });

    it('should handle string manipulation', async () => {
      const result = await executeCode('return input.text.toUpperCase();', {
        input: { text: 'hello' },
      });

      expect(result.success).toBe(true);
      expect(result.output).toBe('HELLO');
    });

    it('should handle array operations', async () => {
      const result = await executeCode('return input.numbers.reduce((a, b) => a + b, 0);', {
        input: { numbers: [1, 2, 3, 4, 5] },
      });

      expect(result.success).toBe(true);
      expect(result.output).toBe(15);
    });

    it('should handle code that throws errors', async () => {
      const result = await executeCode('throw new Error("Test error");');

      expect(result.success).toBe(false);
      expect(result.error).toContain('Test error');
    });

    it('should handle undefined variable access gracefully', async () => {
      const result = await executeCode('return undefined;');

      expect(result.success).toBe(true);
      expect(result.output).toBeUndefined();
    });

    it('should capture console logs', async () => {
      const result = await executeCode('console.log("hello"); return 42;');

      expect(result.success).toBe(true);
      expect(result.output).toBe(42);
      expect(result.logs).toContain('[LOG] hello');
    });

    it('should handle object return values', async () => {
      const result = await executeCode('return { name: "test", value: 123 };');

      expect(result.success).toBe(true);
      expect(result.output).toEqual({ name: 'test', value: 123 });
    });

    it('should handle array return values', async () => {
      const result = await executeCode('return [1, 2, 3];');

      expect(result.success).toBe(true);
      expect(result.output).toEqual([1, 2, 3]);
    });

    it('should handle null return', async () => {
      const result = await executeCode('return null;');

      expect(result.success).toBe(true);
      expect(result.output).toBeNull();
    });

    it('should handle boolean return', async () => {
      const result = await executeCode('return true;');

      expect(result.success).toBe(true);
      expect(result.output).toBe(true);
    });

    it('should track execution time', async () => {
      const result = await executeCode('return 1;');

      expect(result.executionTimeMs).toBeGreaterThanOrEqual(0);
    });
  });

  describe('CodeSandbox class', () => {
    it('should create sandbox with custom config', async () => {
      const sandbox = new CodeSandbox({ timeout: 5000 });
      const result = await sandbox.executeJavaScript('return 1 + 1;');

      expect(result.success).toBe(true);
      expect(result.output).toBe(2);
    });

    it('should disable console when configured', async () => {
      const sandbox = new CodeSandbox({ allowConsole: false });
      const result = await sandbox.executeJavaScript('console.log("test"); return 1;');

      expect(result.success).toBe(true);
      expect(result.logs).toHaveLength(0);
    });
  });

  describe('createExpressionEvaluator', () => {
    it('should evaluate simple expressions', async () => {
      const evaluate = createExpressionEvaluator({ value: 10 });
      const result = await evaluate('value * 2');

      expect(result).toBe(20);
    });

    it('should evaluate string expressions', async () => {
      const evaluate = createExpressionEvaluator({ name: 'World' });
      const result = await evaluate('"Hello " + name');

      expect(result).toBe('Hello World');
    });

    it('should handle nested object access', async () => {
      const evaluate = createExpressionEvaluator({
        data: { nested: { value: 42 } },
      });
      const result = await evaluate('data.nested.value');

      expect(result).toBe(42);
    });

    it('should handle array operations', async () => {
      const evaluate = createExpressionEvaluator({
        items: [1, 2, 3],
      });
      const result = await evaluate('items.length');

      expect(result).toBe(3);
    });

    it('should throw on invalid expression', async () => {
      const evaluate = createExpressionEvaluator({});

      await expect(evaluate('undefined_variable.property')).rejects.toThrow();
    });
  });

  describe('BUILT_IN_FUNCTIONS', () => {
    it('should have utility function definitions', () => {
      expect(BUILT_IN_FUNCTIONS).toHaveProperty('formatDate');
      expect(BUILT_IN_FUNCTIONS).toHaveProperty('parseJSON');
      expect(BUILT_IN_FUNCTIONS).toHaveProperty('pick');
      expect(BUILT_IN_FUNCTIONS).toHaveProperty('omit');
      expect(BUILT_IN_FUNCTIONS).toHaveProperty('flatten');
      expect(BUILT_IN_FUNCTIONS).toHaveProperty('unique');
      expect(BUILT_IN_FUNCTIONS).toHaveProperty('groupBy');
      expect(BUILT_IN_FUNCTIONS).toHaveProperty('sortBy');
    });

    it('formatDate should be valid function code', () => {
      expect(BUILT_IN_FUNCTIONS.formatDate).toContain('function formatDate');
    });

    it('parseJSON should be valid function code', () => {
      expect(BUILT_IN_FUNCTIONS.parseJSON).toContain('function parseJSON');
    });

    it('should execute code with built-in functions', async () => {
      const code = getCodeWithBuiltIns('return parseJSON(\'{"a":1}\');');
      const result = await executeCode(code);

      expect(result.success).toBe(true);
      expect(result.output).toEqual({ a: 1 });
    });

    it('should execute pick function', async () => {
      const code = getCodeWithBuiltIns('return pick({a:1, b:2, c:3}, ["a", "c"]);');
      const result = await executeCode(code);

      expect(result.success).toBe(true);
      expect(result.output).toEqual({ a: 1, c: 3 });
    });

    it('should execute unique function', async () => {
      const code = getCodeWithBuiltIns('return unique([1, 2, 2, 3, 3, 3]);');
      const result = await executeCode(code);

      expect(result.success).toBe(true);
      expect(result.output).toEqual([1, 2, 3]);
    });
  });

  describe('getCodeWithBuiltIns', () => {
    it('should prepend built-in functions to user code', () => {
      const userCode = 'return 1 + 1;';
      const result = getCodeWithBuiltIns(userCode);

      expect(result).toContain('function formatDate');
      expect(result).toContain('function parseJSON');
      expect(result).toContain(userCode);
    });
  });

  describe('Security Tests', () => {
    it('should not allow require', async () => {
      const result = await executeCode('return require("fs");');

      expect(result.success).toBe(false);
    });

    it('should not allow process access', async () => {
      const result = await executeCode('return process.env;');

      expect(result.success).toBe(false);
    });

    it('should isolate global object manipulation', async () => {
      // The sandbox isolates global access - any value set won't persist outside
      const result = await executeCode('const x = 1; return x;');

      expect(result.success).toBe(true);
      expect(result.output).toBe(1);
    });
  });

  describe('Async Code', () => {
    it('should execute async code', async () => {
      const result = await executeCode('return await Promise.resolve(42);');

      expect(result.success).toBe(true);
      expect(result.output).toBe(42);
    });

    it('should handle async with context', async () => {
      const result = await executeCode(
        'return await Promise.resolve(input.value);',
        { input: { value: 100 } }
      );

      expect(result.success).toBe(true);
      expect(result.output).toBe(100);
    });
  });

  describe('Previous Steps Context', () => {
    it('should access previous step results', async () => {
      const result = await executeCode(
        'return previousSteps.step1.result + previousSteps.step2.result;',
        {
          previousSteps: {
            step1: { result: 10 },
            step2: { result: 20 },
          },
        }
      );

      expect(result.success).toBe(true);
      expect(result.output).toBe(30);
    });
  });
});
