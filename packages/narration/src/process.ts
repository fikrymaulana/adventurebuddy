import { spawn } from 'node:child_process';
import { basename } from 'node:path';

export interface RunOptions {
  /** Bytes for the program's standard input. */
  input?: Uint8Array;
  timeoutMs: number;
  maxOutputBytes: number;
  signal?: AbortSignal;
}

const STDERR_TAIL = 2000;

/**
 * Runs a program with an argument array, never through a shell, and returns its standard
 * output. Content text is only ever passed as data (stdin or one argument), so it cannot be
 * interpreted as a command.
 */
export function runProcess(
  file: string,
  args: readonly string[],
  options: RunOptions,
): Promise<Buffer> {
  const name = basename(file);
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: options.timeoutMs,
      killSignal: 'SIGKILL',
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = '';
    let failure: Error | undefined;

    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > options.maxOutputBytes) {
        failure ??= new Error(`${name} produced more than ${String(options.maxOutputBytes)} bytes`);
        child.kill('SIGKILL');
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-STDERR_TAIL);
    });
    // The program may exit before reading all input; its exit status tells what went wrong.
    child.stdin.on('error', () => undefined);

    child.on('error', (error: NodeJS.ErrnoException) => {
      failure ??=
        error.code === 'ENOENT'
          ? new Error(`${name} was not found at "${file}"`, { cause: error })
          : error;
    });
    child.on('close', (code, signal) => {
      if (options.signal?.aborted) {
        reject(options.signal.reason as Error);
      } else if (failure) {
        reject(failure);
      } else if (code !== 0) {
        const reason = signal ? `was stopped (${signal})` : `exited with ${String(code)}`;
        reject(new Error(`${name} ${reason}: ${stderr.trim() || 'no error output'}`));
      } else {
        resolve(Buffer.concat(chunks));
      }
    });

    child.stdin.end(options.input ?? new Uint8Array());
  });
}
