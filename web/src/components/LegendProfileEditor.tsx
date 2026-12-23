import React, { useEffect, useState } from 'react';
import { Download, Layers, Upload, X } from 'lucide-react';
import {
  LEGEND_PROFILES,
  parseCodeList,
  type CategoricalClassGroups,
  type LegendProfile,
  type LegendProfileId,
} from '../lib/legendProfiles';
import { MAPBIOMAS_COLORS } from '../lib/speciesConfig';
import { downloadBlob } from '../lib/exportUtils';
import { useI18n } from '../lib/i18n';

interface Props {
  open: boolean;
  onClose: () => void;
  activeProfile: LegendProfile;
  onApplyProfile: (profile: LegendProfile) => void;
}

const GROUP_KEYS: {
  key: keyof CategoricalClassGroups;
  labelEs: string;
  labelEn: string;
  swatch: string;
}[] = [
  { key: 'native', labelEs: 'Hábitat / Bosque nativo', labelEn: 'Native habitat / forest', swatch: MAPBIOMAS_COLORS.bn },
  { key: 'plantation', labelEs: 'Plantaciones forestales', labelEn: 'Forest plantations', swatch: MAPBIOMAS_COLORS.pf },
  { key: 'shrub', labelEs: 'Matorral / pastizal natural', labelEn: 'Shrubland / grassland', swatch: MAPBIOMAS_COLORS.mat },
  { key: 'agro', labelEs: 'Agricultura y pasturas', labelEn: 'Cropland & pasture', swatch: MAPBIOMAS_COLORS.agro },
  { key: 'infra', labelEs: 'Infraestructura / urbano / suelo desnudo', labelEn: 'Urban / bare ground', swatch: MAPBIOMAS_COLORS.infra },
  { key: 'otherNatural', labelEs: 'Otras coberturas naturales', labelEn: 'Other natural cover', swatch: MAPBIOMAS_COLORS.otras },
  { key: 'water', labelEs: 'Agua (excluida de fuego terrestre)', labelEn: 'Water (excluded from fire)', swatch: '#60A5FA' },
  { key: 'nodata', labelEs: 'NoData / píxel vacío', labelEn: 'NoData / masked pixel', swatch: '#94A3B8' },
];

export const LegendProfileEditor: React.FC<Props> = ({
  open,
  onClose,
  activeProfile,
  onApplyProfile,
}) => {
  const { locale, t } = useI18n();
  const [selectedId, setSelectedId] = useState<LegendProfileId>(activeProfile.id);
  const [draftStrings, setDraftStrings] = useState<Record<keyof CategoricalClassGroups, string>>({
    native: '',
    plantation: '',
    shrub: '',
    agro: '',
    infra: '',
    otherNatural: '',
    water: '',
    nodata: '',
  });
  const [canopyThr, setCanopyThr] = useState<number>(activeProfile.canopyThresholdPct ?? 30);
  const [endYearOff, setEndYearOff] = useState<number>(activeProfile.hansenEndYearOffset ?? 24);
  const [importError, setImportError] = useState<string | null>(null);

  const syncFromProfile = (prof: LegendProfile) => {
    setSelectedId(prof.id);
    setCanopyThr(prof.canopyThresholdPct ?? 30);
    setEndYearOff(prof.hansenEndYearOffset ?? 24);
    const g = prof.groups ?? LEGEND_PROFILES.custom_lut.groups!;
    setDraftStrings({
      native: g.native.join(', '),
      plantation: g.plantation.join(', '),
      shrub: g.shrub.join(', '),
      agro: g.agro.join(', '),
      infra: g.infra.join(', '),
      otherNatural: g.otherNatural.join(', '),
      water: g.water.join(', '),
      nodata: g.nodata.join(', '),
    });
  };

  useEffect(() => {
    if (open) {
      setImportError(null);
      syncFromProfile(activeProfile);
    }
  }, [open, activeProfile]);

  if (!open) return null;

  const basePreset = LEGEND_PROFILES[selectedId];
  const isHansen = basePreset.kind === 'hansen_gfc';

  const buildDraftProfile = (): LegendProfile => {
    if (isHansen) {
      return {
        ...LEGEND_PROFILES.hansen_gfc_30m,
        canopyThresholdPct: Math.max(1, Math.min(100, Math.round(canopyThr))),
        hansenEndYearOffset: Math.max(1, Math.min(30, Math.round(endYearOff))),
        defaultYears: Array.from({ length: Math.max(1, Math.min(30, Math.round(endYearOff))) + 1 }, (_, i) => 2000 + i),
      };
    }
    const groups: CategoricalClassGroups = {
      native: parseCodeList(draftStrings.native),
      plantation: parseCodeList(draftStrings.plantation),
      shrub: parseCodeList(draftStrings.shrub),
      agro: parseCodeList(draftStrings.agro),
      infra: parseCodeList(draftStrings.infra),
      otherNatural: parseCodeList(draftStrings.otherNatural),
      water: parseCodeList(draftStrings.water),
      nodata: parseCodeList(draftStrings.nodata),
    };
    return {
      ...basePreset,
      groups,
    };
  };

  const handleExportJson = () => {
    const prof = buildDraftProfile();
    const blob = new Blob([JSON.stringify(prof, null, 2)], { type: 'application/json;charset=utf-8' });
    downloadBlob(blob, `legend_profile_${prof.id}.json`);
  };

  const handleImportJson = async (file: File) => {
    setImportError(null);
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object') throw new Error('JSON inválido');
      if (parsed.kind === 'hansen_gfc') {
        syncFromProfile({
          ...LEGEND_PROFILES.hansen_gfc_30m,
          canopyThresholdPct: Number(parsed.canopyThresholdPct) || 30,
          hansenEndYearOffset: Number(parsed.hansenEndYearOffset) || 24,
        });
      } else if (parsed.groups) {
        syncFromProfile({
          ...LEGEND_PROFILES.custom_lut,
          nameEs: parsed.nameEs || LEGEND_PROFILES.custom_lut.nameEs,
          nameEn: parsed.nameEn || LEGEND_PROFILES.custom_lut.nameEn,
          groups: {
            native: Array.isArray(parsed.groups.native) ? parsed.groups.native : [],
            plantation: Array.isArray(parsed.groups.plantation) ? parsed.groups.plantation : [],
            shrub: Array.isArray(parsed.groups.shrub) ? parsed.groups.shrub : [],
            agro: Array.isArray(parsed.groups.agro) ? parsed.groups.agro : [],
            infra: Array.isArray(parsed.groups.infra) ? parsed.groups.infra : [],
            otherNatural: Array.isArray(parsed.groups.otherNatural) ? parsed.groups.otherNatural : [],
            water: Array.isArray(parsed.groups.water) ? parsed.groups.water : [],
            nodata: Array.isArray(parsed.groups.nodata) ? parsed.groups.nodata : [0],
          },
        });
      } else {
        throw new Error(locale === 'es' ? 'El archivo no contiene un objeto groups válido.' : 'File is missing a valid groups object.');
      }
    } catch (e: any) {
      setImportError(e?.message || String(e));
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl max-h-[88vh] overflow-y-auto rounded-[24px] p-5 bg-white dark:bg-[#13181A] border border-[#D5DDD9] dark:border-white/[0.12] text-[#14221E] dark:text-[#F3F6F5] shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium">
              <Layers className="w-4 h-4 text-[#1E6B47] dark:text-[#6EE7B7]" />
              {locale === 'es' ? 'Editor de perfil de leyenda satelital (LUT 256 bytes)' : 'Satellite Legend Profile Editor (256-byte LUT)'}
            </div>
            <p className="text-[11px] text-[#546660] dark:text-[#8F9C98] mt-0.5">
              {locale === 'es'
                ? 'Define cómo Rust/WASM clasifica cada valor de píxel (0 a 255) o parámetros continuos de Hansen GFC.'
                : 'Configure how Rust/WASM maps pixel codes (0 to 255) or continuous Hansen GFC forest thresholds.'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label={t.cancel}
            className="w-7 h-7 rounded-lg flex items-center justify-center bg-black/[0.05] dark:bg-white/[0.08] hover:bg-black/10 dark:hover:bg-white/15"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium text-[#546660] dark:text-[#98A6A1]">
            {t.legendProfileLabel}
          </label>
          <select
            value={selectedId}
            onChange={(e) => syncFromProfile(LEGEND_PROFILES[e.target.value as LegendProfileId])}
            className="w-full px-3 py-2 rounded-xl text-xs bg-black/[0.03] dark:bg-white/[0.06] border border-black/10 dark:border-white/12 focus:outline-none focus:border-[#1E6B47]"
          >
            {(Object.values(LEGEND_PROFILES) as LegendProfile[]).map((p) => (
              <option key={p.id} value={p.id} className="bg-white dark:bg-[#13181A]">
                {locale === 'es' ? p.nameEs : p.nameEn}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-[#546660] dark:text-[#8F9C98]">
            {locale === 'es' ? basePreset.descriptionEs : basePreset.descriptionEn}
          </p>
        </div>

        {isHansen ? (
          <div className="grid grid-cols-2 gap-3 p-3.5 rounded-2xl bg-black/[0.025] dark:bg-white/[0.03] border border-black/[0.06] dark:border-white/[0.08]">
            <label className="text-xs space-y-1">
              <span className="text-[#546660] dark:text-[#98A6A1] block">{t.hansenCanopyLabel}</span>
              <input
                type="number"
                min={1}
                max={100}
                value={canopyThr}
                onChange={(e) => setCanopyThr(Number(e.target.value) || 30)}
                className="w-full px-2.5 py-1.5 rounded-lg font-mono text-xs bg-white dark:bg-black/30 border border-black/10 dark:border-white/15"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-[#546660] dark:text-[#98A6A1] block">
                {locale === 'es' ? 'Año final serie (2000 + offset)' : 'Series end year (2000 + offset)'}
              </span>
              <input
                type="number"
                min={1}
                max={30}
                value={endYearOff}
                onChange={(e) => setEndYearOff(Number(e.target.value) || 24)}
                className="w-full px-2.5 py-1.5 rounded-lg font-mono text-xs bg-white dark:bg-black/30 border border-black/10 dark:border-white/15"
              />
            </label>
          </div>
        ) : (
          <div className="space-y-2">
            {GROUP_KEYS.map((g) => (
              <div key={g.key} className="grid grid-cols-[190px_1fr] items-center gap-2.5 text-xs">
                <span className="flex items-center gap-2 text-[#14221E] dark:text-[#D9E2DF]">
                  <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: g.swatch }} />
                  <span className="truncate">{locale === 'es' ? g.labelEs : g.labelEn}</span>
                </span>
                <input
                  type="text"
                  value={draftStrings[g.key]}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraftStrings((prev) => ({ ...prev, [g.key]: val }));
                    if (selectedId !== 'custom_lut') setSelectedId('custom_lut');
                  }}
                  placeholder="0, 1, 2..."
                  className="w-full px-2.5 py-1.5 rounded-lg font-mono text-[11px] bg-black/[0.03] dark:bg-white/[0.05] border border-black/10 dark:border-white/12 focus:outline-none focus:border-[#1E6B47]"
                />
              </div>
            ))}
          </div>
        )}

        {importError && (
          <div className="p-2.5 rounded-xl text-[11px] bg-red-500/10 border border-red-500/30 text-red-700 dark:text-red-300">
            {importError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/10 dark:border-white/10">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportJson}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-black/[0.04] dark:bg-white/[0.07] hover:bg-black/10 dark:hover:bg-white/15 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              JSON
            </button>
            <label className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-black/[0.04] dark:bg-white/[0.07] hover:bg-black/10 dark:hover:bg-white/15 flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              {locale === 'es' ? 'Importar JSON' : 'Import JSON'}
              <input
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleImportJson(f);
                }}
              />
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl text-xs bg-black/[0.04] dark:bg-white/[0.07] hover:bg-black/10 dark:hover:bg-white/15"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyProfile(buildDraftProfile());
                onClose();
              }}
              className="px-3.5 py-1.5 rounded-xl text-xs font-medium bg-[#1E6B47] hover:bg-[#165337] text-white"
            >
              {locale === 'es' ? 'Aplicar perfil' : 'Apply profile'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
