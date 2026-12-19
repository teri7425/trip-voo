import { readFile, writeFile } from 'node:fs/promises';
// 매일 SEC 공시와 주가를 받아 roe_data.json을 새로 만드는 스크립트
(async function main(readFile, writeFile, console, process) {
  const UA = { 'User-Agent': 'roe-checker personal use teri7425@gmail.com' };
  const NAMES = {AAPL:'Apple',MSFT:'Microsoft',GOOGL:'Alphabet',META:'Meta',AMZN:'Amazon',NVDA:'Nvidia',TXN:'Texas Instruments',ADBE:'Adobe',COST:'Costco',WMT:'Walmart',KO:'Coca-Cola',PEP:'PepsiCo',PG:'Procter & Gamble',JNJ:'Johnson & Johnson',LLY:'Eli Lilly',MRK:'Merck',ABBV:'AbbVie',ABT:'Abbott',TMO:'Thermo Fisher',DHR:'Danaher',UNP:'Union Pacific',CAT:'Caterpillar',DE:'Deere',HON:'Honeywell',LMT:'Lockheed Martin',GD:'General Dynamics',NOC:'Northrop Grumman',UPS:'UPS',NKE:'Nike',SBUX:'Starbucks',MCD:'McDonalds',HD:'Home Depot',LOW:'Lowes',TJX:'TJX',ROST:'Ross Stores',ORLY:'OReilly Auto',AZO:'AutoZone',CL:'Colgate-Palmolive',KMB:'Kimberly-Clark',MDLZ:'Mondelez',ADP:'ADP',PAYX:'Paychex',INTU:'Intuit',CSCO:'Cisco',ORCL:'Oracle',QCOM:'Qualcomm',AMAT:'Applied Materials',LRCX:'Lam Research',V:'Visa',MA:'Mastercard'};
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const days = (a, b) => (new Date(b) - new Date(a)) / 864e5;
  async function getJSON(url, headers) {
    let err;
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(url, { headers });
        if (r.ok) return await r.json();
        err = new Error('HTTP ' + r.status);
        if (r.status !== 429 && r.status < 500) throw err;
      } catch (e) { err = e; }
      await sleep(1500 * (i + 1));
    }
    throw err;
  }
  function pickF(g, tags, needDur, unit) {
    const best = {};
    for (const tag of tags) {
      const u = g[tag] && g[tag].units && g[tag].units[unit || 'USD'];
      if (!u) continue;
      const m = {};
      u.forEach(x => {
        if (!/^10-K/.test(x.form)) return;
        if (needDur && !(x.start && days(x.start, x.end) > 340 && days(x.start, x.end) < 390)) return;
        const y = x.end.slice(0, 4);
        if (!m[y] || x.filed > m[y].filed) m[y] = x;
      });
      for (const y of Object.keys(m)) if (!best[y]) best[y] = m[y];
    }
    return best;
  }
  let old = {};
  try { old = JSON.parse(await readFile('roe_data.json', 'utf8')).stocks || {}; } catch (e) {}
  const tk = await getJSON('https://www.sec.gov/files/company_tickers.json', UA);
  const cik = {};
  Object.values(tk).forEach(x => cik[x.ticker] = String(x.cik_str).padStart(10, '0'));
  const stocks = {}, failed = [];
  for (const t of Object.keys(NAMES)) {
    try {
      await sleep(200);
      const j = await getJSON('https://data.sec.gov/api/xbrl/companyfacts/CIK' + cik[t] + '.json', UA);
      const g = j.facts['us-gaap'] || {};
      const ni = pickF(g, ['NetIncomeLoss', 'ProfitLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic'], true);
      const eq = pickF(g, ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'], false);
      const rev = pickF(g, ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet'], true);
      const as = pickF(g, ['Assets'], false);
      const ys = Object.keys(ni).filter(y => eq[y] !== undefined).sort();
      if (ys.length < 6) throw new Error('data ' + ys.length + ' years');
      const last = +ys[ys.length - 1], lk = String(last);
      const r = []; let q = 0;
      for (let y = last - 9; y <= last; y++) {
        const k = String(y);
        if (ni[k] && eq[k]) { r.push(Math.round(ni[k].val / eq[k].val * 100)); if (eq[k].val <= 0) q++; } else r.push(null);
      }
      const m = rev[lk] ? Math.round(ni[lk].val / rev[lk].val * 1000) / 10 : null;
      const v = (as[lk] && eq[lk].val > 0) ? Math.round(as[lk].val / eq[lk].val * 10) / 10 : null;
      let eps = null, fy = null;
      const e1 = pickF(g, ['EarningsPerShareDiluted'], true, 'USD/shares');
      const ek = Object.keys(e1).sort();
      if (ek.length) { const x = e1[ek[ek.length - 1]]; eps = x.val; fy = x.end.slice(0, 7); }
      else {
        const sh = pickF(g, ['WeightedAverageNumberOfDilutedSharesOutstanding'], true, 'shares');
        const nk = Object.keys(ni).sort(), yk = nk[nk.length - 1];
        if (sh[yk]) { eps = ni[yk].val / sh[yk].val; fy = ni[yk].end.slice(0, 7); }
      }
      const o = { n: NAMES[t], l: last, r, m, v, q, eps: eps === null ? null : Math.round(eps * 100) / 100, fy };
      try {
        const y = await getJSON('https://query1.finance.yahoo.com/v8/finance/chart/' + t + '?range=1y&interval=1d', { 'User-Agent': 'Mozilla/5.0' });
        const res = y.chart.result[0];
        const cl = res.indicators.quote[0].close.filter(x => x != null);
        const price = res.meta.regularMarketPrice, hi = Math.max(...cl), lo = Math.min(...cl);
        o.p = Math.round(price * 100) / 100;
        o.pos = Math.round((price - lo) / (hi - lo) * 100);
        o.pe = eps && eps > 0 ? Math.round(price / eps * 10) / 10 : null;
      } catch (e) {
        failed.push(t + ' price: ' + e.message);
        const p = old[t] || {};
        o.p = p.p ?? null; o.pos = p.pos ?? 50;
        o.pe = (o.eps && o.eps > 0 && p.p) ? Math.round(p.p / o.eps * 10) / 10 : null;
      }
      stocks[t] = o;
    } catch (e) {
      failed.push(t + ': ' + e.message);
      if (old[t]) stocks[t] = old[t];
    }
  }
  if (Object.keys(stocks).length < 40) { console.error('too few stocks, keeping old file', failed); process.exit(1); }
  await writeFile('roe_data.json', JSON.stringify({ updated: new Date().toISOString().slice(0, 10), failed, stocks }));
  console.log('ok', Object.keys(stocks).length, 'failed:', failed);
})(readFile, writeFile, console, process);
