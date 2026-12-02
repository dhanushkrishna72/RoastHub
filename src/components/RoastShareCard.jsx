import { useRef, useState } from 'react'
import {
  canShareRoastFile,
  createRoastCardFile,
  createWhatsAppShareUrl,
  downloadRoastCard,
  getRoastShareText,
  ROAST_CARD_FORMATS,
} from '../services/shareService'

function getWebsiteUrl() {
  const configuredUrl = import.meta.env.VITE_PUBLIC_SITE_URL
  return configuredUrl || new URL(import.meta.env.BASE_URL, window.location.origin).toString()
}

function RoastShareCard({ profile, roast }) {
  const cardRef = useRef(null)
  const [format, setFormat] = useState('story')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const dimensions = ROAST_CARD_FORMATS[format]
  const websiteUrl = getWebsiteUrl()
  const shareText = getRoastShareText(profile, roast, websiteUrl)
  const roastScore = roast.scores.find((score) => score.id === 'repository-chaos')
  const scoreLabel = roastScore?.value === null || !roastScore
    ? 'Not rated'
    : `${roastScore.value.toFixed(1)}/10`

  async function createImage() {
    return createRoastCardFile(cardRef.current, format, profile.login)
  }

  async function handleDownload() {
    setBusy(true)
    setNotice('')
    try {
      const file = await createImage()
      downloadRoastCard(file)
      setNotice('Roast card downloaded as a PNG.')
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `Could not create the roast card: ${error.message}`
          : 'Could not create the roast card. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  function handleWhatsApp() {
    window.open(createWhatsAppShareUrl(shareText), '_blank', 'noopener,noreferrer')
  }

  async function handleShare() {
    setBusy(true)
    setNotice('')
    try {
      const file = await createImage()
      if (canShareRoastFile(file)) {
        await navigator.share({
          files: [file],
          title: `RoastHub roast for @${profile.login}`,
          text: shareText,
        })
        setNotice('Roast card shared.')
      } else {
        downloadRoastCard(file)
        setNotice(
          'Image sharing is not supported here. The PNG is downloaded; attach it manually in your sharing app.',
        )
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        setNotice('Sharing cancelled.')
      } else {
        setNotice(
          error instanceof Error
            ? `Could not share the roast card: ${error.message}`
            : 'Could not share the roast card. Try downloading it instead.',
        )
      }
    } finally {
      setBusy(false)
    }
  }

  async function handleCopyText() {
    setBusy(true)
    setNotice('')
    try {
      await navigator.clipboard.writeText(shareText)
      setNotice('Roast text copied to the clipboard.')
    } catch (error) {
      setNotice(
        error instanceof Error
          ? `Could not copy the roast text: ${error.message}`
          : 'Could not copy the roast text. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  const scale = format === 'story' ? 0.28 : 0.32

  return (
    <section className="share-results" id="share-results" aria-labelledby="share-results-title">
      <div className="share-results-heading">
        <div>
          <p className="section-label">SHARE YOUR ROAST</p>
          <h2 id="share-results-title">Your roast, ready to post.</h2>
        </div>
        <p>Download an image sized for Instagram, or share the card where files are supported.</p>
      </div>

      <div className="share-card-layout">
        <div
          className={`share-card-frame share-card-frame-${format}`}
          style={{
            aspectRatio: `${dimensions.width} / ${dimensions.height}`,
            maxWidth: `${dimensions.width * scale}px`,
          }}
        >
          <article
            className={`roast-share-card roast-share-card-${format}`}
            ref={cardRef}
            style={{
              height: `${dimensions.height}px`,
              transform: `scale(${scale})`,
              width: `${dimensions.width}px`,
            }}
          >
            <header className="share-card-brand">
              <span className="share-card-mark" aria-hidden="true">R</span>
              <span>RoastHub</span>
            </header>

            <div className="share-card-profile">
              <img crossOrigin="anonymous" src={profile.avatar_url} alt="" />
              <div>
                <strong>{profile.name || profile.login}</strong>
                <span>@{profile.login}</span>
              </div>
            </div>

            <div className="share-card-score">
              <span>ROAST SCORE</span>
              <strong>{scoreLabel}</strong>
            </div>

            <div className="share-card-copy">
              <span className="share-card-kicker">THE PUBLIC REPOS HAVE SPOKEN</span>
              <h3>{roast.headline}</h3>
            </div>

            <ol className="share-card-observations">
              {roast.observations.slice(0, 3).map((observation) => (
                <li key={observation.id}>
                  <span>{observation.title}</span>
                  <p>{observation.text}</p>
                </li>
              ))}
            </ol>

            <footer className="share-card-footer">
              <span>Roasted with receipts.</span>
              <strong>{websiteUrl}</strong>
            </footer>
          </article>
        </div>

        <div className="share-card-controls">
          <fieldset className="share-format-picker">
            <legend>Card format</legend>
            {Object.entries(ROAST_CARD_FORMATS).map(([formatId, details]) => (
              <label key={formatId}>
                <input
                  checked={format === formatId}
                  disabled={busy}
                  name="share-card-format"
                  onChange={() => setFormat(formatId)}
                  type="radio"
                  value={formatId}
                />
                <span>
                  <strong>{details.label}</strong>
                  <small>{details.width} × {details.height}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <button className="analyze-button" disabled={busy} onClick={handleDownload} type="button">
            {busy ? 'Preparing image…' : 'Download Roast Card'}
          </button>
          <button className="secondary-button" disabled={busy} onClick={handleWhatsApp} type="button">
            Share on WhatsApp
          </button>
          <button className="secondary-button" disabled={busy} onClick={handleShare} type="button">
            Share Roast
          </button>
          <button className="secondary-button" disabled={busy} onClick={handleCopyText} type="button">
            Copy Roast Text
          </button>
          <p className="share-card-note">
            Instagram does not support direct publishing here. Download the image, then attach it to your Story or Post.
          </p>
          <p className="share-card-notice" aria-live="polite" role="status">{notice}</p>
        </div>
      </div>
    </section>
  )
}

export default RoastShareCard
