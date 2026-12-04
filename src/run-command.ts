import { spawn, type ChildProcess } from 'node:child_process';

export type RunResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
};

export type RunOptions = {
  cwd?: string;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type RunFn = (argv: string[], options: RunOptions) => Promise<RunResult>;

/** Spawn argv without a shell, collect stdout/stderr, and SIGKILL on timeout or abort. */
export const runCommand: RunFn = (argv, { cwd, timeoutMs, signal }) => {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    let child: ChildProcess;

    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, stdout, stderr });
    };

    const [file, ...rest] = argv;
    if (file === undefined) {
      resolve({ exitCode: null, stdout: '', stderr: 'argv is empty' });
      return;
    }

    try {
      child = spawn(file, rest, {
        cwd,
        stdio: ['ignore', 'pipe', 'pipe'],
        signal,
        killSignal: 'SIGKILL',
      });
    } catch (error) {
      resolve({
        exitCode: null,
        stdout: '',
        stderr: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    timer = setTimeout(() => {
      child.kill('SIGKILL');
    }, timeoutMs);

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr?.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('error', (error) => {
      stderr += error instanceof Error ? error.message : String(error);
      finish(null);
    });
    child.on('close', (code) => {
      finish(code);
    });
  });
};
