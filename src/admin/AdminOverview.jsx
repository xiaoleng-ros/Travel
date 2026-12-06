import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import IconPhoto from '@tabler/icons-react/dist/esm/icons/IconPhoto.mjs'
import IconFolders from '@tabler/icons-react/dist/esm/icons/IconFolders.mjs'
import IconDatabase from '@tabler/icons-react/dist/esm/icons/IconDatabase.mjs'
import IconTag from '@tabler/icons-react/dist/esm/icons/IconTag.mjs'
import IconCamera from '@tabler/icons-react/dist/esm/icons/IconCamera.mjs'
import { api } from '../lib/api'
import { formatBytes, thumbnailFor } from '../lib/format'
import { useLocale } from '../context/LocaleContext'
import AdminPageHeader from './AdminPageHeader'

/** 与 Album 概览页一致的指标卡：小标题 + 右上角图标 + 大数字 + 说明。 */
function IndicatorCard({ icon: Icon, label, value, hint }) {
  return (
    <section className="dash-panel p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 truncate text-xs font-medium text-neutral-500 dark:text-neutral-400">
          {label}
        </p>
        <Icon size={16} className="mt-0.5 shrink-0 text-neutral-400 dark:text-neutral-500" />
      </div>
      <p className="mt-2 text-[26px] font-medium leading-7 tracking-tight text-neutral-900 tabular-nums dark:text-white">
        {value}
      </p>
      {hint && (
        <p className="mt-1 truncate text-xs text-neutral-400 dark:text-neutral-500">{hint}</p>
      )}
    </section>
  )
}

function PanelHeader({ icon: Icon, title }) {
  return (
    <div className="dash-card-header border-b border-neutral-200 dark:border-neutral-800">
      <span className="dash-icon-box">
        <Icon size={16} />
      </span>
      <h2 className="dash-card-title">{title}</h2>
    </div>
  )
}

export default function AdminOverview() {
  const [stats, setStats] = useState(null)
  const [error, setError] = useState('')
  const { t } = useLocale()

  useEffect(() => {
    api
      .get('/api/admin/stats')
      .then(setStats)
      .catch((err) => setError(err.message))
  }, [])

  return (
    <div>
      <AdminPageHeader title={t('admin.overview')} />
      <div className="mx-auto w-full max-w-[1500px] p-4 sm:p-6">
        {error && <p className="text-sm text-rose-500">{error}</p>}
        {!stats && !error && (
          <p className="text-sm text-neutral-500 dark:text-neutral-400">{t('admin.loading')}</p>
        )}

        {stats && (
          <div className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <IndicatorCard
                icon={IconPhoto}
                label={t('admin.photos')}
                value={stats.photos}
                hint={t('admin.hidden', { count: stats.hidden || 0 })}
              />
              <IndicatorCard
                icon={IconFolders}
                label={t('admin.albums')}
                value={stats.albumSummary?.length ?? 0}
              />
              <IndicatorCard
                icon={IconDatabase}
                label={t('admin.storage')}
                value={formatBytes(stats.storageBytes)}
              />
              <IndicatorCard
                icon={IconTag}
                label={t('tags')}
                value={stats.tags?.length ?? 0}
              />
            </div>

            <div className="grid gap-4 lg:grid-cols-5">
              <section className="dash-panel lg:col-span-3">
                <PanelHeader icon={IconPhoto} title={t('admin.recentPhotos')} />
                <div className="dash-card-body">
                  <div className="grid grid-cols-4 gap-2">
                    {stats.recentPhotos?.map((photo) => (
                      <Link
                        key={photo.id}
                        to="/admin/photos"
                        className="group relative aspect-square overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-800"
                      >
                        <img
                          src={thumbnailFor(photo)}
                          alt={photo.title || ''}
                          loading="lazy"
                          className="size-full object-cover transition group-hover:scale-105"
                        />
                      </Link>
                    ))}
                  </div>
                  {!stats.recentPhotos?.length && (
                    <p className="py-6 text-center text-sm text-neutral-400">{t('noPhotos')}</p>
                  )}
                </div>
              </section>

              <section className="dash-panel lg:col-span-2">
                <PanelHeader icon={IconFolders} title={t('admin.albums')} />
                <div className="dash-card-body">
                  <ul className="space-y-3">
                    {stats.albumSummary?.map((album) => {
                      const cover = stats.recentPhotos?.find((p) => p.id === album.coverPhotoId)
                      return (
                        <li key={album.id} className="flex items-center gap-3">
                          <span className="size-9 shrink-0 overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-800">
                            {cover && (
                              <img
                                src={thumbnailFor(cover)}
                                alt=""
                                className="size-full object-cover"
                              />
                            )}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm text-neutral-700 dark:text-neutral-200">
                            {album.title}
                          </span>
                          <span className="shrink-0 text-xs text-neutral-400">
                            {t('album.photos', { count: album.count })}
                          </span>
                        </li>
                      )
                    })}
                    {!stats.albumSummary?.length && (
                      <li className="py-6 text-center text-sm text-neutral-400">
                        {t('admin.noAlbumsYet')}
                      </li>
                    )}
                  </ul>
                </div>
              </section>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <section className="dash-panel">
                <PanelHeader icon={IconTag} title={t('admin.popularTags')} />
                <div className="dash-card-body">
                  <div className="flex flex-wrap gap-1.5">
                    {stats.recentTags?.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                      >
                        {tag}
                      </span>
                    ))}
                    {!stats.recentTags?.length && (
                      <p className="text-sm text-neutral-400">{t('admin.noTags')}</p>
                    )}
                  </div>
                </div>
              </section>

              <section className="dash-panel">
                <PanelHeader icon={IconCamera} title={t('cameras')} />
                <div className="dash-card-body">
                  <ul className="space-y-1.5">
                    {stats.cameras?.slice(0, 8).map((camera) => (
                      <li
                        key={camera}
                        className="rounded-md bg-neutral-50 px-3 py-2 text-sm text-neutral-700 dark:bg-neutral-800/60 dark:text-neutral-200"
                      >
                        {camera}
                      </li>
                    ))}
                    {!stats.cameras?.length && (
                      <li className="text-sm text-neutral-400">{t('admin.unknown')}</li>
                    )}
                  </ul>
                </div>
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
