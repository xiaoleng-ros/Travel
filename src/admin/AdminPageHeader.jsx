import { Link } from 'react-router'
import IconExternalLink from '@tabler/icons-react/dist/esm/icons/IconExternalLink.mjs'
import { useLocale } from '../context/LocaleContext'

/**
 * 后台页面顶栏，对齐 Album 的 UDashboardNavbar：
 * 左侧是页面标题（可带一行说明），右侧放“访问站点”和页面级操作。
 */
export default function AdminPageHeader({ title, description, children }) {
  const { t } = useLocale()
  return (
    <header className="dash-header">
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-sm font-semibold text-neutral-900 dark:text-white">
          {title}
        </h1>
        {description && (
          <p className="truncate text-xs text-neutral-500 dark:text-neutral-400">
            {description}
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-white px-2.5 py-1.5 text-xs font-medium text-neutral-600 transition-colors hover:text-neutral-900 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:text-white"
        >
          <IconExternalLink size={13} />
          {t('admin.visitSite')}
        </Link>
        {children}
      </div>
    </header>
  )
}
