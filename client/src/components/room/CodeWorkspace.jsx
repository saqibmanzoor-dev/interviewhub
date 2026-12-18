import React, { useState } from 'react';
import Editor from '@monaco-editor/react';
import { CheckCircle2, Play, Terminal, XCircle } from 'lucide-react';
import { Badge, Button } from '../ui';

const LANGUAGES = [
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'python', label: 'Python' },
  { id: 'java', label: 'Java' },
  { id: 'cpp', label: 'C++' }
];

export default function CodeWorkspace({
  code,
  language,
  onCodeChange,
  onLanguageChange,
  challenges,
  activeChallenge,
  canSwitchChallenge,
  onSelectChallenge,
  onRunCode,
  running,
  executionResult
}) {
  const [outputTab, setOutputTab] = useState('console');
  const [customInput, setCustomInput] = useState('');

  const testCases = executionResult?.testCases || [];

  return (
    <div className="flex h-full flex-col bg-[#09090b] min-w-0">
      {/* Editor Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-[#0b0b0d] px-3 py-2">
        <div className="flex items-center gap-2">
          <select
            value={language}
            onChange={(e) => onLanguageChange(e.target.value)}
            className="h-7 rounded-md border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-200 focus:border-zinc-500 focus:outline-none"
          >
            {LANGUAGES.map((l) => (
              <option key={l.id} value={l.id}>{l.label}</option>
            ))}
          </select>

          {canSwitchChallenge && challenges.length > 0 && (
            <select
              value={activeChallenge?._id || ''}
              onChange={(e) => onSelectChallenge(e.target.value)}
              className="h-7 max-w-[200px] rounded-md border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-200 focus:border-zinc-500 focus:outline-none"
            >
              <option value="">Freeform IDE</option>
              {challenges.map((ch) => (
                <option key={ch._id} value={ch._id}>
                  {ch.title} ({ch.difficulty})
                </option>
              ))}
            </select>
          )}
        </div>

        <Button
          size="xs"
          loading={running}
          onClick={() => onRunCode(customInput)}
        >
          <Play className="h-3 w-3" />
          Run Code
        </Button>
      </div>

      {/* Monaco Editor */}
      <div className="flex-1 min-h-[260px]">
        <Editor
          height="100%"
          language={language === 'cpp' ? 'cpp' : language}
          theme="vs-dark"
          value={code}
          onChange={(val) => onCodeChange(val ?? '')}
          options={{
            fontSize: 13,
            fontFamily: "'JetBrains Mono', monospace",
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            padding: { top: 12 },
            tabSize: 2,
            automaticLayout: true
          }}
        />
      </div>

      {/* Output / Test Results Pane */}
      <div className="h-52 border-t border-zinc-800 bg-[#0b0b0d] flex flex-col">
        <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-1.5">
          <div className="flex items-center gap-1">
            {[
              { id: 'console', label: 'Console' },
              { id: 'tests', label: `Tests${testCases.length ? ` (${executionResult?.passRate || testCases.length})` : ''}` },
              { id: 'stdin', label: 'Input' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setOutputTab(t.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  outputTab === t.id
                    ? 'bg-zinc-800 text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {executionResult && (
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <Badge variant={executionResult.status === 'Success' ? 'emerald' : 'rose'}>
                {executionResult.status}
              </Badge>
              {executionResult.executionTimeMs !== undefined && (
                <span className="text-zinc-500">{executionResult.executionTimeMs}ms</span>
              )}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3 font-mono text-xs">
          {outputTab === 'stdin' ? (
            <textarea
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Optional custom input exposed as STDIN in JavaScript…"
              className="h-full w-full resize-none rounded-md border border-zinc-800 bg-zinc-950 p-2 text-xs text-zinc-200 focus:border-zinc-600 focus:outline-none"
            />
          ) : outputTab === 'tests' ? (
            testCases.length === 0 ? (
              <p className="text-zinc-500">Run code with an attached challenge to see test results.</p>
            ) : (
              <div className="space-y-2">
                {testCases.map((tc) => (
                  <div
                    key={tc.testCaseIndex}
                    className="rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-zinc-200">
                        Case #{tc.testCaseIndex} {tc.isHidden ? '(Hidden)' : ''}
                      </span>
                      {tc.passed ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Passed
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-rose-400">
                          <XCircle className="h-3.5 w-3.5" /> Failed
                        </span>
                      )}
                    </div>
                    {!tc.isHidden && (
                      <div className="text-[11px] text-zinc-400 space-y-0.5">
                        <div>In: <span className="text-zinc-300">{tc.input}</span></div>
                        <div>Expected: <span className="text-zinc-300">{tc.expected}</span> · Got: <span className={tc.passed ? 'text-emerald-400' : 'text-rose-400'}>{tc.actual}</span></div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : !executionResult ? (
            <div className="flex items-center gap-2 text-zinc-500">
              <Terminal className="h-3.5 w-3.5" />
              <span>Press Run Code to execute in the isolated worker sandbox.</span>
            </div>
          ) : (
            <div className="space-y-2 whitespace-pre-wrap">
              {executionResult.stdout && <div className="text-zinc-200">{executionResult.stdout}</div>}
              {executionResult.stderr && <div className="text-rose-400">{executionResult.stderr}</div>}
              {!executionResult.stdout && !executionResult.stderr && (
                <div className="text-zinc-500">(No console output)</div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
