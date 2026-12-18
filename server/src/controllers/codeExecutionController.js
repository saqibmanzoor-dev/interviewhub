import path from 'path';
import { fileURLToPath } from 'url';
import { Worker } from 'worker_threads';
import mongoose from 'mongoose';
import CodingChallenge from '../models/CodingChallenge.js';
import AnalyticsEvent from '../models/AnalyticsEvent.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKER_PATH = path.resolve(__dirname, '../utils/jsRunnerWorker.js');

const FORBIDDEN_PATTERNS = [
  /\bprocess\b/,
  /\brequire\s*\(/,
  /\bimport\s+/,
  /\bchild_process\b/,
  /\bfs\b\s*\./,
  /\b__dirname\b/,
  /\b__filename\b/,
  /\bconstructor\s*\]?\s*\(/,
  /\bFunction\s*\(/,
  /\beval\s*\(/,
  /\bglobalThis\b/
];

function runJsInWorker({ code, testCases, customInput, timeoutMs = 2500 }) {
  return new Promise((resolve) => {
    const worker = new Worker(WORKER_PATH, {
      workerData: { code, testCases, customInput },
      env: {},
      execArgv: [],
      resourceLimits: {
        maxOldGenerationSizeMb: 64,
        maxYoungGenerationSizeMb: 16
      }
    });

    let settled = false;
    const timer = setTimeout(async () => {
      if (settled) return;
      settled = true;
      await worker.terminate().catch(() => {});
      resolve({
        stdout: '',
        stderr: 'Execution timed out (exceeded 2.5s limit).',
        testResults: []
      });
    }, timeoutMs);

    worker.on('message', (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate().catch(() => {});
      resolve(result);
    });

    worker.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout: '',
        stderr: err?.message || 'Sandbox execution error.',
        testResults: []
      });
    });

    worker.on('exit', (exitCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        stdout: '',
        stderr: exitCode !== 0 ? 'Execution terminated due to memory or runtime limit.' : '',
        testResults: []
      });
    });
  });
}

export async function executeCode(req, res, next) {
  try {
    const {
      code,
      language = 'javascript',
      challengeId,
      customInput,
      stdin
    } = req.body || {};

    if (typeof code !== 'string' || !code.trim()) {
      return res.status(400).json({ success: false, message: 'No code provided.' });
    }
    if (code.length > 50_000) {
      return res.status(400).json({ success: false, message: 'Code exceeds maximum allowed size (50KB).' });
    }

    const normalizedLang = String(language || 'javascript').toLowerCase().trim();
    const resolvedInput = typeof customInput === 'string' ? customInput : (typeof stdin === 'string' ? stdin : '');

    if (normalizedLang === 'javascript' || normalizedLang === 'typescript') {
      for (const pattern of FORBIDDEN_PATTERNS) {
        if (pattern.test(code)) {
          return res.json({
            success: true,
            data: {
              status: 'Execution Error',
              stdout: '',
              stderr: 'Security Policy Violation: Access to system APIs (process, fs, child_process, require, eval, Function) is forbidden.',
              executionTimeMs: 0,
              testCases: [],
              passRate: null
            }
          });
        }
      }
    }

    let challenge = null;
    if (challengeId && mongoose.Types.ObjectId.isValid(challengeId)) {
      challenge = await CodingChallenge.findById(challengeId).lean();
    }

    const startTime = Date.now();
    let stdout = '';
    let stderr = '';
    let rawTestResults = [];

    if (normalizedLang === 'javascript') {
      const workerResult = await runJsInWorker({
        code,
        testCases: (challenge?.testCases || []).map((tc) => ({
          input: tc.input,
          expectedOutput: tc.expectedOutput,
          isHidden: Boolean(tc.isHidden)
        })),
        customInput: resolvedInput
      });
      stdout = workerResult.stdout || '';
      stderr = workerResult.stderr || '';
      rawTestResults = workerResult.testResults || [];
    } else {
      stderr = `Server-side execution for '${normalizedLang}' requires an external sandbox runner (set CODE_RUNNER_URL). JavaScript runs natively in the isolated worker sandbox.`;
    }

    const duration = Date.now() - startTime;
    const isCandidate = !req.user || req.user.role === 'candidate';

    // Redact hidden test case inputs/expected/actual values for candidates
    const sanitizedTestCases = rawTestResults.map((tc) => {
      if (tc.isHidden && isCandidate) {
        return {
          testCaseIndex: tc.testCaseIndex,
          input: '[Hidden]',
          expected: '[Hidden]',
          actual: tc.passed ? 'Passed' : 'Failed',
          passed: tc.passed,
          isHidden: true
        };
      }
      return tc;
    });

    const passedCount = sanitizedTestCases.filter((tc) => tc.passed).length;

    if (req.user?._id) {
      AnalyticsEvent.create({
        actorId: req.user._id,
        eventType: 'code_executed',
        metadata: {
          language: normalizedLang,
          durationMs: duration,
          passedCount,
          totalCases: sanitizedTestCases.length
        }
      }).catch(() => {});
    }

    return res.json({
      success: true,
      data: {
        status: stderr ? 'Execution Error' : 'Success',
        stdout,
        stderr,
        executionTimeMs: duration,
        testCases: sanitizedTestCases,
        passRate:
          sanitizedTestCases.length > 0
            ? `${passedCount}/${sanitizedTestCases.length}`
            : null
      }
    });
  } catch (err) {
    return next(err);
  }
}
