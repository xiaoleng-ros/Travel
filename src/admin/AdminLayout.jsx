import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { useState } from 'react'
import IconLayoutDashboard from '@tabler/icons-react/dist/esm/icons/IconLayoutDashboard.mjs'
import IconPhoto from '@tabler/icons-react/dist/esm/icons/IconPhoto.mjs'
import IconFolders from '@tabler/icons-react/dist/esm/icons/IconFolders.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import IconSettings from '@tabler/icons-react/dist/esm/icons/IconSettings.mjs'
import IconUser from '@tabler/icons-react/dist/esm/icons/IconUser.mjs'
import IconLogout from '@tabler/icons-react/dist/esm/icons/IconLogout.mjs'
import IconMenu2 from '@tabler/icons-react/dist/esm/icons/IconMenu2.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import IconChevronLeft from '@tabler/icons-react/dist/esm/icons/IconChevronLeft.mjs'
import IconChevronRight from '@tabler/icons-react/dist/esm/icons/IconChevronRight.mjs'
import IconSun from '@tabler/icons-react/dist/esm/icons/IconSun.mjs'
import IconMoon from '@tabler/icons-react/dist/esm/icons/IconMoon.mjs'
import IconLanguage from '@tabler/icons-react/dist/esm/icons/IconLanguage.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import { useAuth } from '../context/AuthContext'
import { useSettings } from '../context/SettingsContext'
import { useLocale } from '../context/LocaleContext'
import { useTheme } from '../context/ThemeContext'
import { localeOptions } from '../lib/i18n'

// 与 Album 后台一致：概览单独一组，内容与设置分组显示。
const NAV_GROUPS = [
  {
    items: [{ to: '/admin', labelKey: 'admin.overview', icon: IconLayoutDashboard, end: true }],
  },
  {
    labelKey: 'admin.navContent',
    items: [
      { to: '/admin/photos', labelKey: 'admin.photos', icon: IconPhoto },
      { to: '/admin/albums', labelKey: 'admin.albums', icon: IconFolders },
      { to: '/admin/trash', labelKey: 'admin.trash', icon: IconTrash },
    ],
  },
  {
    labelKey: 'admin.navSettings',
    items: [
      { to: '/admin/settings', labelKey: 'admin.settings', icon: IconSettings },
      { to: '/admin/account', labelKey: 'admin.account', icon: IconUser },
    ],
  },
]

export default function AdminLayout() {
  const { user, logout } = useAuth()
  const { getSetting } = useSettings()
  const { t, locale, setLocale } = useLocale()
  const { dark, setMode } = useTheme()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileOpen, setMobileOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [langOpen, setLangOpen] = useState(false)

  const handleLogout = async () => {
    await logout()
    navigate('/signin', { replace: true })
  }

  const isActive = (item) =>
    item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)

  return (
    <div className="app-dashboard">
      {/* 移动端遮罩 */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/35 md:hidden"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* 移动端菜单按钮 */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="fixed left-3 top-2.5 z-30 flex size-9 items-center justify-center rounded-lg border border-neutral-200 bg-white text-neutral-600 shadow-sm md:hidden dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300"
        aria-label="Menu"
      >
        <IconMenu2 size={18} />
      </button>

      {/* 侧边栏 */}
      <aside
        className={`dash-sidebar fixed inset-y-0 left-0 z-50 flex w-64 flex-col transition-all duration-200 md:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'md:w-16' : 'md:w-64'}`}
      >
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-neutral-200 px-3 dark:border-neutral-800">
          <Link to="/admin" className={`flex min-w-0 items-center gap-2.5 ${collapsed ? 'mx-auto' : ''}`}>
            {getSetting('app:avatarUrl') ? (
              <img
                src={getSetting('app:avatarUrl')}
                alt=""
                className="size-7 shrink-0 rounded-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <span
                aria-hidden="true"
                className="size-7 shrink-0 rounded-full bg-neutral-100 ring-1 ring-inset ring-neutral-200 dark:bg-neutral-800 dark:ring-neutral-700"
              />
            )}
            {!collapsed && (
              <span className="truncate text-[15px] font-medium tracking-tight text-neutral-900 dark:text-white">
                {getSetting('app:title') || 'Memora'}
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="ml-auto rounded-md p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-600 md:hidden dark:hover:bg-neutral-800"
            aria-label={t('admin.cancel')}
          >
            <IconX size={17} />
          </button>
        </div>

        <nav className={`flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3 ${collapsed ? 'pt-2' : ''}`}>
          {NAV_GROUPS.map((group, groupIndex) => (
            <div key={group.labelKey || groupIndex}>
              {group.labelKey && !collapsed && (
                <p className="dash-nav-label">{t(group.labelKey)}</p>
              )}
              <div className="flex flex-col gap-0.5">
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={() => setMobileOpen(false)}
                    data-active={isActive(item)}
                    className={`dash-nav-link ${collapsed ? 'justify-center px-0' : ''}`}
                    title={collapsed ? t(item.labelKey) : undefined}
                  >
                    <item.icon size={17} className="shrink-0" />
                    {!collapsed && <span className="truncate">{t(item.labelKey)}</span>}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* 折叠开关（桌面端） */}
        <button
          type="button"
          onClick={() => setCollapsed((value) => !value)}
          className="absolute -right-3 top-[3.25rem] z-10 hidden size-6 items-center justify-center rounded-full border border-neutral-200 bg-white text-neutral-500 shadow-sm transition-colors hover:text-neutral-800 md:flex dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-400 dark:hover:text-white"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <IconChevronRight size={14} /> : <IconChevronLeft size={14} />}
        </button>

        <div className="border-t border-neutral-200 px-3 py-2.5 dark:border-neutral-800">
          <div className={`flex w-full items-center gap-1 ${collapsed ? 'flex-col' : ''}`}>
            <Link
              to="/admin/account"
              className={`flex min-w-0 items-center gap-2 rounded-full px-1.5 py-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 ${
                collapsed ? 'size-8 justify-center p-0' : 'flex-1'
              }`}
              title={user?.username || t('admin.account')}
            >
              {user?.avatar ? (
                <img
                  src={user.avatar}
                  alt=""
                  className="size-7 shrink-0 rounded-full object-cover"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="size-7 shrink-0 rounded-full bg-neutral-100 ring-1 ring-inset ring-neutral-200 dark:bg-neutral-800 dark:ring-neutral-700"
                />
              )}
              {!collapsed && (
                <span className="min-w-0 flex-1 truncate text-xs font-medium text-neutral-800 dark:text-neutral-100">
                  {user?.username || t('admin.roleAdmin')}
                </span>
              )}
            </Link>

            <div className={`flex items-center gap-1 ${collapsed ? 'flex-col' : ''}`}>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setLangOpen((value) => !value)}
                  className="flex size-8 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                  aria-label="Language"
                >
                  <IconLanguage size={17} />
                </button>
                {langOpen && (
                  <div
                    className={`dash-panel absolute z-50 w-44 p-1 ${
                      collapsed ? 'bottom-0 left-full ml-2' : 'bottom-full left-0 mb-2'
                    }`}
                  >
                    {localeOptions.map((option) => (
                      <button
                        key={option.code}
                        type="button"
                        onClick={() => {
                          setLocale(option.code)
                          setLangOpen(false)
                        }}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                      >
                        <span className="flex-1">{option.label}</span>
                        {locale === option.code && <IconCheck size={14} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setMode(dark ? 'light' : 'dark')}
                className="flex size-8 items-center justify-center rounded-full text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800 dark:text-neutral-400 dark:hover:bg-neutral-800 dark:hover:text-white"
                aria-label="Theme"
              >
                {dark ? <IconSun size={17} /> : <IconMoon size={17} />}
              </button>

              <button
                type="button"
                onClick={handleLogout}
                className="flex size-8 items-center justify-center rounded-full text-neutral-500 hover:bg-rose-50 hover:text-rose-600 dark:text-neutral-400 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
                aria-label={t('signOut')}
              >
                <IconLogout size={17} />
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* 主体 */}
      <div className={`min-h-screen transition-[padding] duration-200 ${collapsed ? 'md:pl-16' : 'md:pl-64'}`}>
        <Outlet />
      </div>
    </div>
  )
}
