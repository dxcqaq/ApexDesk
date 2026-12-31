import { memo, type ComponentType } from 'react';

import {
  BrandMark,
  HistoryIcon,
  MapIcon,
  SearchIcon,
  SettingsIcon,
  SquadIcon,
  TrophyIcon,
} from './Icons';

export type NavTab = 'search' | 'leaderboard' | 'lobbies' | 'rotation' | 'history' | 'settings';

export interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
}

interface NavItemConfig {
  id: NavTab;
  label: string;
  Icon: ComponentType;
}

const NAV_ITEMS: readonly NavItemConfig[] = [
  { id: 'search', label: '战绩总览', Icon: SearchIcon },
  { id: 'leaderboard', label: '猎杀排行榜', Icon: TrophyIcon },
  { id: 'lobbies', label: '实时车队', Icon: SquadIcon },
  { id: 'rotation', label: '地图与状态', Icon: MapIcon },
  { id: 'history', label: '本地记录', Icon: HistoryIcon },
  { id: 'settings', label: '设置', Icon: SettingsIcon },
];

export const Sidebar = memo(function Sidebar({ activeTab, onSelectTab }: SidebarProps) {
  return (
    <aside className="sidebar" aria-label="主导航">
      <div className="brand">
        <BrandMark />
        <div className="brand-text">
          <div className="brand-title">ApexDesk</div>
          <div className="brand-sub">实时排位与猎杀榜</div>
        </div>
      </div>

      <nav className="nav-list">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              className={`nav-item ${isActive ? 'active' : ''}`}
              onClick={() => onSelectTab(id)}
              title={label}
              aria-current={isActive ? 'page' : undefined}
            >
              <Icon />
              <span className="nav-label">{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <span>在线实时直查 · ALS API</span>
        <span>按 / 快速定位搜索框</span>
      </div>
    </aside>
  );
});

Sidebar.displayName = 'Sidebar';
