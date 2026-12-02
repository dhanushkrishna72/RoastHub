import { toPng } from 'html-to-image'

export const ROAST_CARD_FORMATS = {
  story: {
    label: 'Instagram Story',
    width: 1080,
    height: 1920,
  },
  post: {
    label: 'Instagram Post',
    width: 1080,
    height: 1350,
  },
}

export function getRoastShareText(profile, roast, websiteUrl) {
  const observations = roast.observations
    .slice(0, 3)
    .map((observation, index) => `${index + 1}. ${observation.text}`)

  return [
    `A GitHub roast for @${profile.login}`,
    '',
    roast.headline,
    '',
    ...observations,
    '',
    'Made with RoastHub',
    websiteUrl,
  ].join('\n')
}

export async function createRoastCardFile(element, format, username) {
  const dimensions = ROAST_CARD_FORMATS[format]
  if (!dimensions) {
    throw new RangeError(`Unsupported roast card format: ${format}`)
  }
  if (!(element instanceof HTMLElement)) {
    throw new TypeError('A roast card element is required to export an image.')
  }

  const dataUrl = await toPng(element, {
    cacheBust: true,
    canvasWidth: dimensions.width,
    canvasHeight: dimensions.height,
    height: dimensions.height,
    pixelRatio: 1,
    style: {
      transform: 'none',
      transformOrigin: 'top left',
      width: `${dimensions.width}px`,
      height: `${dimensions.height}px`,
    },
    width: dimensions.width,
  })
  const imageResponse = await fetch(dataUrl)
  const imageBlob = await imageResponse.blob()

  return new File(
    [imageBlob],
    `${username}-roasthub-${format}.png`,
    { type: 'image/png' },
  )
}

export function downloadRoastCard(file) {
  const downloadUrl = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = downloadUrl
  link.download = file.name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000)
}

export function createWhatsAppShareUrl(text) {
  const url = new URL('https://wa.me/')
  url.searchParams.set('text', text)
  return url.toString()
}

export function canShareRoastFile(file, shareApi = navigator) {
  return typeof shareApi.share === 'function' &&
    typeof shareApi.canShare === 'function' &&
    shareApi.canShare({ files: [file] })
}
