import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const source = (name) =>
  fileURLToPath(new URL(`../assets-src/${name}`, import.meta.url))
const destination = (name) =>
  fileURLToPath(new URL(`../public/assets/${name}`, import.meta.url))
await mkdir(destination(''), { recursive: true })

async function save(image, name) {
  const { size, width, height } = await image.toFile(destination(name))
  console.log(`${name}: ${width}×${height}, ${(size / 1024).toFixed(1)} KiB`)
}

for (const width of [160, 320, 480]) {
  await save(
    sharp(source('supbar.png'))
      .resize({ width })
      .webp({ lossless: true, effort: 6 }),
    `supbar-${width}.webp`
  )
}
await save(
  sharp(source('supbar.png'))
    .resize({ width: 480 })
    .png({ compressionLevel: 9 }),
  'supbar-480.png'
)

for (const width of [640, 960, 1672]) {
  await save(
    sharp(source('supbarHero.png'))
      .resize({ width })
      .webp({ quality: 82, effort: 6 }),
    `supbarHero-${width}.webp`
  )
  await save(
    sharp(source('supbarHero.png'))
      .resize({ width })
      .jpeg({ quality: 82, mozjpeg: true }),
    `supbarHero-${width}.jpg`
  )
}
