import {
  formatCompactNumber,
  type ActiveSlicers,
  type DashboardConfig,
  type DashboardWidgetConfig,
  type DashboardWidgetResult,
} from './dashboardEngine';

export type KpiTargetSeverity = 'on_track' | 'watch' | 'alert';

export interface KpiTargetEvaluation {
  status: KpiTargetSeverity;
  label: string;
  achievementPct: number;
  targetFormatted: string;
  color: string;
  bg: string;
}

export function evaluateKpiTarget(
  widget: DashboardWidgetConfig,
  actualValue: number | null | undefined,
  lang: 'id' | 'en' = 'id'
): KpiTargetEvaluation | null {
  if (
    widget.targetValue === undefined ||
    !Number.isFinite(widget.targetValue) ||
    widget.targetValue === 0 ||
    actualValue === null ||
    actualValue === undefined ||
    !Number.isFinite(actualValue)
  ) {
    return null;
  }

  const target = widget.targetValue;
  const dir = widget.targetDirection ?? 'higher';
  const ratio = dir === 'higher' ? actualValue / target : target / Math.max(actualValue, 1e-9);
  const achievementPct = Math.round(ratio * 100);

  let status: KpiTargetSeverity = 'alert';
  if (ratio >= 1) {
    status = 'on_track';
  } else if (ratio >= 0.85) {
    status = 'watch';
  }

  const labels: Record<KpiTargetSeverity, { id: string; en: string; color: string; bg: string }> = {
    on_track: {
      id: 'Tercapai',
      en: 'On Track',
      color: '#15803d',
      bg: 'rgba(22, 163, 74, 0.12)',
    },
    watch: {
      id: 'Mendekati',
      en: 'Near Target',
      color: '#b45309',
      bg: 'rgba(217, 119, 6, 0.14)',
    },
    alert: {
      id: 'Di Bawah Target',
      en: 'Below Target',
      color: '#b91c1c',
      bg: 'rgba(220, 38, 38, 0.12)',
    },
  };

  const meta = labels[status];
  return {
    status,
    label: lang === 'en' ? meta.en : meta.id,
    achievementPct: Math.max(0, Math.min(achievementPct, 999)),
    targetFormatted: formatCompactNumber(target),
    color: meta.color,
    bg: meta.bg,
  };
}

export interface SmartNarrativeResult {
  headline: string;
  bullets: string[];
  alertCount: number;
}

export function buildDashboardSmartNarrative(params: {
  config: DashboardConfig;
  results: Record<string, DashboardWidgetResult>;
  slicers: ActiveSlicers;
  lang?: 'id' | 'en';
}): SmartNarrativeResult {
  const { config, results, slicers, lang = 'id' } = params;
  const bullets: string[] = [];
  let alertCount = 0;

  // 1. Check KPI Target Alerts first
  for (const w of config.widgets.filter((x) => x.type === 'kpi')) {
    const res = results[w.id];
    const evalRes = evaluateKpiTarget(w, res?.kpiValue, lang);
    if (!evalRes) continue;
    if (evalRes.status === 'alert') {
      alertCount += 1;
      bullets.push(
        lang === 'en'
          ? `Alert on "${w.title}": current ${res?.kpiFormatted ?? '-'} vs target ${evalRes.targetFormatted} (${evalRes.achievementPct}% achieved).`
          : `Peringatan "${w.title}": capaian ${res?.kpiFormatted ?? '-'} masih di bawah target ${evalRes.targetFormatted} (${evalRes.achievementPct}%).`
      );
    } else if (evalRes.status === 'on_track') {
      bullets.push(
        lang === 'en'
          ? `Target met on "${w.title}": ${res?.kpiFormatted ?? '-'} reached ${evalRes.achievementPct}% of target (${evalRes.targetFormatted}).`
          : `Target tercapai pada "${w.title}": ${res?.kpiFormatted ?? '-'} menembus ${evalRes.achievementPct}% dari target (${evalRes.targetFormatted}).`
      );
    }
  }

  // 2. Top contributor & concentration insight from bar / pie charts
  for (const w of config.widgets.filter((x) => x.type === 'bar' || x.type === 'pie')) {
    const series = results[w.id]?.series ?? [];
    if (series.length < 2) continue;
    const positiveTotal = series.reduce((acc, s) => acc + Math.max(0, s.value), 0);
    const sorted = [...series].sort((a, b) => b.value - a.value);
    const top = sorted[0]!;
    const runnerUp = sorted[1]!;
    const sharePct = positiveTotal > 0 ? ((Math.max(0, top.value) / positiveTotal) * 100).toFixed(1) : null;
    const gapPct =
      runnerUp.value > 0
        ? (((top.value - runnerUp.value) / Math.abs(runnerUp.value)) * 100).toFixed(1)
        : null;

    bullets.push(
      lang === 'en'
        ? `"${top.label}" leads "${w.title}" with ${formatCompactNumber(top.value)}${sharePct ? ` (${sharePct}% share` : ''}${gapPct ? `, +${gapPct}% ahead of ${runnerUp.label})` : sharePct ? ')' : ''}.`
        : `"${top.label}" mendominasi "${w.title}" sebesar ${formatCompactNumber(top.value)}${sharePct ? ` (${sharePct}% porsi` : ''}${gapPct ? `, unggul +${gapPct}% atas ${runnerUp.label})` : sharePct ? ')' : ''}.`
    );
    if (bullets.length >= 4) break;
  }

  // 3. Trend delta from line charts
  for (const w of config.widgets.filter((x) => x.type === 'line')) {
    const series = results[w.id]?.series ?? [];
    if (series.length < 2) continue;
    const first = series[0]!;
    const last = series[series.length - 1]!;
    const delta = last.value - first.value;
    const pct = first.value !== 0 ? ((delta / Math.abs(first.value)) * 100).toFixed(1) : null;
    const dirLabel =
      lang === 'en'
        ? delta > 0
          ? 'upward'
          : delta < 0
            ? 'downward'
            : 'flat'
        : delta > 0
          ? 'naik'
          : delta < 0
            ? 'turun'
            : 'stabil';
    bullets.push(
      lang === 'en'
        ? `"${w.title}" shows a ${dirLabel} trend from ${first.label} (${formatCompactNumber(first.value)}) to ${last.label} (${formatCompactNumber(last.value)})${pct ? ` (${delta >= 0 ? '+' : ''}${pct}%)` : ''}.`
        : `Tren "${w.title}" bergerak ${dirLabel} dari ${first.label} (${formatCompactNumber(first.value)}) ke ${last.label} (${formatCompactNumber(last.value)})${pct ? ` (${delta >= 0 ? '+' : ''}${pct}%)` : ''}.`
    );
    break;
  }

  const activeFilters = Object.entries(slicers).filter(([, v]) => v.length > 0);
  const filterNote =
    activeFilters.length > 0
      ? lang === 'en'
        ? `Filtered by ${activeFilters.map(([k, v]) => `${k}=${v.join(',')}`).join(', ')}`
        : `Tersaring pada ${activeFilters.map(([k, v]) => `${k}=${v.join(',')}`).join(', ')}`
      : lang === 'en'
        ? 'All records included'
        : 'Seluruh data aktif';

  const headline =
    alertCount > 0
      ? lang === 'en'
        ? `Smart Insight · ${alertCount} KPI alert(s) detected (${filterNote})`
        : `Ringkasan Cerdas · ${alertCount} peringatan target KPI (${filterNote})`
      : lang === 'en'
        ? `Smart Insight · Auto-Narrative (${filterNote})`
        : `Ringkasan Cerdas · Narasi Otomatis (${filterNote})`;

  return {
    headline,
    bullets: bullets.slice(0, 4),
    alertCount,
  };
}
