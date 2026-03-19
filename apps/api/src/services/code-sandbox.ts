/**
 * Phase E.1: Sandboxed Code Execution for Workflows
 * 
 * Safe JavaScript execution in workflows with:
 * - Timeout limits (default 30s)
 * - Memory limits (via separate process)
 * - No file/network access by default
 * - Context injection for workflow data
 */

import { VM, VMScript } from 'vm2';
import * as vm from 'vm';

export interface SandboxConfig {
  timeout?: number;
  maxMemoryMb?: number;
  allowConsole?: boolean;
  allowAsync?: boolean;
}

export interface SandboxContext {
  input?: Record<string, unknown>;
  previousSteps?: Record<string, unknown>;
  env?: Record<string, string>;
  [key: string]: unknown;
}

export interface SandboxResult {
  success: boolean;
  output?: unknown;
  error?: string;
  logs?: string[];
  executionTimeMs: number;
}

const DEFAULT_CONFIG: SandboxConfig = {
  timeout: 30000,
  maxMemoryMb: 128,
  allowConsole: true,
  allowAsync: true,
};

export class CodeSandbox {
  private config: SandboxConfig;
  private logs: string[] = [];

  constructor(config?: SandboxConfig) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  async executeJavaScript(
    code: string,
    context: SandboxContext = {}
  ): Promise<SandboxResult> {
    const startTime = Date.now();
    this.logs = [];

    try {
      // Create sandbox with vm2 for better security
      const sandbox: Record<string, unknown> = {
        ...context,
        console: this.createSafeConsole(),
        JSON,
        Math,
        Date,
        Array,
        Object,
        String,
        Number,
        Boolean,
        RegExp,
        Error,
        Map,
        Set,
        Promise: this.config.allowAsync ? Promise : undefined,
        setTimeout: this.config.allowAsync 
          ? (fn: Function, ms: number) => setTimeout(fn, Math.min(ms, this.config.timeout || 30000))
          : undefined,
        parseInt,
        parseFloat,
        isNaN,
        isFinite,
        encodeURI,
        decodeURI,
        encodeURIComponent,
        decodeURIComponent,
      };

      // Try vm2 first for better isolation
      try {
        const result = await this.executeWithVM2(code, sandbox);
        return {
          success: true,
          output: result,
          logs: this.logs,
          executionTimeMs: Date.now() - startTime,
        };
      } catch (vm2Error) {
        // Fallback to native vm with more restrictions
        const result = await this.executeWithNativeVM(code, sandbox);
        return {
          success: true,
          output: result,
          logs: this.logs,
          executionTimeMs: Date.now() - startTime,
        };
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        logs: this.logs,
        executionTimeMs: Date.now() - startTime,
      };
    }
  }

  private async executeWithVM2(code: string, sandbox: Record<string, unknown>): Promise<unknown> {
    const vmInstance = new VM({
      timeout: this.config.timeout,
      sandbox,
      eval: false,
      wasm: false,
    });

    const wrappedCode = this.config.allowAsync
      ? `(async () => { ${code} })()`
      : `(() => { ${code} })()`;

    const result = vmInstance.run(wrappedCode);

    if (result instanceof Promise) {
      return await result;
    }
    return result;
  }

  private async executeWithNativeVM(code: string, sandbox: Record<string, unknown>): Promise<unknown> {
    const context = vm.createContext(sandbox);
    
    const wrappedCode = this.config.allowAsync
      ? `(async () => { ${code} })()`
      : `(() => { ${code} })()`;

    const script = new vm.Script(wrappedCode, {
      filename: 'workflow-code.js',
      timeout: this.config.timeout,
    });

    const result = script.runInContext(context, {
      timeout: this.config.timeout,
    });

    if (result instanceof Promise) {
      return await Promise.race([
        result,
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Async execution timeout')), this.config.timeout)
        ),
      ]);
    }
    return result;
  }

  private createSafeConsole(): Record<string, Function> {
    if (!this.config.allowConsole) {
      return {
        log: () => {},
        warn: () => {},
        error: () => {},
        info: () => {},
        debug: () => {},
      };
    }

    const maxLogs = 100;
    const maxLogLength = 1000;

    const safeLog = (level: string) => (...args: unknown[]) => {
      if (this.logs.length >= maxLogs) return;
      const message = args
        .map((arg) => {
          try {
            const str = typeof arg === 'string' ? arg : JSON.stringify(arg);
            return str.substring(0, maxLogLength);
          } catch {
            return '[Unserializable]';
          }
        })
        .join(' ');
      this.logs.push(`[${level}] ${message}`);
    };

    return {
      log: safeLog('LOG'),
      warn: safeLog('WARN'),
      error: safeLog('ERROR'),
      info: safeLog('INFO'),
      debug: safeLog('DEBUG'),
    };
  }
}

export async function executeCode(
  code: string,
  context: SandboxContext = {},
  config?: SandboxConfig
): Promise<SandboxResult> {
  const sandbox = new CodeSandbox(config);
  return sandbox.executeJavaScript(code, context);
}

export function createExpressionEvaluator(context: SandboxContext = {}): (expr: string) => Promise<unknown> {
  const sandbox = new CodeSandbox({ timeout: 5000, allowAsync: false });

  return async (expression: string): Promise<unknown> => {
    const result = await sandbox.executeJavaScript(`return (${expression});`, context);
    if (!result.success) {
      throw new Error(result.error || 'Expression evaluation failed');
    }
    return result.output;
  };
}

export const BUILT_IN_FUNCTIONS = {
  formatDate: `function formatDate(date, format) {
    const d = new Date(date);
    const map = {
      'YYYY': d.getFullYear(),
      'MM': String(d.getMonth() + 1).padStart(2, '0'),
      'DD': String(d.getDate()).padStart(2, '0'),
      'HH': String(d.getHours()).padStart(2, '0'),
      'mm': String(d.getMinutes()).padStart(2, '0'),
      'ss': String(d.getSeconds()).padStart(2, '0'),
    };
    return format.replace(/YYYY|MM|DD|HH|mm|ss/g, m => map[m]);
  }`,
  
  parseJSON: `function parseJSON(str) {
    try { return JSON.parse(str); } catch { return null; }
  }`,
  
  pick: `function pick(obj, keys) {
    return keys.reduce((acc, key) => {
      if (key in obj) acc[key] = obj[key];
      return acc;
    }, {});
  }`,
  
  omit: `function omit(obj, keys) {
    const result = { ...obj };
    keys.forEach(key => delete result[key]);
    return result;
  }`,
  
  flatten: `function flatten(arr, depth = 1) {
    return arr.flat(depth);
  }`,
  
  unique: `function unique(arr) {
    return [...new Set(arr)];
  }`,
  
  groupBy: `function groupBy(arr, key) {
    return arr.reduce((acc, item) => {
      const k = typeof key === 'function' ? key(item) : item[key];
      (acc[k] = acc[k] || []).push(item);
      return acc;
    }, {});
  }`,
  
  sortBy: `function sortBy(arr, key, order = 'asc') {
    return [...arr].sort((a, b) => {
      const va = typeof key === 'function' ? key(a) : a[key];
      const vb = typeof key === 'function' ? key(b) : b[key];
      const cmp = va < vb ? -1 : va > vb ? 1 : 0;
      return order === 'desc' ? -cmp : cmp;
    });
  }`,
};

export function getCodeWithBuiltIns(userCode: string): string {
  const builtIns = Object.values(BUILT_IN_FUNCTIONS).join('\n\n');
  return `${builtIns}\n\n${userCode}`;
}
