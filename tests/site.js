import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';

const types = {
  '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.txt': 'text/plain',
};

/** Serves a folder on a free port and remembers every request. */
export async function serve(folder) {
  const requests = [];
  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url, 'http://x');
    requests.push({ pathname, cookie: request.headers.cookie });
    const name = pathname === '/' ? 'index.html' : pathname;
    try {
      const file = await readFile(join(folder, name));
      response.writeHead(200, { 'content-type': types[extname(name)], 'set-cookie': 'secret=1' }).end(file);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/`, requests, close: () => server.close() };
}
