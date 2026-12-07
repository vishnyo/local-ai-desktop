import { useEffect, useState } from 'react'
import { checkFit, type CatalogModel, type SystemInfo } from '../../../shared/models'
import type { CatalogInfo, DownloadProgress } from '../../../shared/protocol'
import { fileName, formatBytes } from '../format'
import { useAppDispatch, useAppSelector } from '../store/hooks'
import { setupClosed } from '../store/modelSlice'
import { cancelDownload, downloadModel, pickModelFile } from '../store/thunks'
import styles from './ModelSetup.module.css'

/** RAM is sold and reported in binary gigabytes. */
const GIB = 1024 ** 3

/**
 * Where the user chooses a model: download one from the built-in list, or pick their own `.gguf`.
 * Shown instead of the chat while no model is usable. Nothing downloads without a click.
 */
export function ModelSetup(): React.JSX.Element {
  const dispatch = useAppDispatch()
  const { status, download, downloadError } = useAppSelector((s) => s.model)
  const downloading = download !== null
  const [info, setInfo] = useState<CatalogInfo | null>(null)
  const [catalogError, setCatalogError] = useState<string | null>(null)

  // Read again after each download, so a downloaded model shows "Use".
  useEffect(() => {
    let live = true
    window.api.model.catalog().then(
      (next) => live && setInfo(next),
      (error: unknown) => live && setCatalogError(String(error))
    )
    return () => {
      live = false
    }
  }, [downloading])

  return (
    <section className={styles.setup}>
      <div className={styles.content}>
        <h1 className={styles.title}>Choose a model</h1>
        <p>
          Everything runs on this computer: the model answers locally and what you type never leaves
          it. Chat is unavailable until a model is loaded.
        </p>
        <p className={styles.muted}>
          Nothing is downloaded until you click Download. With less RAM than a model needs, answers
          are slow and the model may not load at all.
        </p>

        {status.state === 'error' && (
          <p role="alert" className={styles.error}>
            The model {status.modelPath ? fileName(status.modelPath) : ''} failed to load:{' '}
            {status.message}
          </p>
        )}
        {downloadError?.reason === 'failed' && (
          <p role="alert" className={styles.error}>
            Download failed: {downloadError.message}
          </p>
        )}
        {downloadError?.reason === 'cancelled' && (
          <p className={styles.muted}>{downloadError.message}</p>
        )}
        {catalogError && <p className={styles.error}>Could not read the model list.</p>}

        {info && (
          <ul className={styles.list}>
            {info.models.map((model) => (
              <ModelCard
                key={model.id}
                model={model}
                system={info.system}
                downloaded={info.downloadedIds.includes(model.id)}
                progress={download?.id === model.id ? download : null}
                busy={downloading}
                onChoose={() => void dispatch(downloadModel(model.id))}
                onCancel={() => dispatch(cancelDownload())}
              />
            ))}
          </ul>
        )}

        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            disabled={downloading}
            onClick={() => void dispatch(pickModelFile())}
          >
            Use my own .gguf file…
          </button>
          {!downloading && (
            <button type="button" className={styles.link} onClick={() => dispatch(setupClosed())}>
              Back to chats
            </button>
          )}
        </div>
      </div>
    </section>
  )
}

interface CardProps {
  model: CatalogModel
  system: SystemInfo
  downloaded: boolean
  /** Progress when this model is the one downloading. */
  progress: DownloadProgress | null
  /** Some download is running (one at a time). */
  busy: boolean
  onChoose: () => void
  onCancel: () => void
}

function ModelCard({
  model,
  system,
  downloaded,
  progress,
  busy,
  onChoose,
  onCancel
}: CardProps): React.JSX.Element {
  const fit = checkFit(model, system)
  const ramGb = Math.round(system.totalRamBytes / GIB)

  return (
    <li className={styles.card}>
      <div className={styles.cardHead}>
        <h2 className={styles.name}>
          {model.name}
          {model.recommended && <span className={styles.badge}>Recommended</span>}
        </h2>
        {progress ? (
          <button type="button" className={styles.secondary} onClick={onCancel}>
            Cancel download
          </button>
        ) : (
          <button
            type="button"
            className={styles.primary}
            disabled={busy || (!downloaded && !fit.ok)}
            onClick={onChoose}
          >
            {downloaded ? 'Use' : 'Download'}
          </button>
        )}
      </div>
      <p className={styles.muted}>
        {formatBytes(model.sizeBytes)} download · needs {model.minRamGb} GB RAM
      </p>
      <p>{model.note}</p>

      {fit.warnings.includes('low-ram') && (
        <p className={styles.warning}>
          This model needs {model.minRamGb} GB RAM, this computer has {ramGb} GB: answers will be
          slow and it may not load.
        </p>
      )}
      {!downloaded && !fit.ok && (
        <p className={styles.warning}>
          Not enough free disk space: {formatBytes(system.freeDiskBytes)} free.
        </p>
      )}
      {!downloaded && fit.ok && fit.warnings.includes('low-disk') && (
        <p className={styles.warning}>
          Little disk space would be left after the download ({formatBytes(system.freeDiskBytes)}{' '}
          free).
        </p>
      )}

      {progress && <DownloadBar name={model.name} progress={progress} />}
    </li>
  )
}

function DownloadBar({
  name,
  progress
}: {
  name: string
  progress: DownloadProgress
}): React.JSX.Element {
  const { done, total } = progress
  const known = total > 0
  return (
    <div className={styles.progress}>
      <progress
        aria-label={`Downloading ${name}`}
        max={known ? total : undefined}
        value={known ? done : undefined}
      />
      <span className={styles.muted}>
        {known
          ? `${Math.floor((done / total) * 100)}% · ${formatBytes(done)} of ${formatBytes(total)}`
          : 'Starting…'}
      </span>
    </div>
  )
}
