import { useState, useEffect, useCallback, useRef } from "react";

// ─── TIMEFRAMES ───────────────────────────────────────────────────────────────
const TIMEFRAMES = [
  { label: "1m",  value: "1m",  ms: 60000 },
  { label: "5m",  value: "5m",  ms: 300000 },
  { label: "15m", value: "15m", ms: 900000 },
  { label: "30m", value: "30m", ms: 1800000 },
  { label: "1h",  value: "1h",  ms: 3600000 },
  { label: "4h",  value: "4h",  ms: 14400000 },
  { label: "1d",  value: "1d",  ms: 86400000 },
];

// ═══════════════════════════════════════════════════════════════
// WORLD-CLASS INDICATORS
// ═══════════════════════════════════════════════════════════════

function calcEMA(arr, period) {
  if (arr.length < period) return [];
  const k = 2 / (period + 1);
  let ema = arr.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const out = new Array(period - 1).fill(null);
  out.push(ema);
  for (let i = period; i < arr.length; i++) {
    ema = arr[i] * k + ema * (1 - k);
    out.push(ema);
  }
  return out;
}

function calcSMA(arr, period) {
  return arr.map((_, i) =>
    i < period - 1 ? null : arr.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0) / period
  );
}

// RSI-14
function calcRSI(closes, period = 14) {
  if (closes.length < period + 1) return [];
  const out = new Array(period).fill(null);
  let g = 0, l = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    d >= 0 ? (g += d) : (l -= d);
  }
  let ag = g / period, al = l / period;
  out.push(al === 0 ? 100 : 100 - 100 / (1 + ag / al));
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    ag = (ag * (period - 1) + Math.max(d, 0)) / period;
    al = (al * (period - 1) + Math.max(-d, 0)) / period;
    out.push(al === 0 ? 100 : 100 - 100 / (1 + ag / al));
  }
  return out;
}

// MACD (12,26,9)
function calcMACD(closes) {
  const e12 = calcEMA(closes, 12);
  const e26 = calcEMA(closes, 26);
  const line = e12.map((v, i) => v != null && e26[i] != null ? v - e26[i] : null);
  const valid = line.filter(v => v != null);
  const sig = calcEMA(valid, 9);
  const offset = line.length - valid.length;
  const fullSig = new Array(offset).fill(null).concat(sig);
  const hist = line.map((v, i) => v != null && fullSig[i] != null ? v - fullSig[i] : null);
  return { line, signal: fullSig, hist };
}

// Bollinger Bands (20,2)
function calcBB(closes, period = 20, mult = 2) {
  return closes.map((_, i) => {
    if (i < period - 1) return null;
    const sl = closes.slice(i - period + 1, i + 1);
    const mean = sl.reduce((a, b) => a + b, 0) / period;
    const std = Math.sqrt(sl.reduce((a, b) => a + (b - mean) ** 2, 0) / period);
    return { upper: mean + mult * std, mid: mean, lower: mean - mult * std, std };
  });
}

// Stochastic RSI (14,14,3,3)
function calcStochRSI(closes) {
  const rsi = calcRSI(closes, 14).filter(v => v != null);
  if (rsi.length < 14) return { k: null, d: null };
  const kArr = [];
  for (let i = 13; i < rsi.length; i++) {
    const sl = rsi.slice(i - 13, i + 1);
    const mn = Math.min(...sl), mx = Math.max(...sl);
    kArr.push(mx === mn ? 50 : ((rsi[i] - mn) / (mx - mn)) * 100);
  }
  const smoothK = kArr.length >= 3 ? kArr.slice(-3).reduce((a, b) => a + b, 0) / 3 : kArr[kArr.length - 1];
  const d = kArr.length >= 6 ? kArr.slice(-6, -3).reduce((a, b) => a + b, 0) / 3 : smoothK;
  return { k: smoothK, d };
}

// ATR (14)
function calcATR(candles, period = 14) {
  if (candles.length < period + 1) return null;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const { high: h, low: l, close: pc_prev } = { high: candles[i].high, low: candles[i].low, close: candles[i - 1].close };
    trs.push(Math.max(h - l, Math.abs(h - pc_prev), Math.abs(l - pc_prev)));
  }
  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i++) atr = (atr * (period - 1) + trs[i]) / period;
  return atr;
}

// VWAP
function calcVWAP(candles) {
  let pv = 0, v = 0;
  for (const c of candles) { const t = (c.high + c.low + c.close) / 3; pv += t * c.volume; v += c.volume; }
  return v > 0 ? pv / v : null;
}

// Ichimoku Cloud (9,26,52)
function calcIchimoku(candles) {
  const highs = candles.map(c => c.high);
  const lows  = candles.map(c => c.low);
  const n = candles.length;
  const hh = (arr, i, p) => Math.max(...arr.slice(Math.max(0, i - p + 1), i + 1));
  const ll = (arr, i, p) => Math.min(...lows.slice(Math.max(0, i - p + 1), i + 1));
  const tenkan  = n > 9  ? (hh(highs, n-1, 9)  + ll(lows, n-1, 9))  / 2 : null;
  const kijun   = n > 26 ? (hh(highs, n-1, 26) + ll(lows, n-1, 26)) / 2 : null;
  const senkouA = tenkan && kijun ? (tenkan + kijun) / 2 : null;
  const senkouB = n > 52 ? (hh(highs, n-1, 52) + ll(lows, n-1, 52)) / 2 : null;
  return { tenkan, kijun, senkouA, senkouB };
}

// Williams %R (14)
function calcWilliamsR(candles, period = 14) {
  if (candles.length < period) return null;
  const sl = candles.slice(-period);
  const hh = Math.max(...sl.map(c => c.high));
  const ll = Math.min(...sl.map(c => c.low));
  const close = candles[candles.length - 1].close;
  return hh === ll ? -50 : ((hh - close) / (hh - ll)) * -100;
}

// CCI (20)
function calcCCI(candles, period = 20) {
  if (candles.length < period) return null;
  const sl = candles.slice(-period);
  const tps = sl.map(c => (c.high + c.low + c.close) / 3);
  const mean = tps.reduce((a, b) => a + b, 0) / period;
  const md = tps.reduce((a, b) => a + Math.abs(b - mean), 0) / period;
  return md === 0 ? 0 : (tps[tps.length - 1] - mean) / (0.015 * md);
}

// OBV (On Balance Volume)
function calcOBV(candles) {
  let obv = 0;
  const obvArr = [0];
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].close > candles[i - 1].close) obv += candles[i].volume;
    else if (candles[i].close < candles[i - 1].close) obv -= candles[i].volume;
    obvArr.push(obv);
  }
  const recent = obvArr.slice(-5);
  const trend = recent[recent.length - 1] > recent[0] ? "rising" : "falling";
  return { value: obv, trend };
}

// Supertrend (ATR-based, factor=3)
function calcSupertrend(candles, period = 10, factor = 3) {
  if (candles.length < period + 1) return null;
  const atr = calcATR(candles, period);
  if (!atr) return null;
  const price = candles[candles.length - 1].close;
  const hl2 = (candles[candles.length - 1].high + candles[candles.length - 1].low) / 2;
  const upper = hl2 + factor * atr;
  const lower = hl2 - factor * atr;
  return { bullish: price > lower, upper, lower };
}

// ═══════════════════════════════════════════════════════════════
// MASTER SIGNAL ENGINE
// ═══════════════════════════════════════════════════════════════
function generateSignal(candles, timeframe) {
  if (!candles || candles.length < 52) return null;
  const closes = candles.map(c => c.close);
  const price  = closes[closes.length - 1];

  // Calculate all indicators
  const ema9   = calcEMA(closes, 9);
  const ema21  = calcEMA(closes, 21);
  const ema50  = calcEMA(closes, 50);
  const ema200 = calcEMA(closes, Math.min(200, closes.length - 1));
  const sma20  = calcSMA(closes, 20);
  const rsiArr = calcRSI(closes, 14);
  const macd   = calcMACD(closes);
  const bb     = calcBB(closes, 20, 2);
  const stoch  = calcStochRSI(closes);
  const atr    = calcATR(candles, 14);
  const vwap   = calcVWAP(candles.slice(-50));
  const ichi   = calcIchimoku(candles);
  const willR  = calcWilliamsR(candles, 14);
  const cci    = calcCCI(candles, 20);
  const obv    = calcOBV(candles);
  const st     = calcSupertrend(candles, 10, 3);

  const e9   = ema9[ema9.length - 1];
  const e21  = ema21[ema21.length - 1];
  const e50  = ema50[ema50.length - 1];
  const e200 = ema200[ema200.length - 1];
  const rsi  = rsiArr[rsiArr.length - 1];
  const hist = macd.hist[macd.hist.length - 1];
  const prevHist = macd.hist[macd.hist.length - 2];
  const macdLine = macd.line[macd.line.length - 1];
  const macdSig  = macd.signal[macd.signal.length - 1];
  const bbLast   = bb[bb.length - 1];

  let score = 0;
  const indicators = [];

  // 1. EMA Trend Stack (weight: 3)
  if (e9 && e21 && e50) {
    if (e9 > e21 && e21 > e50) {
      score += 3;
      indicators.push({ name: "EMA Stack (9/21/50)", verdict: "BULL", detail: "Perfect bull alignment" });
    } else if (e9 < e21 && e21 < e50) {
      score -= 3;
      indicators.push({ name: "EMA Stack (9/21/50)", verdict: "BEAR", detail: "Perfect bear alignment" });
    } else if (e9 > e21) {
      score += 1;
      indicators.push({ name: "EMA Cross (9/21)", verdict: "BULL", detail: "Short-term bullish" });
    } else {
      score -= 1;
      indicators.push({ name: "EMA Cross (9/21)", verdict: "BEAR", detail: "Short-term bearish" });
    }
  }

  // 2. EMA 200 Golden/Death Cross (weight: 2)
  if (e200) {
    if (price > e200) {
      score += 2;
      indicators.push({ name: "EMA 200", verdict: "BULL", detail: `Price above $${formatPrice(e200)}` });
    } else {
      score -= 2;
      indicators.push({ name: "EMA 200", verdict: "BEAR", detail: `Price below $${formatPrice(e200)}` });
    }
  }

  // 3. RSI (weight: 2)
  if (rsi != null) {
    if (rsi < 30)      { score += 3; indicators.push({ name: "RSI (14)", verdict: "BULL", detail: `Oversold — ${rsi.toFixed(1)}` }); }
    else if (rsi > 70) { score -= 3; indicators.push({ name: "RSI (14)", verdict: "BEAR", detail: `Overbought — ${rsi.toFixed(1)}` }); }
    else if (rsi > 55) { score += 1; indicators.push({ name: "RSI (14)", verdict: "BULL", detail: rsi.toFixed(1) }); }
    else if (rsi < 45) { score -= 1; indicators.push({ name: "RSI (14)", verdict: "BEAR", detail: rsi.toFixed(1) }); }
    else                indicators.push({ name: "RSI (14)", verdict: "NEUTRAL", detail: rsi.toFixed(1) });
  }

  // 4. MACD (weight: 2)
  if (macdLine != null && macdSig != null) {
    if (macdLine > macdSig && hist > 0 && hist > prevHist) {
      score += 2; indicators.push({ name: "MACD (12,26,9)", verdict: "BULL", detail: "Bullish crossover ↑" });
    } else if (macdLine < macdSig && hist < 0 && hist < prevHist) {
      score -= 2; indicators.push({ name: "MACD (12,26,9)", verdict: "BEAR", detail: "Bearish crossover ↓" });
    } else if (macdLine > macdSig) {
      score += 1; indicators.push({ name: "MACD (12,26,9)", verdict: "BULL", detail: "Above signal line" });
    } else {
      score -= 1; indicators.push({ name: "MACD (12,26,9)", verdict: "BEAR", detail: "Below signal line" });
    }
  }

  // 5. Bollinger Bands (weight: 2)
  if (bbLast) {
    const bw = ((bbLast.upper - bbLast.lower) / bbLast.mid) * 100;
    if (price < bbLast.lower)      { score += 2; indicators.push({ name: "Bollinger Bands", verdict: "BULL", detail: "Below lower band — reversal" }); }
    else if (price > bbLast.upper) { score -= 2; indicators.push({ name: "Bollinger Bands", verdict: "BEAR", detail: "Above upper band — reversal" }); }
    else if (price > bbLast.mid)   { score += 1; indicators.push({ name: "Bollinger Bands", verdict: "BULL", detail: `BW ${bw.toFixed(1)}% — above mid` }); }
    else                           { score -= 1; indicators.push({ name: "Bollinger Bands", verdict: "BEAR", detail: `BW ${bw.toFixed(1)}% — below mid` }); }
  }

  // 6. Stochastic RSI (weight: 2)
  if (stoch.k != null) {
    if (stoch.k < 20 && stoch.d < 20 && stoch.k > stoch.d) {
      score += 2; indicators.push({ name: "Stoch RSI (14)", verdict: "BULL", detail: `Oversold crossup K:${stoch.k.toFixed(0)}` });
    } else if (stoch.k > 80 && stoch.d > 80 && stoch.k < stoch.d) {
      score -= 2; indicators.push({ name: "Stoch RSI (14)", verdict: "BEAR", detail: `Overbought crossdown K:${stoch.k.toFixed(0)}` });
    } else if (stoch.k < 20) {
      score += 1; indicators.push({ name: "Stoch RSI (14)", verdict: "BULL", detail: `Oversold K:${stoch.k.toFixed(0)}` });
    } else if (stoch.k > 80) {
      score -= 1; indicators.push({ name: "Stoch RSI (14)", verdict: "BEAR", detail: `Overbought K:${stoch.k.toFixed(0)}` });
    } else {
      indicators.push({ name: "Stoch RSI (14)", verdict: "NEUTRAL", detail: `K:${stoch.k.toFixed(0)} D:${stoch.d?.toFixed(0)}` });
    }
  }

  // 7. VWAP (weight: 1)
  if (vwap) {
    if (price > vwap) { score += 1; indicators.push({ name: "VWAP", verdict: "BULL", detail: `Above $${formatPrice(vwap)}` }); }
    else              { score -= 1; indicators.push({ name: "VWAP", verdict: "BEAR", detail: `Below $${formatPrice(vwap)}` }); }
  }

  // 8. Ichimoku Cloud (weight: 2)
  if (ichi.senkouA && ichi.senkouB) {
    const cloudTop    = Math.max(ichi.senkouA, ichi.senkouB);
    const cloudBottom = Math.min(ichi.senkouA, ichi.senkouB);
    if (price > cloudTop) {
      score += 2; indicators.push({ name: "Ichimoku Cloud", verdict: "BULL", detail: "Price above cloud" });
    } else if (price < cloudBottom) {
      score -= 2; indicators.push({ name: "Ichimoku Cloud", verdict: "BEAR", detail: "Price below cloud" });
    } else {
      indicators.push({ name: "Ichimoku Cloud", verdict: "NEUTRAL", detail: "Price inside cloud" });
    }
    if (ichi.tenkan && ichi.kijun) {
      if (ichi.tenkan > ichi.kijun) { score += 1; }
      else { score -= 1; }
    }
  }

  // 9. Williams %R (weight: 1)
  if (willR != null) {
    if (willR < -80)      { score += 1; indicators.push({ name: "Williams %R", verdict: "BULL", detail: `Oversold ${willR.toFixed(1)}` }); }
    else if (willR > -20) { score -= 1; indicators.push({ name: "Williams %R", verdict: "BEAR", detail: `Overbought ${willR.toFixed(1)}` }); }
    else                   indicators.push({ name: "Williams %R", verdict: "NEUTRAL", detail: willR.toFixed(1) });
  }

  // 10. CCI (weight: 1)
  if (cci != null) {
    if (cci < -100)      { score += 1; indicators.push({ name: "CCI (20)", verdict: "BULL", detail: `Oversold ${cci.toFixed(0)}` }); }
    else if (cci > 100)  { score -= 1; indicators.push({ name: "CCI (20)", verdict: "BEAR", detail: `Overbought ${cci.toFixed(0)}` }); }
    else                   indicators.push({ name: "CCI (20)", verdict: "NEUTRAL", detail: cci.toFixed(0) });
  }

  // 11. OBV (weight: 1)
  if (obv) {
    if (obv.trend === "rising") { score += 1; indicators.push({ name: "OBV", verdict: "BULL", detail: "Volume confirming uptrend" }); }
    else                        { score -= 1; indicators.push({ name: "OBV", verdict: "BEAR", detail: "Volume confirming downtrend" }); }
  }

  // 12. Supertrend (weight: 2)
  if (st) {
    if (st.bullish) { score += 2; indicators.push({ name: "Supertrend (3,10)", verdict: "BULL", detail: `Bullish — SL $${formatPrice(st.lower)}` }); }
    else            { score -= 2; indicators.push({ name: "Supertrend (3,10)", verdict: "BEAR", detail: `Bearish — SL $${formatPrice(st.upper)}` }); }
  }

  // ── Final signal ──
  const maxScore = 22;
  const confidence = Math.round(50 + (Math.abs(score) / maxScore) * 45);
  let action, color, bg;
  if      (score >= 10) { action = "STRONG BUY";  color = "#00e676"; bg = "#00e67618"; }
  else if (score >= 6)  { action = "BUY";          color = "#69f0ae"; bg = "#69f0ae12"; }
  else if (score >= 2)  { action = "WEAK BUY";     color = "#b9f6ca"; bg = "#b9f6ca10"; }
  else if (score <= -10){ action = "STRONG SELL";  color = "#ff1744"; bg = "#ff174418"; }
  else if (score <= -6) { action = "SELL";          color = "#ff5252"; bg = "#ff525212"; }
  else if (score <= -2) { action = "WEAK SELL";    color = "#ff8a80"; bg = "#ff8a8010"; }
  else                  { action = "NEUTRAL";       color = "#ffd740"; bg = "#ffd74012"; }

  // TP / SL (ATR-based, volatility-adjusted per timeframe)
  const atrMult = timeframe.ms <= 300000 ? 1.2 : timeframe.ms <= 900000 ? 1.5 : timeframe.ms <= 3600000 ? 2 : 2.8;
  const isBull  = score >= 0;
  const tp1 = isBull ? price + atr * atrMult       : price - atr * atrMult;
  const tp2 = isBull ? price + atr * atrMult * 2   : price - atr * atrMult * 2;
  const tp3 = isBull ? price + atr * atrMult * 3.5 : price - atr * atrMult * 3.5;
  const sl  = isBull ? price - atr * atrMult * 0.7 : price + atr * atrMult * 0.7;

  return {
    action, color, bg, score, maxScore, confidence, isBull,
    price, rsi, e9, e21, e50, e200, macdLine, macdSig, hist,
    bbUpper: bbLast?.upper, bbLower: bbLast?.lower, bbMid: bbLast?.mid,
    stochK: stoch.k, stochD: stoch.d,
    atr, vwap,
    ichimoku: ichi,
    willR, cci,
    supertrend: st,
    tp1, tp2, tp3, sl,
    recentHigh: Math.max(...candles.slice(-20).map(c => c.high)),
    recentLow:  Math.min(...candles.slice(-20).map(c => c.low)),
    indicators,
  };
}

// ─── HELPERS ──────────────────────────────────────────────────
function formatPrice(p) {
  if (p == null) return "—";
  if (p >= 1000)  return p.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (p >= 1)     return p.toFixed(4);
  if (p >= 0.01)  return p.toFixed(5);
  return p.toFixed(8);
}
function pct(a, b) { return (((a - b) / b) * 100).toFixed(2); }

// ─── API ──────────────────────────────────────────────────────
async function searchSymbols(query) {
  try {
    const res  = await fetch("https://api.binance.com/api/v3/exchangeInfo");
    const data = await res.json();
    const q = query.toUpperCase().replace(/USDT$/, "");
    return (data.symbols || [])
      .filter(s => s.quoteAsset === "USDT" && s.symbol.startsWith(q) && s.status === "TRADING")
      .slice(0, 8).map(s => s.symbol);
  } catch { return []; }
}

async function fetchKlines(symbol, interval) {
  const res = await fetch(`https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=200`);
  if (!res.ok) throw new Error("Symbol not found");
  const data = await res.json();
  return data.map(k => ({
    time: k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5],
  }));
}

async function fetchTicker(symbol) {
  try {
    const res = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol}`);
    return res.ok ? res.json() : null;
  } catch { return null; }
}

async function getAIAnalysis(symbol, sig, tf) {
  const prompt = `You are a professional crypto futures analyst at a top hedge fund. Analyze ${symbol} on the ${tf.label} timeframe.

LIVE DATA:
• Price: $${formatPrice(sig.price)}
• Signal: ${sig.action} (Score: ${sig.score}/${sig.maxScore}, Confidence: ${sig.confidence}%)
• RSI(14): ${sig.rsi?.toFixed(1)} ${sig.rsi < 30 ? "— OVERSOLD" : sig.rsi > 70 ? "— OVERBOUGHT" : ""}
• EMA 9/21/50/200: ${formatPrice(sig.e9)} / ${formatPrice(sig.e21)} / ${formatPrice(sig.e50)} / ${formatPrice(sig.e200)}
• MACD: ${sig.macdLine?.toFixed(6)} | Signal: ${sig.macdSig?.toFixed(6)} | Hist: ${sig.hist?.toFixed(6)}
• Bollinger: Upper $${formatPrice(sig.bbUpper)} / Mid $${formatPrice(sig.bbMid)} / Lower $${formatPrice(sig.bbLower)}
• Stoch RSI K/D: ${sig.stochK?.toFixed(1)} / ${sig.stochD?.toFixed(1)}
• Williams %R: ${sig.willR?.toFixed(1)}
• CCI(20): ${sig.cci?.toFixed(1)}
• Supertrend: ${sig.supertrend?.bullish ? "BULLISH" : "BEARISH"}
• VWAP: $${formatPrice(sig.vwap)}
• TP1: $${formatPrice(sig.tp1)} | TP2: $${formatPrice(sig.tp2)} | TP3: $${formatPrice(sig.tp3)} | SL: $${formatPrice(sig.sl)}

Write a sharp 5-sentence professional futures trade brief:
1. Overall trend structure and market context
2. Top 3 indicator confluences supporting ${sig.action}
3. Exact entry zone recommendation
4. Which TP to prioritize and why (based on momentum strength)
5. Stop loss rationale and key risk to watch

Be specific with dollar figures. Sound like a professional trader, not a bot.`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 1000,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  const data = await res.json();
  return data.content?.map(b => b.text || "").join("") || "Analysis unavailable.";
}

// ─── UI COMPONENTS ────────────────────────────────────────────
function MiniChart({ candles }) {
  if (!candles || candles.length < 2) return null;
  const prices = candles.slice(-60).map(c => c.close);
  const min = Math.min(...prices), max = Math.max(...prices), range = max - min || 1;
  const W = 340, H = 60;
  const pts = prices.map((p, i) =>
    `${(i / (prices.length - 1)) * W},${H - ((p - min) / range) * (H - 4) - 2}`
  ).join(" ");
  const isUp = prices[prices.length - 1] >= prices[0];
  const col = isUp ? "#00e676" : "#ff5252";
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: "block" }}>
      <defs>
        <linearGradient id="chartGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={col} stopOpacity="0.25" />
          <stop offset="100%" stopColor={col} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${H} ${pts} ${W},${H}`} fill="url(#chartGrad)" />
      <polyline points={pts} fill="none" stroke={col} strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function IndicatorRow({ name, verdict, detail }) {
  const color = verdict === "BULL" ? "#00e676" : verdict === "BEAR" ? "#ff5252" : "#ffd740";
  const icon  = verdict === "BULL" ? "▲" : verdict === "BEAR" ? "▼" : "●";
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "7px 0", borderBottom: "1px solid #ffffff08" }}>
      <span style={{ color: "#8b949e", fontSize: "12px" }}>{name}</span>
      <span style={{ color, fontSize: "12px", fontWeight: "700" }}>{icon} {detail}</span>
    </div>
  );
}

function TPRow({ label, price, current, isBull, color }) {
  const p = current ? `${isBull ? "+" : ""}${pct(price, current)}%` : "";
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 12px", background: "#0d1117", borderRadius: "8px", border: `1px solid ${color}25` }}>
      <div>
        <div style={{ color, fontSize: "11px", fontWeight: "800", letterSpacing: "0.3px" }}>{label}</div>
        <div style={{ color: "#484f58", fontSize: "10px", marginTop: "1px" }}>{p} from entry</div>
      </div>
      <div style={{ color: "#e6edf3", fontSize: "15px", fontWeight: "800" }}>${formatPrice(price)}</div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// MAIN APP
// ═══════════════════════════════════════════════════════════════
export default function App() {
  const [query, setQuery]           = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [symbol, setSymbol]         = useState("");
  const [timeframe, setTimeframe]   = useState(TIMEFRAMES[2]);
  const [candles, setCandles]       = useState(null);
  const [ticker, setTicker]         = useState(null);
  const [signal, setSignal]         = useState(null);
  const [loading, setLoading]       = useState(false);
  const [error, setError]           = useState("");
  const [aiText, setAiText]         = useState("");
  const [aiLoading, setAiLoading]   = useState(false);
  const [showAI, setShowAI]         = useState(false);
  const [lastRefresh, setLastRefresh] = useState(null);
  const debounceRef = useRef(null);

  useEffect(() => {
    if (!query || query.length < 2) { setSuggestions([]); return; }
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setSuggestions(await searchSymbols(query));
    }, 400);
  }, [query]);

  const loadData = useCallback(async (sym, tf) => {
    setLoading(true); setError(""); setSignal(null); setAiText(""); setShowAI(false);
    try {
      const [k, t] = await Promise.all([fetchKlines(sym, tf.value), fetchTicker(sym)]);
      setCandles(k);
      setSignal(generateSignal(k, tf));
      setTicker(t);
      setLastRefresh(new Date());
    } catch {
      setError(`Could not load "${sym}". Try BTCUSDT, ETHUSDT, SOLUSDT etc.`);
    }
    setLoading(false);
  }, []);

  const handleSelect = sym => {
    setSymbol(sym); setQuery(sym); setSuggestions([]);
    loadData(sym, timeframe);
  };

  const handleTF = tf => {
    setTimeframe(tf);
    if (symbol) loadData(symbol, tf);
  };

  const handleAI = async () => {
    if (!signal) return;
    setShowAI(true); setAiLoading(true);
    try { setAiText(await getAIAnalysis(symbol, signal, timeframe)); }
    catch { setAiText("AI analysis unavailable right now."); }
    setAiLoading(false);
  };

  const change24h = ticker ? parseFloat(ticker.priceChangePercent) : null;
  const bullCount = signal?.indicators.filter(i => i.verdict === "BULL").length || 0;
  const bearCount = signal?.indicators.filter(i => i.verdict === "BEAR").length || 0;

  return (
    <div style={{ minHeight: "100vh", background: "#010409", fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", color: "#e6edf3", maxWidth: "480px", margin: "0 auto", position: "relative" }}>
      <style>{`
        *{box-sizing:border-box;margin:0;padding:0}
        @keyframes spin{to{transform:rotate(360deg)}}
        @keyframes pulse{0%,100%{opacity:1}50%{opacity:.25}}
        @keyframes fadeIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}
        @keyframes shimmer{0%{background-position:-200px 0}100%{background-position:200px 0}}
        input{outline:none;-webkit-appearance:none}
        button{cursor:pointer}
        ::-webkit-scrollbar{width:3px}
        ::-webkit-scrollbar-thumb{background:#30363d;border-radius:2px}
      `}</style>

      {/* ══ OWNER BANNER ══ */}
      <div style={{
        background: "linear-gradient(90deg, #0d1117 0%, #1a2332 40%, #0d1117 100%)",
        borderBottom: "1px solid #21262d",
        padding: "8px 16px",
        display: "flex", justifyContent: "space-between", alignItems: "center"
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <div style={{
            width: "28px", height: "28px", borderRadius: "50%",
            background: "linear-gradient(135deg, #58a6ff, #1f6feb)",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: "12px", fontWeight: "800", color: "#fff", flexShrink: 0
          }}>AA</div>
          <div>
            <div style={{ fontSize: "11px", color: "#58a6ff", fontWeight: "800", letterSpacing: "0.3px" }}>Arafat Anis</div>
            <div style={{ fontSize: "9px", color: "#484f58", letterSpacing: "0.5px" }}>OWNER & DEVELOPER</div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <div style={{ width: "5px", height: "5px", borderRadius: "50%", background: "#00e676", animation: "pulse 2s infinite" }} />
          <span style={{ fontSize: "9px", color: "#00e676", fontWeight: "700", letterSpacing: "0.5px" }}>SYSTEM LIVE</span>
        </div>
      </div>

      {/* ══ HEADER ══ */}
      <div style={{ background: "#0d1117", borderBottom: "1px solid #21262d", padding: "12px 16px 10px", position: "sticky", top: 0, zIndex: 50 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <div>
            <div style={{ fontSize: "19px", fontWeight: "900", letterSpacing: "-0.8px", color: "#e6edf3" }}>
              ⚡ CryptoSignals <span style={{ color: "#58a6ff" }}>Pro</span>
            </div>
            <div style={{ fontSize: "10px", color: "#8b949e", marginTop: "2px" }}>
              12 Professional Indicators · Futures Trading
            </div>
          </div>
          {lastRefresh && (
            <div style={{ textAlign: "right" }}>
              <div style={{ fontSize: "9px", color: "#484f58" }}>{lastRefresh.toLocaleTimeString()}</div>
              <div style={{ fontSize: "9px", color: "#8b949e", marginTop: "1px" }}>{timeframe.label} candle</div>
            </div>
          )}
        </div>

        {/* Search */}
        <div style={{ position: "relative" }}>
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === "Enter" && suggestions.length > 0) handleSelect(suggestions[0]); }}
            placeholder="🔍  Search coin — BTCUSDT, ETHUSDT, SOLUSDT..."
            style={{ width: "100%", background: "#161b22", border: "1px solid #30363d", borderRadius: "10px", padding: "10px 14px", fontSize: "13px", color: "#e6edf3" }}
          />
          {suggestions.length > 0 && (
            <div style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, background: "#161b22", border: "1px solid #30363d", borderRadius: "10px", overflow: "hidden", zIndex: 100, boxShadow: "0 8px 32px #00000080" }}>
              {suggestions.map(s => (
                <div key={s} onClick={() => handleSelect(s)}
                  style={{ padding: "10px 14px", fontSize: "13px", fontWeight: "700", borderBottom: "1px solid #21262d", display: "flex", justifyContent: "space-between", cursor: "pointer", transition: "background 0.1s" }}
                  onMouseEnter={e => e.currentTarget.style.background = "#21262d"}
                  onMouseLeave={e => e.currentTarget.style.background = "transparent"}
                >
                  <span>{s}</span>
                  <span style={{ color: "#58a6ff", fontSize: "10px", fontWeight: "500" }}>Analyze →</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Timeframes */}
        <div style={{ display: "flex", gap: "5px", marginTop: "10px", overflowX: "auto", paddingBottom: "2px" }}>
          {TIMEFRAMES.map(tf => (
            <button key={tf.label} onClick={() => handleTF(tf)} style={{
              padding: "5px 12px", borderRadius: "20px", fontSize: "12px", fontWeight: "800",
              border: "none", whiteSpace: "nowrap",
              background: timeframe.value === tf.value ? "#58a6ff" : "#161b22",
              color: timeframe.value === tf.value ? "#010409" : "#8b949e",
              transition: "all 0.15s"
            }}>{tf.label}</button>
          ))}
        </div>
      </div>

      {/* ══ BODY ══ */}
      <div style={{ padding: "14px 16px 110px" }}>

        {/* Empty */}
        {!symbol && !loading && (
          <div style={{ textAlign: "center", padding: "64px 24px" }}>
            <div style={{ fontSize: "52px", marginBottom: "16px" }}>📊</div>
            <div style={{ color: "#e6edf3", fontSize: "16px", fontWeight: "700", marginBottom: "6px" }}>
              Futures Signal Scanner
            </div>
            <div style={{ color: "#8b949e", fontSize: "13px", marginBottom: "20px", lineHeight: "1.6" }}>
              Search any coin to get real-time signals powered by 12 professional indicators
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", justifyContent: "center" }}>
              {["BTCUSDT","ETHUSDT","SOLUSDT","BNBUSDT","XRPUSDT","DOGEUSDT"].map(s => (
                <button key={s} onClick={() => handleSelect(s)} style={{
                  padding: "6px 12px", borderRadius: "20px", background: "#161b22",
                  border: "1px solid #30363d", color: "#8b949e", fontSize: "12px", fontWeight: "600"
                }}>{s.replace("USDT","")}</button>
              ))}
            </div>
          </div>
        )}

        {/* Error */}
        {error && (
          <div style={{ background: "#ff174412", border: "1px solid #ff174440", borderRadius: "10px", padding: "14px", color: "#ff5252", fontSize: "13px", marginBottom: "12px" }}>
            ❌ {error}
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div style={{ textAlign: "center", padding: "60px 0" }}>
            <div style={{ width: "32px", height: "32px", border: "3px solid #21262d", borderTopColor: "#58a6ff", borderRadius: "50%", animation: "spin 0.8s linear infinite", margin: "0 auto 14px" }} />
            <div style={{ color: "#8b949e", fontSize: "13px" }}>Running 12 indicators on {symbol}...</div>
          </div>
        )}

        {/* Signal */}
        {signal && !loading && (
          <div style={{ animation: "fadeIn 0.3s ease" }}>

            {/* Price Card */}
            <div style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: "14px", padding: "16px", marginBottom: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "12px" }}>
                <div>
                  <div style={{ fontSize: "22px", fontWeight: "900", letterSpacing: "-0.5px" }}>{symbol}</div>
                  <div style={{ color: "#8b949e", fontSize: "11px", marginTop: "2px" }}>Binance Futures · {timeframe.label} candle</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: "21px", fontWeight: "900" }}>${formatPrice(signal.price)}</div>
                  {change24h != null && (
                    <div style={{ color: change24h >= 0 ? "#00e676" : "#ff5252", fontSize: "13px", fontWeight: "700" }}>
                      {change24h >= 0 ? "▲" : "▼"} {Math.abs(change24h).toFixed(2)}%
                    </div>
                  )}
                </div>
              </div>
              <div style={{ background: "#161b22", borderRadius: "8px", padding: "8px 8px 2px", marginBottom: "10px" }}>
                <MiniChart candles={candles} />
              </div>
              {/* Bull/Bear count */}
              <div style={{ display: "flex", gap: "6px" }}>
                <div style={{ flex: 1, background: "#00e67610", border: "1px solid #00e67630", borderRadius: "8px", padding: "7px", textAlign: "center" }}>
                  <div style={{ color: "#00e676", fontSize: "16px", fontWeight: "800" }}>{bullCount}</div>
                  <div style={{ color: "#8b949e", fontSize: "9px", fontWeight: "600" }}>BULLISH</div>
                </div>
                <div style={{ flex: 1, background: "#ffd74010", border: "1px solid #ffd74030", borderRadius: "8px", padding: "7px", textAlign: "center" }}>
                  <div style={{ color: "#ffd740", fontSize: "16px", fontWeight: "800" }}>{signal.indicators.length - bullCount - bearCount}</div>
                  <div style={{ color: "#8b949e", fontSize: "9px", fontWeight: "600" }}>NEUTRAL</div>
                </div>
                <div style={{ flex: 1, background: "#ff525210", border: "1px solid #ff525230", borderRadius: "8px", padding: "7px", textAlign: "center" }}>
                  <div style={{ color: "#ff5252", fontSize: "16px", fontWeight: "800" }}>{bearCount}</div>
                  <div style={{ color: "#8b949e", fontSize: "9px", fontWeight: "600" }}>BEARISH</div>
                </div>
              </div>
            </div>

            {/* Main Signal Card */}
            <div style={{ background: "#0d1117", border: `1px solid ${signal.color}35`, borderLeft: `4px solid ${signal.color}`, borderRadius: "14px", padding: "16px", marginBottom: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "14px" }}>
                <div>
                  <div style={{ background: signal.bg, border: `1px solid ${signal.color}50`, color: signal.color, borderRadius: "8px", padding: "7px 16px", fontSize: "17px", fontWeight: "900", letterSpacing: "1.5px", display: "inline-block" }}>
                    {signal.action}
                  </div>
                  <div style={{ color: "#8b949e", fontSize: "11px", marginTop: "7px" }}>
                    Score <span style={{ color: signal.color, fontWeight: "700" }}>{signal.score > 0 ? "+" : ""}{signal.score}</span> / {signal.maxScore} · Confidence <span style={{ color: signal.color, fontWeight: "700" }}>{signal.confidence}%</span>
                  </div>
                </div>
                <div style={{ fontSize: "36px" }}>{signal.isBull ? "📈" : signal.action === "NEUTRAL" ? "➡️" : "📉"}</div>
              </div>
              {/* Confidence bar */}
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "5px" }}>
                  <span style={{ fontSize: "10px", color: "#8b949e" }}>Signal Strength</span>
                  <span style={{ fontSize: "10px", color: signal.color, fontWeight: "700" }}>{signal.confidence}%</span>
                </div>
                <div style={{ height: "6px", background: "#21262d", borderRadius: "3px" }}>
                  <div style={{ height: "100%", width: `${signal.confidence}%`, background: `linear-gradient(90deg, ${signal.color}80, ${signal.color})`, borderRadius: "3px", transition: "width 0.6s ease" }} />
                </div>
              </div>
            </div>

            {/* TP / SL */}
            <div style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: "14px", padding: "16px", marginBottom: "10px" }}>
              <div style={{ fontSize: "11px", fontWeight: "800", color: "#8b949e", marginBottom: "10px", letterSpacing: "1px" }}>🎯 TAKE PROFIT LEVELS</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <TPRow label="TP 1 — Conservative" price={signal.tp1} current={signal.price} isBull={signal.isBull} color="#69f0ae" />
                <TPRow label="TP 2 — Standard"     price={signal.tp2} current={signal.price} isBull={signal.isBull} color="#00e676" />
                <TPRow label="TP 3 — Aggressive"   price={signal.tp3} current={signal.price} isBull={signal.isBull} color="#00bcd4" />
                <div style={{ borderTop: "1px solid #21262d", paddingTop: "6px" }}>
                  <TPRow label="🛑 Stop Loss" price={signal.sl} current={signal.price} isBull={!signal.isBull} color="#ff5252" />
                </div>
              </div>
              <div style={{ fontSize: "10px", color: "#484f58", marginTop: "8px" }}>
                ATR({formatPrice(signal.atr)}) × {timeframe.ms <= 900000 ? "1.5" : timeframe.ms <= 3600000 ? "2.0" : "2.8"} volatility multiplier · {timeframe.label} optimized
              </div>
            </div>

            {/* Key Levels */}
            <div style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: "14px", padding: "16px", marginBottom: "10px" }}>
              <div style={{ fontSize: "11px", fontWeight: "800", color: "#8b949e", marginBottom: "10px", letterSpacing: "1px" }}>📐 KEY PRICE LEVELS</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px" }}>
                {[
                  { label: "Resistance",   value: formatPrice(signal.recentHigh),      color: "#ff5252" },
                  { label: "Support",      value: formatPrice(signal.recentLow),       color: "#00e676" },
                  { label: "VWAP",         value: formatPrice(signal.vwap),            color: "#58a6ff" },
                  { label: "EMA 200",      value: formatPrice(signal.e200),            color: "#ffd740" },
                  { label: "BB Upper",     value: formatPrice(signal.bbUpper),         color: "#ff8a80" },
                  { label: "BB Lower",     value: formatPrice(signal.bbLower),         color: "#69f0ae" },
                  { label: "Ichi Cloud ▲", value: formatPrice(signal.ichimoku?.senkouA), color: "#e040fb" },
                  { label: "Ichi Cloud ▼", value: formatPrice(signal.ichimoku?.senkouB), color: "#f48fb1" },
                ].map(({ label, value, color }) => (
                  <div key={label} style={{ background: "#161b22", borderRadius: "8px", padding: "9px 11px" }}>
                    <div style={{ fontSize: "10px", color: "#8b949e", marginBottom: "3px" }}>{label}</div>
                    <div style={{ fontSize: "13px", fontWeight: "700", color }}>${value}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* All 12 Indicators */}
            <div style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: "14px", padding: "16px", marginBottom: "10px" }}>
              <div style={{ fontSize: "11px", fontWeight: "800", color: "#8b949e", marginBottom: "8px", letterSpacing: "1px" }}>
                🔬 ALL 12 INDICATORS
              </div>
              {signal.indicators.map(i => <IndicatorRow key={i.name} {...i} />)}
            </div>

            {/* AI Analysis */}
            <div style={{ background: "#0d1117", border: "1px solid #21262d", borderRadius: "14px", padding: "16px", marginBottom: "10px" }}>
              <div style={{ fontSize: "11px", fontWeight: "800", color: "#8b949e", marginBottom: "10px", letterSpacing: "1px" }}>🤖 AI TRADE BRIEF</div>
              {!showAI && (
                <button onClick={handleAI} style={{
                  width: "100%", padding: "13px", background: "linear-gradient(135deg, #1a2332 0%, #0d1117 100%)",
                  border: "1px solid #58a6ff40", borderRadius: "10px", color: "#58a6ff",
                  fontSize: "14px", fontWeight: "700", letterSpacing: "0.3px"
                }}>
                  ✨ Generate AI Analysis — {symbol} {timeframe.label}
                </button>
              )}
              {showAI && aiLoading && (
                <div style={{ display: "flex", alignItems: "center", gap: "10px", color: "#8b949e", padding: "4px 0" }}>
                  <div style={{ width: "16px", height: "16px", border: "2px solid #58a6ff", borderTopColor: "transparent", borderRadius: "50%", animation: "spin 0.7s linear infinite", flexShrink: 0 }} />
                  Analyzing {symbol} with AI...
                </div>
              )}
              {showAI && !aiLoading && aiText && (
                <p style={{ color: "#c9d1d9", fontSize: "13px", lineHeight: "1.85", animation: "fadeIn 0.3s ease" }}>{aiText}</p>
              )}
            </div>

            <button onClick={() => loadData(symbol, timeframe)} style={{
              width: "100%", padding: "13px", background: "#161b22",
              border: "1px solid #30363d", borderRadius: "10px", color: "#8b949e",
              fontSize: "13px", fontWeight: "700"
            }}>↻ Refresh Signal</button>
          </div>
        )}
      </div>

      {/* ══ FOOTER ══ */}
      <div style={{
        position: "fixed", bottom: 0, left: "50%", transform: "translateX(-50%)",
        width: "100%", maxWidth: "480px",
        background: "#0d1117", borderTop: "1px solid #21262d", padding: "10px 16px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
            <div style={{ width: "22px", height: "22px", borderRadius: "50%", background: "linear-gradient(135deg, #58a6ff, #1f6feb)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "9px", fontWeight: "800", color: "#fff" }}>AA</div>
            <div>
              <div style={{ fontSize: "11px", color: "#58a6ff", fontWeight: "800" }}>Arafat Anis</div>
              <div style={{ fontSize: "9px", color: "#484f58" }}>Owner · CryptoSignals Pro</div>
            </div>
          </div>
          <div style={{ fontSize: "9px", color: "#484f58", textAlign: "right" }}>
            ⚠️ Not financial advice<br />Trade responsibly
          </div>
        </div>
      </div>
    </div>
  );
}
