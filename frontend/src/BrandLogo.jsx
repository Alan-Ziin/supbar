export default function BrandLogo({ loading = 'eager' }) {
  return (
    <picture>
      <source
        type="image/webp"
        srcSet="/assets/supbar-160.webp 160w, /assets/supbar-320.webp 320w, /assets/supbar-480.webp 480w"
        sizes="(max-width: 650px) 125px, 154px"
      />
      <img
        src="/assets/supbar-480.png"
        alt="SupBar"
        width="480"
        height="240"
        loading={loading}
        decoding="async"
      />
    </picture>
  )
}
