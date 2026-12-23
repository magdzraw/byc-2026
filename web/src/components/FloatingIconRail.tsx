import React from 'react';
import {
  BookOpen,
  Compass,
  Download,
  Dna,
  Flame,
  Globe,
  Map as MapIcon,
  Moon,
  Plus,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';

export type TabKey = 'map' | 'uicn' | 'genetics' | 'mapbiomas' | 'methods';

interface Props {
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  paramsOpen: boolean;
  onToggleParams: () => void;
  onOpenCustomSpecies: () => void;
  isCustomSpecies?: boolean;
  onExportGpkg: () => void;
  exportDisabled: boolean;
  exportingGpkg: boolean;
}

const RailTooltip: React.FC<{ text: string }> = ({ text }) => (
  <span
    role="tooltip"
    className="pointer-events-none invisible opacity-0 group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 -translate-x-1 group-hover:translate-x-0 group-focus-visible:translate-x-0 transition-all duration-150 absolute left-full top-1/2 -translate-y-1/2 ml-3 z-50 px-2.5 py-1.5 rounded-lg text-[11px] font-medium leading-none whitespace-nowrap bg-[#14181A] text-[#F3F6F5] border border-white/15 shadow-xl"
  >
    <span className="absolute right-full top-1/2 -translate-y-1/2 border-[5px] border-transparent border-r-[#14181A]" />
    {text}
  </span>
);

export const FloatingIconRail: React.FC<Props> = ({
  activeTab,
  onTabChange,
  theme,
  onToggleTheme,
  paramsOpen,
  onToggleParams,
  onOpenCustomSpecies,
  isCustomSpecies = false,
  onExportGpkg,
  exportDisabled,
  exportingGpkg,
}) => {
  const { locale, toggleLocale, t } = useI18n();

  const navItems: { id: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'map', label: t.navMap, icon: MapIcon },
    { id: 'uicn', label: t.navUicn, icon: Compass },
    { id: 'genetics', label: t.navGenetics, icon: Dna },
    { id: 'mapbiomas', label: t.navThreats, icon: Flame },
    { id: 'methods', label: t.navMethods, icon: BookOpen },
  ];

  return (
    <aside className="fixed left-3.5 top-3.5 bottom-3.5 z-50 flex flex-col items-center gap-2.5 pointer-events-none">
      {/* Emblema circular superior */}
      <button
        onClick={() => onTabChange('map')}
        aria-label={t.appTitle}
        className="relative pointer-events-auto w-11 h-11 rounded-2xl glass-panel border border-[#D5DDD9] dark:border-white/[0.10] flex items-center justify-center group"
      >
        <span className="w-5 h-5 rounded-full bg-[radial-gradient(circle_at_35%_35%,#ffffff_0%,#86efac_35%,#1E6B47_72%,transparent_100%)] opacity-90 group-hover:scale-110 transition-transform" />
        <RailTooltip text={t.navHome} />
      </button>

      {/* Botón dedicado 1-clic para buscar o cargar cualquier especie global (GBIF / CSV) */}
      <button
        onClick={onOpenCustomSpecies}
        aria-label={t.newGlobalSpeciesTooltip}
        className={`relative pointer-events-auto w-11 h-11 rounded-2xl glass-panel border flex items-center justify-center transition-all group ${
          isCustomSpecies
            ? 'border-[#1E6B47] bg-[#1E6B47]/15 text-[#1E6B47] dark:text-[#6EE7B7]'
            : 'border-[#D5DDD9] dark:border-white/[0.10] text-[#1E6B47] dark:text-[#6EE7B7] hover:border-[#1E6B47]/60'
        }`}
      >
        <Globe className="w-[18px] h-[18px]" />
        <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#1E6B47] text-white flex items-center justify-center shadow">
          <Plus className="w-2.5 h-2.5 stroke-[2.8]" />
        </span>
        <RailTooltip text={t.newGlobalSpeciesTooltip} />
      </button>

      {/* Cápsula vertical de navegación */}
      <nav
        aria-label="Primary navigation"
        className="pointer-events-auto flex-1 max-h-[560px] w-11 rounded-full py-3 glass-panel border border-[#D5DDD9] dark:border-white/[0.10] flex flex-col items-center justify-between"
      >
        <div className="flex flex-col items-center gap-2 w-full">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                aria-label={item.label}
                className={`relative w-full h-9 flex items-center justify-center transition-colors group ${
                  active
                    ? 'text-[#14221E] dark:text-white'
                    : 'text-[#64746E] dark:text-[#8F9C98] hover:text-[#14221E] dark:hover:text-white'
                }`}
              >
                {active && (
                  <span className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r-full bg-[#EA580C] dark:bg-white" />
                )}
                <Icon className="w-[17px] h-[17px]" />
                <RailTooltip text={item.label} />
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-1.5 w-full pt-2 border-t border-black/10 dark:border-white/10">
          {/* Selector bilingüe ES / EN */}
          <button
            onClick={toggleLocale}
            aria-label={locale === 'es' ? 'Switch interface language to English' : 'Cambiar idioma a Español'}
            className="relative w-full h-8 flex items-center justify-center text-[10.5px] font-mono font-semibold text-[#64746E] dark:text-[#8F9C98] hover:text-[#14221E] dark:hover:text-white group"
          >
            <span>{locale.toUpperCase()}</span>
            <RailTooltip text={locale === 'es' ? 'English (EN)' : 'Español (ES)'} />
          </button>

          {/* Selector Modo Oscuro / Claro */}
          <button
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? t.toggleToLight : t.toggleToDark}
            className="relative w-full h-9 flex items-center justify-center text-[#64746E] dark:text-[#8F9C98] hover:text-[#14221E] dark:hover:text-white group"
          >
            {theme === 'dark' ? <Sun className="w-[17px] h-[17px]" /> : <Moon className="w-[17px] h-[17px]" />}
            <RailTooltip text={theme === 'dark' ? t.toggleToLight : t.toggleToDark} />
          </button>

          {/* Parámetros espaciales y carga de archivos */}
          <button
            onClick={onToggleParams}
            aria-label={t.paramsAndData}
            className={`relative w-full h-9 flex items-center justify-center transition-colors group ${
              paramsOpen
                ? 'text-[#EA580C]'
                : 'text-[#64746E] dark:text-[#8F9C98] hover:text-[#14221E] dark:hover:text-white'
            }`}
          >
            {paramsOpen && (
              <span className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-r-full bg-[#EA580C]" />
            )}
            <SlidersHorizontal className="w-[17px] h-[17px]" />
            <RailTooltip text={t.paramsAndData} />
          </button>

          {/* Exportar QGIS GeoPackage */}
          <button
            onClick={onExportGpkg}
            disabled={exportDisabled || exportingGpkg}
            aria-label={t.exportGpkg}
            className="relative w-full h-9 flex items-center justify-center text-[#1E6B47] dark:text-[#6EE7B7] hover:text-[#145335] dark:hover:text-white disabled:opacity-35 group"
          >
            <Download className="w-[17px] h-[17px]" />
            <RailTooltip text={exportingGpkg ? t.generatingGpkg : t.exportGpkg} />
          </button>
        </div>
      </nav>
    </aside>
  );
};
