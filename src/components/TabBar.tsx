import { BookOpen, Menu, Newspaper, Plus, X } from 'lucide-react';
import type { WordTab } from '../types';
import { cn } from '../utils';

interface TabBarProps {
  tabs: WordTab[];
  activeTab: string;
  onActivate: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onOpenLibrary: () => void;
  onOpenReading: () => void;
  onAddWord: () => void;
  onOpenSidebar: () => void;
}

export function TabBar({
  tabs,
  activeTab,
  onActivate,
  onClose,
  onOpenLibrary,
  onOpenReading,
  onAddWord,
  onOpenSidebar,
}: TabBarProps) {
  return (
    <div className="tabbar">
      <button
        type="button"
        className="icon-button mobile-menu-button"
        onClick={onOpenSidebar}
        aria-label="打开菜单"
      >
        <Menu size={19} />
      </button>

      <div className="tabs-scroll" role="tablist" aria-label="打开的页面">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'library'}
          className={cn('tab', 'tab-library', activeTab === 'library' && 'is-active')}
          onClick={onOpenLibrary}
        >
          <BookOpen size={14} />
          <span>词库</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'reading'}
          className={cn('tab', 'tab-library', activeTab === 'reading' && 'is-active')}
          onClick={onOpenReading}
        >
          <Newspaper size={14} />
          <span>阅读</span>
        </button>

        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={cn('tab', 'tab-word', activeTab === tab.id && 'is-active')}
            onClick={() => onActivate(tab.id)}
            onAuxClick={(event) => {
              if (event.button === 1) {
                event.preventDefault();
                onClose(tab.id);
              }
            }}
            role="tab"
            aria-selected={activeTab === tab.id}
            tabIndex={0}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onActivate(tab.id);
              }
            }}
          >
            <span className="tab-term">{tab.term}</span>
            <button
              type="button"
              className="tab-close"
              aria-label={`关闭 ${tab.term}`}
              onClick={(event) => {
                event.stopPropagation();
                onClose(tab.id);
              }}
            >
              <X size={12} />
            </button>
          </div>
        ))}
      </div>

      <div className="tabbar-actions">
        <button type="button" className="quick-add-button" onClick={onAddWord}>
          <Plus size={15} strokeWidth={2.4} />
          <span>记录</span>
        </button>
      </div>
    </div>
  );
}
