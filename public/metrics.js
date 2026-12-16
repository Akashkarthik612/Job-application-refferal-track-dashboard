/* Turns raw sheet rows into every number the dashboard shows.
   Works in the browser (window.JobMetrics) and in Node (module.exports). */
(function (root) {
  var DAY = 86400000;
  var WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  var RANGES = {
    today: { label: 'Today', days: 1 },
    '7d': { label: '7 days', days: 7 },
    '1m': { label: '1 month', days: 30 },
    '1y': { label: '1 year', days: 365 },
    all: { label: 'All time', days: null }
  };

  // ---------- parsing helpers ----------
  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' '); }

  function parseDate(s, fallbackYear) {
    if (s == null) return null;
    s = String(s).trim();
    var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
    if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]);
    m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})\b/);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]);
    if (fallbackYear) {
      m = s.match(/^(\d{1,2})\/(\d{1,2})\b/);
      if (m) return Date.UTC(fallbackYear, +m[2] - 1, +m[1]);
    }
    return null;
  }

  // First date written anywhere inside free text, e.g. "Call recruiter 23/12".
  function findDate(s, year) {
    var m = String(s || '').match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\b/);
    if (!m) return null;
    var d = +m[1], mo = +m[2];
    if (d < 1 || d > 31 || mo < 1 || mo > 12) return null;
    return Date.UTC(m[3] ? +m[3] : year, mo - 1, d);
  }

  function table(rows) {
    if (!rows || !rows.length) return { has: function () { return false; }, rows: [] };
    var head = rows[0].map(norm);
    var out = rows.slice(1).map(function (r) {
      return {
        get: function (names) {
          for (var i = 0; i < names.length; i++) {
            var k = head.indexOf(names[i]);
            if (k >= 0 && r[k] != null && String(r[k]).trim() !== '') return String(r[k]).trim();
          }
          return '';
        },
        empty: !r.some(function (c) { return String(c || '').trim() !== ''; })
      };
    }).filter(function (r) { return !r.empty; });
    return {
      rows: out,
      has: function (names) { return names.some(function (n) { return head.indexOf(n) >= 0; }); }
    };
  }

  function normType(raw) {
    var t = norm(raw);
    if (!t) return 'Not set';
    if (t === 'esn') return 'ESN';
    if (/consult|recruit|agency/.test(t)) return 'Consulting / agency';
    if (/big ?tech/.test(t)) return 'Big tech';
    if (/scale ?up/.test(t)) return 'Scale-up';
    if (/start ?up/.test(t)) return 'Startup';
    if (/research|universit|institute|public/.test(t)) return 'Research / public';
    if (/bank|asset|insur/.test(t)) return 'Bank / finance';
    if (/product|saas|fintech|^ai$|technology/.test(t)) return 'Product';
    return raw.trim();
  }

  function normStatus(raw) {
    var s = norm(raw);
    if (!s) return 'Applied';
    if (s.indexOf('reject') === 0) return 'Rejected';
    if (s.indexOf('wish') === 0) return 'Wishlist';
    if (s.indexOf('screen') === 0) return 'Screening';
    if (s.indexOf('final') === 0) return 'Final round';
    if (s.indexOf('interview') === 0 || s.indexOf('technical') === 0 || s.indexOf('system design') === 0) return 'Interview';
    if (s.indexOf('offer') === 0) return 'Offer';
    if (s.indexOf('clos') === 0 || s.indexOf('withdr') === 0 || s.indexOf('ghost') === 0) return 'Closed';
    return 'Applied';
  }

  function yes(v) { var s = norm(v); return s === 'yes' || s === 'y' || s === 'true' || s === 'oui'; }
  function no(v) { var s = norm(v); return s === 'no' || s === 'n' || s === 'false' || s === 'non'; }

  function parisToday(now) {
    var parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(now || new Date());
    var get = function (t) { return +parts.find(function (p) { return p.type === t; }).value; };
    return Date.UTC(get('year'), get('month') - 1, get('day'));
  }

  function fmt(ms) { var d = new Date(ms); return MON[d.getUTCMonth()] + ' ' + d.getUTCDate(); }
  function fmtLong(ms) { var d = new Date(ms); return WD[d.getUTCDay()] + ', ' + fmt(ms); }
  function isWeekend(ms) { var d = new Date(ms).getUTCDay(); return d === 0 || d === 6; }
  function pct(n, d) { return d ? Math.round(n / d * 1000) / 10 : 0; }
  function weekdaysIn(start, end) { var c = 0; for (var t = start; t <= end; t += DAY) if (!isWeekend(t)) c++; return c || 1; }

  // ---------- read the tabs ----------
  function readApplications(rows, year) {
    var t = table(rows);
    return t.rows.map(function (r) {
      var status = normStatus(r.get(['status']));
      var replyDate = parseDate(r.get(['reply date', 'first reply date']), year);
      var interviewDate = parseDate(r.get(['interview date']), year);
      var sureCol = r.get(['sure shot']);
      var e = r.get(['experience match']), s = r.get(['stack match']), q = r.get(['requirements match']);
      var sure = null;
      if (sureCol) sure = yes(sureCol) ? true : (no(sureCol) ? false : null);
      else if (e || s || q) sure = (yes(e) && yes(s) && yes(q)) ? true : ((no(e) || no(s) || no(q)) ? false : null);
      var nextText = r.get(['next step / date', 'next step date', 'next step']);
      var nextDate = parseDate(r.get(['next step date']), year);
      var nextGuess = nextDate == null ? findDate(nextText, year) : null;
      var positive = ['Screening', 'Interview', 'Final round', 'Offer'].indexOf(status) >= 0;
      return {
        date: parseDate(r.get(['date applied', 'date sent', 'date']), year),
        company: r.get(['company name', 'company']),
        role: r.get(['role title', 'role']),
        type: normType(r.get(['company type'])),
        region: r.get(['region']) || 'Not set',
        channel: r.get(['channel']) || 'Not set',
        status: status,
        sent: status !== 'Wishlist',
        responded: ['Rejected', 'Screening', 'Interview', 'Final round', 'Offer'].indexOf(status) >= 0 || !!replyDate,
        positive: positive,
        interview: ['Interview', 'Final round', 'Offer'].indexOf(status) >= 0 || !!interviewDate,
        finalRound: status === 'Final round' || status === 'Offer',
        offer: status === 'Offer',
        open: ['Applied', 'Screening', 'Interview', 'Final round'].indexOf(status) >= 0,
        replyDate: replyDate,
        sure: sure,
        miss: { experience: no(e), stack: no(s), requirements: no(q) },
        nextText: nextText,
        nextDate: nextDate,
        nextGuess: nextGuess
      };
    });
  }

  function readNetworking(rows, year) {
    var t = table(rows);
    return t.rows.map(function (r) {
      var kind = norm(r.get(['outreach type', 'kind']));
      return {
        date: parseDate(r.get(['date contacted', 'date']), year),
        name: r.get(['name', 'person']),
        company: r.get(['company']),
        referral: kind.indexOf('referral') >= 0,
        referralYes: yes(r.get(['referral answer', 'answer'])),
        followUp: parseDate(r.get(['follow-up date', 'follow up date']), year),
        next: r.get(['outcome / next step', 'next step'])
      };
    });
  }

  function readDailyLog(rows, year) {
    var t = table(rows);
    if (!t.rows.length) return null;
    var num = function (v) { var n = parseFloat(String(v).replace(',', '.')); return isNaN(n) ? 0 : n; };
    return t.rows.map(function (r) {
      return {
        date: parseDate(r.get(['date']), year),
        views: r.get(['linkedin profile views', 'profile views']) === '' ? null : num(r.get(['linkedin profile views', 'profile views'])),
        conns: num(r.get(['connection requests sent', 'connection requests'])),
        refAsk: num(r.get(['referral asks', 'referral requests'])),
        refYes: num(r.get(['referral yes', 'referrals accepted']))
      };
    }).filter(function (d) { return d.date != null; });
  }

  function readGoals(rows) {
    var g = { apps: 8, conns: 10, refs: 2 };
    var t = table(rows);
    t.rows.forEach(function (r) {
      var m = norm(r.get(['metric'])), v = parseFloat(r.get(['per weekday', 'target', 'daily target']));
      if (isNaN(v)) return;
      if (m.indexOf('application') >= 0) g.apps = v;
      else if (m.indexOf('connection') >= 0) g.conns = v;
      else if (m.indexOf('referral') >= 0) g.refs = v;
    });
    return g;
  }

  // ---------- breakdown helper ----------
  function breakdown(list, key, total) {
    var map = {};
    list.forEach(function (a) {
      var k = a[key];
      map[k] = map[k] || { name: k, apps: 0, responded: 0, positive: 0, interview: 0 };
      map[k].apps++; if (a.responded) map[k].responded++; if (a.positive) map[k].positive++; if (a.interview) map[k].interview++;
    });
    var rows = Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return b.apps - a.apps; });
    var max = rows.length ? rows[0].apps : 1;
    rows.forEach(function (r) {
      r.share = Math.round(r.apps / (total || 1) * 100);
      r.positiveRate = pct(r.positive, r.apps);
      r.responseRate = pct(r.responded, r.apps);
      r.w = Math.round(r.apps / max * 100);
    });
    return rows;
  }

  // ---------- main ----------
  function compute(tabs, rangeKey, now) {
    var today = parisToday(now);
    var year = new Date(today).getUTCFullYear();
    var apps = readApplications(tabs.Applications, year);
    var net = readNetworking(tabs.Networking, year);
    var log = readDailyLog(tabs['Daily Log'], year);
    var goals = readGoals(tabs.Goals);
    var range = RANGES[rangeKey] || RANGES['1m'];
    var hints = [];

    var dated = apps.filter(function (a) { return a.date != null && a.sent; });
    var first = dated.reduce(function (m, a) { return Math.min(m, a.date); }, today);
    var start = range.days ? today - (range.days - 1) * DAY : first;
    var inRange = function (d) { return d != null && d >= start && d <= today; };

    var sent = apps.filter(function (a) { return a.sent && (rangeKey === 'all' ? true : inRange(a.date)); });
    var undated = apps.filter(function (a) { return a.sent && a.date == null; }).length;

    // outreach: Daily Log wins, Networking tab is the fallback
    var conns = 0, refAsk = 0, refYes = 0, viewsSeries = null;
    var logRange = log ? log.filter(function (d) { return rangeKey === 'all' ? d.date <= today : inRange(d.date); }) : null;
    if (logRange) {
      logRange.forEach(function (d) { conns += d.conns; refAsk += d.refAsk; refYes += d.refYes; });
    } else {
      var netRange = net.filter(function (n) { return rangeKey === 'all' ? n.date != null : inRange(n.date); });
      conns = netRange.length;
      refAsk = netRange.filter(function (n) { return n.referral; }).length;
      refYes = netRange.filter(function (n) { return n.referral && n.referralYes; }).length;
      hints.push('Add a “Daily Log” tab to count connection requests, referral asks and LinkedIn profile views per day. Until then, connections are counted from the Networking tab.');
    }

    // chart buckets
    var chartStart = Math.min(start, today - 13 * DAY);
    var span = Math.round((today - chartStart) / DAY) + 1;
    var weekly = span > 45;
    var buckets = [], idx = {};
    var bucketKey = function (d) {
      if (!weekly) return d;
      var wd = (new Date(d).getUTCDay() + 6) % 7; return d - wd * DAY;
    };
    for (var t = bucketKey(chartStart); t <= today; t += weekly ? 7 * DAY : DAY) {
      idx[t] = buckets.length;
      buckets.push({ key: t, apps: 0, conns: 0, refAsk: 0, refYes: 0, views: 0, interviews: 0,
        label: weekly ? 'Week of ' + fmt(t) : fmtLong(t), short: fmt(t), inRange: weekly ? t + 6 * DAY >= start : t >= start });
    }
    apps.forEach(function (a) {
      if (!a.sent || a.date == null || a.date < chartStart || a.date > today) return;
      var b = buckets[idx[bucketKey(a.date)]]; if (b) { b.apps++; if (a.interview) b.interviews++; }
    });
    if (log) log.forEach(function (d) {
      if (d.date < chartStart || d.date > today) return;
      var b = buckets[idx[bucketKey(d.date)]]; if (b) { b.conns += d.conns; b.refAsk += d.refAsk; b.refYes += d.refYes; b.views += d.views || 0; }
    });
    else net.forEach(function (n) {
      if (n.date == null || n.date < chartStart || n.date > today) return;
      var b = buckets[idx[bucketKey(n.date)]]; if (b) { b.conns++; if (n.referral) b.refAsk++; if (n.referral && n.referralYes) b.refYes++; }
    });

    // LinkedIn profile views
    if (log && log.some(function (d) { return d.views != null; })) {
      var vr = logRange.filter(function (d) { return d.views != null; });
      viewsSeries = {
        total: vr.reduce(function (s, d) { return s + d.views; }, 0),
        days: vr.length,
        avg: vr.length ? Math.round(vr.reduce(function (s, d) { return s + d.views; }, 0) / vr.length * 10) / 10 : 0
      };
    }

    var total = sent.length;
    var responded = sent.filter(function (a) { return a.responded; }).length;
    var positive = sent.filter(function (a) { return a.positive; }).length;
    var interviews = sent.filter(function (a) { return a.interview; }).length;
    var finals = sent.filter(function (a) { return a.finalRound; }).length;
    var offers = sent.filter(function (a) { return a.offer; }).length;
    var rangeDays = Math.round((today - start) / DAY) + 1;
    var weekdays = weekdaysIn(Math.max(start, first), today);

    // sure shot
    var tagged = sent.filter(function (a) { return a.sure != null; });
    var sureList = tagged.filter(function (a) { return a.sure; }), justList = tagged.filter(function (a) { return !a.sure; });
    var openAll = apps.filter(function (a) { return a.open && a.sent; });
    var openTagged = openAll.filter(function (a) { return a.sure != null; });
    var missBase = justList.length || 1;
    var sure = {
      tagged: tagged.length, untagged: total - tagged.length,
      sureApps: sureList.length, justApps: justList.length,
      surePositive: pct(sureList.filter(function (a) { return a.positive; }).length, sureList.length),
      justPositive: pct(justList.filter(function (a) { return a.positive; }).length, justList.length),
      openSure: openTagged.filter(function (a) { return a.sure; }).length,
      openJust: openTagged.filter(function (a) { return !a.sure; }).length,
      openUntagged: openAll.length - openTagged.length,
      misses: [
        { label: 'Experience level', w: Math.round(justList.filter(function (a) { return a.miss.experience; }).length / missBase * 100) },
        { label: 'Tech stack', w: Math.round(justList.filter(function (a) { return a.miss.stack; }).length / missBase * 100) },
        { label: 'Listed requirements', w: Math.round(justList.filter(function (a) { return a.miss.requirements; }).length / missBase * 100) }
      ]
    };
    if (!tagged.length) hints.push('Fill “Experience match”, “Stack match” and “Requirements match” (Yes/No) on new applications to see sure shots vs just applied.');

    // replies and silence
    var older = sent.filter(function (a) { return a.date != null && a.date <= today - 14 * DAY; });
    var ghosted = older.filter(function (a) { return !a.responded; }).length;
    var waits = sent.filter(function (a) { return a.replyDate && a.date; }).map(function (a) { return (a.replyDate - a.date) / DAY; }).sort(function (x, y) { return x - y; });
    var medianReply = waits.length ? Math.round(waits[Math.floor(waits.length / 2)]) : null;

    // follow-ups due (open applications with a dated next step, plus networking follow-ups)
    // A date found inside free text only counts if it is recent: old notes often mention past dates.
    apps.forEach(function (a) { if (a.nextDate == null && a.nextGuess != null && a.nextGuess >= today - 14 * DAY) a.nextDate = a.nextGuess; });
    var followups = apps.filter(function (a) { return a.open && a.nextDate != null && a.nextDate <= today; })
      .map(function (a) { return { who: a.company, what: a.role, type: a.type, sent: a.date ? fmt(a.date) : '—', next: a.nextText || 'Follow up', due: a.nextDate, overdue: a.nextDate < today }; })
      .concat(net.filter(function (n) { return n.followUp != null && n.followUp <= today && n.followUp >= today - 30 * DAY; })
        .map(function (n) { return { who: n.company || n.name, what: n.name, type: 'Networking', sent: n.date ? fmt(n.date) : '—', next: n.next || 'Follow up', due: n.followUp, overdue: n.followUp < today }; }))
      .sort(function (a, b) { return a.due - b.due; });

    // goals and streak (always about today)
    var countOn = function (d) { return apps.filter(function (a) { return a.sent && a.date === d; }).length; };
    var todayLog = log ? log.find(function (d) { return d.date === today; }) : null;
    var todayNet = net.filter(function (n) { return n.date === today; });
    var goalRows = [
      { label: 'Applications', done: countOn(today), target: goals.apps },
      { label: 'Connection requests', done: todayLog ? todayLog.conns : todayNet.length, target: goals.conns },
      { label: 'Referral asks', done: todayLog ? todayLog.refAsk : todayNet.filter(function (n) { return n.referral; }).length, target: goals.refs }
    ].map(function (g) { g.w = Math.min(100, Math.round(g.done / (g.target || 1) * 100)); return g; });
    var streak = 0, cursor = today;
    if (countOn(today) < goals.apps) cursor -= DAY; // today still in progress
    for (var guard = 0; guard < 400; guard++, cursor -= DAY) {
      if (isWeekend(cursor)) continue;
      if (countOn(cursor) >= goals.apps) streak++; else break;
    }
    var monday = today - ((new Date(today).getUTCDay() + 6) % 7) * DAY;
    var week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map(function (l, k) {
      var d = monday + k * DAY, c = countOn(d);
      if (d > today) return { label: l, state: 'upcoming', aria: l + ': still to come' };
      if (d === today && c < goals.apps) return { label: l, state: 'today', aria: l + ': ' + c + ' so far' };
      return { label: l, state: c >= goals.apps ? 'met' : 'missed', aria: l + ': ' + c + ' applications' };
    });

    var types = breakdown(sent, 'type', total);
    var regions = breakdown(sent, 'region', total);
    var channels = breakdown(sent, 'channel', total);
    if (regions.length === 1 && regions[0].name === 'Not set') hints.push('Add a “Region” column to see where applications go geographically.');
    if (channels.length === 1 && channels[0].name === 'Not set') hints.push('Add a “Channel” column (Cold / Referral / Recruiter) to see which route gets replies.');

    // insights, written from the numbers
    var insights = [];
    var big = types.filter(function (r) { return r.apps >= 5 && r.name !== 'Not set'; });
    if (big.length) {
      var top = big[0];
      var best = big.slice().sort(function (a, b) { return b.responseRate - a.responseRate; })[0];
      insights.push(top.name + ' gets ' + top.share + '% of your applications; ' + top.responseRate + '% of them got any answer. ' +
        (best.name !== top.name ? best.name + ' answers most often (' + best.responseRate + '%).' : 'That is also the type that answers most often.'));
    }
    if (total) insights.push(responded + ' of ' + total + ' applications got an answer (' + pct(responded, total) + '%), ' + positive + ' reached screening or further.' +
      (older.length ? ' ' + pct(ghosted, older.length) + '% of those older than 14 days are still silent.' : ''));
    var rejected = sent.filter(function (a) { return a.status === 'Rejected'; }).length;
    if (responded >= 5 && rejected / responded >= 0.7) insights.push(Math.round(rejected / responded * 100) + '% of answers are rejections, so volume is not the bottleneck: getting past the CV screen is. Referrals and sure shots are the levers.');
    if (sure.sureApps && sure.justApps) insights.push('Sure shots reach screening ' + sure.surePositive + '% of the time vs ' + sure.justPositive + '% for just applied.');
    if (refAsk) insights.push(refAsk + ' referral asks, ' + refYes + ' said yes (' + pct(refYes, refAsk) + '%).');
    if (!total) insights.push('No applications logged in this period yet.');

    return {
      range: rangeKey, rangeLabel: range.label, ranges: RANGES,
      today: fmtLong(today), start: fmt(start), rangeDays: rangeDays,
      kpis: {
        apps: total, perWeekday: Math.round(total / weekdays * 10) / 10,
        conns: conns, refAsk: refAsk, refYes: refYes, refRate: pct(refYes, refAsk),
        responded: responded, responseRate: pct(responded, total),
        positive: positive, interviews: interviews, interviewRate: pct(interviews, total)
      },
      undated: rangeKey === 'all' ? 0 : undated,
      buckets: buckets, weekly: weekly,
      types: types, regions: regions, channels: channels,
      sure: sure,
      funnel: [
        { label: 'Sent', n: total }, { label: 'Got an answer', n: responded }, { label: 'Screening+', n: positive },
        { label: 'Interview', n: interviews }, { label: 'Final round', n: finals }, { label: 'Offer', n: offers }
      ],
      ghosted: older.length ? pct(ghosted, older.length) : null, ghostedN: ghosted, medianReply: medianReply,
      followups: followups.slice(0, 12), followupsTotal: followups.length,
      goals: goalRows, streak: streak, week: week,
      views: viewsSeries,
      insights: insights, hints: hints,
      openPipeline: openAll.length
    };
  }

  var api = { compute: compute, RANGES: RANGES, parseDate: parseDate, normType: normType };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.JobMetrics = api;
})(this);
