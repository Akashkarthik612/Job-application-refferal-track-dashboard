// GET /api/sheet → { fetchedAt, tabs: { Applications: [[...]], Networking: [[...]], 'Daily Log': [[...]], Goals: [[...]] } }
// Reads the sheet with a Google service account (read-only). The sheet stays private:
// share it with the service account's email as Viewer, nothing else.
const { JWT } = require('google-auth-library');

const TABS = ['Applications', 'Networking', 'Daily Log', 'Goals'];

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const key = process.env.DASHBOARD_KEY;
  if (key && req.headers['x-dashboard-key'] !== key) return res.status(401).json({ error: 'locked' });

  const { SHEET_ID, GOOGLE_CLIENT_EMAIL, GOOGLE_PRIVATE_KEY } = process.env;
  if (!SHEET_ID || !GOOGLE_CLIENT_EMAIL || !GOOGLE_PRIVATE_KEY) {
    return res.status(500).json({ error: 'Missing SHEET_ID, GOOGLE_CLIENT_EMAIL or GOOGLE_PRIVATE_KEY' });
  }

  try {
    const client = new JWT({
      email: GOOGLE_CLIENT_EMAIL,
      key: GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']
    });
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
    const msg = (e.response && e.response.data && e.response.data.error && e.response.data.error.message) || e.message;
    res.status(502).json({ error: msg });
  }
};
