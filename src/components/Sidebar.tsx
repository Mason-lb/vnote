import type { CSSProperties, ReactNode } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Folder,
  Inbox,
  Newspaper,
  Pencil,
  Plus,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { LibraryGroup, LibraryKey, WordSummary } from '../types';
import { cn, countForLibrary, groupLibraryKey } from '../utils';
import { LogoMark } from './LogoMark';

interface SidebarProps {
  groups: LibraryGroup[];
  words: WordSummary[];
  activeLibrary: LibraryKey;
  readingActive: boolean;
  expandedGroups: Set<string>;
  open: boolean;
  sidebarTint?: string | null;
  onClose: () => void;
  onSelectLibrary: (key: LibraryKey) => void;
  onOpenReading: () => void;
  onToggleGroup: (groupId: string) => void;
  onNewGroup: () => void;
  onAddWord: () => void;
  onOpenSettings: () => void;
  onRenameGroup: (group: LibraryGroup) => void;
  onDeleteGroup: (group: LibraryGroup) => void;
}

interface NavItemProps {
  icon: ReactNode;
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
  tone?: 'inbox' | 'done';
}

function NavItem({ icon, label, count, active, onClick, tone }: NavItemProps) {
  return (
    <button
      type="button"
      className={cn('nav-item', active && 'is-active', tone && `tone-${tone}`)}
      onClick={onClick}
    >
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
      <span className="nav-count">{count}</span>
    </button>
  );
}

export function Sidebar({
  groups,
  words,
  activeLibrary,
  readingActive,
  expandedGroups,
  open,
  sidebarTint,
  onClose,
  onSelectLibrary,
  onOpenReading,
  onToggleGroup,
  onNewGroup,
  onAddWord,
  onOpenSettings,
  onRenameGroup,
  onDeleteGroup,
}: SidebarProps) {
  const inboxCount = countForLibrary(words, 'inbox');
  const doneCount = countForLibrary(words, 'done');
  const allCount = words.length;

  return (
    <aside
      className={cn('sidebar', open && 'is-open', sidebarTint && 'has-tint')}
      style={sidebarTint ? ({ '--sidebar-tint': sidebarTint } as CSSProperties) : undefined}
    >
      <div className="sidebar-top">
        <div className="brand">
          <LogoMark size={38} />
          <div className="brand-text">
            <span className="brand-name">
              vnote<span className="brand-dot">.</span>
            </span>
            <span className="brand-tagline">用中积累</span>
          </div>
        </div>
        <button type="button" className="icon-button sidebar-close" onClick={onClose} aria-label="关闭菜单">
          <X size={18} />
        </button>
      </div>

      <button type="button" className="new-word-button" onClick={onAddWord}>
        <Plus size={17} strokeWidth={2.4} />
        <span>记录一个词</span>
        <kbd>N</kbd>
      </button>

      <nav className="sidebar-nav" aria-label="词库导航">
        <div className="nav-section">
          <button
            type="button"
            className={cn('nav-item nav-all', activeLibrary === 'all' && 'is-active')}
            onClick={() => onSelectLibrary('all')}
          >
            <span className="nav-icon">
              <BookOpen size={17} />
            </span>
            <span className="nav-label">全部单词</span>
            <span className="nav-count">{allCount}</span>
          </button>

          <button
            type="button"
            className={cn('nav-item', readingActive && 'is-active')}
            onClick={onOpenReading}
          >
            <span className="nav-icon">
              <Newspaper size={17} />
            </span>
            <span className="nav-label">阅读与书库</span>
            <span className="nav-count">R</span>
          </button>
        </div>

        <div className="nav-section">
          <div className="nav-section-title">基础词库</div>
          <NavItem
            icon={<Inbox size={17} />}
            label="收件箱"
            count={inboxCount}
            active={activeLibrary === 'inbox'}
            tone="inbox"
            onClick={() => onSelectLibrary('inbox')}
          />
          <NavItem
            icon={<CheckCircle2 size={17} />}
            label="已掌握"
            count={doneCount}
            active={activeLibrary === 'done'}
            tone="done"
            onClick={() => onSelectLibrary('done')}
          />
        </div>

        <div className="nav-section custom-section">
          <div className="nav-section-head">
            <span className="nav-section-title">自定义词库</span>
            <button
              type="button"
              className="icon-button tiny"
              onClick={onNewGroup}
              title="新建自定义词库"
              aria-label="新建自定义词库"
            >
              <Plus size={15} />
            </button>
          </div>

          {groups.length === 0 ? (
            <button type="button" className="custom-empty" onClick={onNewGroup}>
              <span>新建一个分类</span>
              <small>如“雅思”“小说”“工作”</small>
            </button>
          ) : (
            <div className="group-list">
              {groups.map((group) => {
                const inboxKey = groupLibraryKey(group.id, 'inbox');
                const doneKey = groupLibraryKey(group.id, 'done');
                const expanded = expandedGroups.has(group.id);
                const groupInbox = countForLibrary(words, inboxKey);
                const groupDone = countForLibrary(words, doneKey);

                return (
                  <div className="group-block" key={group.id}>
                    <div
                      className={cn(
                        'group-row',
                        (activeLibrary === inboxKey || activeLibrary === doneKey) && 'is-active',
                      )}
                    >
                      <button
                        type="button"
                        className="group-toggle"
                        onClick={() => onToggleGroup(group.id)}
                        aria-label={expanded ? '收起' : '展开'}
                      >
                        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </button>
                      <button
                        type="button"
                        className="group-main"
                        onClick={() => {
                          onSelectLibrary(inboxKey);
                          if (!expanded) onToggleGroup(group.id);
                        }}
                      >
                        <Folder size={15} />
                        <span className="group-name">{group.name}</span>
                        <span className="group-total">{groupInbox + groupDone}</span>
                      </button>
                      <div className="group-actions">
                        <button
                          type="button"
                          className="icon-button tiny"
                          title="重命名"
                          aria-label="重命名词库"
                          onClick={() => onRenameGroup(group)}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          className="icon-button tiny danger"
                          title="删除词库"
                          aria-label="删除词库"
                          onClick={() => onDeleteGroup(group)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="group-children">
                        <button
                          type="button"
                          className={cn('group-child', activeLibrary === inboxKey && 'is-active')}
                          onClick={() => onSelectLibrary(inboxKey)}
                        >
                          <span className="child-dot inbox" />
                          <span>Inbox</span>
                          <span className="group-child-count">{groupInbox}</span>
                        </button>
                        <button
                          type="button"
                          className={cn('group-child', activeLibrary === doneKey && 'is-active')}
                          onClick={() => onSelectLibrary(doneKey)}
                        >
                          <span className="child-dot done" />
                          <span>Done</span>
                          <span className="group-child-count">{groupDone}</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </nav>

      <div className="sidebar-footer">
        <div className="local-badge">
          <span className="local-dot" />
          <span>本地存储</span>
        </div>
        <button type="button" className="icon-button footer-settings" onClick={onOpenSettings} aria-label="设置">
          <Settings size={18} />
        </button>
      </div>
    </aside>
  );
}
