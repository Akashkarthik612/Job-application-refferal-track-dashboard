// GET /api/sheet → { fetchedAt, tabs: { Applications: [[...]], Networking: [[...]], 'Daily Log': [[...]], Goals: [[...]] } }
// Reads the sheet with a Google service account (read-only). The sheet stays private:
// share it with the service account's email as Viewer, nothing else.
const { JWT } = require('google-auth-library');

const TABS = ['Applications', 'Networking', 'Daily Log', 'Goals'];

// Accept the key however it was pasted: with or without the JSON quotes, with "\n" written out,
// or with its line breaks turned into spaces. Rebuilds a clean PEM block.
function normalizeKey(raw) {
  let k = String(raw || '').trim();
  // The whole JSON file pasted into the key field: take its private_key.
  if (k.startsWith('{')) { try { k = String(JSON.parse(k).private_key || ''); } catch (e) { /* fall through */ } }
  if ((k.startsWith('"') && k.endsWith('"')) || (k.startsWith("'") && k.endsWith("'"))) k = k.slice(1, -1);
  k = k.replace(/\\n/g, '\n').replace(/\r/g, '');
  const m = k.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  let type = 'PRIVATE KEY', body;
  if (m) { type = m[1]; body = m[2]; }
  else body = k.replace(/-----[A-Z ]*-----/g, ''); // only the middle part, or a broken header
  body = body.replace(/[^A-Za-z0-9+/=]/g, '');
  if (body.length < 800) return null; // a real key body is about 1,600 characters
  return `-----BEGIN ${type}-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END ${type}-----\n`;
}

// Safe summary for the logs: shape only, never any part of the key.
function describe(raw) {
  const k = String(raw || '').trim();
  const kind = !k ? 'empty'
    : k.startsWith('{') ? 'looks like JSON'
    : /^[0-9a-f]{40}$/i.test(k) ? 'looks like private_key_id (40 hex characters), not the key'
    : /^\d{15,25}$/.test(k) ? 'looks like client_id (digits), not the key'
    : /@/.test(k) && k.length < 200 ? 'looks like an email address, not the key'
    : 'text';
  return `length ${k.length}, ${kind}, BEGIN line: ${/-----BEGIN/.test(k) ? 'yes' : 'no'}, END line: ${/-----END/.test(k) ? 'yes' : 'no'}, literal \\n: ${/\\n/.test(k) ? 'yes' : 'no'}, line breaks: ${/\n/.test(k) ? 'yes' : 'no'}`;
}

// Either the whole downloaded JSON in GOOGLE_SERVICE_ACCOUNT_JSON, or the two fields separately.
function credentials() {
  const json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (json) {
    try {
      const j = JSON.parse(json);
      return { email: j.client_email, key: normalizeKey(j.private_key) };
    } catch (e) {
      return { error: 'GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON. Paste the whole downloaded key file, from { to }.' };
    }
  }
  return { email: (process.env.GOOGLE_CLIENT_EMAIL || '').trim().replace(/^"|"$/g, ''), key: normalizeKey(process.env.GOOGLE_PRIVATE_KEY) };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const pass = process.env.DASHBOARD_KEY;
  if (pass && req.headers['x-dashboard-key'] !== pass) return res.status(401).json({ error: 'locked' });

  const SHEET_ID = (process.env.SHEET_ID || '').trim();
  const cred = credentials();
  if (cred.error) return res.status(500).json({ error: cred.error });
  if (!SHEET_ID) return res.status(500).json({ error: 'SHEET_ID is not set.' });
  if (!cred.email) return res.status(500).json({ error: 'The service account email is missing (GOOGLE_CLIENT_EMAIL).' });
  if (!cred.key) {
    const what = describe(process.env.GOOGLE_SERVICE_ACCOUNT_JSON ? (function () { try { return JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON).private_key; } catch (e) { return ''; } })() : process.env.GOOGLE_PRIVATE_KEY);
    console.error('private key unreadable:', what);
    return res.status(500).json({ error: 'The private key could not be read (' + what + '). Easiest fix: put the whole downloaded JSON file into GOOGLE_SERVICE_ACCOUNT_JSON.' });
  }

  try {
    const client = new JWT({ email: cred.email, key: cred.key, scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(SHEET_ID)}`;

    // Only ask for tabs that exist, so adding "Daily Log" or "Goals" later needs no code change.
    const meta = await client.request({ url: `${base}?fields=sheets.properties.title` });
    const have = meta.data.sheets.map(s => s.properties.title);
    const tabs = TABS.filter(t => have.includes(t));

    const params = new URLSearchParams({ valueRenderOption: 'FORMATTED_VALUE' });
    tabs.forEach(t => params.append('ranges', `'${t.replace(/'/g, "''")}'!A1:AZ10000`));
    const r = await client.request({ url: `${base}/values:batchGet?${params}` });

    const out = {};
    (r.data.valueRanges || []).forEach((v, i) => { out[tabs[i]] = v.values || []; });
    res.status(200).json({ fetchedAt: new Date().toISOString(), tabs: out });
  } catch (e) {
    let msg = (e.response && e.response.data && e.response.data.error && e.response.data.error.message) || e.message;
    if (/DECODER|PEM|asn1|private key/i.test(msg)) msg = 'The private key could not be read. Paste the whole downloaded JSON file into GOOGLE_SERVICE_ACCOUNT_JSON instead.';
    else if (/invalid_grant|account not found/i.test(msg)) msg = 'Google does not recognise ' + cred.email + ' together with this key. The email and the key must come from the same downloaded JSON file (its client_email and private_key). Easiest fix: put the whole file into GOOGLE_SERVICE_ACCOUNT_JSON.';
    else if (/permission|403/i.test(msg)) msg = 'Google refused access. Share the sheet with ' + cred.email + ' as Viewer.';
    console.error('sheet read failed:', msg);
    res.status(502).json({ error: msg });
  }
};
