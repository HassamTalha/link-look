// Just enough of the DevTools protocol to load an extension and press its button.
// Test libraries do not show an extension's own window, so this talks to Chromium directly.

import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';

export async function startChromium(extension) {
  const profile = await mkdtemp(join(tmpdir(), 'link-look-'));
  const child = spawn(
    process.env.CHROMIUM ?? chromium.executablePath(),
    [
      '--headless=new', '--no-first-run', '--remote-debugging-pipe',
      '--enable-unsafe-extension-debugging', `--user-data-dir=${profile}`,
      ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
  const [, , , input, output] = child.stdio;
  const waiting = new Map();
  let last = 0;
  let rest = '';
  output.setEncoding('utf8').on('data', (chunk) => {
    const messages = (rest + chunk).split('\0');
    rest = messages.pop();
    for (const { id, result, error } of messages.map((message) => JSON.parse(message))) {
      const call = waiting.get(id);
      waiting.delete(id);
      if (error) call?.reject(new Error(error.message));
      else call?.resolve(result);
    }
  });
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      waiting.set(++last, { resolve, reject });
      input.write(`${JSON.stringify({ id: last, method, params, sessionId })}\0`);
    });

  async function target(type, url) {
    for (let tries = 0; tries < 100; tries++) {
      const { targetInfos } = await send('Target.getTargets', { filter: [{}] });
      const found = targetInfos.find((info) => info.type === type && info.url.startsWith(url));
      if (found) return found.targetId;
      await sleep(100);
    }
    throw new Error(`No ${type} at ${url}`);
  }

  async function attach(targetId) {
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const run = async (expression) => {
      const { result, exceptionDetails } = await send(
        'Runtime.evaluate',
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      );
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
      return result.value;
    };
    const until = async (expression) => {
      for (let tries = 0; tries < 150; tries++) {
        if (await run(expression)) return;
        await sleep(100);
      }
      throw new Error(`Never true: ${expression}`);
    };
    return { run, until, send: (method, params) => send(method, params, sessionId) };
  }

  const { id } = await send('Extensions.loadUnpacked', { path: extension });

  return {
    /** Opens a page, presses the toolbar button, and returns the window that opens. */
    async look(url) {
      const { targetId } = await send('Target.createTarget', { url });
      await (await attach(targetId)).until(
        'location.href !== "about:blank" && document.readyState === "complete"',
      );
      await send('Extensions.triggerAction', { id, targetId: await target('tab', url) });
      const popup = await attach(await target('page', `chrome-extension://${id}/`));
      await popup.until('Boolean(document.querySelector("main:not([aria-busy])"))');
      return {
        ...popup,
        text: (selector) => popup.run(`document.querySelector(${JSON.stringify(selector)}).innerText`),
        count: (selector) => popup.run(`document.querySelectorAll(${JSON.stringify(selector)}).length`),
        close: () => send('Target.closeTarget', { targetId }),
      };
    },
    async close() {
      const ended = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await ended;
      await rm(profile, { recursive: true, force: true, maxRetries: 5 });
    },
  };
}
