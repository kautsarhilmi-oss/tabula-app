import type { DuckDBSession } from '../types';
import { quoteIdent } from '../duckdb/ingestCSV';
import { extractArrowRowsNormalized } from '../duckdb/runSQL';

export type StatLang = 'id' | 'en';

export interface TTestGroupStats {
  group: string;
  n: number;
  mean: number;
  sd: number;
  median: number;
}

export interface WelchTTestResult {
  kind: 'ttest';
  metricCol: string;
  groupCol: string;
  groupA: TTestGroupStats;
  groupB: TTestGroupStats;
  meanDiff: number;
  tStat: number;
  df: number;
  pValue: number;
  cohensD: number;
  effectLabel: string;
  significant: boolean;
  apaText: string;
  interpretation: string;
}

export interface AnovaGroupStats {
  group: string;
  n: number;
  mean: number;
  sd: number;
}

export interface OneWayAnovaResult {
  kind: 'anova';
  metricCol: string;
  groupCol: string;
  groups: AnovaGroupStats[];
  totalN: number;
  grandMean: number;
  ssBetween: number;
  ssWithin: number;
  dfBetween: number;
  dfWithin: number;
  msBetween: number;
  msWithin: number;
  fStat: number;
  pValue: number;
  etaSquared: number;
  effectLabel: string;
  significant: boolean;
  apaText: string;
  interpretation: string;
}

export interface LinearRegressionResult {
  kind: 'regression';
  xCol: string;
  yCol: string;
  n: number;
  slope: number;
  intercept: number;
  pearsonR: number;
  rSquared: number;
  tStat: number;
  df: number;
  pValue: number;
  stdErrorEstimate: number;
  significant: boolean;
  equation: string;
  apaText: string;
  interpretation: string;
}

// --- Pure Numerical Special Functions (Lanczos Log-Gamma + Regularized Incomplete Beta) ---

function logGamma(z: number): number {
  const g = 7;
  const p = [
    0.99999999999980993,
    676.5203681218851,
    -1259.1392167224028,
    771.32342877765313,
    -176.61502916214059,
    12.507343278686905,
    -0.13857109526572012,
    9.9843695780195716e-6,
    1.5056327351493116e-7,
  ];
  if (z < 0.5) {
    return Math.log(Math.PI / Math.sin(Math.PI * z)) - logGamma(1 - z);
  }
  const zm = z - 1;
  let x = p[0]!;
  for (let i = 1; i < g + 2; i += 1) {
    x += p[i]! / (zm + i);
  }
  const t = zm + g + 0.5;
  return 0.5 * Math.log(2 * Math.PI) + (zm + 0.5) * Math.log(t) - t + Math.log(x);
}

function betacf(a: number, b: number, x: number): number {
  const MAXIT = 200;
  const EPS = 3e-12;
  const FPMIN = 1e-30;
  const qab = a + b;
  const qap = a + 1;
  const qam = a - 1;
  let c = 1;
  let d = 1 - (qab * x) / qap;
  if (Math.abs(d) < FPMIN) d = FPMIN;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= MAXIT; m += 1) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((qam + m2) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (qab + m) * x) / ((a + m2) * (qap + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < FPMIN) d = FPMIN;
    c = 1 + aa / c;
    if (Math.abs(c) < FPMIN) c = FPMIN;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < EPS) break;
  }
  return h;
}

export function regularizedIncompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x)
  );
  if (x < (a + 1) / (a + b + 2)) {
    return (bt * betacf(a, b, x)) / a;
  }
  return 1 - (bt * betacf(b, a, 1 - x)) / b;
}

export function studentTTwoTailedP(tStat: number, df: number): number {
  if (!Number.isFinite(tStat) || !Number.isFinite(df) || df <= 0) return 1;
  const x = df / (df + tStat * tStat);
  return Math.max(0, Math.min(1, regularizedIncompleteBeta(x, df / 2, 0.5)));
}

export function fDistUpperTailP(fStat: number, df1: number, df2: number): number {
  if (!Number.isFinite(fStat) || fStat <= 0 || df1 <= 0 || df2 <= 0) return 1;
  const x = df2 / (df2 + df1 * fStat);
  return Math.max(0, Math.min(1, regularizedIncompleteBeta(x, df2 / 2, df1 / 2)));
}

export function formatPValueApa(p: number): string {
  if (!Number.isFinite(p)) return 'p = 1.000';
  if (p < 0.001) return 'p < .001';
  return `p = ${p.toFixed(3).replace(/^0\./, '.')}`;
}

function fmtNum(val: number, digits = 2): string {
  if (!Number.isFinite(val)) return '0';
  return Number(val.toFixed(digits)).toLocaleString('en-US', {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

// --- Pure Computation Functions (Directly Unit-Testable) ---

export function computeWelchTTestFromSamples(params: {
  metricCol: string;
  groupCol: string;
  groupA: TTestGroupStats;
  groupB: TTestGroupStats;
  lang?: StatLang;
}): WelchTTestResult {
  const { metricCol, groupCol, groupA, groupB, lang = 'id' } = params;
  const varA = groupA.sd * groupA.sd;
  const varB = groupB.sd * groupB.sd;
  const seSqA = groupA.n > 0 ? varA / groupA.n : 0;
  const seSqB = groupB.n > 0 ? varB / groupB.n : 0;
  const se = Math.sqrt(seSqA + seSqB);
  const meanDiff = groupA.mean - groupB.mean;
  const tStat = se > 0 ? meanDiff / se : 0;

  const numDf = (seSqA + seSqB) ** 2;
  const denDf =
    (groupA.n > 1 ? (seSqA * seSqA) / (groupA.n - 1) : 0) +
    (groupB.n > 1 ? (seSqB * seSqB) / (groupB.n - 1) : 0);
  const df = denDf > 0 ? numDf / denDf : Math.max(1, groupA.n + groupB.n - 2);
  const pValue = studentTTwoTailedP(tStat, df);

  const pooledVar =
    groupA.n + groupB.n > 2
      ? ((groupA.n - 1) * varA + (groupB.n - 1) * varB) / (groupA.n + groupB.n - 2)
      : (varA + varB) / 2;
  const cohensD = pooledVar > 0 ? meanDiff / Math.sqrt(pooledVar) : 0;
  const absD = Math.abs(cohensD);
  const effectLabel =
    lang === 'en'
      ? absD >= 0.8
        ? 'Large'
        : absD >= 0.5
          ? 'Medium'
          : absD >= 0.2
            ? 'Small'
            : 'Negligible'
      : absD >= 0.8
        ? 'Besar'
        : absD >= 0.5
          ? 'Sedang'
          : absD >= 0.2
            ? 'Kecil'
            : 'Sangat Kecil';

  const significant = pValue < 0.05;
  const pApa = formatPValueApa(pValue);
  const apaText = `t(${df.toFixed(2)}) = ${tStat.toFixed(2)}, ${pApa}, d = ${cohensD.toFixed(2)}`;

  const interpretation =
    lang === 'en'
      ? `A Welch's two-sample t-test compared "${metricCol}" between ${groupA.group} (M = ${fmtNum(groupA.mean)}, SD = ${fmtNum(groupA.sd)}, n = ${groupA.n}) and ${groupB.group} (M = ${fmtNum(groupB.mean)}, SD = ${fmtNum(groupB.sd)}, n = ${groupB.n}). The difference was ${significant ? 'statistically significant' : 'not statistically significant'}, ${apaText}, indicating a ${effectLabel.toLowerCase()} effect size.`
      : `Berdasarkan uji Welch's two-sample t-test pada "${metricCol}" antara kelompok ${groupA.group} (M = ${fmtNum(groupA.mean)}, SD = ${fmtNum(groupA.sd)}, n = ${groupA.n}) dan ${groupB.group} (M = ${fmtNum(groupB.mean)}, SD = ${fmtNum(groupB.sd)}, n = ${groupB.n}), ditemukan perbedaan yang ${significant ? 'signifikan secara statistik' : 'tidak signifikan secara statistik'} (${apaText}) dengan ukuran efek tergolong ${effectLabel.toLowerCase()}.`;

  return {
    kind: 'ttest',
    metricCol,
    groupCol,
    groupA,
    groupB,
    meanDiff,
    tStat,
    df,
    pValue,
    cohensD,
    effectLabel,
    significant,
    apaText,
    interpretation,
  };
}

export function computeOneWayAnovaFromGroups(params: {
  metricCol: string;
  groupCol: string;
  groups: AnovaGroupStats[];
  lang?: StatLang;
}): OneWayAnovaResult {
  const { metricCol, groupCol, groups, lang = 'id' } = params;
  const validGroups = groups.filter((g) => g.n >= 2);
  const k = validGroups.length;
  const totalN = validGroups.reduce((acc, g) => acc + g.n, 0);
  const grandMean =
    totalN > 0 ? validGroups.reduce((acc, g) => acc + g.mean * g.n, 0) / totalN : 0;

  const ssBetween = validGroups.reduce((acc, g) => acc + g.n * (g.mean - grandMean) ** 2, 0);
  const ssWithin = validGroups.reduce((acc, g) => acc + (g.n - 1) * g.sd * g.sd, 0);
  const dfBetween = Math.max(1, k - 1);
  const dfWithin = Math.max(1, totalN - k);
  const msBetween = ssBetween / dfBetween;
  const msWithin = ssWithin / dfWithin;
  const fStat = msWithin > 0 ? msBetween / msWithin : 0;
  const pValue = fDistUpperTailP(fStat, dfBetween, dfWithin);
  const ssTotal = ssBetween + ssWithin;
  const etaSquared = ssTotal > 0 ? ssBetween / ssTotal : 0;

  const effectLabel =
    lang === 'en'
      ? etaSquared >= 0.14
        ? 'Large'
        : etaSquared >= 0.06
          ? 'Medium'
          : etaSquared >= 0.01
            ? 'Small'
            : 'Negligible'
      : etaSquared >= 0.14
        ? 'Besar'
        : etaSquared >= 0.06
          ? 'Sedang'
          : etaSquared >= 0.01
            ? 'Kecil'
            : 'Sangat Kecil';

  const significant = pValue < 0.05;
  const pApa = formatPValueApa(pValue);
  const apaText = `F(${dfBetween}, ${dfWithin}) = ${fStat.toFixed(2)}, ${pApa}, η² = ${etaSquared.toFixed(3)}`;

  const sorted = [...validGroups].sort((a, b) => b.mean - a.mean);
  const topG = sorted[0];
  const lowG = sorted[sorted.length - 1];

  const interpretation =
    lang === 'en'
      ? `A one-way ANOVA across ${k} "${groupCol}" groups (N = ${totalN}) showed a ${significant ? 'statistically significant' : 'non-significant'} effect on "${metricCol}", ${apaText} (${effectLabel.toLowerCase()} effect size).${topG && lowG ? ` Highest mean was ${topG.group} (M = ${fmtNum(topG.mean)}) and lowest was ${lowG.group} (M = ${fmtNum(lowG.mean)}).` : ''}`
      : `Hasil uji One-Way ANOVA pada ${k} kelompok "${groupCol}" (N = ${totalN}) menunjukkan perbedaan "${metricCol}" yang ${significant ? 'signifikan secara statistik' : 'tidak signifikan secara statistik'}, ${apaText} (ukuran efek ${effectLabel.toLowerCase()}).${topG && lowG ? ` Rata-rata tertinggi pada ${topG.group} (M = ${fmtNum(topG.mean)}) dan terendah pada ${lowG.group} (M = ${fmtNum(lowG.mean)}).` : ''}`;

  return {
    kind: 'anova',
    metricCol,
    groupCol,
    groups: sorted,
    totalN,
    grandMean,
    ssBetween,
    ssWithin,
    dfBetween,
    dfWithin,
    msBetween,
    msWithin,
    fStat,
    pValue,
    etaSquared,
    effectLabel,
    significant,
    apaText,
    interpretation,
  };
}

export function computeSimpleRegressionFromPairs(params: {
  xCol: string;
  yCol: string;
  pairs: Array<{ x: number; y: number }>;
  lang?: StatLang;
}): LinearRegressionResult {
  const { xCol, yCol, pairs, lang = 'id' } = params;
  const valid = pairs.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  const n = valid.length;
  if (n < 3) {
    throw new Error(
      lang === 'en'
        ? 'At least 3 valid numeric pairs are required for linear regression.'
        : 'Minimal dibutuhkan 3 pasang data numerik valid untuk regresi linear.'
    );
  }
  const meanX = valid.reduce((a, p) => a + p.x, 0) / n;
  const meanY = valid.reduce((a, p) => a + p.y, 0) / n;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of valid) {
    const dx = p.x - meanX;
    const dy = p.y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = meanY - slope * meanX;
  const pearsonR = sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  const rSquared = pearsonR * pearsonR;
  const df = n - 2;
  const sse = valid.reduce((a, p) => a + (p.y - (intercept + slope * p.x)) ** 2, 0);
  const stdErrorEstimate = Math.sqrt(Math.max(0, sse / df));
  const seSlope = sxx > 0 ? stdErrorEstimate / Math.sqrt(sxx) : 0;
  const tStat = seSlope > 0 ? slope / seSlope : 0;
  const pValue = studentTTwoTailedP(tStat, df);
  const significant = pValue < 0.05;

  const sign = slope >= 0 ? '+' : '-';
  const equation = `${yCol} = ${intercept.toFixed(3)} ${sign} ${Math.abs(slope).toFixed(3)} × ${xCol}`;
  const pApa = formatPValueApa(pValue);
  const apaText = `r(${df}) = ${pearsonR.toFixed(3)}, R² = ${rSquared.toFixed(3)}, F(1, ${df}) = ${(tStat * tStat).toFixed(2)}, ${pApa}`;

  const direction =
    lang === 'en'
      ? slope >= 0
        ? 'positive'
        : 'negative'
      : slope >= 0
        ? 'positif (searah)'
        : 'negatif (berlawanan)';

  const interpretation =
    lang === 'en'
      ? `Simple linear regression evaluated whether "${xCol}" predicts "${yCol}" (N = ${n}). The relationship was ${direction} and ${significant ? 'statistically significant' : 'not statistically significant'} (${apaText}), explaining ${(rSquared * 100).toFixed(1)}% of variance. Each +1 unit increase in "${xCol}" corresponds to a ${slope >= 0 ? '+' : ''}${slope.toFixed(3)} change in "${yCol}".`
      : `Analisis regresi linear sederhana menguji pengaruh "${xCol}" terhadap "${yCol}" (N = ${n}). Hubungan bersifat ${direction} dan ${significant ? 'signifikan secara statistik' : 'tidak signifikan secara statistik'} (${apaText}), menjelaskan ${(rSquared * 100).toFixed(1)}% variasi "${yCol}". Setiap kenaikan 1 satuan "${xCol}" berasosiasi dengan perubahan ${slope >= 0 ? '+' : ''}${slope.toFixed(3)} pada "${yCol}".`;

  return {
    kind: 'regression',
    xCol,
    yCol,
    n,
    slope,
    intercept,
    pearsonR,
    rSquared,
    tStat,
    df,
    pValue,
    stdErrorEstimate,
    significant,
    equation,
    apaText,
    interpretation,
  };
}

// --- DuckDB-WASM Runners (100% Local) ---

export async function runLocalWelchTTest(
  session: DuckDBSession,
  tableName: string,
  groupCol: string,
  metricCol: string,
  groupAName: string,
  groupBName: string,
  lang: StatLang = 'id'
): Promise<WelchTTestResult> {
  const qTable = quoteIdent(tableName);
  const qGroup = quoteIdent(groupCol);
  const qMetric = quoteIdent(metricCol);
  const escA = groupAName.replace(/'/g, "''");
  const escB = groupBName.replace(/'/g, "''");

  const sql = `
    SELECT
      CAST(${qGroup} AS VARCHAR) AS grp,
      COUNT(${qMetric}) AS n,
      AVG(TRY_CAST(${qMetric} AS DOUBLE)) AS mean_val,
      STDDEV_SAMP(TRY_CAST(${qMetric} AS DOUBLE)) AS sd_val,
      MEDIAN(TRY_CAST(${qMetric} AS DOUBLE)) AS med_val
    FROM ${qTable}
    WHERE CAST(${qGroup} AS VARCHAR) IN ('${escA}', '${escB}')
      AND TRY_CAST(${qMetric} AS DOUBLE) IS NOT NULL
    GROUP BY CAST(${qGroup} AS VARCHAR);
  `;
  const arrow = await session.conn.query(sql);
  const { rows } = extractArrowRowsNormalized(arrow);

  const mapRow = (targetName: string): TTestGroupStats => {
    const r = rows.find((row) => String(row.grp) === targetName);
    if (!r || Number(r.n) < 2) {
      throw new Error(
        lang === 'en'
          ? `Group "${targetName}" needs at least 2 valid numeric rows.`
          : `Kelompok "${targetName}" membutuhkan minimal 2 baris angka valid.`
      );
    }
    return {
      group: targetName,
      n: Number(r.n),
      mean: Number(r.mean_val ?? 0),
      sd: Number(r.sd_val ?? 0),
      median: Number(r.med_val ?? 0),
    };
  };

  return computeWelchTTestFromSamples({
    metricCol,
    groupCol,
    groupA: mapRow(groupAName),
    groupB: mapRow(groupBName),
    lang,
  });
}

export async function runLocalOneWayAnova(
  session: DuckDBSession,
  tableName: string,
  groupCol: string,
  metricCol: string,
  lang: StatLang = 'id'
): Promise<OneWayAnovaResult> {
  const qTable = quoteIdent(tableName);
  const qGroup = quoteIdent(groupCol);
  const qMetric = quoteIdent(metricCol);

  const sql = `
    SELECT
      CAST(${qGroup} AS VARCHAR) AS grp,
      COUNT(TRY_CAST(${qMetric} AS DOUBLE)) AS n,
      AVG(TRY_CAST(${qMetric} AS DOUBLE)) AS mean_val,
      STDDEV_SAMP(TRY_CAST(${qMetric} AS DOUBLE)) AS sd_val
    FROM ${qTable}
    WHERE ${qGroup} IS NOT NULL
      AND TRY_CAST(${qMetric} AS DOUBLE) IS NOT NULL
    GROUP BY CAST(${qGroup} AS VARCHAR)
    HAVING COUNT(TRY_CAST(${qMetric} AS DOUBLE)) >= 2
    ORDER BY n DESC
    LIMIT 25;
  `;
  const arrow = await session.conn.query(sql);
  const { rows } = extractArrowRowsNormalized(arrow);

  if (rows.length < 2) {
    throw new Error(
      lang === 'en'
        ? 'One-Way ANOVA requires at least 2 groups with >= 2 valid numeric rows each.'
        : 'Uji ANOVA membutuhkan minimal 2 kelompok dengan masing-masing minimal 2 data numerik valid.'
    );
  }

  const groups: AnovaGroupStats[] = rows.map((r) => ({
    group: String(r.grp),
    n: Number(r.n),
    mean: Number(r.mean_val ?? 0),
    sd: Number(r.sd_val ?? 0),
  }));

  return computeOneWayAnovaFromGroups({
    metricCol,
    groupCol,
    groups,
    lang,
  });
}

export async function runLocalLinearRegression(
  session: DuckDBSession,
  tableName: string,
  xCol: string,
  yCol: string,
  lang: StatLang = 'id'
): Promise<LinearRegressionResult> {
  const qTable = quoteIdent(tableName);
  const qX = quoteIdent(xCol);
  const qY = quoteIdent(yCol);

  const sql = `
    SELECT
      TRY_CAST(${qX} AS DOUBLE) AS x_val,
      TRY_CAST(${qY} AS DOUBLE) AS y_val
    FROM ${qTable}
    WHERE TRY_CAST(${qX} AS DOUBLE) IS NOT NULL
      AND TRY_CAST(${qY} AS DOUBLE) IS NOT NULL
    LIMIT 25000;
  `;
  const arrow = await session.conn.query(sql);
  const { rows } = extractArrowRowsNormalized(arrow);

  const pairs = rows.map((r) => ({
    x: Number(r.x_val),
    y: Number(r.y_val),
  }));

  return computeSimpleRegressionFromPairs({ xCol, yCol, pairs, lang });
}

export interface DescriptiveNormalityRow {
  column: string;
  n: number;
  mean: number;
  sd: number;
  median: number;
  min: number;
  q1: number;
  q3: number;
  max: number;
  skewness: number;
  kurtosis: number;
  jbStat: number;
  jbPValue: number;
  isNormal: boolean;
  recommendation: string;
}

export interface DescriptiveNormalityResult {
  kind: 'descriptives';
  rows: DescriptiveNormalityRow[];
  significant: boolean;
  apaText: string;
  interpretation: string;
}

function quantileSorted(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const w = idx - lo;
  return sorted[lo]! * (1 - w) + sorted[hi]! * w;
}

export function computeDescriptiveAndNormalityFromValues(params: {
  column: string;
  values: number[];
  lang?: StatLang;
}): DescriptiveNormalityRow {
  const { column, lang = 'id' } = params;
  const valid = params.values.filter((v) => Number.isFinite(v));
  const n = valid.length;
  if (n < 3) {
    throw new Error(
      lang === 'en'
        ? `Column "${column}" needs at least 3 valid numeric values.`
        : `Kolom "${column}" membutuhkan minimal 3 nilai angka valid.`
    );
  }
  const sorted = [...valid].sort((a, b) => a - b);
  const mean = valid.reduce((a, b) => a + b, 0) / n;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (const v of valid) {
    const d = v - mean;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
    m4 += d2 * d2;
  }
  const variancePop = m2 / n;
  const sd = Math.sqrt(m2 / (n - 1));
  const skewness = variancePop > 0 ? m3 / n / Math.pow(variancePop, 1.5) : 0;
  const excessKurtosis = variancePop > 0 ? m4 / n / (variancePop * variancePop) - 3 : 0;

  // Jarque-Bera test statistic ~ Chi-Square(df = 2), upper tail p = exp(-JB / 2)
  const jbStat = (n / 6) * (skewness * skewness + (excessKurtosis * excessKurtosis) / 4);
  const jbPValue = Math.max(0, Math.min(1, Math.exp(-jbStat / 2)));
  const isNormal = jbPValue >= 0.05 && Math.abs(skewness) <= 1.5;

  const recommendation = isNormal
    ? lang === 'en'
      ? 'Normal (Parametric OK: t-test / ANOVA)'
      : 'Normal (Parametrik OK: t-test / ANOVA)'
    : lang === 'en'
      ? 'Skewed / Non-Normal (Use Median / Robust)'
      : 'Tidak Normal / Menceng (Gunakan Median / Non-Parametrik)';

  return {
    column,
    n,
    mean,
    sd,
    median: quantileSorted(sorted, 0.5),
    min: sorted[0]!,
    q1: quantileSorted(sorted, 0.25),
    q3: quantileSorted(sorted, 0.75),
    max: sorted[sorted.length - 1]!,
    skewness,
    kurtosis: excessKurtosis,
    jbStat,
    jbPValue,
    isNormal,
    recommendation,
  };
}

export async function runLocalDescriptiveAndNormality(
  session: DuckDBSession,
  tableName: string,
  numericColNames: string[],
  lang: StatLang = 'id'
): Promise<DescriptiveNormalityResult> {
  const qTable = quoteIdent(tableName);
  const targets = numericColNames.slice(0, 8);
  if (targets.length === 0) {
    throw new Error(
      lang === 'en'
        ? 'No numeric columns available for descriptive & normality analysis.'
        : 'Tidak ada kolom numerik yang tersedia untuk statistik deskriptif & uji normalitas.'
    );
  }

  const rows: DescriptiveNormalityRow[] = [];
  for (const col of targets) {
    const qCol = quoteIdent(col);
    const arrow = await session.conn.query(`
      SELECT TRY_CAST(${qCol} AS DOUBLE) AS val
      FROM ${qTable}
      WHERE TRY_CAST(${qCol} AS DOUBLE) IS NOT NULL
      LIMIT 25000;
    `);
    const { rows: rawRows } = extractArrowRowsNormalized(arrow);
    const values = rawRows.map((r) => Number(r.val)).filter((v) => Number.isFinite(v));
    if (values.length >= 3) {
      rows.push(computeDescriptiveAndNormalityFromValues({ column: col, values, lang }));
    }
  }

  if (rows.length === 0) {
    throw new Error(
      lang === 'en'
        ? 'Not enough valid numeric rows (>= 3) to compute normality.'
        : 'Jumlah baris numerik valid (< 3) belum mencukupi untuk uji normalitas.'
    );
  }

  const normalCount = rows.filter((r) => r.isNormal).length;
  const first = rows[0]!;
  const apaText = `Jarque-Bera (${first.column}): JB = ${first.jbStat.toFixed(2)}, ${formatPValueApa(first.jbPValue)}, Skew = ${first.skewness.toFixed(2)}, Kurt = ${first.kurtosis.toFixed(2)}`;

  const interpretation =
    lang === 'en'
      ? `Descriptive statistics and Jarque-Bera normality checks were computed across ${rows.length} numeric variable(s). ${normalCount} of ${rows.length} variable(s) met the normality assumption (p ≥ .05). For "${first.column}" (N = ${first.n}, M = ${fmtNum(first.mean)}, SD = ${fmtNum(first.sd)}, Median = ${fmtNum(first.median)}), the distribution is ${first.isNormal ? 'consistent with normality' : 'non-normal / skewed'} (${apaText}).`
      : `Statistik deskriptif dan uji asumsi normalitas (Jarque-Bera) telah dihitung pada ${rows.length} variabel numerik. Sebanyak ${normalCount} dari ${rows.length} variabel memenuhi asumsi distribusi normal (p ≥ 0,05). Pada "${first.column}" (N = ${first.n}, M = ${fmtNum(first.mean)}, SD = ${fmtNum(first.sd)}, Median = ${fmtNum(first.median)}), distribusi tergolong ${first.isNormal ? 'normal sehingga layak uji parametrik' : 'tidak normal / menceng sehingga disarankan melampirkan median atau uji non-parametrik'} (${apaText}).`;

  return {
    kind: 'descriptives',
    rows,
    significant: normalCount === rows.length,
    apaText,
    interpretation,
  };
}

