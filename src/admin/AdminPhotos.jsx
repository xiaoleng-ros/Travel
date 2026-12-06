import { useEffect, useRef, useState } from 'react'
import IconCloudUpload from '@tabler/icons-react/dist/esm/icons/IconCloudUpload.mjs'
import IconPhoto from '@tabler/icons-react/dist/esm/icons/IconPhoto.mjs'
import IconPencil from '@tabler/icons-react/dist/esm/icons/IconPencil.mjs'
import IconTrash from '@tabler/icons-react/dist/esm/icons/IconTrash.mjs'
import IconEyeOff from '@tabler/icons-react/dist/esm/icons/IconEyeOff.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import IconStarFilled from '@tabler/icons-react/dist/esm/icons/IconStarFilled.mjs'
import IconStar from '@tabler/icons-react/dist/esm/icons/IconStar.mjs'
import IconLoader2 from '@tabler/icons-react/dist/esm/icons/IconLoader2.mjs'
import IconMapPin from '@tabler/icons-react/dist/esm/icons/IconMapPin.mjs'
import { api, uploadPhotos } from '../lib/api'
import { useToast } from '../context/ToastContext'
import { useConfirm } from '../context/ConfirmContext'
import { useLocale } from '../context/LocaleContext'
import { formatBytes, formatDate, formatDateTime, thumbnailFor } from '../lib/format'
import AdminPageHeader from './AdminPageHeader'

function EditDialog({ photo, albums, onClose, onSaved }) {
  const { push } = useToast()
  const confirm = useConfirm()
  const { t } = useLocale()
  const [title, setTitle] = useState(photo.title || '')
  const [description, setDescription] = useState(photo.description || '')
  const [tags, setTags] = useState((photo.tags || []).join(', '))
  const [rating, setRating] = useState(Number(photo.rating || 0))
  const [city, setCity] = useState(photo.city || '')
  const [country, setCountry] = useState(photo.country || '')
  const [locationName, setLocationName] = useState(photo.locationName || '')
  const [latitude, setLatitude] = useState(
    typeof photo.latitude === 'number' ? String(photo.latitude) : '',
  )
  const [longitude, setLongitude] = useState(
    typeof photo.longitude === 'number' ? String(photo.longitude) : '',
  )
  const [hidden, setHidden] = useState(Boolean(photo.hidden))
  const [dateTaken, setDateTaken] = useState(
    photo.dateTaken ? formatDate(photo.dateTaken, 'YYYY-MM-DD') : '',
  )
  const [albumIds, setAlbumIds] = useState((photo.albumIds || []).map(Number))
  const [saving, setSaving] = useState(false)
  const [detecting, setDetecting] = useState(false)

  const toggleAlbum = (id) =>
    setAlbumIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))

  const save = async () => {
    setSaving(true)
    try {
      await api.patch(`/api/admin/photos/${photo.id}`, {
        title,
        description,
        tags: tags
          .split(/[,，]/)
          .map((tag) => tag.trim())
          .filter(Boolean),
        rating,
        city,
        country,
        locationName,
        // 空字符串交给后端存 null；有值则会被校验范围后写入
        latitude: latitude.trim() === '' ? null : Number(latitude),
        longitude: longitude.trim() === '' ? null : Number(longitude),
        hidden,
        albumIds,
        // 空字符串表示「未知」，后端会存 null；填了日期则覆盖 EXIF 推断
        dateTaken: dateTaken ? new Date(`${dateTaken}T12:00:00`).toISOString() : null,
      })
      push(t('admin.photoUpdated'))
      onSaved()
      onClose()
    } catch (err) {
      push(err.message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const detect = async () => {
    setDetecting(true)
    try {
      // 把弹窗里当前填的坐标一起发过去，手改完坐标可以直接识别，不用先保存。
      const coords =
        latitude.trim() !== '' && longitude.trim() !== ''
          ? { latitude: Number(latitude), longitude: Number(longitude) }
          : {}
      const res = await api.post(`/api/admin/photos/${photo.id}/geocode`, coords)
      setCity(res.photo.city || '')
      setCountry(res.photo.country || '')
      setLocationName(res.photo.locationName || '')
      push(t('admin.locationDetected'))
    } catch (err) {
      push(err.message, 'error')
    } finally {
      setDetecting(false)
    }
  }

  const remove = async () => {
    const ok = await confirm({
      title: t('admin.confirmTitle'),
      message: t('admin.confirmMoveOne', { title: photo.title || photo.id }),
      confirmText: t('admin.delete'),
      cancelText: t('admin.cancel'),
    })
    if (!ok) return
    try {
      await api.delete(`/api/admin/photos/${photo.id}`)
      push(t('admin.movedToTrash'))
      onSaved()
      onClose()
    } catch (err) {
      push(err.message, 'error')
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="card max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            {t('admin.editPhoto')}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('admin.cancel')}
            className="rounded-md p-1 text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 dark:hover:bg-neutral-800 dark:hover:text-neutral-200"
          >
            <IconX size={18} />
          </button>
        </div>

        <div className="mb-4 flex gap-4">
          <img
            src={thumbnailFor(photo)}
            alt=""
            className="h-28 w-28 shrink-0 rounded-xl object-cover"
          />
          <div className="min-w-0 text-xs text-neutral-500 dark:text-neutral-400">
            <p className="mb-1 truncate font-medium text-neutral-700 dark:text-neutral-200">
              {photo.id}
            </p>
            <p>
              {photo.width} × {photo.height}
            </p>
            <p>{formatBytes(photo.fileSize)}</p>
            <p>{photo.dateTaken ? formatDateTime(photo.dateTaken) : t('viewer.unknown')}</p>
          </div>
        </div>

        <div className="space-y-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {t('admin.title')}
            </span>
            <input className="field" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {t('admin.description')}
            </span>
            <textarea
              className="field min-h-20"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {t('admin.tagsField')}
            </span>
            <input className="field" value={tags} onChange={(e) => setTags(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {t('admin.dateTaken')}
            </span>
            <input
              type="date"
              className="field"
              value={dateTaken}
              onChange={(e) => setDateTaken(e.target.value)}
            />
            <span className="text-[11px] leading-4 text-neutral-400 dark:text-neutral-500">
              {t('admin.dateTakenHint')}
            </span>
          </label>
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {t('admin.rating')}
            </span>
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setRating(rating === value ? 0 : value)}
                className={value <= rating ? 'text-amber-400' : 'text-neutral-300 dark:text-neutral-600'}
              >
                {value <= rating ? <IconStarFilled size={18} /> : <IconStar size={18} />}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {t('admin.coordinates')}
            </span>
            <div className="grid grid-cols-2 gap-3">
              <input
                className="field"
                inputMode="decimal"
                placeholder={t('admin.latitude')}
                aria-label={t('admin.latitude')}
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
              />
              <input
                className="field"
                inputMode="decimal"
                placeholder={t('admin.longitude')}
                aria-label={t('admin.longitude')}
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
              />
            </div>
            <span className="text-[11px] leading-4 text-neutral-400 dark:text-neutral-500">
              {t('admin.coordinatesHint')}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                {t('admin.city')}
              </span>
              <input className="field" value={city} onChange={(e) => setCity(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                {t('admin.country')}
              </span>
              <input className="field" value={country} onChange={(e) => setCountry(e.target.value)} />
            </label>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {t('admin.locationName')}
            </span>
            <div className="flex gap-2">
              <input
                className="field flex-1"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
              />
              <button
                type="button"
                onClick={detect}
                disabled={detecting}
                className="btn btn-soft shrink-0 justify-center"
              >
                {detecting ? (
                  <IconLoader2 size={15} className="animate-spin" />
                ) : (
                  <IconMapPin size={15} />
                )}
                {t('admin.regeocode')}
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {t('admin.albums')}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {albums.map((album) => (
                <button
                  key={album.id}
                  type="button"
                  onClick={() => toggleAlbum(album.id)}
                  className="chip"
                  data-active={albumIds.includes(album.id) || undefined}
                >
                  {album.title}
                </button>
              ))}
            </div>
          </div>
          <label className="flex items-center gap-2 pt-1">
            <input
              type="checkbox"
              checked={hidden}
              onChange={(e) => setHidden(e.target.checked)}
              className="size-4 accent-neutral-800"
            />
            <span className="flex items-center gap-1 text-xs font-medium text-neutral-600 dark:text-neutral-300">
              <IconEyeOff size={14} />
              {t('admin.hiddenFromGallery')}
            </span>
          </label>
        </div>

        <div className="mt-5 flex items-center gap-2">
          <button
            type="button"
            onClick={save}
            disabled={saving}
            className="btn btn-primary flex-1 justify-center"
          >
            {saving && <IconLoader2 size={16} className="animate-spin" />}
            {t('admin.save')}
          </button>
          <button
            type="button"
            onClick={remove}
            className="btn btn-danger justify-center"
            aria-label={t('admin.delete')}
          >
            <IconTrash size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}

const PAGE_SIZE = 24

export default function AdminPhotos() {
  const { push } = useToast()
  const confirm = useConfirm()
  const { t } = useLocale()
  const [photos, setPhotos] = useState(null)
  const [albums, setAlbums] = useState([])
  const [search, setSearch] = useState('')
  const [total, setTotal] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [selected, setSelected] = useState(new Set())
  const [editing, setEditing] = useState(null)
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState(0)
  const fileRef = useRef(null)
  const loadingRef = useRef(false)
  const hasMore = (photos?.length || 0) < total

  /**
   * 加载一页照片。
   * @param {boolean} reset 是否从第一页重新加载（搜索/刷新时）
   * @param {string} keyword 服务端搜索关键词
   */
  const load = async (reset = false, keyword = search) => {
    if (loadingRef.current) return
    loadingRef.current = true
    setLoadingMore(true)
    try {
      const offset = reset ? 0 : photos?.length || 0
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(offset),
      })
      if (keyword.trim()) params.set('q', keyword.trim())
      const result = await api.getPage(`/api/photos?${params.toString()}`)
      const pageItems = Array.isArray(result.data) ? result.data : []
      setPhotos((prev) => (reset ? pageItems : [...(prev || []), ...pageItems]))
      setTotal(Number(result.total) || 0)
    } catch (err) {
      push(err.message, 'error')
    } finally {
      loadingRef.current = false
      setLoadingMore(false)
    }
  }

  // 相册列表只在进入页面时取一次；照片走分页 + 服务端搜索。
  useEffect(() => {
    api
      .get('/api/admin/albums')
      .then((list) => setAlbums(Array.isArray(list) ? list : []))
      .catch((err) => push(err.message, 'error'))
  }, [push])

  useEffect(() => {
    const timer = setTimeout(() => load(true, search), 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  // 瀑布流式下滑加载：滚动接近底部时自动取下一页，不显示翻页按钮。
  useEffect(() => {
    if (!hasMore || loadingMore) return undefined
    const onScroll = () => {
      if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 600) {
        load(false, search)
      }
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, loadingMore, photos, search])

  const toggleSelect = (id) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const handleUpload = async (event) => {
    const files = Array.from(event.target.files || [])
    if (!files.length) return
    setUploading(true)
    setProgress(0)
    try {
      const result = await uploadPhotos(files, { onProgress: setProgress })
      const uploaded = result?.photos?.length ?? files.length
      if (uploaded) push(t('admin.uploadedCount', { count: uploaded }))
      const skipped = result?.skipped?.length || 0
      if (skipped) push(t('admin.uploadSkipped', { count: skipped }), 'info')
      load(true, search)
    } catch (err) {
      push(err.message, 'error')
    } finally {
      setUploading(false)
      setProgress(0)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const batchDelete = async () => {
    if (!selected.size) return
    const ok = await confirm({
      title: t('admin.confirmTitle'),
      message: t('admin.confirmMoveMany', { count: selected.size }),
      confirmText: t('admin.delete'),
      cancelText: t('admin.cancel'),
    })
    if (!ok) return
    try {
      await api.post('/api/admin/photos/batch-delete', { ids: [...selected] })
      push(t('admin.movedMany', { count: selected.size }))
      setSelected(new Set())
      load(true, search)
    } catch (err) {
      push(err.message, 'error')
    }
  }

  if (!photos) {
    return (
      <div>
        <AdminPageHeader title={t('admin.photos')} />
        <div className="p-4 sm:p-6">
          <p className="text-sm text-neutral-500">{t('admin.loading')}</p>
        </div>
      </div>
    )
  }

  return (
    <div>
      <AdminPageHeader title={t('admin.photos')}>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="btn btn-primary"
        >
          {uploading ? (
            <IconLoader2 size={16} className="animate-spin" />
          ) : (
            <IconCloudUpload size={16} />
          )}
          {uploading
            ? t('admin.uploadingProgress', { percent: progress })
            : t('admin.upload')}
        </button>
      </AdminPageHeader>

      <div className="mx-auto w-full max-w-[1600px] p-4 sm:p-6">
        <div className="dash-panel">
          <div className="dash-panel-toolbar flex-wrap">
            <div className="flex min-w-0 items-center gap-3">
              <span className="dash-icon-box">
                <IconPhoto size={16} />
              </span>
              <div className="min-w-0">
                <p className="dash-card-title">{t('admin.photos')}</p>
                <p className="text-xs text-neutral-400">
                  {t('album.photos', { count: total })}
                </p>
              </div>
            </div>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <div className="relative">
                <IconSearch
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
                />
                <input
                  className="field w-56 pl-8"
                  placeholder={t('admin.searchPhotos')}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {selected.size > 0 && (
                <button type="button" onClick={batchDelete} className="btn btn-danger">
                  <IconTrash size={15} />
                  {t('admin.delete')} ({selected.size})
                </button>
              )}
            </div>
          </div>

          {uploading && (
            <div className="h-1 overflow-hidden bg-neutral-200 dark:bg-neutral-800">
              <div
                className="h-full bg-pink-500 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          <div className="p-3 sm:p-4">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6">
              {(photos || []).map((photo) => (
                <div
                  key={photo.id}
                  className={`group relative aspect-square overflow-hidden rounded-lg bg-neutral-100 dark:bg-neutral-800 ${
                    selected.has(photo.id) ? 'ring-2 ring-pink-500' : ''
                  }`}
                >
                  <img
                    src={thumbnailFor(photo)}
                    alt=""
                    loading="lazy"
                    className="size-full cursor-pointer object-cover transition group-hover:scale-105"
                    onClick={() => setEditing(photo)}
                  />
                  <label className="absolute left-1.5 top-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selected.has(photo.id)}
                      onChange={() => toggleSelect(photo.id)}
                      className="size-4"
                    />
                  </label>
                  {photo.hidden && (
                    <span className="absolute right-1.5 top-1.5 rounded bg-black/60 p-1 text-white">
                      <IconEyeOff size={12} />
                    </span>
                  )}
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-4 opacity-0 transition group-hover:opacity-100">
                    <span className="truncate text-[11px] text-white">
                      {photo.title || photo.id}
                    </span>
                    <button
                      type="button"
                      className="pointer-events-auto text-white"
                      onClick={() => setEditing(photo)}
                    >
                      <IconPencil size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {photos && !photos.length && (
              <p className="py-16 text-center text-sm text-neutral-400">{t('admin.noPhotos')}</p>
            )}

            {loadingMore && (
              <p className="py-3 text-center text-xs text-neutral-400">{t('admin.loading')}</p>
            )}
          </div>
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={handleUpload}
      />

      {editing && (
        <EditDialog
          photo={photos.find((p) => p.id === editing.id) || editing}
          albums={albums}
          onClose={() => setEditing(null)}
          onSaved={() => load(true, search)}
        />
      )}
    </div>
  )
}
