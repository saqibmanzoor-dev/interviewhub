import vm from 'vm';
import { parentPort, workerData } from 'worker_threads';

const MAX_OUTPUT_CHARS = 32 * 1024;
const PREFERRED_FN_NAMES = ['solution', 'twoSum', 'reverseList', 'isValid', 'merge', 'maxSubArray'];

function formatArg(arg) {
  if (typeof arg === 'string') return arg;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

function appendBounded(buf, text) {
  if (buf.total >= MAX_OUTPUT_CHARS) return;
  const remaining = MAX_OUTPUT_CHARS - buf.total;
  const slice = text.length > remaining ? `${text.slice(0, remaining)}\n[Output truncated]` : text;
  buf.lines.push(slice);
  buf.total += slice.length;
}

function parseTestInput(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    // Support multi-argument comma-separated inputs like `[2,7,11,15], 9`
    try {
      return JSON.parse(`[${raw}]`);
    } catch {
      return raw;
    }
  }
}

function run() {
  const { code, testCases = [], customInput } = workerData;
  const stdoutBuf = { lines: [], total: 0 };
  const stderrBuf = { lines: [], total: 0 };
  const testResults = [];

  // Null-prototype context prevents direct host-Object prototype leakage
  const sandbox = Object.create(null);
  sandbox.console = Object.freeze({
    log: (...args) => appendBounded(stdoutBuf, args.map(formatArg).join(' ')),
    error: (...args) => appendBounded(stderrBuf, args.map(formatArg).join(' ')),
    warn: (...args) => appendBounded(stdoutBuf, `[WARN] ${args.map(formatArg).join(' ')}`)
  });
  sandbox.STDIN = typeof customInput === 'string' ? customInput : '';

  const context = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false }
  });

  const baselineKeys = new Set(Object.keys(context));

  try {
    const script = new vm.Script(code, { filename: 'candidate.js' });
    const returnedValue = script.runInContext(context, { timeout: 1500 });
    if (returnedValue !== undefined) {
      appendBounded(stdoutBuf, `Returned: ${formatArg(returnedValue)}`);
    }

    // Locate candidate-defined function without ever picking built-in globals like Array
    let targetFn = null;
    for (const name of PREFERRED_FN_NAMES) {
      if (typeof context[name] === 'function') {
        targetFn = context[name];
        break;
      }
    }
    if (!targetFn) {
      for (const key of Object.keys(context)) {
        if (!baselineKeys.has(key) && typeof context[key] === 'function') {
          targetFn = context[key];
          break;
        }
      }
    }

    for (let i = 0; i < testCases.length; i++) {
      const tc = testCases[i];
      let actualOutput = '';
      try {
        if (!targetFn) {
          throw new Error('No solution function found. Define a named function in your code.');
        }
        const parsedInput = parseTestInput(tc.input);
        context.__ih_fn__ = targetFn;
        context.__ih_args__ = parsedInput;
        const runner = new vm.Script(
          'JSON.stringify(Array.isArray(__ih_args__) ? __ih_fn__(...__ih_args__) : __ih_fn__(__ih_args__))',
          { filename: 'test-runner.js' }
        );
        const result = runner.runInContext(context, { timeout: 1000 });
        actualOutput = result === undefined ? 'undefined' : String(result);
      } catch (err) {
        actualOutput = `ERR: ${err?.message || 'Execution error'}`;
      }

      const cleanExpected = String(tc.expectedOutput || '').replace(/\s+/g, '');
      const cleanActual = String(actualOutput || '').replace(/\s+/g, '');
      const passed = cleanExpected === cleanActual;

      testResults.push({
        testCaseIndex: i + 1,
        input: tc.input,
        expected: tc.expectedOutput,
        actual: actualOutput,
        passed,
        isHidden: Boolean(tc.isHidden)
      });
    }
  } catch (err) {
    appendBounded(stderrBuf, err?.message || 'Runtime error');
  }

  parentPort.postMessage({
    stdout: stdoutBuf.lines.join('\n'),
    stderr: stderrBuf.lines.join('\n'),
    testResults
  });
}

run();
