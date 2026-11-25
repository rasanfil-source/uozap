function checkWebSocket() {
  return new Promise((resolve) => {
    const socket = new WebSocket('wss://web.whatsapp.com/ws/chat', {
      headers: { Origin: 'https://web.whatsapp.com' },
    });
    const finish = (status) => {
      clearTimeout(timeout);
      resolve(status);
      socket.close();
    };
    const timeout = setTimeout(() => finish('timeout'), 8000);
    socket.addEventListener('open', () => finish('open'), { once: true });
    socket.addEventListener('error', () => finish('error'), { once: true });
  });
}

export default async function (request) {
  if (request.method !== 'POST') {
    return Response.json({ error: 'POST required' }, { status: 405 });
  }
  return Response.json({
    ok: true,
    node: process.version,
    timestamp: new Date().toISOString(),
    requestId: crypto.randomUUID(),
    websocket: await checkWebSocket(),
  });
}
