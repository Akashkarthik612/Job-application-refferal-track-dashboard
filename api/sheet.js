// GET /api/sheet → { fetchedAt, tabs: { Applications: [[...]], Networking: [[...]], 'Daily Log': [[...]], Goals: [[...]] } }
// Reads the sheet with a Google service account (read-only). The sheet stays private:
// share it with the service account's email as Viewer, nothing else.
const { JWT } = require('google-auth-library');

const TABS = ['Applications', 'Networking', 'Daily Log', 'Goals'];

// Accept the key however it was pasted: with or without the JSON quotes, with "\n" written out,
// or with its line breaks turned into spaces. Rebuilds a clean PEM block.
function normalizeKey(raw) {
  let k = String(raw || '').trim();
  if ((k.startsWith('"') && k.endsWith('"')) || (k.startsWith("'") && k.endsWith("'"))) k = k.slice(1, -1);
  k = k.replace(/\\n/g, '\n').replace(/\r/g, '');
  const m = k.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
  if (!m) return null;
  const body = m[2].replace(/[^A-Za-z0-9+/=]/g, '');
  if (!body) return null;
  return `-----BEGIN ${m[1]}-----\n${body.match(/.{1,64}/g).join('\n')}\n-----END ${m[1]}-----\n`;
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
  if (!cred.key) return res.status(500).json({ error: 'The private key could not be read. It must include the lines -----BEGIN PRIVATE KEY----- and -----END PRIVATE KEY-----.' });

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
    else if (/permission|403/i.test(msg)) msg = 'Google refused access. Share the sheet with ' + cred.email + ' as Viewer.';
    console.error('sheet read failed:', msg);
    res.status(502).json({ error: msg });
  }
};
