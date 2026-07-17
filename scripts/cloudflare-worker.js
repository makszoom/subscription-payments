/**
 * Cloudflare Worker — Direct USDT (TRC-20) Payment Verification
 *
 * Endpoints:
 *   POST /check-crypto-payment  → verify txid, activate subscription
 *   GET  /health                → health check
 *
 * Secret (set via wrangler secret put FIREBASE_SERVICE_ACCOUNT_JSON):
 *   FIREBASE_SERVICE_ACCOUNT_JSON  — full service account JSON as string
 */

// --- Config (REPLACE THESE) ---
const USDT_TRC20_ADDRESS = 'YOUR_USDT_TRC20_ADDRESS';  // e.g. 'TBEymscYret4g8TJmniPKsoYJhD6b1A6gB'
const FIREBASE_PROJECT_ID = 'YOUR_FIREBASE_PROJECT_ID'; // e.g. 'my-new-site'

const PLAN_AMOUNTS = {
  monthly:  12_000_000,   // $12 USDT, decimals=6 (micro-USDT)
  lifetime: 50_000_000    // $50 USDT, decimals=6
};

// --- Trongrid: verify USDT transaction on TRC-20 ---
async function checkTrongridTransaction(txid) {
  const url = `https://api.trongrid.io/v1/accounts/${USDT_TRC20_ADDRESS}/transactions/trc20?limit=50&only_confirmed=true`;
  const resp = await fetch(url);
  if (!resp.ok) return { ok: false, error: 'Trongrid API error: ' + resp.status };

  const data = await resp.json();
  if (!data.success) return { ok: false, error: 'Trongrid returned error' };

  for (const tx of (data.data || [])) {
    if (tx.transaction_id !== txid) continue;

    const symbol = tx.token_info?.symbol;
    if (symbol !== 'USDT') {
      return { ok: false, error: 'Transaction is not USDT (got ' + symbol + ')' };
    }

    const to = tx.to || '';
    if (to !== USDT_TRC20_ADDRESS) {
      return { ok: false, error: 'Transaction sent to wrong address: ' + to };
    }

    const amount = parseInt(tx.value || '0', 10);
    return { ok: true, amount, from: tx.from };
  }

  return { ok: false, error: 'Transaction not found in last 50 confirmed. Wait for confirmation and try again.' };
}

// --- Firestore: check if txid already used ---
async function isTxidUsed(txid, token) {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/used_txids/${txid}`;
  const resp = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
  return resp.status === 200;
}

// --- Firestore: mark txid as used ---
async function writeUsedTxid(txid, uid, plan, amount, token) {
  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/used_txids/${txid}`;
  const resp = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      fields: {
        uid: { stringValue: uid },
        plan: { stringValue: plan },
        amount: { integerValue: amount.toString() },
        timestamp: { timestampValue: new Date().toISOString() }
      }
    })
  });
  return resp.ok;
}

// --- Firebase Admin: get OAuth2 access token via JWT assertion ---
async function getFirebaseAccessToken() {
  const sa = JSON.parse(FIREBASE_SERVICE_ACCOUNT_JSON);

  function b64(str) {
    return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  const header = { alg: 'RS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: sa.token_uri,
    exp: now + 3600,
    iat: now
  };

  const headerB64 = b64(JSON.stringify(header));
  const claimsB64 = b64(JSON.stringify(claims));
  const toSign = `${headerB64}.${claimsB64}`;

  const keyData = sa.private_key.replace(/\\n/g, '\n');
  const pemHeader = '-----BEGIN PRIVATE KEY-----';
  const pemFooter = '-----END PRIVATE KEY-----';
  const pemBody = keyData.replace(pemHeader, '').replace(pemFooter, '').replace(/\s/g, '');
  const binaryKey = Uint8Array.from(atob(pemBody), c => c.charCodeAt(0));

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'pkcs8',
    binaryKey,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(toSign));
  const sigB64 = b64(String.fromCharCode(...new Uint8Array(sig)));

  const jwt = `${toSign}.${sigB64}`;

  const resp = await fetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`
  });
  const data = await resp.json();
  return data.access_token;
}

// --- Write subscription document to Firestore ---
async function writeSubscription(uid, plan, status, expiresAt) {
  const token = await getFirebaseAccessToken();
  const fields = {
    status: { stringValue: status },
    plan: { stringValue: plan },
    updatedAt: { timestampValue: new Date().toISOString() }
  };
  if (expiresAt) {
    fields.expiresAt = { timestampValue: expiresAt };
  }

  const url = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/subscriptions/${uid}`;
  const resp = await fetch(url, {
    method: 'PATCH',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ fields })
  });
  return resp.ok;
}

// --- CORS helper ---
function corsHeaders(origin = '*') {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  };
}

// --- Main ---
export default {
  async fetch(request, env) {
    globalThis.FIREBASE_SERVICE_ACCOUNT_JSON = env.FIREBASE_SERVICE_ACCOUNT_JSON;

    const url = new URL(request.url);
    const requestOrigin = request.headers.get('Origin') || '*';

    if (url.pathname === '/health') {
      return new Response('OK', { status: 200, headers: corsHeaders(requestOrigin) });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          ...corsHeaders(requestOrigin),
          'Access-Control-Max-Age': '86400'
        }
      });
    }

    if (url.pathname === '/check-crypto-payment' && request.method === 'POST') {
      let reqData;
      try { reqData = JSON.parse(await request.text()); } catch {
        return jsonResponse(400, { error: 'Invalid JSON' }, requestOrigin);
      }

      const { uid, txid, plan } = reqData;
      if (!uid || !txid || !plan) {
        return jsonResponse(400, { error: 'Missing uid/txid/plan' }, requestOrigin);
      }
      if (!PLAN_AMOUNTS[plan]) {
        return jsonResponse(400, { error: 'Invalid plan. Use monthly or lifetime' }, requestOrigin);
      }

      // 1. Verify on Trongrid
      const trx = await checkTrongridTransaction(txid);
      if (!trx.ok) {
        return jsonResponse(400, { error: trx.error }, requestOrigin);
      }

      // 2. Check amount
      const required = PLAN_AMOUNTS[plan];
      if (trx.amount < required) {
        const got = (trx.amount / 1_000_000).toFixed(2);
        const need = (required / 1_000_000).toFixed(2);
        return jsonResponse(400, { error: `Amount mismatch. Expected $${need} USDT, received $${got} USDT` }, requestOrigin);
      }

      // 3. Get Firebase token
      let fbToken;
      try { fbToken = await getFirebaseAccessToken(); }
      catch (e) { return jsonResponse(500, { error: 'Failed to authenticate with Firestore' }, requestOrigin); }

      // 4. Check double-spend
      if (await isTxidUsed(txid, fbToken)) {
        return jsonResponse(400, { error: 'This transaction was already used' }, requestOrigin);
      }

      // 5. Write subscription
      const expiresAt = plan === 'monthly'
        ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
        : null;
      const subOk = await writeSubscription(uid, plan, 'active', expiresAt);
      if (!subOk) {
        return jsonResponse(500, { error: 'Failed to write subscription to Firestore' }, requestOrigin);
      }

      // 6. Mark txid as used (best effort)
      await writeUsedTxid(txid, uid, plan, trx.amount, fbToken);

      return jsonResponse(200, { success: true, plan, amount_usdt: trx.amount / 1_000_000, txid }, requestOrigin);
    }

    return new Response('Not found', { status: 404, headers: corsHeaders(requestOrigin) });
  }
};

function jsonResponse(status, body, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) }
  });
}
