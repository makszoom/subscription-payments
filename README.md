# Subscription Payments Kit — README for Agent

## Что это

Готовый набор файлов для подключения подписок через USDT (TRC-20) на статическом HTML-сайте.

Архитектура:
- **Firebase Auth** — вход через Google, UID пользователя
- **Firebase Firestore** — хранит `subscriptions/{uid}` и `used_txids/{txid}`
- **Cloudflare Worker** — проверяет txid через Trongrid API, записывает подписку
- **Trongrid API** (бесплатный, без ключа) — подтверждённые транзакции TRC-20

## Структура архива

```
subscription-payments-kit/
├── README.md                         # Этот файл
├── scripts/
│   └── cloudflare-worker.js          # Код Cloudflare Worker'а
├── js/
│   ├── auth-core.js                  # Firebase Auth (вход через Google)
│   └── payments.trongrid.js          # UI планов + верификация txid
├── html/
│   ├── login.html                    # Пример страницы входа
│   ├── subscribe.html                # Пример страницы подписки
│   └── dashboard.html                # Пример защищённой страницы
└── css/
    └── payments.css                  # Стили для pricing-карт и crypto-box
```

## Что нужно подставить (4 placeholder'а)

### 1. FIREBASE_CONFIG — в `js/auth-core.js`

Зайди в Firebase Console → Project Settings → General → Your apps → Web app → SDK setup and configuration → Config.

Скопируй объект `firebaseConfig` и вставь в `auth-core.js` вместо placeholder'а.

### 2. WORKER_URL — в `js/payments.trongrid.js`

После деплоя Cloudflare Worker'а (см. ниже) скопируй URL — например, `https://my-site-payments.username.workers.dev` — и вставь в `payments.trongrid.js`.

### 3. USDT_TRC20_ADDRESS — в двух местах

- В `scripts/cloudflare-worker.js` → константа `USDT_TRC20_ADDRESS`
- В `js/payments.trongrid.js` → константа `USDT_ADDRESS`

Это твой Base58 Tron-адрес (начинается с T).

### 4. FIREBASE_SERVICE_ACCOUNT_JSON — секрет Cloudflare

Скачай из Firebase Console → Project Settings → Service Accounts → Generate new private key.

Установи через:
```bash
wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
```

## Пошаговый Deployment Guide

### Шаг A. Firebase Setup

1. Создай новый проект в [Firebase Console](https://console.firebase.google.com/)
2. Authentication → Sign-in method → Google → Enable → Save
3. Firestore Database → Create database → Production mode → Region `eur3`
4. Settings → Service Accounts → Generate new private key → сохрани JSON

### Шаг B. Cloudflare Worker

```bash
npm install -g wrangler
wrangler login
mkdir my-payments-worker && cd my-payments-worker
wrangler init --yes
```

Скопируй `cloudflare-worker.js` из архива в `src/index.js`.

Отредактируй `wrangler.toml`:
```toml
name = "my-site-payments"
main = "src/index.js"
compatibility_date = "2024-01-01"
```

Установи секрет и задеплой:
```bash
wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON
wrangler deploy
```

Скопируй выданный URL.

### Шаг C. Сайт (статический HTML)

1. Скопируй папки `js/`, `css/`, `html/` в корень своего сайта
2. Подставь 4 placeholder'а (см. выше)
3. На каждую страницу добавь Firebase SDK в `<head>`:
```html
<script src="https://www.gstatic.com/firebasejs/9.22.0/firebase-app-compat.js"></script>
<script src="https://www.gstatic.com/firebasejs/9.22.0/firebase-auth-compat.js"></script>
<script src="https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore-compat.js"></script>
```
4. Задеплой сайт

### Шаг D. Тест

1. Открой `subscribe.html`, войди через Google
2. Отправь 12 USDT (TRC-20) на свой адрес
3. Скопируй txid → вставь → Verify
4. Должен редиректнуть на `dashboard.html`

## Дополнительные endpoint'ы Worker'а

| Path | Метод | Что делает |
|---|---|---|
| `/health` | GET | Проверка жизни |
| `/check-crypto-payment` | POST | Верификация txid |

## Security

- `FIREBASE_SERVICE_ACCOUNT_JSON` — ТОЛЬКО в секрете Cloudflare, никогда в клиентском коде
- Проверка txid происходит на стороне Worker (Trongrid API), клиент не доверяется
- `used_txids` предотвращает double-spending
- `only_confirmed=true` в Trongrid — только подтверждённые транзакции

## Адаптация под фреймворки (Next.js, React, Vue)

- Замени `firebase` глобал на npm-пакеты (`firebase/app`, `firebase/auth`, `firebase/firestore`)
- HTML-генерацию замени на JSX/Vue-компоненты
- Сохрани ту же структуру данных: `{ uid, txid, plan }` → Worker, `subscriptions/{uid}` в Firestore
- Worker остаётся без изменений

## Troubleshooting

**"Invalid JSON"** — проверь, что POST-body содержит `{ uid, txid, plan }` и Content-Type: application/json

**"Transaction not found"** — подожди 1-2 минуты для подтверждения, или проверь txid на [tronscan.org](https://tronscan.org)

**"Amount mismatch"** — убедись, что отправлено ровно $12 (monthly) или $50 (lifetime), а не меньше

**"Failed to authenticate with Firestore"** — проверь, что `FIREBASE_SERVICE_ACCOUNT_JSON` установлен через `wrangler secret`
