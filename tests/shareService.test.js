import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canShareRoastFile,
  createWhatsAppShareUrl,
  getRoastShareText,
  ROAST_CARD_FORMATS,
} from '../src/services/shareService.js'

test('social card formats use Instagram story and post dimensions', () => {
  assert.deepEqual(ROAST_CARD_FORMATS.story, {
    label: 'Instagram Story',
    width: 1080,
    height: 1920,
  })
  assert.deepEqual(ROAST_CARD_FORMATS.post, {
    label: 'Instagram Post',
    width: 1080,
    height: 1350,
  })
})

test('share text includes the profile, headline, only three observations, and website', () => {
  const text = getRoastShareText(
    { login: 'sample-dev' },
    {
      headline: 'A data-backed headline.',
      observations: [
        { text: 'First observation.' },
        { text: 'Second observation.' },
        { text: 'Third observation.' },
        { text: 'Fourth observation.' },
      ],
    },
    'https://roasthub.example',
  )

  assert.match(text, /@sample-dev/)
  assert.match(text, /A data-backed headline\./)
  assert.match(text, /Third observation\./)
  assert.ok(!text.includes('Fourth observation.'))
  assert.match(text, /https:\/\/roasthub\.example/)
})

test('WhatsApp fallback pre-fills the share text', () => {
  const url = new URL(createWhatsAppShareUrl('A roast for @sample-dev'))

  assert.equal(url.origin, 'https://wa.me')
  assert.equal(url.searchParams.get('text'), 'A roast for @sample-dev')
})

test('file sharing requires both Web Share API methods and file support', () => {
  const file = { name: 'sample.png' }
  const supportedApi = {
    share() {},
    canShare({ files }) {
      return files[0] === file
    },
  }

  assert.equal(canShareRoastFile(file, supportedApi), true)
  assert.equal(canShareRoastFile(file, { ...supportedApi, canShare: () => false }), false)
  assert.equal(canShareRoastFile(file, { canShare: () => true }), false)
})
