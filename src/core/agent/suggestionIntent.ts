export type CanonicalSuggestionIntent =
  | 'add_cols'
  | 'audit_quality'
  | 'hypothesis_test'
  | 'ml_model'
  | 'correlations'
  | 'exec_summary'
  | 'top_rows'
  | 'slides_ppt'
  | 'python_code'
  | 'other';

/**
 * Maps many different wordings of a follow-up prompt to one canonical analysis
 * intent. Used to guarantee that two suggestion cards never trigger the same
 * handler twice, both when generating suggestions and when rendering them.
 */
export function classifyPromptIntentKey(
  rawPrompt: string
): CanonicalSuggestionIntent {
  const p = rawPrompt.replace(/^\[[^\]]+\]\s*/, '').toLowerCase();
  if (/\b(tambahkan kolom|tambah kolom|simpan kolom|buatkan kolom)\b/i.test(p)) {
    return 'add_cols';
  }
  if (/\b(kerangka materi presentasi|5 slide|powerpoint|\bppt\b)\b/i.test(p)) {
    return 'slides_ppt';
  }
  if (/^(?:buatkan\s+|tuliskan\s+|tampilkan\s+)?(?:skrip|kode)\s+python\b/i.test(p)) {
    return 'python_code';
  }
  if (
    /\b(model prediksi|algoritma model|matriks pemilihan|simulasikan segmentasi|xgboost|random forest|catboost|feature importance)\b/i.test(
      p
    )
  ) {
    return 'ml_model';
  }
  if (/\b(uji hipotesis|perbedaan kelompok|tolak h0|welch|t-test|cohen)\b/i.test(p)) {
    return 'hypothesis_test';
  }
  if (/\b(faktor|korelasi|pearson|paling kuat memengaruhi|paling memengaruhi)\b/i.test(p)) {
    return 'correlations';
  }
  if (
    /\b(kualitas data|kebersihan data|siap pakai|hygiene|baris ganda|duplikat|sel kosong|outlier|1\.5×iqr|1\.5xiqr)\b/i.test(
      p
    )
  ) {
    return 'audit_quality';
  }
  if (/\b(rekapitulasi|ringkasan eksekutif|prioritas|rekomendasi tindakan|manajer|bod)\b/i.test(p)) {
    return 'exec_summary';
  }
  if (/\b(10 baris nilai tertinggi|nilai tertinggi|top 10 nilai|tampilkan 10 baris)\b/i.test(p)) {
    return 'top_rows';
  }
  return 'other';
}

function normalizeSuggestionText(rawPrompt: string): string {
  return rawPrompt
    .replace(/^\[[^\]]+\]\s*/, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Removes suggestions that are either exactly the same prompt or only a
 * different wording of an intent that is already present. Suggestions whose
 * intent cannot be classified are only deduplicated by exact text.
 */
export function dedupeSuggestionPrompts(
  prompts: readonly string[],
  limit = 4,
  alreadyExecutedPrompts: readonly string[] = []
): string[] {
  const selected: string[] = [];
  const usedTexts = new Set<string>();
  const usedIntents = new Set<CanonicalSuggestionIntent>();

  for (const prevRaw of alreadyExecutedPrompts) {
    const prev = prevRaw.trim();
    if (!prev) continue;
    usedTexts.add(normalizeSuggestionText(prev));
    const prevIntent = classifyPromptIntentKey(prev);
    if (prevIntent !== 'other') {
      usedIntents.add(prevIntent);
    }
  }

  for (const raw of prompts) {
    const text = raw.trim();
    if (!text) {
      continue;
    }

    const normalized = normalizeSuggestionText(text);
    if (usedTexts.has(normalized)) {
      continue;
    }

    const intent = classifyPromptIntentKey(text);
    if (intent !== 'other' && usedIntents.has(intent)) {
      continue;
    }

    selected.push(text);
    usedTexts.add(normalized);
    if (intent !== 'other') {
      usedIntents.add(intent);
    }
    if (selected.length >= limit) {
      break;
    }
  }

  return selected;
}
