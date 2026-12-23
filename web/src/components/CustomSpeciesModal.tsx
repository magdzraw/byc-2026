import React, { useEffect, useState } from 'react';
import { Globe, Search, Upload, WifiOff, X } from 'lucide-react';
import type { ActiveSpeciesProfile, LocalityPoint, OccurrenceSourceMode } from '../types/models';
import { suggestGbifSpecies, type GbifTaxonSuggestion } from '../lib/gbif';
import { parseCustomCoordinatesCsv } from '../lib/parsers';
import { slugifySpecies } from '../lib/speciesConfig';
import { useI18n } from '../lib/i18n';

interface Props {
  open: boolean;
  onClose: () => void;
  onApply: (config: {
    profile: ActiveSpeciesProfile;
    sourceMode: OccurrenceSourceMode;
    yearMin: number | null;
    yearMax: number | null;
    maxPerQuery: number;
    csvLocalities?: LocalityPoint[];
    csvFileName?: string;
  }) => void;
}

export const CustomSpeciesModal: React.FC<Props> = ({ open, onClose, onApply }) => {
  const { locale, t } = useI18n();
  const [scientificName, setScientificName] = useState('');
  const [commonName, setCommonName] = useState('');
  const [family, setFamily] = useState('');
  const [sourceMode, setSourceMode] = useState<OccurrenceSourceMode>('GBIF_PLUS_CSV');
  const [countriesText, setCountriesText] = useState('');
  const [yearMinText, setYearMinText] = useState('');
  const [yearMaxText, setYearMaxText] = useState('');
  const [maxRecords, setMaxRecords] = useState(3000);
  const [suggestions, setSuggestions] = useState<GbifTaxonSuggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [csvLocalities, setCsvLocalities] = useState<LocalityPoint[] | undefined>(undefined);
  const [csvFileName, setCsvFileName] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || sourceMode === 'CSV_ONLY') {
      setSuggestions([]);
      return;
    }
    const q = scientificName.trim();
    if (q.length < 3) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await suggestGbifSpecies(q);
        if (!cancelled) setSuggestions(res);
      } catch {
        if (!cancelled) setSuggestions([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [scientificName, open, sourceMode]);

  if (!open) return null;

  const handleCsvUpload = async (file: File) => {
    setErrorMsg(null);
    try {
      const pts = parseCustomCoordinatesCsv(await file.text());
      if (pts.length === 0) {
        setErrorMsg(
          locale === 'es'
            ? 'No se encontraron coordenadas válidas en el archivo CSV.'
            : 'No valid coordinates were found in the uploaded CSV.'
        );
        return;
      }
      setCsvLocalities(pts);
      setCsvFileName(file.name);
    } catch (e: any) {
      setErrorMsg(e?.message || String(e));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const sci = scientificName.trim();
    if (!sci) {
      setErrorMsg(
        locale === 'es'
          ? 'Ingresa un nombre científico o etiqueta de especie.'
          : 'Please enter a scientific name or species label.'
      );
      return;
    }
    if (sourceMode === 'CSV_ONLY' && (!csvLocalities || csvLocalities.length === 0)) {
      setErrorMsg(
        locale === 'es'
          ? 'En modo Solo CSV debes subir un archivo CSV con columnas Lat/Lon o decimalLatitude/decimalLongitude.'
          : 'CSV-only mode requires uploading a CSV with Lat/Lon or decimalLatitude/decimalLongitude columns.'
      );
      return;
    }

    const countries = countriesText
      .split(/[\s,;]+/)
      .map((s) => s.trim().toUpperCase())
      .filter((s) => /^[A-Z]{2}$/.test(s));

    const yMin = yearMinText.trim() ? Number(yearMinText.trim()) : null;
    const yMax = yearMaxText.trim() ? Number(yearMaxText.trim()) : null;

    const isChileOnly = countries.length === 1 && countries[0] === 'CL';
    const isLatam = countries.some((c) => ['BR', 'AR', 'BO', 'PE', 'CO', 'EC', 'PY', 'UY', 'VE'].includes(c));
    const defaultLegendProfileId = isChileOnly
      ? 'mapbiomas_chile_col2'
      : isLatam
        ? 'mapbiomas_latam'
        : 'hansen_gfc_30m';

    const profile: ActiveSpeciesProfile = {
      id: `custom_${slugifySpecies(sci)}`,
      isPreset: false,
      commonName: commonName.trim() || sci,
      scientificName: sci,
      family: family.trim() || undefined,
      statusLabel: locale === 'es' ? 'Evaluación personalizada' : 'Custom assessment',
      countries,
      aooLitGridM: null,
      defaultLegendProfileId,
      referenceNote:
        sourceMode === 'CSV_ONLY'
          ? locale === 'es'
            ? 'Evaluación ejecutada en modo estrictamente offline desde CSV local.'
            : 'Assessment executed in strict offline mode from local CSV.'
          : locale === 'es'
            ? `Resuelto vía GBIF Backbone (${countries.length ? countries.join(', ') : 'alcance global'}).`
            : `Resolved via GBIF Backbone (${countries.length ? countries.join(', ') : 'global scope'}).`,
      useEnvelopes: false,
    };

    onApply({
      profile,
      sourceMode,
      yearMin: Number.isFinite(yMin) ? yMin : null,
      yearMax: Number.isFinite(yMax) ? yMax : null,
      maxPerQuery: Math.max(300, Math.min(10000, maxRecords)),
      csvLocalities,
      csvFileName: csvFileName || undefined,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[24px] p-5 bg-white dark:bg-[#13181A] border border-[#D5DDD9] dark:border-white/[0.12] text-[#14221E] dark:text-[#F3F6F5] shadow-2xl space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium">
              <Globe className="w-4 h-4 text-[#1E6B47] dark:text-[#6EE7B7]" />
              {t.customSpeciesModalTitle}
            </div>
            <p className="text-[11px] text-[#546660] dark:text-[#8F9C98] mt-0.5">
              {t.customSpeciesModalSub}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="w-7 h-7 rounded-lg flex items-center justify-center bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Nombre científico con autocompletado GBIF */}
        <div className="space-y-1 relative">
          <label className="text-[11px] font-medium text-[#546660] dark:text-[#98A6A1]">
            {t.scientificNameLabel}
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64746E] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={scientificName}
              onChange={(e) => setScientificName(e.target.value)}
              placeholder={t.scientificNamePlaceholder}
              className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-black/[0.03] dark:bg-white/[0.06] border border-black/10 dark:border-white/12 focus:outline-none focus:border-[#1E6B47]"
            />
          </div>
          {searching && (
            <div className="text-[10.5px] text-[#546660] dark:text-[#8F9C98]">
              {locale === 'es' ? 'Buscando en GBIF Backbone...' : 'Searching GBIF Backbone...'}
            </div>
          )}
          {suggestions.length > 0 && (
            <div className="max-h-40 overflow-y-auto rounded-xl border border-black/10 dark:border-white/15 bg-white dark:bg-[#192023] divide-y divide-black/5 dark:divide-white/5 shadow-lg">
              {suggestions.map((s) => (
                <button
                  type="button"
                  key={s.key}
                  onClick={() => {
                    setScientificName(s.canonicalName);
                    if (s.family) setFamily(s.family);
                    setSuggestions([]);
                  }}
                  className="w-full px-3 py-2 text-left hover:bg-black/[0.04] dark:hover:bg-white/[0.08] flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-xs italic font-medium">{s.canonicalName}</div>
                    <div className="text-[10px] text-[#546660] dark:text-[#8F9C98]">
                      {[s.family, s.kingdom, s.rank].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-[#1E6B47] dark:text-[#6EE7B7]">
                    #{s.key}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="text-[11px] space-y-1">
            <span className="font-medium text-[#546660] dark:text-[#98A6A1] block">{t.commonNameLabel}</span>
            <input
              type="text"
              value={commonName}
              onChange={(e) => setCommonName(e.target.value)}
              placeholder={t.commonNamePlaceholder}
              className="w-full px-3 py-1.5 rounded-xl text-xs bg-black/[0.03] dark:bg-white/[0.06] border border-black/10 dark:border-white/12 focus:outline-none focus:border-[#1E6B47]"
            />
          </label>
          <label className="text-[11px] space-y-1">
            <span className="font-medium text-[#546660] dark:text-[#98A6A1] block">
              {locale === 'es' ? 'Familia (opcional)' : 'Family (optional)'}
            </span>
            <input
              type="text"
              value={family}
              onChange={(e) => setFamily(e.target.value)}
              placeholder="Arecaceae, Pinaceae..."
              className="w-full px-3 py-1.5 rounded-xl text-xs bg-black/[0.03] dark:bg-white/[0.06] border border-black/10 dark:border-white/12 focus:outline-none focus:border-[#1E6B47]"
            />
          </label>
        </div>

        {/* Fuente de ocurrencias */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-medium text-[#546660] dark:text-[#98A6A1] block">
            {t.sourceModeLabel}
          </label>
          <div className="grid grid-cols-3 gap-1.5 text-[11px]">
            {(
              [
                ['GBIF_PLUS_CSV', t.sourceModeGbifCsv],
                ['GBIF', t.sourceModeGbifOnly],
                ['CSV_ONLY', locale === 'es' ? 'Solo CSV (offline)' : 'CSV only (offline)'],
              ] as [OccurrenceSourceMode, string][]
            ).map(([m, label]) => (
              <button
                type="button"
                key={m}
                onClick={() => setSourceMode(m)}
                className={`px-2.5 py-2 rounded-xl border text-center transition-colors ${
                  sourceMode === m
                    ? 'bg-[#1E6B47] text-white border-[#1E6B47] font-medium'
                    : 'bg-black/[0.03] dark:bg-white/[0.05] border-black/10 dark:border-white/10'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {sourceMode === 'CSV_ONLY' && (
            <div className="flex items-center gap-1.5 text-[10.5px] text-[#1E6B47] dark:text-[#6EE7B7]">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              {t.sourceModeCsvOnly}
            </div>
          )}
        </div>

        {/* Filtros GBIF (ocultos en CSV_ONLY) */}
        {sourceMode !== 'CSV_ONLY' && (
          <div className="grid grid-cols-2 gap-3 p-3 rounded-2xl bg-black/[0.025] dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.08]">
            <label className="col-span-2 text-[11px] space-y-1">
              <span className="text-[#546660] dark:text-[#98A6A1] block">{t.countriesFilterLabel}</span>
              <input
                type="text"
                value={countriesText}
                onChange={(e) => setCountriesText(e.target.value)}
                placeholder={t.countriesPlaceholder}
                className="w-full px-2.5 py-1.5 rounded-lg font-mono text-xs bg-white dark:bg-black/30 border border-black/10 dark:border-white/12"
              />
            </label>
            <label className="text-[11px] space-y-1">
              <span className="text-[#546660] dark:text-[#98A6A1] block">{t.yearRangeLabel}</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  placeholder="1950"
                  value={yearMinText}
                  onChange={(e) => setYearMinText(e.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg font-mono text-xs bg-white dark:bg-black/30 border border-black/10 dark:border-white/12"
                />
                <input
                  type="number"
                  placeholder="2026"
                  value={yearMaxText}
                  onChange={(e) => setYearMaxText(e.target.value)}
                  className="w-full px-2 py-1.5 rounded-lg font-mono text-xs bg-white dark:bg-black/30 border border-black/10 dark:border-white/12"
                />
              </div>
            </label>
            <label className="text-[11px] space-y-1">
              <span className="text-[#546660] dark:text-[#98A6A1] block">{t.maxRecordsLabel}</span>
              <input
                type="number"
                min={300}
                max={10000}
                step={300}
                value={maxRecords}
                onChange={(e) => setMaxRecords(Number(e.target.value) || 3000)}
                className="w-full px-2.5 py-1.5 rounded-lg font-mono text-xs bg-white dark:bg-black/30 border border-black/10 dark:border-white/12"
              />
            </label>
          </div>
        )}

        {/* Carga de CSV de localidades u ocurrencias (opcional en GBIF_PLUS_CSV, obligatoria en CSV_ONLY) */}
        {sourceMode !== 'GBIF' && (
          <div className="space-y-1.5">
            <label className="w-full py-2 px-3 rounded-xl border border-dashed border-black/20 dark:border-white/20 hover:border-[#1E6B47] text-xs flex items-center justify-center gap-2 cursor-pointer">
              <Upload className="w-3.5 h-3.5 text-[#1E6B47] dark:text-[#6EE7B7]" />
              {csvLocalities
                ? `${csvFileName} (${csvLocalities.length})`
                : locale === 'es'
                  ? 'Subir CSV/TSV de coordenadas (Lat/Lon o Darwin Core)'
                  : 'Upload coordinates CSV/TSV (Lat/Lon or Darwin Core)'}
              <input
                type="file"
                accept=".csv,.tsv,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleCsvUpload(f);
                }}
              />
            </label>
          </div>
        )}

        {errorMsg && (
          <div className="p-2.5 rounded-xl text-[11px] bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300">
            {errorMsg}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-black/10 dark:border-white/10">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-2 rounded-xl text-xs bg-black/[0.04] dark:bg-white/[0.07] hover:bg-black/10 dark:hover:bg-white/15"
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl text-xs font-medium bg-[#1E6B47] hover:bg-[#165337] text-white"
          >
            {t.applyCustomSpecies}
          </button>
        </div>
      </form>
    </div>
  );
};
