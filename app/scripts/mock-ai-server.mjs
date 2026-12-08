import http from 'node:http';

const port = Number(process.argv[2] || 9444);
const server = http.createServer((request, response) => {
  if (request.method !== 'POST') { response.writeHead(404).end(); return; }
  let body = '';
  request.setEncoding('utf8');
  request.on('data', (chunk) => { body += chunk; });
  request.on('end', () => {
    let payload = {};
    try { payload = JSON.parse(body); } catch {}
    if (!payload.stream) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ choices: [{ message: { content: '{"memories":[]}' } }] }));
      return;
    }
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    response.write(': generation-started\n\n');
    const timer = setTimeout(() => {
      response.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '这条普通回复不应该在草稿存在时出现。' } }] })}\n\n`);
      response.end('data: [DONE]\n\n');
    }, 6_000);
    response.on('close', () => clearTimeout(timer));
  });
});

server.listen(port, '127.0.0.1', () => console.log(`mock-ai-ready:${port}`));
