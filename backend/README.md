# Backend локального MVP

Node.js + TypeScript + Fastify + PostgreSQL. Внутренний `JobWorker` работает в
процессе Fastify: забирает задания из PostgreSQL и выполняет блоки B1–B4 через
`MockProvider` или `QuanteexChatProvider`; обработка очереди выполняется внутри процесса backend.

## Быстрый запуск

Из корня `mvp/`:

```powershell
if (-not (Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
# Для Quanteex добавь локально в backend/.env ключ и LLM_MODE=quanteex.
docker compose up -d --build
```

Backend доступен на `http://127.0.0.1:3081`; host port публикуется только на
loopback. PostgreSQL доступен на `127.0.0.1:5433`. Начальная схема применяется
к пустому volume миграцией `backend/migrations/001_init.sql`.

Тесты/сборка из папки `mvp/backend/` в отдельном терминале:

```powershell
npm ci
$env:DATABASE_URL = 'postgres://mvp:mvp_local_only@127.0.0.1:5433/mvp'
npm test
npm run build
```

Тесты создают отдельные временные схемы PostgreSQL и не очищают данные демо.

## Режимы модели

По умолчанию `LLM_MODE=mock`: worker выполняет B1–B4 через deterministic mock
без сети и расходов. Mock задаёт один вопрос B2; чтобы завершить демо, ответь
на него через веб-чат.

Для платных вызовов Quanteex настрой локальный `backend/.env`:

```dotenv
LLM_MODE=quanteex
QUANTEEX_API_KEY=<вставь локально, не коммить>
QUANTEEX_MODEL=gpt-6-luna
QUANTEEX_BASE_URL=https://api.quanteex.com/v1
LLM_TIMEOUT_MS=90000
```

В актуальном каталоге Quanteex модель называется **GPT-6 Luna**, точный ID —
`gpt-6-luna`. Это соответствует выбору команды, ранее устно названному GPT-6.1
Luna. Перед платным запросом проверь доступ ключа без генерации:

```powershell
Invoke-RestMethod -Uri 'https://api.quanteex.com/v1/models/gpt-6-luna' -Headers @{ Authorization = "Bearer $env:QUANTEEX_API_KEY" }
```

API key не добавляй в браузер, Dockerfile, логи, commit или публичную
документацию. Adapter посылает один non-streaming Chat Completions запрос с
JSON mode и `n:1`; ответ повторно проверяется схемой B1–B4. Timeout, 429, 5xx,
пустой/невалидный JSON переводят заказ в `awaiting_approval` с `block_failure`.
Автоматического повтора платной генерации нет: таймаут/502 не доказывает, что
предыдущий запрос не выполнился. `Retry-After` сохраняется для решения оператора.

## Контракт браузерного чата

Браузер генерирует отдельный секрет на заказ: 32 байта через
`crypto.getRandomValues(new Uint8Array(32))`, base64url без padding. Секрет
хранится локально в браузере; Fastify сохраняет только SHA-256. Запросы создания
и чтения/ответа используют `Authorization: Bearer <chat_secret>` и UUID
`Idempotency-Key`. Потерянный секрет восстановить нельзя.

```js
const bytes = crypto.getRandomValues(new Uint8Array(32));
const secret = btoa(String.fromCharCode(...bytes))
  .replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const created = await fetch('http://127.0.0.1:3081/api/chat/orders', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Origin: 'http://127.0.0.1:3081',
    Authorization: `Bearer ${secret}`,
    'Idempotency-Key': crypto.randomUUID()
  },
  body: JSON.stringify({ message: 'Напиши пост для открытия кофейни.' })
});
```

Дальше опрашивай `GET /api/chat/orders/{order_id}?after={poll_cursor}` раз в
5 секунд и отправляй ответ через `POST /api/chat/orders/{order_id}/messages`.

## Панель и ограничения

Панель использует `/api/overview`, `/api/orders`, `/api/order/{id}`,
`/events`, approval, read и pause. Полные формы описаны в
[`../docs/ИНТЕРФЕЙСЫ.md`](../docs/ИНТЕРФЕЙСЫ.md). Контракты B1–B4 находятся в
[`../contracts/blocks.schema.json`](../contracts/blocks.schema.json).

Backend рассчитан на loopback, панель без авторизации — на одного локального
оператора и вымышленные заявки. Не публикуй порт API, не используй клиентские
данные и не запускай полученный от модели код.
