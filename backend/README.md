# Backend локального MVP

Node.js + TypeScript + Fastify + PostgreSQL. Fastify — единственный владелец
данных и статусов; n8n получает задания только через внутренний worker-listener.

## Локальный запуск

Из корня `mvp/`:

```powershell
Copy-Item backend/.env.example backend/.env
# Сгенерируй случайный WORKER_TOKEN длиной не менее 32 символов в backend/.env.
docker compose up -d postgres
cd backend
npm ci
npm run build
npm test
npm run dev
```

Браузерный API доступен на `http://127.0.0.1:3081`. Внутри контейнера Fastify
слушает `0.0.0.0`, но Docker публикует browser port только на host
`127.0.0.1:3081`; worker listener `3082` вообще не публикуется на host и доступен
только из приватной Compose-сети. PostgreSQL доступен только на `127.0.0.1:5433`. Начальная схема автоматически
применяется чистым PostgreSQL volume из `backend/migrations/001_init.sql`.

Локальный `.env` и данные баз не коммитятся. В браузере создавай отдельный
32-байтовый чат-секрет (base64url без padding); Fastify хранит только SHA-256
хеш. При создании заявки передавай секрет как `Authorization: Bearer ...`.

Пример создания заказа и чтения чата. Секрет создаётся в браузере через
`crypto.getRandomValues(new Uint8Array(32))`, кодируется в base64url без padding
и сохраняется локально клиентом:

```js
const bytes = crypto.getRandomValues(new Uint8Array(32));
const secret = btoa(String.fromCharCode(...bytes))
  .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const key = crypto.randomUUID();
const created = await fetch('http://127.0.0.1:3081/api/chat/orders', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Origin: 'http://127.0.0.1:3081',
    Authorization: `Bearer ${secret}`,
    'Idempotency-Key': key
  },
  body: JSON.stringify({ message: 'Напиши пост для открытия кофейни.' })
});
const order = await created.json();
```

Затем получать новые реплики: `GET /api/chat/orders/{order_id}?after={poll_cursor}`
с тем же Bearer-секретом, примерно раз в 5 секунд. Для ответа отправить
`POST /api/chat/orders/{order_id}/messages` с `{ "text": "..." }` и новым
`Idempotency-Key`. Fastify хранит только SHA-256 чата; потерянный секрет
невозможно восстановить.

Для панели есть `GET /api/overview`, `GET /api/orders`, `GET /api/order/{id}`,
`GET /api/order/{id}/events`, approval, read и pause. Полные формы ответов,
ошибок и worker callbacks описаны в [`../docs/ИНТЕРФЕЙСЫ.md`](../docs/ИНТЕРФЕЙСЫ.md).

Worker вызывает `POST http://backend:3082/internal/worker/jobs/claim`,
`.../heartbeat` и `.../result` из приватной сети Compose. Импортируемый n8n
workflow ещё не добавлен. Ключ Quanteex хранится только в credentials n8n.
Точный ID GPT-6.1 Luna нужно подтвердить по каталогу провайдера; до этого
реальные LLM-вызовы не выполняются. Тесты используют контрактные ответы B1–B4.

## Тесты и ограничения

`npm test` создаёт отдельную случайную PostgreSQL-схему на запуск и удаляет её;
демо-таблицы не очищаются. Backend работает на loopback-хосте, панель без
авторизации рассчитана на одного локального оператора и фиктивные заявки. Не
публикуй порт API, не используй настоящие клиентские данные и не запускай
создаваемый заказом код.
