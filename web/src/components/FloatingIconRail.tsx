import React from 'react';
import {
  BookOpen,
  Download,
  Dna,
  Flame,
  Globe,
  Map as MapIcon,
  Moon,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';

export type TabKey = 'map' | 'uicn' | 'genetics' | 'mapbiomas' | 'methods';

interface Props {
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  paramsOpen: boolean;
  onToggleParams: () => void;
  onExportGpkg: () => void;
  exportDisabled: boolean;
  exportingGpkg: boolean;
}

const NAV_ITEMS: { id: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'map', label: 'Mapa geoespacial', icon: MapIcon },
  { id: 'uicn', label: 'UICN / RCE y Flora', icon: Globe },
  { id: 'genetics', label: 'Genética Bayesiana (WASM)', icon: Dna },
  { id: 'mapbiomas', label: 'Amenazas MapBiomas 30 m', icon: Flame },
  { id: 'methods', label: 'Metodología y Referencias', icon: BookOpen },
];

export const FloatingIconRail: React.FC<Props> = ({
  activeTab,
  onTabChange,
  theme,
  onToggleTheme,
  paramsOpen,
  onToggleParams,
  onExportGpkg,
  exportDisabled,
  exportingGpkg,
}) => {
  return (
    <aside className="fixed left-3.5 top-3.5 bottom-3.5 z-40 flex flex-col items-center gap-3 pointer-events-none">
      {/* Emblema circular superior */}
      <button
        onClick={() => onTabChange('map')}
        title="BYC-2026 — Plataforma de Conservación y Genética del Paisaje"
        className="pointer-events-auto w-11 h-11 rounded-2xl glass-panel border border-[#D5DDD9] dark:border-white/[0.10] flex items-center justify-center group"
      >
        <span className="w-5 h-5 rounded-full bg-[radial-gradient(circle_at_35%_35%,#ffffff_0%,#86efac_35%,#1E6B47_72%,transparent_100%)] opacity-90 group-hover:scale-110 transition-transform" />
      </button>

      {/* Cápsula vertical de navegación */}
      <nav
        aria-label="Módulos principales"
        className="pointer-events-auto flex-1 max-h-[540px] w-11 rounded-full py-3 glass-panel border border-[#D5DDD9] dark:border-white/[0.10] flex flex-col items-center justify-between"
      >
        <div className="flex flex-col items-center gap-2 w-full">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => onTabChange(item.id)}
                title={item.label}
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
                <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-13 px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap bg-[#14181A] text-white border border-white/10 shadow-lg">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-2 w-full pt-2 border-t border-black/10 dark:border-white/10">
          {/* Selector Modo Oscuro / Claro */}
          <button
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            className="relative w-full h-9 flex items-center justify-center text-[#64746E] dark:text-[#8F9C98] hover:text-[#14221E] dark:hover:text-white group"
          >
            {theme === 'dark' ? <Sun className="w-[17px] h-[17px]" /> : <Moon className="w-[17px] h-[17px]" />}
            <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-13 px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap bg-[#14181A] text-white border border-white/10 shadow-lg">
              {theme === 'dark' ? 'Modo claro' : 'Modo oscuro'}
            </span>
          </button>

          {/* Parámetros espaciales y carga de archivos */}
          <button
            onClick={onToggleParams}
            title="Parámetros espaciales y datos"
            aria-label="Parámetros espaciales y datos"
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
            <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-13 px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap bg-[#14181A] text-white border border-white/10 shadow-lg">
              Parámetros y archivos
            </span>
          </button>

          {/* Exportar QGIS GeoPackage */}
          <button
            onClick={onExportGpkg}
            disabled={exportDisabled || exportingGpkg}
            title="Exportar proyecto QGIS (.gpkg)"
            aria-label="Exportar proyecto QGIS (.gpkg)"
            className="relative w-full h-9 flex items-center justify-center text-[#1E6B47] dark:text-[#6EE7B7] hover:text-[#145335] dark:hover:text-white disabled:opacity-35 group"
          >
            <Download className="w-[17px] h-[17px]" />
            <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-13 px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap bg-[#14181A] text-white border border-white/10 shadow-lg">
              {exportingGpkg ? 'Generando .gpkg...' : 'Exportar QGIS (.gpkg)'}
            </span>
          </button>
        </div>
      </nav>
    </aside>
  );
};
