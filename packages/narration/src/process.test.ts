import { describe, expect, it } from 'vitest';
import { runProcess } from './process.ts';

const node = process.execPath;
const options = { timeoutMs: 10_000, maxOutputBytes: 1024 };

describe('runProcess', () => {
  it('passes input on stdin and returns stdout', async () => {
    const output = await runProcess(node, ['-e', 'process.stdin.pipe(process.stdout)'], {
      ...options,
      input: new TextEncoder().encode('hello; rm -rf /'),
    });
    expect(output.toString()).toBe('hello; rm -rf /');
  });

  it('reports a missing program by name', async () => {
    await expect(runProcess('/no/such/ffmpeg', [], options)).rejects.toThrow(
      'ffmpeg was not found at "/no/such/ffmpeg"',
    );
  });

  it('includes error output when the program fails', async () => {
    await expect(
      runProcess(node, ['-e', 'console.error("bad input"); process.exit(3)'], options),
    ).rejects.toThrow(/exited with 3: bad input/);
  });

  it('stops a program that writes too much', async () => {
    await expect(
      runProcess(node, ['-e', 'process.stdout.write("x".repeat(5000))'], options),
    ).rejects.toThrow(/more than 1024 bytes/);
  });

  it('stops a program that runs too long', async () => {
    await expect(
      runProcess(node, ['-e', 'setTimeout(() => {}, 60000)'], { ...options, timeoutMs: 200 }),
    ).rejects.toThrow(/was stopped/);
  });

  it('stops when aborted', async () => {
    const controller = new AbortController();
    const running = runProcess(node, ['-e', 'setTimeout(() => {}, 60000)'], {
      ...options,
      signal: controller.signal,
    });
    controller.abort(new Error('stopped by operator'));
    await expect(running).rejects.toThrow('stopped by operator');
  });
});
